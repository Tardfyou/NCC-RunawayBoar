import {
  createCipheriv,
  createDecipheriv,
  createHash,
  randomBytes,
  randomUUID,
  scrypt
} from 'node:crypto'
import {
  constants,
  createReadStream,
  createWriteStream,
  fchmodSync,
  fstatSync,
  fsyncSync,
  lstatSync,
  statfsSync,
  mkdirSync,
  mkdtempSync,
  openSync,
  closeSync,
  readFileSync,
  readdirSync,
  realpathSync,
  rmdirSync,
  unlinkSync,
  writeFileSync
} from 'node:fs'
import type { BigIntStats } from 'node:fs'
import { basename, dirname, join, resolve } from 'node:path'
import { Transform, Writable } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import { createGunzip, createGzip } from 'node:zlib'
import { z } from 'zod'

const format = 'tianpeng-local-backup-v1'
const ownerName = '.tianpeng-backup-owner.json'
const headerName = 'backup.json'
const manifestName = 'manifest.enc'
const noFollow = constants.O_NOFOLLOW ?? 0
const maxManifestBytes = 1024 * 1024
const digest = z.string().regex(/^[a-f0-9]{64}$/)
const safeName = z
  .string()
  .min(1)
  .max(512)
  .refine((name) =>
    name
      .split('/')
      .every(
        (part) =>
          part.length <= 255 &&
          /^[A-Za-z0-9_][A-Za-z0-9._-]*$/.test(part) &&
          !/[. ]$/.test(part) &&
          !/^(con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(part)
      )
  )

export const localBackupBinding = z
  .object({
    installationId: z.string().uuid(),
    buildId: z.string().uuid(),
    architecture: z.enum(['x64', 'arm64']),
    platform: z.enum(['win32', 'darwin']),
    instanceId: z.string().uuid(),
    version: z.string().min(1).max(128)
  })
  .strict()

export type LocalBackupBinding = z.infer<typeof localBackupBinding>
export interface LocalBackupFile {
  name: string
  path: string
  mode?: number
}
const fileRecord = z
  .object({
    name: safeName,
    payload: z.string().regex(/^file-[0-9]{4}\.enc$/),
    mode: z.number().int().min(0).max(0o777),
    size: z
      .number()
      .int()
      .nonnegative()
      .max(2 ** 40),
    sha256: digest,
    encryptedSize: z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER),
    encryptedSha256: digest,
    iv: z.string().regex(/^[a-f0-9]{24}$/),
    tag: z.string().regex(/^[a-f0-9]{32}$/)
  })
  .strict()
const manifestSchema = z
  .object({
    format: z.literal(format),
    backupId: z.string().uuid(),
    binding: localBackupBinding,
    files: z.array(fileRecord).min(1).max(256)
  })
  .strict()
const headerSchema = z
  .object({
    format: z.literal(format),
    backupId: z.string().uuid(),
    kdf: z.literal('scrypt-32768-8-1'),
    salt: z.string().regex(/^[a-f0-9]{64}$/),
    iv: z.string().regex(/^[a-f0-9]{24}$/),
    manifestSha256: digest
  })
  .strict()
type Manifest = z.infer<typeof manifestSchema>
export interface LocalBackupReceipt {
  directory: string
  manifestSha256: string
  binding: LocalBackupBinding
  files: Array<{ name: string; size: number; sha256: string; mode: number }>
}

