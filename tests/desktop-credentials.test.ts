import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createCipheriv, createDecipheriv, randomBytes, randomUUID } from 'node:crypto'
import {
  chmodSync, lstatSync, mkdtempSync, mkdirSync, readFileSync,
  realpathSync, rmSync, writeFileSync
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DesktopCredentialStore, type Credential, type SecureCredentialStorage } from '../src/desktop/credentials.js'

const credential = (): Credential => ({ token: randomBytes(32).toString('base64url'), instanceId: randomUUID() })
function deferred<T>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>((accept) => { resolve = accept })
  return { promise, resolve }
}
function fixture() {
  const parent = process.platform === 'win32' ? join(process.cwd(), '.runtime') : tmpdir()
  mkdirSync(parent, { recursive: true })
  const directory = realpathSync.native(mkdtempSync(join(parent, 'ncc-credential-store-'))),
    path = join(directory, 'credentials.enc'),
    key = randomBytes(32), calls = { available: 0, encrypt: 0, decrypt: 0 }
  chmodSync(directory, 0o700)
  // This synthetic provider uses real AES solely as a test fixture. It makes no
  // claim about Keychain/DPAPI or actual Electron safeStorage behavior.
  const seal = (plaintext: string) => {
    const iv = randomBytes(12), cipher = createCipheriv('aes-256-gcm', key, iv)
    const bytes = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()])
    return Buffer.concat([iv, cipher.getAuthTag(), bytes])
  }
  const open = (bytes: Buffer) => {
    const decipher = createDecipheriv('aes-256-gcm', key, bytes.subarray(0, 12))
    decipher.setAuthTag(bytes.subarray(12, 28))
    return Buffer.concat([decipher.update(bytes.subarray(28)), decipher.final()]).toString('utf8')
  }
  const secure: SecureCredentialStorage = {
    async available() { calls.available++; return true },
    async encrypt(plaintext) { calls.encrypt++; return seal(plaintext) },
    async decrypt(ciphertext) { calls.decrypt++; return { result: open(ciphertext), shouldReEncrypt: false } }
  }
  const seed = (entries: Array<[string, Credential]>) => writeFileSync(path, seal(JSON.stringify(entries)), { mode: 0o600 })
  const snapshot = () => ({ bytes: readFileSync(path), stat: lstatSync(path, { bigint: true }) })
  const unchanged = (before: ReturnType<typeof snapshot>) => {
    const now = snapshot()
    assert.deepEqual(now.bytes, before.bytes)
    assert.equal(now.stat.dev, before.stat.dev)
    assert.equal(now.stat.ino, before.stat.ino)
  }
  return { directory, path, secure, seal, open, seed, snapshot, unchanged, calls,
    close() { chmodSync(directory, 0o700); rmSync(directory, { recursive: true, force: true }); key.fill(0) } }
}

test('a canceled encryption candidate never reaches shared memory or a later unrelated connection save', async () => {
  const f = fixture(), idA = randomUUID(), idB = randomUUID(), oldA = credential(), canceledA = credential(), acceptedB = credential()
  try {
    f.seed([[idA, oldA]])
    const entries = new Map<string, Credential>(), store = new DesktopCredentialStore(f.directory, f.secure, entries)
    await store.load()
    const before = f.snapshot(), entered = deferred<void>(), released = deferred<Buffer>()
    let current = true, pendingPlaintext = ''
    const encrypt = f.secure.encrypt
    f.secure.encrypt = async (plaintext) => { pendingPlaintext = plaintext; entered.resolve(); return released.promise }
    const pending = store.save(idA, canceledA, () => { if (!current) throw new Error('connection canceled') })
    await entered.promise
    assert.deepEqual(entries.get(idA), oldA)
    f.unchanged(before)
    current = false
    released.resolve(f.seal(pendingPlaintext))
    await assert.rejects(pending, /connection canceled/)
    assert.deepEqual(entries.get(idA), oldA)
    f.unchanged(before)
    f.secure.encrypt = encrypt
    assert.equal(await store.save(idB, acceptedB, () => {}), true)
    assert.deepEqual(new Map(JSON.parse(f.open(readFileSync(f.path)))), new Map([[idA, oldA], [idB, acceptedB]]))
    assert.equal(store.sessionOnly, false)
  } finally { f.close() }
})

