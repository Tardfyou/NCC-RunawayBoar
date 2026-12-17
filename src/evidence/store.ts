import { createSecretKey, type KeyObject, createCipheriv, createDecipheriv, createHash, createHmac, randomBytes, randomUUID } from 'node:crypto'
import { constants, chmodSync, closeSync, copyFileSync, lstatSync, mkdirSync, openSync, readdirSync, realpathSync, rmdirSync, unlinkSync } from 'node:fs'
import { dirname, isAbsolute, relative, resolve, sep } from 'node:path'
import { backup, DatabaseSync, type StatementSync } from 'node:sqlite'
import { z } from 'zod'
import { canonicalJson } from '../core/identity.js'
import { publishDirectoryNoReplace } from './atomic-directory.js'
import { cleanupOrphanedRestoreStaging, createRestoreStaging, releaseRestoreStagingOwner, type RestoreStagingProcessIdentity } from './restore-staging.js'

export const evidenceEventSchema = z.strictObject({
  schemaVersion: z.literal(1), eventId: z.uuid(), kind: z.string().min(1).max(128),
  traceId: z.string().min(1).max(256), spanId: z.string().min(1).max(256),
  parentSpanId: z.string().min(1).max(256).optional(),
  time: z.iso.datetime(), data: z.unknown(),
})
export type EvidenceEvent = Readonly<z.infer<typeof evidenceEventSchema>>
export interface EvidenceReceipt { readonly sequence: number; readonly eventId: string; readonly hash: string }
export interface EvidenceEntry { readonly sequence: number; readonly hash: string; readonly event: EvidenceEvent }
export interface EvidenceLimits { readonly maxEvents?: number; readonly maxPayloadBytes?: number; readonly maxRootBytes?: number; readonly maxRoots?: number; readonly maxDiskBytes?: number }
interface Row { sequence: number; event_id: string; previous_hash: string; content_mac: string; sealed: Uint8Array; hash: string }
const ZERO = '0'.repeat(64)
const sidecars = ['', '-wal', '-shm', '-journal']

function privateDirectory(directory: string): string {
  const path = resolve(directory), stat = lstatSync(path)
  if (!stat.isDirectory() || stat.isSymbolicLink() || (stat.mode & 0o077) !== 0 || stat.uid !== process.getuid?.()) {
    throw new Error('Evidence directory must be private and owned by the current user')
  }
  if (realpathSync(path) !== path) throw new Error('Evidence directory aliases are unsupported')
  return path
}

function pathExists(path: string): boolean {
  try { lstatSync(path); return true }
  catch (error) { if ((error as NodeJS.ErrnoException).code === 'ENOENT') return false; throw error }
}

function isWithin(root: string, path: string): boolean {
  const child = relative(root, path)
  return child === '' || (child !== '..' && !child.startsWith('..' + sep) && !isAbsolute(child))
}

function assertPrivateDestination(destination: string, source: string): { readonly parent: string; readonly path: string } {
  const path = resolve(destination), parent = privateDirectory(dirname(path))
  if (dirname(path) !== parent) throw new Error('Evidence destination parent aliases are unsupported')
  if (isWithin(source, path) || isWithin(path, source)) throw new Error('Evidence source and destination must be separate trees')
  if (pathExists(path)) throw new Error('Evidence destination must not already exist')
  return { parent, path }
}

function secureBackupDatabase(path: string): void {
  const file = lstatSync(path)
  if (!file.isFile() || file.isSymbolicLink() || file.nlink !== 1 || file.uid !== process.getuid?.()) throw new Error('Evidence backup must be a singly linked regular file')
  chmodSync(path, 0o600)
}

function assertBackupDirectory(directory: string): string {
  const path = resolve(directory), database = resolve(path, 'evidence.sqlite')
  privateDirectory(path)
  const file = lstatSync(database)
  if (!file.isFile() || file.isSymbolicLink() || file.nlink !== 1 || (file.mode & 0o077) !== 0 || file.uid !== process.getuid?.()) {
    throw new Error('Evidence backup must contain a private regular database')
  }
  const entries = readdirSync(path)
  if (entries.length !== 1 || entries[0] !== 'evidence.sqlite') throw new Error('Evidence backup directory must contain only evidence.sqlite')
  return database
}

function removeTemporaryDirectory(directory: string): void {
  for (const suffix of sidecars) {
    const path = resolve(directory, 'evidence.sqlite' + suffix)
    try {
      const file = lstatSync(path)
      if (!file.isFile() || file.isSymbolicLink() || file.nlink !== 1 || file.uid !== process.getuid?.()) throw new Error('Temporary evidence file changed before cleanup')
      unlinkSync(path)
    } catch (error) { if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error }
  }
  rmdirSync(directory)
}

