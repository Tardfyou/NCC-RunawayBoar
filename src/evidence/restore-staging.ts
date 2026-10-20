import { lstatSync, mkdirSync, readFileSync, readdirSync, realpathSync, rmdirSync, statSync, unlinkSync, writeFileSync } from 'node:fs'
import { basename, dirname, join, resolve } from 'node:path'

const stagingPrefix = '.ncc-restore-'
const ownerPrefix = '.ncc-restore-owner-'
const reservationPrefix = '.ncc-restore-reservation-'
const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/u
const ownerPattern = /^\.ncc-restore-owner-([0-9a-f-]{36})$/u
const stagingFiles = new Set(['evidence.sqlite', 'evidence.sqlite-wal', 'evidence.sqlite-shm', 'evidence.sqlite-journal', 'evidence.key'])

export interface RestoreStagingIdentity {
  readonly dev: number
  readonly ino: number
}

export interface RestoreStagingProcessIdentity {
  readonly pid: number
  readonly startTime: string
  readonly pidNamespaceDev: number
  readonly pidNamespaceIno: number
}

interface LegacyOwnerRecord extends RestoreStagingIdentity {
  readonly version: 1
  readonly id: string
  readonly pid: number
  readonly startTime: string
}

interface OwnerRecord extends RestoreStagingIdentity, RestoreStagingProcessIdentity {
  readonly version: 2
  readonly id: string
  readonly guardian?: RestoreStagingProcessIdentity
}

type ParsedOwnerRecord = LegacyOwnerRecord | OwnerRecord

function processStartTime(pid: number): { readonly status: 'alive'; readonly startTime: string } | { readonly status: 'dead' | 'unknown' } {
  let contents: string
  try { contents = readFileSync(`/proc/${pid}/stat`, 'utf8') }
  catch (error) {
    const code = (error as NodeJS.ErrnoException).code
    return code === 'ENOENT' || code === 'ESRCH' ? { status: 'dead' } : { status: 'unknown' }
  }
  const close = contents.lastIndexOf(')')
  if (close < 0) return { status: 'unknown' }
  const fields = contents.slice(close + 1).trim().split(/\s+/u)
  const startTime = fields[19]
  return startTime && /^\d+$/u.test(startTime) ? { status: 'alive', startTime } : { status: 'unknown' }
}

function pidNamespaceIdentity(): { readonly pidNamespaceDev: number; readonly pidNamespaceIno: number } | undefined {
  try {
    const stat = statSync('/proc/self/ns/pid')
    return { pidNamespaceDev: stat.dev, pidNamespaceIno: stat.ino }
  } catch { return undefined }
}

function isProcessIdentity(value: unknown): value is RestoreStagingProcessIdentity {
  if (!value || typeof value !== 'object') return false
  const identity = value as Partial<RestoreStagingProcessIdentity>
  return Number.isSafeInteger(identity.pid) && (identity.pid ?? 0) > 0
    && typeof identity.startTime === 'string' && /^\d+$/u.test(identity.startTime)
    && Number.isSafeInteger(identity.pidNamespaceDev) && Number.isSafeInteger(identity.pidNamespaceIno)
}

export function currentRestoreStagingProcessIdentity(): RestoreStagingProcessIdentity | undefined {
  const owner = processStartTime(process.pid), namespace = pidNamespaceIdentity()
  return owner.status === 'alive' && namespace ? { pid: process.pid, startTime: owner.startTime, ...namespace } : undefined
}

export function restoreStagingGuardianFromEnvironment(value: string | undefined): RestoreStagingProcessIdentity | undefined {
  if (!value) return undefined
  try {
    const identity: unknown = JSON.parse(value)
    return isProcessIdentity(identity) ? identity : undefined
  } catch { return undefined }
}

