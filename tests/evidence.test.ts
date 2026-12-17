import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { once } from 'node:events'
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { EvidenceStore, evidenceEvent } from '../src/evidence/store.js'
import { publishDirectoryNoReplace } from '../src/evidence/atomic-directory.js'

test('full parameters/results survive restart encrypted, with idempotency and a verifiable chain', () => {
  const directory = mkdtempSync(join(tmpdir(), 'ncc-evidence-')), key = randomBytes(32)
  const secret = 'NCC_SYNTHETIC_SECRET_c72038adc9a7'
  const store = new EvidenceStore(directory, key)
  const first = evidenceEvent('tool.decision', 'trace1', 'span1', { arguments: { body: secret }, decision: 'deny' })
  const one = store.append(first)
  assert.deepEqual(store.append(first), one)
  assert.throws(() => store.append({ ...first, data: { changed: true } }), /collision/)
  const second = evidenceEvent('tool.result', 'trace1', 'span2', { result: { complete: 'result' } }, 'span1')
  assert.equal(store.append(second).sequence, 2)
  assert.deepEqual(store.readAll(), [first, second])
  for (const name of readdirSync(directory)) assert.equal(readFileSync(join(directory, name)).includes(Buffer.from(secret)), false, name)
  store.close()
  const recovered = new EvidenceStore(directory, key)
  assert.deepEqual(recovered.readAll(), [first, second])
  assert.equal(recovered.verify().sequence, 2)
  recovered.close()
  assert.throws(() => recovered.readAll(), /closed/)
  assert.throws(() => new EvidenceStore(directory, randomBytes(32)))
})

test('committed WAL evidence survives SIGKILL while an in-flight transaction rolls back on reopen', { timeout: 15_000 }, async () => {
  const directory = mkdtempSync(join(tmpdir(), 'ncc-evidence-crash-')), key = randomBytes(32), keyPath = join(directory, 'evidence.key')
  writeFileSync(keyPath, key, { mode: 0o600 })
  const first = evidenceEvent('tool.result', 'crash-root', 'before-crash', { complete: true })
  const second = evidenceEvent('tool.result', 'crash-root', 'committed-before-crash', { complete: true })
  const initial = new EvidenceStore(directory, key)
  initial.append(first); initial.close()

  const storeModule = new URL('../src/evidence/store.ts', import.meta.url).href
  const script = [
    "import { readFileSync } from 'node:fs'",
    "import { DatabaseSync } from 'node:sqlite'",
    `import { EvidenceStore } from ${JSON.stringify(storeModule)}`,
    `const store = new EvidenceStore(${JSON.stringify(directory)}, readFileSync(${JSON.stringify(keyPath)}))`,
    "const reader = new DatabaseSync(store.path); reader.exec('BEGIN'); reader.prepare('SELECT COUNT(*) FROM evidence').get()",
    `store.append(${JSON.stringify(second)})`,
    "const writer = new DatabaseSync(store.path); writer.exec('BEGIN IMMEDIATE'); writer.prepare('UPDATE evidence SET hash = ? WHERE sequence = 1').run('" + 'f'.repeat(64) + "')",
    "process.stdout.write('pending\\n'); setInterval(() => {}, 1000)",
  ].join('\n')
  const child = spawn(process.execPath, ['--import', 'tsx', '--input-type=module', '-e', script], {
    cwd: new URL('..', import.meta.url), stdio: ['ignore', 'pipe', 'pipe'],
  })
  let output = '', errors = ''
  child.stdout.setEncoding('utf8').on('data', chunk => { output += chunk })
  child.stderr.setEncoding('utf8').on('data', chunk => { errors += chunk })
  const pending = new Promise<void>((resolve, reject) => {
    child.stdout.on('data', () => { if (output.includes('pending\n')) resolve() })
    child.once('error', reject)
    child.once('exit', (code, signal) => {
      if (!output.includes('pending\n')) reject(new Error(`Crash fixture exited before its uncommitted transaction (${code}, ${signal}): ${errors}`))
    })
  })

  try {
    await pending
    assert.ok(statSync(join(directory, 'evidence.sqlite-wal')).size > 0)
    const exited = once(child, 'exit')
    child.kill('SIGKILL')
    const [, signal] = await exited
    assert.equal(signal, 'SIGKILL')

    const recovered = new EvidenceStore(directory, key)
    try {
      assert.deepEqual(recovered.readAll(), [first, second])
      assert.equal(recovered.verify().sequence, 2)
    } finally { recovered.close() }
  } finally {
    if (child.exitCode === null && child.signalCode === null) {
      const exited = once(child, 'exit')
      child.kill('SIGKILL')
      await exited
    }
  }
})