function canonical(path: string): string {
  const absolute = resolve(path)
  if (realpathSync.native(absolute) !== absolute)
    throw new Error('Backup paths must not contain links or aliases')
  return absolute
}
function identity(a: BigIntStats, b: BigIntStats): boolean {
  return a.dev === b.dev && a.ino === b.ino
}
function unchanged(a: BigIntStats, b: BigIntStats): boolean {
  return (
    identity(a, b) &&
    a.size === b.size &&
    a.mtimeNs === b.mtimeNs &&
    a.ctimeNs === b.ctimeNs &&
    a.mode === b.mode &&
    b.nlink === 1n
  )
}
function privateDirectory(path: string): BigIntStats {
  canonical(path)
  const stat = lstatSync(path, { bigint: true })
  if (
    !stat.isDirectory() ||
    (process.getuid && stat.uid !== BigInt(process.getuid())) ||
    (process.platform !== 'win32' && (stat.mode & 0o077n) !== 0n)
  )
    throw new Error(
      'Backup directory must be private and owned by the current user'
    )
  return stat
}
interface FileSnapshot {
  path: string
  stat: BigIntStats
}
interface OpenedFile extends FileSnapshot {
  fd: number
}
function snapshotFile(path: string): FileSnapshot {
  const absolute = canonical(path)
  const stat = lstatSync(absolute, { bigint: true })
  if (
    !stat.isFile() ||
    stat.nlink !== 1n ||
    stat.size > BigInt(Number.MAX_SAFE_INTEGER)
  )
    throw new Error('Backup accepts only regular files with one link')
  return { path: absolute, stat }
}
function checkPath(file: FileSnapshot): void {
  const current = snapshotFile(file.path)
  if (!unchanged(file.stat, current.stat))
    throw new Error('Backup source identity or contents changed')
}
function openFile(path: string): OpenedFile {
  const before = snapshotFile(path)
  const absolute = before.path
  const fd = openSync(absolute, constants.O_RDONLY | noFollow)
  try {
    const stat = fstatSync(fd, { bigint: true })
    if (!unchanged(before.stat, stat))
      throw new Error('Backup source identity changed')
    return { path: absolute, fd, stat }
  } catch (error) {
    closeSync(fd)
    throw error
  }
}
function checkFile(file: OpenedFile): void {
  checkPath(file)
  if (!unchanged(file.stat, fstatSync(file.fd, { bigint: true })))
    throw new Error('Backup source identity or contents changed')
}
function readBounded(file: OpenedFile, max: number): Buffer {
  if (file.stat.size > BigInt(max))
    throw new Error('Backup metadata is too large')
  const bytes = readFileSync(file.fd)
  checkFile(file)
  return bytes
}
async function deriveKey(passphrase: string, salt: Buffer): Promise<Buffer> {
  if (
    typeof passphrase !== 'string' ||
    passphrase.length < 12 ||
    Buffer.byteLength(passphrase, 'utf8') > 1024
  )
    throw new Error(
      'Backup password must contain at least 12 characters and at most 1024 bytes'
    )
  const password = Buffer.from(passphrase, 'utf8')
  try {
    return await new Promise((accept, reject) =>
      scrypt(
        password,
        salt,
        32,
        { N: 32768, r: 8, p: 1, maxmem: 64 * 1024 * 1024 },
        (error, key) => (error ? reject(error) : accept(key))
      )
    )
  } finally {
    password.fill(0)
  }
}
function meter(limit = Number.MAX_SAFE_INTEGER) {
  const hash = createHash('sha256')
  let size = 0
  const stream = new Transform({
    transform(chunk: Buffer, _encoding, done) {
      size += chunk.length
      if (!Number.isSafeInteger(size) || size > limit)
        return done(new Error('Backup payload exceeds its authenticated size'))
      hash.update(chunk)
      done(null, chunk)
    }
  })
  return { stream, result: () => ({ size, sha256: hash.digest('hex') }) }
}
function uniqueNames(names: string[]): void {
  const seen = new Set<string>()
  const parents = new Map<string, string>()
  for (const name of names) {
    safeName.parse(name)
    const parts = name.split('/')
    for (let depth = 1; depth <= parts.length; depth++) {
      const path = parts.slice(0, depth).join('/')
      const prior = parents.get(path.toLowerCase())
      if (prior !== undefined && prior !== path)
        throw new Error('Backup file names conflict')
      parents.set(path.toLowerCase(), path)
    }
    const lower = name.toLowerCase()
    if (
      seen.has(lower) ||
      [...seen].some(
        (prior) =>
          prior.startsWith(lower + '/') || lower.startsWith(prior + '/')
      )
    )
      throw new Error('Backup file names conflict')
    seen.add(lower)
  }
}
function receipt(
  directory: string,
  sha256: string,
  manifest: Manifest
): LocalBackupReceipt {
  return {
    directory,
    manifestSha256: sha256,
    binding: manifest.binding,
    files: manifest.files.map(({ name, size, sha256, mode }) => ({
      name,
      size,
      sha256,
      mode
    }))
  }
}
function syncDirectory(path: string): void {
  // Windows does not expose directory handles through fs.open; each file is
  // still flushed before success, and the encrypted readback is mandatory.
  if (process.platform === 'win32') return
  const fd = openSync(
    path,
    constants.O_RDONLY | constants.O_DIRECTORY | noFollow
  )
  try {
    fsyncSync(fd)
  } finally {
    closeSync(fd)
  }
}

