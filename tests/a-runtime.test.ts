import { test } from 'node:test'
import assert from 'node:assert/strict'
import { randomBytes, randomUUID } from 'node:crypto'
import {
  mkdtempSync,
  mkdirSync,
  existsSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { spawn } from 'node:child_process'
import { createConnection } from 'node:net'
import { once } from 'node:events'
import { DataFlowLedger } from '../src/core/dataflow.js'
import { EvidenceStore } from '../src/evidence/store.js'
import { startNetworkBroker } from '../src/runtime/network-broker.js'
import {
  cleanupOrphanedRestoreStaging,
  createRestoreStaging
} from '../src/evidence/restore-staging.js'
import { inspectStrictEnvironment } from '../src/runtime/preflight.js'

test('N09 outbound JSON/header member names cannot hide read-derived secrets behind proven-public values, including encoded and split names after recovery', () => {
  const directory = mkdtempSync(join(tmpdir(), 'ncc-a-data-')),
    store = new EvidenceStore(directory, randomBytes(32))
  try {
    const flow = new DataFlowLedger(store),
      secret = 'Opaque_Secret_97654_????????',
      safe = 'Public release notes'
    flow.observe('r', 'public', safe)
    flow.observe('r', 'credential', secret, true)
    const recovered = new DataFlowLedger(store)
    recovered.restore(store.readAll())
    const encoded = Buffer.from(secret).toString('base64url')
    assert.match(encoded, /[-_]/u)
    for (const ledger of [flow, recovered])
      for (const payload of [
        { [secret]: safe },
        { headers: { [secret]: safe } },
        { [encoded]: safe },
        { [secret.slice(0, 12)]: safe, [secret.slice(12)]: safe }
      ]) {
        const inspection = ledger.inspect('r', payload)
        assert.equal(inspection.classification, 'secret', JSON.stringify(payload))
        assert.ok(inspection.findings.some((f) => f.sourceId === 'credential'))
      }
    assert.equal(flow.inspect('r', { ordinary: safe }).classification, 'public')
    const json = JSON.stringify({ [secret]: safe })
    assert.equal(flow.inspect('r', json).classification, 'secret')
  } finally {
    store.close()
    rmSync(directory, { recursive: true, force: true })
  }
})

test(
  'N22 broker close drains incomplete idle clients, resolves concurrent close callers and unlinks only its socket',
  { timeout: 4000 },
  async () => {
    const directory = mkdtempSync(join(tmpdir(), 'ncc-a-broker-')),
      path = join(directory, 'broker.sock')
    const broker = await startNetworkBroker({
      socketPath: path,
      clientKey: randomBytes(32).toString('hex'),
      modelEndpoint: 'https://model.example/chat/completions'
    })
    const clients = []
    try {
      for (let i = 0; i < 5; i++) {
        const socket = createConnection(path)
        socket.on('error', () => {})
        clients.push(socket)
        await once(socket, 'connect')
        socket.write(Buffer.from([0, 0]))
      }
      const first = broker.close(),
        second = broker.close()
      assert.equal(first, second)
      await first
      assert.equal(existsSync(path), false)
    } finally {
      for (const socket of clients) socket.destroy()
      await broker.close()
      rmSync(directory, { recursive: true, force: true })
    }
  }
)

async function interruptBeforeOwnerMarker(parent: string) {
  const id = randomUUID(),
    path = join(parent, '.ncc-restore-' + id),
    module = new URL('../src/evidence/restore-staging.ts', import.meta.url).href
  const source = `import fs from 'node:fs';import {syncBuiltinESMExports} from 'node:module';
const target=${JSON.stringify(path)},mkdir=fs.mkdirSync;
fs.mkdirSync=(path,options)=>{const result=mkdir(path,options);if(path===target){process.stdout.write('ready\\n');fs.readSync(0,Buffer.alloc(1),0,1,null)}return result};syncBuiltinESMExports();
const {createRestoreStaging}=await import(${JSON.stringify(module)});createRestoreStaging(target);`
  const child = spawn(process.execPath, ['--import', 'tsx', '--input-type=module', '-e', source], {
    stdio: ['pipe', 'pipe', 'pipe']
  })
  const closed = once(child, 'close')
  let errors = ''
  child.stderr.on('data', (b) => {
    errors += b.toString()
  })
  await new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => {
      child.kill('SIGKILL')
      reject(new Error('Child did not reach mkdir window: ' + errors))
    }, 3000)
    child.stdout.once('data', (b) => {
      clearTimeout(timer)
      if (b.toString().includes('ready')) resolve()
      else reject(new Error('Unexpected child reply'))
    })
    child.once('exit', () => {
      clearTimeout(timer)
      reject(new Error('Child exited before window: ' + errors))
    })
  })
  return {
    path,
    id,
    async kill() {
      child.kill('SIGKILL')
      await closed
    }
  }
}

test(
  'N22 actual SIGKILL between staging mkdir and owner marker reaps the attributable empty orphan, but preserves active owners and nonempty unproven content',
  { timeout: 12000 },
  async () => {
    const parent = mkdtempSync(join(tmpdir(), 'ncc-a-restore-'))
    try {
      const a = await interruptBeforeOwnerMarker(parent)
      cleanupOrphanedRestoreStaging(parent)
      assert.equal(existsSync(a.path), true, 'live reservation is not an orphan')
      await a.kill()
      assert.equal(existsSync(join(parent, '.ncc-restore-owner-' + a.id)), false)
      assert.ok(readdirSync(parent).some((n) => n.startsWith('.ncc-restore-reservation-')))
      cleanupOrphanedRestoreStaging(parent)
      assert.equal(existsSync(a.path), false)
      assert.deepEqual(readdirSync(parent), [])
      const b = await interruptBeforeOwnerMarker(parent)
      await b.kill()
      writeFileSync(join(b.path, 'keep.txt'), 'unproven content', { mode: 0o600 })
      cleanupOrphanedRestoreStaging(parent)
      assert.equal(readFileSync(join(b.path, 'keep.txt'), 'utf8'), 'unproven content')
      const existing = join(parent, '.ncc-restore-' + randomUUID())
      mkdirSync(existing, { mode: 0o700 })
      assert.throws(() => createRestoreStaging(existing))
      cleanupOrphanedRestoreStaging(parent)
      assert.equal(existsSync(existing), true)
    } finally {
      rmSync(parent, { recursive: true, force: true })
    }
  }
)

test('N02 host preflight cannot advertise strict deployment without a target profile and actual kernel enforcement', () => {
  const report = inspectStrictEnvironment()
  assert.equal(report.ready, false)
  assert.ok(
    report.checks.some((c) => c.id === 'profile-and-task-roots' && c.status === 'not-checked')
  )
  assert.ok(report.checks.some((c) => c.id === 'landlock'))
  assert.equal(report.checks.find((c) => c.id === 'namespace-isolation')?.status, 'pass')
  assert.equal(report.schemaVersion, 1)
})