function processInPidNamespace(pid: number, startTime: string, namespace: { readonly pidNamespaceDev: number; readonly pidNamespaceIno: number }): ReturnType<typeof processStartTime> {
  let names: string[]
  try { names = readdirSync('/proc') }
  catch { return { status: 'unknown' } }
  let uncertain = false
  const canBeOwner = (name: string): boolean => {
    const uid = process.getuid?.()
    if (uid === undefined) return true
    try { return statSync(`/proc/${name}`).uid === uid }
    catch { return false }
  }
  for (const name of names) {
    if (!/^\d+$/u.test(name)) continue
    const hostPid = Number(name)
    let contents: string
    try { contents = readFileSync(`/proc/${name}/status`, 'utf8') }
    catch (error) {
      const code = (error as NodeJS.ErrnoException).code
      if (code !== 'ENOENT' && code !== 'ESRCH' && canBeOwner(name)) uncertain = true
      continue
    }
    const nspid = contents.split('\n').find(line => line.startsWith('NSpid:'))
    if (!nspid) { if (canBeOwner(name)) uncertain = true; continue }
    const localPid = nspid.slice('NSpid:'.length).trim().split(/\s+/u).at(-1)
    if (localPid !== String(pid)) continue
    let processNamespace
    try { processNamespace = statSync(`/proc/${name}/ns/pid`) }
    catch (error) {
      const code = (error as NodeJS.ErrnoException).code
      if (code !== 'ENOENT' && code !== 'ESRCH' && canBeOwner(name)) uncertain = true
      continue
    }
    if (processNamespace.dev !== namespace.pidNamespaceDev || processNamespace.ino !== namespace.pidNamespaceIno) continue
    const process = processStartTime(hostPid)
    if (process.status === 'unknown') return process
    if (process.status === 'alive' && process.startTime === startTime) return process
    return { status: 'dead' }
  }
  return uncertain ? { status: 'unknown' } : { status: 'dead' }
}

function assertPrivateParent(parent: string): string {
  const path = resolve(parent), stat = lstatSync(path)
  if (!stat.isDirectory() || stat.isSymbolicLink() || (stat.mode & 0o077) !== 0
    || stat.uid !== process.getuid?.() || realpathSync.native(path) !== path) {
    throw new Error('Restore staging parent must be private, owned, and canonical')
  }
  return path
}

function parseOwner(path: string, id: string): { readonly record: ParsedOwnerRecord; readonly stat: { readonly dev: number; readonly ino: number } } | undefined {
  try {
    const stat = lstatSync(path)
    if (!stat.isFile() || stat.isSymbolicLink() || stat.nlink !== 1 || stat.uid !== process.getuid?.() || (stat.mode & 0o077) !== 0) return undefined
    const value: unknown = JSON.parse(readFileSync(path, 'utf8'))
    if (!value || typeof value !== 'object') return undefined
    const record = value as Record<string, unknown>
    if ((record.version !== 1 && record.version !== 2) || record.id !== id || typeof record.pid !== 'number'
      || !Number.isSafeInteger(record.pid) || record.pid < 1
      || typeof record.startTime !== 'string' || !/^\d+$/u.test(record.startTime)
      || typeof record.dev !== 'number' || !Number.isSafeInteger(record.dev)
      || typeof record.ino !== 'number' || !Number.isSafeInteger(record.ino)) return undefined
    if (record.version === 1) return { record: record as unknown as LegacyOwnerRecord, stat }
    if (!isProcessIdentity(record) || record.guardian !== undefined && !isProcessIdentity(record.guardian)) return undefined
    return { record: record as unknown as OwnerRecord, stat }
  } catch { return undefined }
}

function removeOwnerFile(path: string, identity: { readonly dev: number; readonly ino: number }): void {
  try {
    const current = lstatSync(path)
    if (current.isFile() && !current.isSymbolicLink() && current.nlink === 1 && current.uid === process.getuid?.()
      && current.dev === identity.dev && current.ino === identity.ino) unlinkSync(path)
  } catch (error) { if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error }
}