// Cleanup is deliberately inode-bound: an unexpected replacement is retained,
// never traversed or recursively removed. No caller-owned directory is deleted.
class OwnedDirectory {
  readonly directory: string
  readonly stat: BigIntStats
  readonly backupId = randomUUID()
  readonly entries = new Map<string, BigIntStats>()
  constructor(parent: string, destination?: string) {
    const base = canonical(parent)
    const parentStat = lstatSync(base, { bigint: true })
    if (!parentStat.isDirectory())
      throw new Error('Backup parent must be a directory')
    if (destination) {
      this.directory = join(base, destination)
      mkdirSync(this.directory, { mode: 0o700 })
    } else this.directory = mkdtempSync(join(base, 'Tianpeng-backup-'))
    this.stat = privateDirectory(this.directory)
    if (!identity(parentStat, lstatSync(base, { bigint: true })))
      throw new Error('Backup parent changed')
    this.write(
      ownerName,
      Buffer.from(JSON.stringify({ format, backupId: this.backupId }))
    )
  }
  check(): void {
    if (!identity(this.stat, privateDirectory(this.directory)))
      throw new Error('Backup output directory changed')
  }
  create(name: string): { fd: number; path: string } {
    this.check()
    const path = join(this.directory, name)
    canonical(dirname(path))
    const parts = name.split('/')
    for (let depth = 1; depth < parts.length; depth++) {
      const relative = parts.slice(0, depth).join('/')
      const expected = this.entries.get(relative)
      if (
        !expected?.isDirectory() ||
        !identity(expected, privateDirectory(join(this.directory, relative)))
      )
        throw new Error('Restore output parent changed')
    }
    const fd = openSync(
      path,
      constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL | noFollow,
      0o600
    )
    try {
      canonical(path)
      const stat = fstatSync(fd, { bigint: true })
      if (
        !stat.isFile() ||
        stat.nlink !== 1n ||
        !identity(stat, lstatSync(path, { bigint: true }))
      )
        throw new Error('Backup output identity changed')
      this.entries.set(name, stat)
    } catch (error) {
      closeSync(fd)
      throw error
    }
    return { fd, path }
  }
  write(name: string, bytes: Buffer): void {
    const { fd } = this.create(name)
    try {
      writeFileSync(fd, bytes)
      fsyncSync(fd)
    } finally {
      closeSync(fd)
    }
  }
  mkdir(name: string): void {
    this.check()
    const path = join(this.directory, name)
    mkdirSync(path, { mode: 0o700 })
    this.entries.set(name, lstatSync(path, { bigint: true }))
  }
  sync(): void {
    this.check()
    for (const [name, stat] of [...this.entries].reverse()) {
      const path = join(this.directory, name)
      canonical(path)
      const current = lstatSync(path, { bigint: true })
      if (
        !identity(stat, current) ||
        (stat.isFile() && (!current.isFile() || current.nlink !== 1n))
      )
        throw new Error('Backup output identity changed')
      if (stat.isDirectory()) {
        privateDirectory(path)
        syncDirectory(path)
      }
    }
    syncDirectory(this.directory)
    syncDirectory(dirname(this.directory))
  }
  cleanup(): void {
    try {
      this.check()
      const owner = this.entries.get(ownerName)
      const marker = join(this.directory, ownerName)
      if (
        !owner ||
        !identity(owner, lstatSync(marker, { bigint: true })) ||
        readFileSync(marker, 'utf8') !==
          JSON.stringify({ format, backupId: this.backupId })
      )
        return
      for (const [name, stat] of [...this.entries].reverse()) {
        this.check()
        const path = join(this.directory, name)
        if (!identity(stat, lstatSync(path, { bigint: true }))) return
        if (stat.isDirectory()) rmdirSync(path)
        else unlinkSync(path)
      }
      rmdirSync(this.directory)
    } catch {
      /* Preserve uncertain remnants instead of deleting another identity. */
    }
  }
}