function sameReceipt(left: EvidenceReceipt, right: EvidenceReceipt): boolean {
  return left.sequence === right.sequence && left.eventId === right.eventId && left.hash === right.hash
}

/** All event fields except an opaque event UUID are encrypted, including trace/parameter metadata. */
export class EvidenceStore {
  readonly #db: DatabaseSync
  #tail?: StatementSync
  #byId?: StatementSync
  #insert?: StatementSync
  readonly #key: Buffer
  #cryptoKey: KeyObject | undefined
  #closed = false
  #admitting = false
  #head = { sequence: 0, hash: ZERO }
  readonly path: string
  readonly limits: Readonly<Required<EvidenceLimits>>
  #payloadBytes = 0
  readonly #roots = new Map<string, number>()
  readonly #failedRoots = new Set<string>()
  #failed = false

  constructor(directory: string, key: Uint8Array, limits: EvidenceLimits = {}, mode: 'writer' | 'snapshot' = 'writer') {
    this.limits = Object.freeze({ maxEvents: limits.maxEvents ?? 100_000, maxPayloadBytes: limits.maxPayloadBytes ?? 67_108_864,
      maxRootBytes: limits.maxRootBytes ?? 16_777_216, maxRoots: limits.maxRoots ?? 4096, maxDiskBytes: limits.maxDiskBytes ?? 268_435_456 })
    if (Object.values(this.limits).some(value => !Number.isSafeInteger(value) || value < 1) || this.limits.maxDiskBytes < 2_097_152) throw new Error('Invalid evidence limits')
    if (key.byteLength !== 32) throw new Error('Evidence key must contain exactly 32 bytes')
    this.#key = Buffer.from(key)
    this.#cryptoKey = createSecretKey(this.#key)
    const dir = resolve(directory)
    if (mode === 'writer') mkdirSync(dir, { recursive: true, mode: 0o700 })
    privateDirectory(dir)
    this.path = resolve(dir, 'evidence.sqlite')
    if (mode === 'writer') try { closeSync(openSync(this.path, constants.O_CREAT | constants.O_EXCL | constants.O_RDWR | constants.O_NOFOLLOW, 0o600)) }
    catch (error) { if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error }
    const file = lstatSync(this.path)
    if (!file.isFile() || file.isSymbolicLink() || file.nlink !== 1 || (file.mode & 0o077) !== 0 || file.uid !== process.getuid?.()) {
      throw new Error('Evidence database must be a private regular file')
    }
    this.#diskUsage()
    this.#db = new DatabaseSync(this.path, { readOnly: mode === 'snapshot' })
    try {
      if (mode === 'snapshot') {
        // Pin the committed WAL view through verification and projection. Close promptly.
        this.#db.exec('PRAGMA trusted_schema=OFF; PRAGMA query_only=ON; BEGIN')
        this.verify()
        return
      }
      this.#db.exec('PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL; PRAGMA trusted_schema=OFF; PRAGMA busy_timeout=2000;')
      const pageSize = Number((this.#db.prepare('PRAGMA page_size').get() as { page_size: number }).page_size)
      // Reserve space for both the database and its WAL. Disk reservations below additionally
      // account for transaction/page overhead before any new append can grow these files.
      // Keep FULL synchronization and a commit per event. Checkpoint after
      // 32 WAL pages instead of copying pages back on every small append.
      this.#db.exec('PRAGMA max_page_count=' + Math.floor((this.limits.maxDiskBytes - 131_072) / (2 * pageSize)) + '; PRAGMA wal_autocheckpoint=32; PRAGMA journal_size_limit=0;')
      this.#db.exec(`CREATE TABLE IF NOT EXISTS evidence (
        sequence INTEGER PRIMARY KEY, event_id TEXT NOT NULL UNIQUE,
        previous_hash TEXT NOT NULL, content_mac TEXT NOT NULL,
        sealed BLOB NOT NULL, hash TEXT NOT NULL
      ) STRICT`)
      this.verify()
    } catch (error) { this.#db.close(); this.#cryptoKey = undefined; this.#key.fill(0); throw error }
  }

  /** Create a verified, encrypted SQLite snapshot in a new private directory. The key is never copied. */
  async backupTo(destinationDirectory: string): Promise<EvidenceReceipt> {
    this.#assertOpen()
    const sourceDirectory = dirname(this.path), { parent, path: destination } = assertPrivateDestination(destinationDirectory, sourceDirectory)
    const temporary = resolve(parent, '.evidence-backup-' + randomUUID())
    mkdirSync(temporary, { mode: 0o700 })
    let published = false
    try {
      privateDirectory(temporary)
      const databasePath = resolve(temporary, 'evidence.sqlite')
      const pages = await backup(this.#db, databasePath)
      if (pages < 1) throw new Error('Evidence backup transferred no database pages')
      secureBackupDatabase(databasePath)
      const check = new EvidenceStore(temporary, this.#key, this.limits)
      let receipt: EvidenceReceipt
      try { receipt = check.verify() } finally { check.close() }
      assertBackupDirectory(temporary)
      privateDirectory(parent)
      if (pathExists(destination)) throw new Error('Evidence destination appeared during backup')
      publishDirectoryNoReplace(temporary, destination)
      published = true
      return receipt
    } finally { if (!published) removeTemporaryDirectory(temporary) }
  }

  /** Restore a verified encrypted backup to a new private directory and return its open store. */
  static async restoreFrom(backupDirectory: string, destinationDirectory: string, key: Uint8Array,
    limits: EvidenceLimits = {}, options: { readonly keepStagingOwner?: boolean; readonly guardian?: RestoreStagingProcessIdentity } = {}): Promise<EvidenceStore> {
    const source = privateDirectory(backupDirectory), sourceDatabase = assertBackupDirectory(source)
    const { parent, path: destination } = assertPrivateDestination(destinationDirectory, source)
    cleanupOrphanedRestoreStaging(parent)
    const temporary = resolve(parent, '.ncc-restore-' + randomUUID())
    let published = false
    let stagingIdentity: { readonly dev: number; readonly ino: number } | undefined
    try {
      stagingIdentity = createRestoreStaging(temporary, options.guardian)
      privateDirectory(temporary)
      const databasePath = resolve(temporary, 'evidence.sqlite')
      copyFileSync(sourceDatabase, databasePath, constants.COPYFILE_EXCL)
      secureBackupDatabase(databasePath)
      const check = new EvidenceStore(temporary, key, limits)
      let expected: EvidenceReceipt
      try { expected = check.verify() } finally { check.close() }
      assertBackupDirectory(temporary)
      privateDirectory(parent)
      if (pathExists(destination)) throw new Error('Evidence destination appeared during restore')
      publishDirectoryNoReplace(temporary, destination)
      published = true
      const restored = new EvidenceStore(destination, key, limits)
      const restoredReceipt = restored.verify()
      if (!sameReceipt(expected, restoredReceipt)) {
        restored.close()
        throw new Error('Published evidence restore failed verification')
      }
      return restored
    } finally {
      // A failed mkdir or marker reservation has not established directory ownership.
      // Its empty crash-window orphan is handled by the reservation-aware recovery pass.
      if (!published && stagingIdentity && pathExists(temporary)) removeTemporaryDirectory(temporary)
      if (stagingIdentity && (!published || !options.keepStagingOwner)) releaseRestoreStagingOwner(parent, stagingIdentity)
    }
  }

  /** Durable, idempotent append. A reused UUID with changed data is an error. */
  append(input: EvidenceEvent): EvidenceReceipt {
    return this.admitTrace(input.traceId, sink => sink.append(input))
  }

  /** One synchronous, side-effect-free admission computation per trace.
   * Its receipts are provisional until this function returns. Never dispatch,
   * amend shared state, or resolve a permit from inside this transaction.
   * Each event retains its own nonce, MAC, sequence and previous hash. */
  admitTrace<T>(root: string, compute: (sink: Pick<EvidenceStore, 'append'>) => T): T {
    this.#assertOpen()
    const head = this.#head, payload = this.#payloadBytes, rootBytes = this.#roots.get(root)
    this.#db.exec('BEGIN IMMEDIATE')
    this.#admitting = true
    let committed = false, active = true, poisoned = false, count = 0
    try {
      const tail = (this.#tail ??= this.#db.prepare('SELECT sequence, hash FROM evidence ORDER BY sequence DESC LIMIT 1')).get() as { sequence: number; hash: string } | undefined
      if ((tail?.sequence ?? 0) !== head.sequence || (tail?.hash ?? ZERO) !== head.hash) throw new Error('Evidence head changed outside this writer')
      const disk = this.#diskUsage()
      const result = compute({ append: input => {
        if (!active || poisoned) throw new Error('Admission writer unavailable')
        try {
          const event = evidenceEventSchema.parse(input)
          if (event.traceId !== root || ++count > 256) throw new Error('Invalid admission batch')
          return this.#write(event, disk + 3 * (this.#payloadBytes - payload))
        } catch (error) { poisoned = true; throw error }
      } })
      active = false
      if (poisoned || !count || (result && typeof (result as { then?: unknown }).then === 'function'))
        throw new Error('Admission must complete synchronously with evidence')
      this.#db.exec('COMMIT')
      committed = true
      try { this.#diskUsage() } catch (error) { this.#failed = true; throw error }
      return result
    } finally {
      active = false
      this.#admitting = false
      if (!committed) {
        this.#head = head
        this.#payloadBytes = payload
        if (rootBytes === undefined) this.#roots.delete(root)
        else this.#roots.set(root, rootBytes)
        try { this.#db.exec('ROLLBACK') } catch (error) { this.#failed = true; throw error }
      }
    }
  }

  #write(event: EvidenceEvent, disk: number): EvidenceReceipt {
    const plaintext = canonicalJson(event)
    const contentMac = createHmac('sha256', this.#cryptoKey!).update(plaintext).digest('hex')
    const existing = (this.#byId ??= this.#db.prepare('SELECT * FROM evidence WHERE event_id = ?')).get(event.eventId) as unknown as Row | undefined
    if (existing) {
      this.#read(existing)
      if (existing.content_mac !== contentMac) throw new Error('Evidence UUID collision with changed payload')
      return { sequence: existing.sequence, eventId: existing.event_id, hash: existing.hash }
    }
    if (this.#failed || this.#failedRoots.has(event.traceId)) throw new Error('Evidence budget failure requires recovery')
    const bytes = Buffer.byteLength(plaintext), rootBytes = this.#roots.get(event.traceId) ?? 0
    if (rootBytes + bytes > this.limits.maxRootBytes) { this.#failedRoots.add(event.traceId); throw new Error('Evidence root byte budget exceeded') }
    if (this.#head.sequence >= this.limits.maxEvents || this.#payloadBytes + bytes > this.limits.maxPayloadBytes
      || (!this.#roots.has(event.traceId) && this.#roots.size >= this.limits.maxRoots)) { this.#failed = true; throw new Error('Evidence cumulative event/root/byte budget exceeded') }
    if (disk + bytes * 3 + 131_072 > this.limits.maxDiskBytes) { this.#failed = true; throw new Error('Evidence disk reserve budget exceeded') }
    const sequence = this.#head.sequence + 1
    const previous = this.#head.hash
    const aad = this.#aad(sequence, event.eventId, previous, contentMac)
    const nonce = randomBytes(12)
    const cipher = createCipheriv('aes-256-gcm', this.#cryptoKey!, nonce)
    cipher.setAAD(aad)
    const encrypted = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()])
    const sealed = Buffer.concat([nonce, cipher.getAuthTag(), encrypted])
    const hash = createHash('sha256').update(aad).update(sealed).digest('hex')
    const insert = this.#insert ??= this.#db.prepare('INSERT INTO evidence VALUES (?, ?, ?, ?, ?, ?)')
    insert.run(sequence, event.eventId, previous, contentMac, sealed, hash)
    this.#head = { sequence, hash }
    this.#payloadBytes += bytes; this.#roots.set(event.traceId, rootBytes + bytes)
    return { sequence, eventId: event.eventId, hash }
  }

  /** Host-authorized raw access; callers must record authorization and use redacted report projections. */
  readAll(): readonly EvidenceEvent[] {
    this.#assertOpen()
    this.verify()
    return (this.#db.prepare('SELECT * FROM evidence ORDER BY sequence').all() as unknown as Row[]).map(row => this.#read(row))
  }

  /** Complete bounded selection with original store coordinates. Callers audit before releasing data.
   * Trace metadata stays encrypted, so trace selection scans a verified store rather than a clear index.
   */
  readEntries(input: { readonly traceId?: string; readonly eventId?: string; readonly maxEvents?: number } = {}): readonly EvidenceEntry[] {
    this.#assertOpen()
    const query = z.strictObject({ traceId: z.string().min(1).max(256).optional(), eventId: z.uuid().optional(), maxEvents: z.number().int().min(1).max(10_000).default(10_000) }).parse(input)
    this.verify()
    const statement = query.eventId ? this.#db.prepare('SELECT * FROM evidence WHERE event_id = ? ORDER BY sequence') : this.#db.prepare('SELECT * FROM evidence ORDER BY sequence')
    const rows = (query.eventId ? statement.iterate(query.eventId) : statement.iterate()) as unknown as Iterable<Row>
    const result: EvidenceEntry[] = []
    for (const row of rows) {
      const event = this.#read(row)
      if (query.traceId !== undefined && event.traceId !== query.traceId) continue
      if (result.length >= query.maxEvents) throw new Error('Evidence selection exceeds its event budget; select a bounded trace')
      result.push({ sequence: row.sequence, hash: row.hash, event })
    }
    return result
  }

  verify(): EvidenceReceipt {
    this.#assertOpen()
    let previous = ZERO, sequence = 0, lastId = ''
    this.#diskUsage()
    const aggregate = this.#db.prepare('SELECT COUNT(*) AS count, COALESCE(SUM(length(sealed)), 0) AS bytes FROM evidence').get() as { count: number; bytes: number }
    if (aggregate.count > this.limits.maxEvents || aggregate.bytes > this.limits.maxPayloadBytes + aggregate.count * 28) throw new Error('Restored evidence cumulative budget exceeded')
    const roots = new Map<string, number>()
    let payloadBytes = 0
    const rows = this.#db.prepare('SELECT * FROM evidence ORDER BY sequence').iterate() as unknown as Iterable<Row>
    for (const row of rows) {
      if (row.sequence !== sequence + 1 || row.previous_hash !== previous) throw new Error('Evidence chain discontinuity')
      const event = this.#read(row), bytes = Buffer.byteLength(canonicalJson(event)), rootBytes = (roots.get(event.traceId) ?? 0) + bytes
      if (rootBytes > this.limits.maxRootBytes || (!roots.has(event.traceId) && roots.size >= this.limits.maxRoots) || (payloadBytes += bytes) > this.limits.maxPayloadBytes) throw new Error('Restored evidence root/byte budget exceeded')
      roots.set(event.traceId, rootBytes)
      previous = row.hash; sequence = row.sequence; lastId = row.event_id
    }
    if (sequence < this.#head.sequence) throw new Error('Evidence tail removed during writer lifetime')
    this.#head = { sequence, hash: previous }
    this.#payloadBytes = payloadBytes; this.#roots.clear(); for (const [root, bytes] of roots) this.#roots.set(root, bytes)
    return { sequence, eventId: lastId, hash: previous }
  }

  close(): void {
    if (this.#closed) return
    this.#assertOpen()
    try { this.#db.close() } finally { this.#closed = true; this.#cryptoKey = undefined; this.#key.fill(0) }
  }

  #assertOpen(): void {
    if (this.#closed) throw new Error('Evidence store is closed')
    if (this.#admitting) throw new Error('Reentrant evidence access during admission')
  }
  #diskUsage(): number {
    let total = 0
    for (const suffix of ['', '-wal', '-shm', '-journal']) {
      try {
        const file = lstatSync(this.path + suffix, { throwIfNoEntry: false })
        if (!file) continue
        if (!file.isFile() || file.isSymbolicLink() || file.nlink !== 1 || (file.mode & 0o077) !== 0 || file.uid !== process.getuid?.()) throw new Error('Evidence sidecar is not private and regular')
        total += file.size
      } catch (error) { if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error }
    }
    if (total > this.limits.maxDiskBytes) throw new Error('Evidence physical disk budget exceeded')
    return total
  }
  #aad(sequence: number, id: string, previous: string, mac: string): Buffer {
    return Buffer.from(canonicalJson({ format: 1, sequence, eventId: id, previous, contentMac: mac }))
  }
  #read(row: Row): EvidenceEvent {
    const aad = this.#aad(row.sequence, row.event_id, row.previous_hash, row.content_mac)
    const sealed = Buffer.from(row.sealed)
    if (sealed.length < 28 || createHash('sha256').update(aad).update(sealed).digest('hex') !== row.hash) throw new Error('Evidence envelope integrity failed')
    const decipher = createDecipheriv('aes-256-gcm', this.#cryptoKey!, sealed.subarray(0, 12))
    decipher.setAAD(aad); decipher.setAuthTag(sealed.subarray(12, 28))
    const plaintext = Buffer.concat([decipher.update(sealed.subarray(28)), decipher.final()]).toString('utf8')
    if (createHmac('sha256', this.#cryptoKey!).update(plaintext).digest('hex') !== row.content_mac) throw new Error('Evidence payload integrity failed')
    const event = evidenceEventSchema.parse(JSON.parse(plaintext))
    if (event.eventId !== row.event_id || canonicalJson(event) !== plaintext) throw new Error('Evidence identity mismatch')
    return event
  }
}

export function evidenceEvent(kind: string, traceId: string, spanId: string, data: unknown, parentSpanId?: string): EvidenceEvent {
  return { schemaVersion: 1, eventId: randomUUID(), kind, traceId, spanId, time: new Date().toISOString(), data, ...(parentSpanId === undefined ? {} : { parentSpanId }) }
}