test('cancellation while availability resolves false cannot commit a candidate through memory fallback', async () => {
  const f = fixture(), id = randomUUID(), previous = credential(), canceled = credential()
  try {
    f.seed([[id, previous]])
    const entries = new Map<string, Credential>(), store = new DesktopCredentialStore(f.directory, f.secure, entries)
    await store.load()
    const before = f.snapshot(), entered = deferred<void>(), released = deferred<boolean>()
    let current = true
    f.secure.available = async () => { entered.resolve(); return released.promise }
    const pending = store.save(id, canceled, () => { if (!current) throw new Error('connection canceled') })
    await entered.promise
    current = false; released.resolve(false)
    await assert.rejects(pending, /connection canceled/)
    assert.deepEqual(entries.get(id), previous)
    f.unchanged(before)
  } finally { f.close() }
})

test('unreadable ciphertext or invalid decrypted documents stay intact even if the provider later recovers', async () => {
  for (const failure of ['unavailable', 'availability-reject', 'decrypt', 'invalid-json', 'invalid-entry']) {
    const f = fixture(), oldId = randomUUID(), memoryId = randomUUID(), laterId = randomUUID(), oldSecret = credential(), memorySecret = credential()
    try {
      f.seed([[oldId, oldSecret]])
      const before = f.snapshot(), entries = new Map([[memoryId, memorySecret]]),
        store = new DesktopCredentialStore(f.directory, f.secure, entries)
      const available = f.secure.available, decrypt = f.secure.decrypt
      if (failure === 'unavailable') f.secure.available = async () => false
      else if (failure === 'availability-reject') f.secure.available = async () => { throw new Error('synthetic OS availability failed') }
      f.secure.decrypt = async () => {
        if (failure === 'decrypt') throw new Error('synthetic OS store locked')
        return { result: failure === 'invalid-json' ? '{' : JSON.stringify([[oldId, oldSecret], [randomUUID(), { token: 'invalid', instanceId: randomUUID() }]]), shouldReEncrypt: false }
      }
      await store.load()
      assert.equal(store.sessionOnly, true)
      assert.deepEqual(entries, new Map([[memoryId, memorySecret]]))
      f.unchanged(before)
      f.secure.available = available; f.secure.decrypt = decrypt
      const calls = { ...f.calls }, laterSecret = credential()
      assert.equal(await store.save(laterId, laterSecret, () => {}), false)
      assert.deepEqual(entries.get(laterId), laterSecret)
      assert.deepEqual(f.calls, calls, 'latched session-only mode must not prompt the recovered provider')
      f.unchanged(before)
    } finally { f.close() }
  }
})

test('availability and encryption failures keep authenticated candidates usable only in memory', async () => {
  for (const failure of ['availability', 'encryption']) {
    const f = fixture(), id = randomUUID(), prior = credential(), candidate = credential(), laterId = randomUUID(), later = credential()
    try {
      f.seed([[id, prior]])
      const entries = new Map<string, Credential>(), store = new DesktopCredentialStore(f.directory, f.secure, entries)
      await store.load()
      const before = f.snapshot(), available = f.secure.available, encrypt = f.secure.encrypt
      if (failure === 'availability') f.secure.available = async () => { throw new Error('synthetic provider unavailable') }
      else f.secure.encrypt = async () => { throw new Error('synthetic OS encryption rejected') }
      assert.equal(await store.save(id, candidate, () => {}), false)
      assert.equal(store.sessionOnly, true)
      assert.deepEqual(entries.get(id), candidate)
      f.unchanged(before)
      f.secure.available = available; f.secure.encrypt = encrypt
      assert.equal(await store.save(laterId, later, () => {}), false)
      assert.deepEqual(entries.get(laterId), later)
      f.unchanged(before)
    } finally { f.close() }
  }
})