test('encrypted envelope corruption is detected on recovery', () => {
  const directory = mkdtempSync(join(tmpdir(), 'ncc-evidence-corrupt-')), key = randomBytes(32)
  const store = new EvidenceStore(directory, key)
  store.append(evidenceEvent('tool.result', 't', 's', { payload: 'value' }))
  const path = store.path; store.close()
  const db = new DatabaseSync(path)
  db.prepare('UPDATE evidence SET sealed = ? WHERE sequence = 1').run(Buffer.alloc(40))
  db.close()
  assert.throws(() => new EvidenceStore(directory, key), /integrity/)
})

test('writer detects external tail removal; durable restart does not claim external anchoring', () => {
  const directory = mkdtempSync(join(tmpdir(), 'ncc-evidence-tail-')), key = randomBytes(32)
  const store = new EvidenceStore(directory, key)
  store.append(evidenceEvent('tool.result', 't', 's', { complete: true }))
  const db = new DatabaseSync(store.path)
  db.exec('DELETE FROM evidence'); db.close()
  assert.throws(() => store.append(evidenceEvent('tool.result', 't', 's2', {})), /head changed/)
  assert.throws(() => store.verify(), /tail removed/)
  store.close()
})

test('evidence root quota stops the offending root while another root still persists, and recovery enforces the same counts', () => {
  const directory = mkdtempSync(join(tmpdir(), 'ncc-evidence-roots-')), key = randomBytes(32), limits = { maxRootBytes: 800 }
  const store = new EvidenceStore(directory, key, limits)
  const first = evidenceEvent('fixture', 'root-one', 'one', { text: 'x'.repeat(200) })
  store.append(first)
  assert.throws(() => store.append(evidenceEvent('fixture', 'root-one', 'excess', { text: 'x'.repeat(500) })), /root byte budget/)
  assert.throws(() => store.append(evidenceEvent('fixture', 'root-one', 'later', {})), /requires recovery/)
  store.append(evidenceEvent('fixture', 'root-two', 'two', {}))
  assert.equal(store.verify().sequence, 2); store.close()
  const restored = new EvidenceStore(directory, key, limits)
  try { assert.equal(restored.readAll().length, 2) } finally { restored.close() }
  assert.throws(() => new EvidenceStore(directory, key, { maxRootBytes: 100 }), /Restored evidence/)
})

test('evidence event/total/root budgets are cumulative and idempotent retries consume no extra capacity', () => {
  for (const limits of [{ maxEvents: 1 }, { maxPayloadBytes: 700 }, { maxRoots: 1 }]) {
    const directory = mkdtempSync(join(tmpdir(), 'ncc-evidence-total-')), key = randomBytes(32), store = new EvidenceStore(directory, key, limits)
    try {
      const first = evidenceEvent('fixture', 'root-one', 'first', { text: 'x'.repeat(200) }), receipt = store.append(first)
      assert.deepEqual(store.append(first), receipt)
      assert.throws(() => store.append(evidenceEvent('fixture', 'root-two', 'second', { text: 'y'.repeat(200) })), /budget/)
      assert.equal(store.readAll().length, 1)
    } finally { store.close() }
  }
})

test('physical SQLite/WAL/SHM growth remains bounded with a pinned external reader; oversized reservations persist no prefix', () => {
  const directory = mkdtempSync(join(tmpdir(), 'ncc-evidence-disk-')), key = randomBytes(32), maxDiskBytes = 2_097_152
  const store = new EvidenceStore(directory, key, { maxDiskBytes })
  assert.throws(() => store.append(evidenceEvent('oversized', 'root', 'large', { text: 'x'.repeat(700_000) })), /disk reserve/)
  assert.equal(store.verify().sequence, 0); store.close()
  const restored = new EvidenceStore(directory, key, { maxDiskBytes })
  const reader = new DatabaseSync(restored.path)
  try {
    restored.append(evidenceEvent('fixture', 'root', 'initial', {}))
    reader.exec('BEGIN'); reader.prepare('SELECT COUNT(*) FROM evidence').get()
    let refused = false
    for (let index = 0; index < 100; index++) {
      try { restored.append(evidenceEvent('fixture', 'root', String(index), { text: 'x'.repeat(30_000) })) }
      catch { refused = true; break }
      const actualBytes = readdirSync(directory).reduce((sum, name) => sum + statSync(join(directory, name)).size, 0)
      assert.ok(actualBytes <= maxDiskBytes, String(actualBytes))
    }
    assert.equal(refused, true)
    assert.ok(readdirSync(directory).reduce((sum, name) => sum + statSync(join(directory, name)).size, 0) <= maxDiskBytes)
    reader.exec('ROLLBACK')
  } finally { reader.close(); restored.close() }
})