/** Writes a new private directory; no plaintext disk, passphrase, or derived key is persisted. */
export async function writeLocalBackup(
  parent: string,
  passphrase: string,
  binding: LocalBackupBinding,
  files: LocalBackupFile[]
): Promise<LocalBackupReceipt> {
  const parsedBinding = localBackupBinding.parse(binding)
  if (!Array.isArray(files) || files.length < 1 || files.length > 256)
    throw new Error('Backup requires between one and 256 files')
  uniqueNames(files.map((file) => file.name))
  const sources: FileSnapshot[] = []
  let owned: OwnedDirectory | undefined
  let key: Buffer | undefined
  try {
    for (const file of files) {
      if (
        file.mode !== undefined &&
        (!Number.isInteger(file.mode) || file.mode < 0 || file.mode > 0o777)
      )
        throw new Error('Backup file mode is invalid')
      const source = snapshotFile(file.path)
      sources.push(source)
      if (source.stat.size > BigInt(2 ** 40))
        throw new Error('单个备份磁盘超过 1 TiB 上限。')
    }
    const salt = randomBytes(32)
    key = await deriveKey(passphrase, salt)
    owned = new OwnedDirectory(parent)
    const manifest: Manifest = {
      format,
      backupId: owned.backupId,
      binding: parsedBinding,
      files: []
    }
    for (const [index, snapshot] of sources.entries()) {
      const source = openFile(snapshot.path)
      try {
        if (!unchanged(snapshot.stat, source.stat))
          throw new Error('Backup source identity or contents changed')
        checkFile(source)
        const file = files[index]!
        const iv = randomBytes(12)
        const payload = `file-${String(index).padStart(4, '0')}.enc`
        const cipher = createCipheriv('aes-256-gcm', key, iv)
        cipher.setAAD(
          Buffer.from(`${format}:file:${owned.backupId}:${index}:${file.name}`)
        )
        const plain = meter(Number(source.stat.size))
        const encrypted = meter()
        const output = owned.create(payload)
        try {
          await pipeline(
            createReadStream(source.path, {
              fd: source.fd,
              autoClose: false,
              start: 0
            }),
            plain.stream,
            createGzip(),
            cipher,
            encrypted.stream,
            createWriteStream(output.path, { fd: output.fd, autoClose: false })
          )
          fsyncSync(output.fd)
        } finally {
          closeSync(output.fd)
        }
        checkFile(source)
        const plainResult = plain.result(),
          encryptedResult = encrypted.result()
        if (plainResult.size !== Number(source.stat.size))
          throw new Error('Backup source size changed')
        manifest.files.push({
          name: file.name,
          payload,
          mode: file.mode ?? Number(source.stat.mode & 0o777n),
          ...plainResult,
          encryptedSize: encryptedResult.size,
          encryptedSha256: encryptedResult.sha256,
          iv: iv.toString('hex'),
          tag: cipher.getAuthTag().toString('hex')
        })
      } finally {
        closeSync(source.fd)
      }
    }
    const iv = randomBytes(12)
    const cipher = createCipheriv('aes-256-gcm', key, iv)
    cipher.setAAD(Buffer.from(`${format}:manifest:${owned.backupId}`))
    const plaintext = Buffer.from(JSON.stringify(manifest))
    const encryptedManifest = Buffer.concat([
      cipher.update(plaintext),
      cipher.final(),
      cipher.getAuthTag()
    ])
    plaintext.fill(0)
    owned.write(manifestName, encryptedManifest)
    owned.write(
      headerName,
      Buffer.from(
        JSON.stringify({
          format,
          backupId: owned.backupId,
          kdf: 'scrypt-32768-8-1',
          salt: salt.toString('hex'),
          iv: iv.toString('hex'),
          manifestSha256: createHash('sha256')
            .update(encryptedManifest)
            .digest('hex')
        })
      )
    )
    owned.sync()
    key.fill(0)
    key = undefined
    const result = await verifyLocalBackup(owned.directory, passphrase)
    for (const source of sources) checkPath(source)
    return result
  } catch (error) {
    owned?.cleanup()
    throw error
  } finally {
    key?.fill(0)
  }
}