const needsPosixPermissions = process.platform === 'win32' || process.getuid?.() === 0
  ? 'Requires unprivileged POSIX permission denial; not a Windows ACL test.' : false

test('real credential-file read denial latches memory mode without replacing the unread original', { skip: needsPosixPermissions }, async () => {
  const f = fixture(), id = randomUUID(), prior = credential(), candidate = credential()
  try {
    f.seed([[id, prior]])
    const before = f.snapshot(), entries = new Map<string, Credential>(), store = new DesktopCredentialStore(f.directory, f.secure, entries)
    chmodSync(f.path, 0o000)
    try { await store.load() } finally { chmodSync(f.path, 0o600) }
    assert.equal(store.sessionOnly, true)
    assert.equal(entries.size, 0)
    f.unchanged(before)
    assert.equal(await store.save(id, candidate, () => {}), false)
    assert.deepEqual(entries.get(id), candidate)
    f.unchanged(before)
  } finally { f.close() }
})

test('real atomic-output permission failure preserves old ciphertext and keeps the current session usable', { skip: needsPosixPermissions }, async () => {
  const f = fixture(), id = randomUUID(), prior = credential(), candidate = credential()
  try {
    f.seed([[id, prior]])
    const before = f.snapshot(), entries = new Map<string, Credential>(), store = new DesktopCredentialStore(f.directory, f.secure, entries)
    await store.load()
    chmodSync(f.directory, 0o500)
    try { assert.equal(await store.save(id, candidate, () => {}), false) } finally { chmodSync(f.directory, 0o700) }
    assert.equal(store.sessionOnly, true)
    assert.deepEqual(entries.get(id), candidate)
    f.unchanged(before)
    assert.equal(await store.save(randomUUID(), credential(), () => {}), false)
    f.unchanged(before)
  } finally { f.close() }
})

test('validated rotation rewrites only accepted credentials and never writes their plaintext', async () => {
  const f = fixture(), invalidatedLocal = randomUUID(), acceptedId = randomUUID(), localSecret = credential(), accepted = credential()
  try {
    f.seed([[invalidatedLocal, localSecret], [acceptedId, accepted]])
    const before = f.snapshot(), entries = new Map<string, Credential>()
    f.secure.decrypt = async (bytes) => ({ result: f.open(bytes), shouldReEncrypt: true })
    const store = new DesktopCredentialStore(f.directory, f.secure, entries)
    await store.load((id) => id !== invalidatedLocal)
    assert.deepEqual(entries, new Map([[acceptedId, accepted]]))
    assert.equal(store.sessionOnly, false)
    const after = readFileSync(f.path)
    assert.notDeepEqual(after, before.bytes)
    assert.deepEqual(JSON.parse(f.open(after)), [[acceptedId, accepted]])
    assert.equal(after.includes(Buffer.from(accepted.token)), false)
    assert.equal(after.includes(Buffer.from(localSecret.token)), false)
    if (process.platform !== 'win32') assert.equal(lstatSync(f.path).mode & 0o777, 0o600)
  } finally { f.close() }
})

test('failed rotation retains the original ciphertext and validated credentials for this session', async () => {
  const f = fixture(), id = randomUUID(), prior = credential()
  try {
    f.seed([[id, prior]])
    const before = f.snapshot(), entries = new Map<string, Credential>()
    f.secure.decrypt = async (bytes) => ({ result: f.open(bytes), shouldReEncrypt: true })
    f.secure.encrypt = async () => { throw new Error('synthetic rotation failed') }
    const store = new DesktopCredentialStore(f.directory, f.secure, entries)
    await store.load()
    assert.equal(store.sessionOnly, true)
    assert.deepEqual(entries, new Map([[id, prior]]))
    f.unchanged(before)
    assert.equal(await store.save(randomUUID(), credential(), () => {}), false)
    f.unchanged(before)
  } finally { f.close() }
})