test('encrypted backup restores into a new private store, remains appendable, and leaves the backup unchanged', async () => {
  const root = mkdtempSync(join(tmpdir(), 'ncc-evidence-backup-')), key = randomBytes(32)
  const source = join(root, 'source'), backup = join(root, 'backup'), destination = join(root, 'restored')
  const secret = 'NCC_BACKUP_SECRET_5c9e35bf'
  const store = new EvidenceStore(source, key)
  const first = evidenceEvent('tool.result', 'root', 'span-one', { body: secret })
  store.append(first)
  const expected = store.verify()
  assert.deepEqual(await store.backupTo(backup), expected)
  store.close()

  assert.deepEqual(readdirSync(backup), ['evidence.sqlite'])
  const database = join(backup, 'evidence.sqlite'), backupBytes = readFileSync(database)
  assert.equal(backupBytes.includes(Buffer.from(secret)), false)
  assert.equal(backupBytes.includes(key), false)
  assert.equal(statSync(backup).mode & 0o077, 0)
  assert.equal(statSync(database).mode & 0o077, 0)

  const restored = await EvidenceStore.restoreFrom(backup, destination, key)
  try {
    assert.deepEqual(restored.readAll(), [first])
    assert.deepEqual(restored.verify(), expected)
    restored.append(evidenceEvent('tool.result', 'root', 'span-two', { complete: true }))
  } finally { restored.close() }
  const reopened = new EvidenceStore(destination, key)
  try {
    assert.equal(reopened.readAll().length, 2)
    assert.equal(reopened.verify().sequence, 2)
  } finally { reopened.close() }
  assert.deepEqual(readFileSync(database), backupBytes)
  assert.deepEqual(readdirSync(backup), ['evidence.sqlite'])
})

test('backup restore fails closed for wrong keys, incompatible quotas, and an existing destination', async () => {
  const root = mkdtempSync(join(tmpdir(), 'ncc-evidence-backup-reject-')), key = randomBytes(32)
  const store = new EvidenceStore(join(root, 'source'), key)
  store.append(evidenceEvent('tool.result', 'root', 'span', { body: 'x'.repeat(1200) }))
  await store.backupTo(join(root, 'backup'))
  store.close()

  await assert.rejects(EvidenceStore.restoreFrom(join(root, 'backup'), join(root, 'wrong-key'), randomBytes(32)))
  await assert.rejects(EvidenceStore.restoreFrom(join(root, 'backup'), join(root, 'quota'), key, { maxRootBytes: 512 }), /Restored evidence/)
  assert.equal(existsSync(join(root, 'wrong-key')), false)
  assert.equal(existsSync(join(root, 'quota')), false)
  assert.deepEqual(readdirSync(root).filter(name => name.startsWith('.evidence-restore-')), [])

  const existing = join(root, 'existing')
  mkdirSync(existing)
  await assert.rejects(EvidenceStore.restoreFrom(join(root, 'backup'), existing, key), /must not already exist/)
  assert.equal(readdirSync(existing).length, 0)
})