function removeOwnedDirectory(path: string, identity: RestoreStagingIdentity): boolean {
  let directory
  try { directory = lstatSync(path) }
  catch (error) { if ((error as NodeJS.ErrnoException).code === 'ENOENT') return true; throw error }
  if (!directory.isDirectory() || directory.isSymbolicLink() || directory.uid !== process.getuid?.()
    || (directory.mode & 0o077) !== 0 || directory.dev !== identity.dev || directory.ino !== identity.ino) return false
  const entries = readdirSync(path)
  if (entries.some(name => !stagingFiles.has(name))) return false
  for (const name of entries) {
    const filePath = join(path, name), file = lstatSync(filePath)
    if (!file.isFile() || file.isSymbolicLink() || file.nlink !== 1 || file.uid !== process.getuid?.() || (file.mode & 0o077) !== 0) return false
  }
  for (const name of entries) unlinkSync(join(path, name))
  try { rmdirSync(path); return true }
  catch (error) { if ((error as NodeJS.ErrnoException).code === 'ENOENT') return true; if ((error as NodeJS.ErrnoException).code === 'ENOTEMPTY') return false; throw error }
}

export function markRestoreStaging(path: string, guardian?: RestoreStagingProcessIdentity): RestoreStagingIdentity {
  const directory = resolve(path), parent = assertPrivateParent(dirname(directory)), name = basename(directory)
  if (dirname(directory) !== parent || !name.startsWith(stagingPrefix)) throw new Error('Invalid restore staging directory name')
  const id = name.slice(stagingPrefix.length), stat = lstatSync(directory), owner = currentRestoreStagingProcessIdentity()
  if (!uuidPattern.test(id) || !stat.isDirectory() || stat.isSymbolicLink() || stat.uid !== process.getuid?.()
    || (stat.mode & 0o077) !== 0 || !owner || guardian !== undefined && !isProcessIdentity(guardian)) throw new Error('Restore staging identity could not be established')
  const identity = { dev: stat.dev, ino: stat.ino }
  const record: OwnerRecord = { version: 2, id, ...owner, dev: stat.dev, ino: stat.ino, ...(guardian ? { guardian } : {}) }
  writeFileSync(join(parent, ownerPrefix + id), JSON.stringify(record) + '\n', { flag: 'wx', mode: 0o600 })
  return identity
}

/** Reserve before mkdir, so a crash before the inode owner marker leaves an attributable empty directory.
 * Reservation identity binds the parent, never authorizes deleting unverified directory contents. */
export function createRestoreStaging(path: string, guardian?: RestoreStagingProcessIdentity): RestoreStagingIdentity {
  const directory = resolve(path), parent = assertPrivateParent(dirname(directory)), id = basename(directory).slice(stagingPrefix.length)
  const owner = currentRestoreStagingProcessIdentity(), parentStat = statSync(parent)
  if (!basename(directory).startsWith(stagingPrefix) || !uuidPattern.test(id) || !owner
    || guardian !== undefined && !isProcessIdentity(guardian)) throw new Error('Invalid restore staging reservation')
  const reservation = join(parent, reservationPrefix + id)
  const record: OwnerRecord = { version: 2, id, ...owner, dev: parentStat.dev, ino: parentStat.ino, ...(guardian ? { guardian } : {}) }
  writeFileSync(reservation, JSON.stringify(record) + '\n', { flag: 'wx', mode: 0o600 })
  let created = false
  try {
    mkdirSync(directory, { mode: 0o700 })
    created = true
    const identity = markRestoreStaging(directory, guardian)
    unlinkSync(reservation)
    return identity
  } catch (error) {
    if (!created) unlinkSync(reservation)
    throw error
  }
}

export function releaseRestoreStagingOwner(parent: string, identity: RestoreStagingIdentity): void {
  const directory = assertPrivateParent(parent), owner = processStartTime(process.pid)
  if (owner.status !== 'alive') return
  for (const name of readdirSync(directory)) {
    const match = ownerPattern.exec(name)
    if (!match || !uuidPattern.test(match[1]!)) continue
    const markerPath = join(directory, name), parsed = parseOwner(markerPath, match[1]!)
    if (parsed && parsed.record.pid === process.pid && parsed.record.startTime === owner.startTime
      && parsed.record.dev === identity.dev && parsed.record.ino === identity.ino) removeOwnerFile(markerPath, parsed.stat)
  }
}