async function readBackup(directory: string, passphrase: string) {
  const root = canonical(directory)
  const rootStat = privateDirectory(root)
  const inputs = new Map<string, OpenedFile>()
  const payloads = new Map<string, FileSnapshot>()
  let key: Buffer | undefined
  const close = () => {
    key?.fill(0)
    for (const file of inputs.values()) closeSync(file.fd)
  }
  const open = (name: string) => {
    const file = openFile(join(root, name))
    inputs.set(name, file)
    return file
  }
  try {
    const owner = z
      .object({ format: z.literal(format), backupId: z.string().uuid() })
      .strict()
      .parse(JSON.parse(readBounded(open(ownerName), 1024).toString('utf8')))
    const header = headerSchema.parse(
      JSON.parse(readBounded(open(headerName), 2048).toString('utf8'))
    )
    if (owner.backupId !== header.backupId)
      throw new Error('Backup ownership marker does not match')
    const encrypted = readBounded(open(manifestName), maxManifestBytes)
    if (
      encrypted.length < 16 ||
      createHash('sha256').update(encrypted).digest('hex') !==
        header.manifestSha256
    )
      throw new Error('Backup encrypted manifest digest does not match')
    key = await deriveKey(passphrase, Buffer.from(header.salt, 'hex'))
    const decipher = createDecipheriv(
      'aes-256-gcm',
      key,
      Buffer.from(header.iv, 'hex')
    )
    decipher.setAAD(Buffer.from(`${format}:manifest:${header.backupId}`))
    decipher.setAuthTag(encrypted.subarray(-16))
    const plaintext = Buffer.concat([
      decipher.update(encrypted.subarray(0, -16)),
      decipher.final()
    ])
    let manifest: Manifest
    try {
      manifest = manifestSchema.parse(JSON.parse(plaintext.toString('utf8')))
    } finally {
      plaintext.fill(0)
    }
    if (manifest.backupId !== header.backupId)
      throw new Error('Backup manifest identity does not match')
    uniqueNames(manifest.files.map((file) => file.name))
    const expected = [ownerName, headerName, manifestName]
    for (const [index, file] of manifest.files.entries()) {
      if (file.payload !== `file-${String(index).padStart(4, '0')}.enc`)
        throw new Error('Backup payload identity does not match')
      const input = snapshotFile(join(root, file.payload))
      payloads.set(file.payload, input)
      if (input.stat.size !== BigInt(file.encryptedSize))
        throw new Error('Backup payload size does not match')
      expected.push(file.payload)
    }
    const check = () => {
      if (
        !identity(rootStat, privateDirectory(root)) ||
        readdirSync(root).sort().join('\0') !== [...expected].sort().join('\0')
      )
        throw new Error('Backup directory contents or identity changed')
      for (const input of inputs.values()) checkFile(input)
      for (const input of payloads.values()) checkPath(input)
    }
    check()
    return { root, header, manifest, payloads, key, close, check }
  } catch (error) {
    close()
    throw error
  }
}