test('backup restore rejects damaged or non-private backup databases without publishing a destination', async () => {
  const root = mkdtempSync(join(tmpdir(), 'ncc-evidence-backup-invalid-')), key = randomBytes(32)
  const store = new EvidenceStore(join(root, 'source'), key)
  store.append(evidenceEvent('tool.result', 'root', 'span', { body: 'value' }))
  await store.backupTo(join(root, 'backup'))
  store.close()

  const backupFile = join(root, 'backup', 'evidence.sqlite')
  chmodSync(backupFile, 0o644)
  await assert.rejects(EvidenceStore.restoreFrom(join(root, 'backup'), join(root, 'bad-mode'), key), /private regular database/)
  chmodSync(backupFile, 0o600)

  const db = new DatabaseSync(backupFile)
  db.prepare('UPDATE evidence SET sealed = ? WHERE sequence = 1').run(Buffer.alloc(40))
  db.close()
  await assert.rejects(EvidenceStore.restoreFrom(join(root, 'backup'), join(root, 'damaged'), key), /integrity/)
  assert.equal(existsSync(join(root, 'bad-mode')), false)
  assert.equal(existsSync(join(root, 'damaged')), false)
  assert.deepEqual(readdirSync(root).filter(name => name.startsWith('.evidence-restore-')), [])
})

test('atomic directory publication never replaces a destination created before the publish syscall', () => {
  const root = mkdtempSync(join(tmpdir(), 'ncc-atomic-publish-'))
  const staging = join(root, 'staging'), destination = join(root, 'destination')
  mkdirSync(staging, { mode: 0o700 })
  writeFileSync(join(staging, 'staged'), 'complete-state')
  mkdirSync(destination, { mode: 0o700 })

  assert.throws(() => publishDirectoryNoReplace(staging, destination), /already exists/)
  assert.equal(existsSync(staging), true)
  assert.equal(existsSync(join(destination, 'staged')), false)

  const nextStaging = join(root, 'next-staging'), nextDestination = join(root, 'next-destination')
  mkdirSync(nextStaging, { mode: 0o700 })
  writeFileSync(join(nextStaging, 'staged'), 'complete-state')
  publishDirectoryNoReplace(nextStaging, nextDestination)
  assert.equal(existsSync(nextStaging), false)
  assert.equal(readFileSync(join(nextDestination, 'staged'), 'utf8'), 'complete-state')
})

test('backup creation rejects an existing destination and a non-private parent', async () => {
  const root = mkdtempSync(join(tmpdir(), 'ncc-evidence-backup-path-')), key = randomBytes(32)
  const store = new EvidenceStore(join(root, 'source'), key)
  const existing = join(root, 'existing')
  mkdirSync(existing)
  await assert.rejects(store.backupTo(existing), /must not already exist/)

  const publicParent = join(root, 'public')
  mkdirSync(publicParent, { mode: 0o700 })
  chmodSync(publicParent, 0o755)
  try { await assert.rejects(store.backupTo(join(publicParent, 'backup')), /must be private/) }
  finally { chmodSync(publicParent, 0o700); store.close() }
  assert.deepEqual(readdirSync(root).filter(name => name.startsWith('.evidence-backup-')), [])
})

test('admission batches commit before dispatch and roll back all provisional records on any failure', () => {
  const directory = mkdtempSync(join(tmpdir(), 'ncc-batch-')), key = randomBytes(32)
  const store = new EvidenceStore(directory, key)
  const first = evidenceEvent('fixture', 'root', 'a', { a: 1 })
  const second = evidenceEvent('fixture', 'root', 'b', { b: 2 })
  let retained!: Pick<EvidenceStore, 'append'>
  try {
    assert.throws(() => store.admitTrace('root', sink => {
      retained = sink
      sink.append(first)
      throw new Error('cancelled')
    }), /cancelled/)
    assert.throws(() => retained.append(second), /unavailable/)
    assert.throws(() => store.admitTrace('root', sink => {
      sink.append(first)
      assert.throws(() => sink.append({ ...second, traceId: 'other' }), /Invalid admission/)
    }), /synchronously/)
    assert.throws(() => store.admitTrace('root', sink => {
      sink.append(first)
      store.verify()
    }), /Reentrant/)
    assert.throws(() => store.admitTrace('root', async sink => sink.append(first)), /synchronously/)
    assert.equal(store.verify().sequence, 0)
    const receipt = store.admitTrace('root', sink => {
      sink.append(first)
      return sink.append(second)
    })
    assert.equal(receipt.sequence, 2)
    assert.deepEqual(store.verify(), receipt)
    assert.deepEqual(store.append(second), receipt)
  } finally { store.close() }
  const reopened = new EvidenceStore(directory, key)
  try { assert.deepEqual(reopened.readAll(), [first, second]) } finally { reopened.close() }
})