export function cleanupOrphanedRestoreStaging(parent: string, options: { readonly allowForeignPidNamespaceLookup?: boolean } = {}): void {
  const directory = assertPrivateParent(parent), names = readdirSync(directory)
  const currentNamespace = pidNamespaceIdentity()
  const stagingPaths = names.filter(name => {
    const id = name.startsWith(stagingPrefix) ? name.slice(stagingPrefix.length) : ''
    return uuidPattern.test(id)
  }).map(name => join(directory, name))
  for (const name of names) {
    const match = ownerPattern.exec(name)
    if (!match || !uuidPattern.test(match[1]!)) continue
    const markerPath = join(directory, name), parsed = parseOwner(markerPath, match[1]!)
    if (!parsed) continue
    let owner: ReturnType<typeof processStartTime> = { status: 'unknown' }, expectedStartTime: string | undefined
    // V1 PIDs have no namespace identity and cannot be reaped safely.
    if (parsed.record.version === 2) {
      if (currentNamespace && parsed.record.pidNamespaceDev === currentNamespace.pidNamespaceDev
        && parsed.record.pidNamespaceIno === currentNamespace.pidNamespaceIno) {
        owner = processStartTime(parsed.record.pid)
        expectedStartTime = parsed.record.startTime
      } else if (currentNamespace && parsed.record.guardian
        && parsed.record.guardian.pidNamespaceDev === currentNamespace.pidNamespaceDev
        && parsed.record.guardian.pidNamespaceIno === currentNamespace.pidNamespaceIno) {
        const guardian = processStartTime(parsed.record.guardian.pid)
        if (guardian.status === 'alive' && guardian.startTime === parsed.record.guardian.startTime) {
          owner = guardian
          expectedStartTime = parsed.record.guardian.startTime
        } else if (options.allowForeignPidNamespaceLookup) {
          owner = processInPidNamespace(parsed.record.pid, parsed.record.startTime, parsed.record)
          expectedStartTime = parsed.record.startTime
        }
      }
    }
    if (owner.status === 'unknown' || owner.status === 'alive' && owner.startTime === expectedStartTime) continue
    const identity = { dev: parsed.record.dev, ino: parsed.record.ino }
    const matchingPaths = stagingPaths.filter(path => {
      try {
        const stat = lstatSync(path)
        return stat.isDirectory() && !stat.isSymbolicLink() && stat.dev === identity.dev && stat.ino === identity.ino
      } catch { return false }
    })
    if (matchingPaths.length > 1) continue
    if (matchingPaths.length === 1 && !removeOwnedDirectory(matchingPaths[0]!, identity)) continue
    removeOwnerFile(markerPath, parsed.stat)
  }
  const parentStat = statSync(directory)
  for (const name of readdirSync(directory)) {
    if (!name.startsWith(reservationPrefix)) continue
    const id = name.slice(reservationPrefix.length)
    if (!uuidPattern.test(id)) continue
    const reservation = join(directory, name), parsed = parseOwner(reservation, id)
    if (!parsed || parsed.record.version !== 2 || !currentNamespace
      || parsed.record.dev !== parentStat.dev || parsed.record.ino !== parentStat.ino
      || parsed.record.pidNamespaceDev !== currentNamespace.pidNamespaceDev || parsed.record.pidNamespaceIno !== currentNamespace.pidNamespaceIno) continue
    const owner = processStartTime(parsed.record.pid)
    if (owner.status === 'unknown' || owner.status === 'alive' && owner.startTime === parsed.record.startTime) continue
    const guardian = parsed.record.guardian
    if (guardian) {
      if (guardian.pidNamespaceDev !== currentNamespace.pidNamespaceDev || guardian.pidNamespaceIno !== currentNamespace.pidNamespaceIno) continue
      const alive = processStartTime(guardian.pid)
      if (alive.status === 'unknown' || alive.status === 'alive' && alive.startTime === guardian.startTime) continue
    }
    const path = join(directory, stagingPrefix + id)
    try { lstatSync(join(directory, ownerPrefix + id)); continue }
    catch (error) { if ((error as NodeJS.ErrnoException).code !== 'ENOENT') continue }
    try {
      // No marker means no proven inode ownership: rmdir only, never recursively remove files.
      const info = lstatSync(path)
      if (!info.isDirectory() || info.isSymbolicLink() || info.uid !== process.getuid?.() || (info.mode & 0o077) !== 0) continue
      rmdirSync(path)
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') continue
    }
    removeOwnerFile(reservation, parsed.stat)
  }
}