async function consumeFile(
  backup: Awaited<ReturnType<typeof readBackup>>,
  index: number,
  output?: { path: string; fd: number }
): Promise<void> {
  const file = backup.manifest.files[index]!
  const snapshot = backup.payloads.get(file.payload)!
  const input = openFile(snapshot.path)
  try {
    if (!unchanged(snapshot.stat, input.stat))
      throw new Error('Backup payload identity or contents changed')
    checkFile(input)
    const decipher = createDecipheriv(
      'aes-256-gcm',
      backup.key,
      Buffer.from(file.iv, 'hex')
    )
    decipher.setAAD(
      Buffer.from(
        `${format}:file:${backup.header.backupId}:${index}:${file.name}`
      )
    )
    decipher.setAuthTag(Buffer.from(file.tag, 'hex'))
    const encrypted = meter(file.encryptedSize),
      plain = meter(file.size)
    await pipeline(
      createReadStream(input.path, {
        fd: input.fd,
        autoClose: false,
        start: 0
      }),
      encrypted.stream,
      decipher,
      createGunzip(),
      plain.stream,
      output
        ? createWriteStream(output.path, { fd: output.fd, autoClose: false })
        : new Writable({
            write(_chunk, _encoding, done) {
              done()
            }
          })
    )
    const ciphertext = encrypted.result(),
      plaintext = plain.result()
    if (
      ciphertext.size !== file.encryptedSize ||
      ciphertext.sha256 !== file.encryptedSha256 ||
      plaintext.size !== file.size ||
      plaintext.sha256 !== file.sha256
    )
      throw new Error('Backup payload checksum does not match')
    checkFile(input)
  } finally {
    closeSync(input.fd)
  }
}

/** Authenticates the complete manifest and streams every payload without writing plaintext. */
export async function verifyLocalBackup(
  directory: string,
  passphrase: string
): Promise<LocalBackupReceipt> {
  const backup = await readBackup(directory, passphrase)
  try {
    for (const index of backup.manifest.files.keys())
      await consumeFile(backup, index)
    backup.check()
    return receipt(backup.root, backup.header.manifestSha256, backup.manifest)
  } finally {
    backup.close()
  }
}

/** The destination must not exist. Verification finishes before any destination is created. */
export async function restoreLocalBackup(
  directory: string,
  passphrase: string,
  newEmptyDestination: string
): Promise<LocalBackupReceipt> {
  const backup = await readBackup(directory, passphrase)
  let owned: OwnedDirectory | undefined
  try {
    const needed = backup.manifest.files.reduce(
      (total, file) => total + file.size,
      0
    )
    const space = statfsSync(dirname(resolve(newEmptyDestination)))
    if (space.bavail * space.bsize < needed + 268_435_456)
      throw new Error(
        '恢复磁盘空间不足，请保留至少完整磁盘大小及 256 MiB 余量。'
      )
    for (const index of backup.manifest.files.keys())
      await consumeFile(backup, index)
    backup.check()
    const destination = resolve(newEmptyDestination)
    if (destination === dirname(destination))
      throw new Error('Invalid restore destination')
    owned = new OwnedDirectory(dirname(destination), basename(destination))
    for (const [index, file] of backup.manifest.files.entries()) {
      const parts = file.name.split('/')
      for (let depth = 1; depth < parts.length; depth++) {
        const relative = parts.slice(0, depth).join('/')
        if (!owned.entries.has(relative)) owned.mkdir(relative)
      }
      const output = owned.create(file.name)
      try {
        await consumeFile(backup, index, output)
        fchmodSync(output.fd, file.mode)
        fsyncSync(output.fd)
      } finally {
        closeSync(output.fd)
      }
    }
    backup.check()
    owned.check()
    owned.sync()
    return receipt(
      owned.directory,
      backup.header.manifestSha256,
      backup.manifest
    )
  } catch (error) {
    owned?.cleanup()
    throw error
  } finally {
    backup.close()
  }
}
