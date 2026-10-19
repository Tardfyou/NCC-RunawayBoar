import { Context } from '@deepseek-ai/cordis'
import LocalFileSystem from '@deepseek-ai/dsh-fs-local'
import { FsError, FsTargetKey, FsVersion } from '@deepseek-ai/dsh-fs'
import type { FsDirEntry, FsEditOutcome, FsEditRequest, FsInfo, FsPathInfo, FsTarget, FsWriteIntent, FsWriteOutcome } from '@deepseek-ai/dsh-fs'
import { constants, closeSync, fstatSync, openSync, readFileSync, realpathSync, statSync } from 'node:fs'
import type { BigIntStats } from 'node:fs'
import { link, lstat, mkdir, open, readdir, rename, rmdir, stat, unlink } from 'node:fs/promises'
import type { FileHandle } from 'node:fs/promises'
import { basename, dirname, isAbsolute, relative, resolve, sep } from 'node:path'
import { randomUUID } from 'node:crypto'

interface BoundRoot {
  readonly path: string
  readonly fd: number
  readonly mountId: string
  readonly device: bigint
  readonly inode: bigint
  readonly exactFile?: string
  readonly readable: boolean
  readonly writable: boolean
}

interface ParentHandle {
  readonly fd: number
  readonly name: string
  readonly mountId: string
  readonly root: BoundRoot
  readonly relativePath: readonly string[]
  readonly close: () => Promise<void>
}

interface OpenedFile {
  readonly handle: FileHandle
  readonly parent: ParentHandle
}

interface ExistingFile {
  readonly handle: FileHandle
  readonly version: FsVersion
  readonly mode: number
  readonly size: number
}

const O_DIRECTORY = constants.O_DIRECTORY
const O_NOFOLLOW = constants.O_NOFOLLOW
const O_NONBLOCK = constants.O_NONBLOCK
const O_PATH = 0x200000
const DIFF_BASIS_MAX_BYTES = 10 * 1024 * 1024
const MAX_TEXT_FILE_BYTES = 16 * 1024 * 1024
const FILE_READ_CHUNK_BYTES = 64 * 1024

function isCode(error: unknown, ...codes: string[]): boolean {
  return error instanceof Error && 'code' in error && codes.includes(String(error.code))
}

function versionOf(info: BigIntStats): FsVersion {
  return FsVersion(`${info.dev}:${info.ino}:${info.size}:${info.mtimeNs}:${info.ctimeNs}`)
}

function ensureSingleLink(info: BigIntStats, displayPath: string): void {
  if (info.nlink !== 1n) throw new FsError(`cannot securely access multiply linked file "${displayPath}"`, 'FS_PERMISSION_DENIED')
}

function fdPath(fd: number, child?: string): string {
  return `/proc/self/fd/${fd}` + (child === undefined ? '' : '/' + child)
}

function mountIdForDescriptor(fd: number): string {
  const match = /^mnt_id:\s*(\d+)$/m.exec(readFileSync(`/proc/self/fdinfo/${fd}`, 'utf8'))
  const mountId = match?.[1]
  if (!mountId) throw new Error(`cannot determine mount id for descriptor ${fd}`)
  return mountId
}

function ensureSameMount(fd: number, expectedMountId: string, displayPath: string): void {
  let actualMountId: string
  try { actualMountId = mountIdForDescriptor(fd) }
  catch (error) {
    throw new FsError(`cannot verify filesystem mount for "${displayPath}"`, 'FS_PERMISSION_DENIED', { cause: error })
  }
  if (actualMountId !== expectedMountId) {
    throw new FsError(`cannot access "${displayPath}": path crosses an unadmitted filesystem mount`, 'FS_PERMISSION_DENIED')
  }
}

function isWithin(path: string, root: string): boolean {
  const child = relative(root, path)
  return child === '' || (child !== '..' && !child.startsWith(`..${sep}`) && !isAbsolute(child))
}

function normalizeLineEndings(text: string): string {
  return text.replaceAll('\r\n', '\n')
}

function restoreLineEndings(text: string, crlf: boolean): string {
  return crlf ? normalizeLineEndings(text).replaceAll('\n', '\r\n') : text
}

function normalizePathError(error: unknown, displayPath: string, operation: 'read' | 'write'): never {
  if (error instanceof FsError) throw error
  if (error instanceof Error && error.name === 'AbortError') throw new FsError(`${operation} aborted`, 'FS_ABORTED', { cause: error })
  if (isCode(error, 'ELOOP', 'ENOTDIR', 'EXDEV', 'EACCES', 'EPERM')) {
    throw new FsError(`cannot securely access "${displayPath}": path changed or escaped its admitted directory`, 'FS_PERMISSION_DENIED', { cause: error })
  }
  if (isCode(error, 'ENOENT')) throw new FsError(`cannot ${operation} "${displayPath}": parent or target not found`, 'FS_NOT_FOUND', { cause: error })
  throw error
}

function assertTextFileSize(size: bigint, displayPath: string, operation: 'read' | 'edit'): void {
  if (size > BigInt(MAX_TEXT_FILE_BYTES)) {
    throw new FsError(`cannot ${operation} "${displayPath}": text exceeds the ${MAX_TEXT_FILE_BYTES}-byte input limit`, 'FS_TOO_LARGE')
  }
}

async function readTextBytes(handle: FileHandle, displayPath: string, operation: 'read' | 'edit', signal?: AbortSignal): Promise<Buffer> {
  assertTextFileSize((await handle.stat({ bigint: true })).size, displayPath, operation)
  const chunks: Buffer[] = []
  let total = 0
  while (total <= MAX_TEXT_FILE_BYTES) {
    if (signal?.aborted) throw new FsError(`${operation} aborted`, 'FS_ABORTED')
    const buffer = Buffer.allocUnsafe(Math.min(FILE_READ_CHUNK_BYTES, MAX_TEXT_FILE_BYTES + 1 - total))
    const { bytesRead } = await handle.read(buffer, 0, buffer.length, null)
    if (!bytesRead) break
    total += bytesRead
    assertTextFileSize(BigInt(total), displayPath, operation)
    chunks.push(buffer.subarray(0, bytesRead))
  }
  signal?.throwIfAborted()
  return Buffer.concat(chunks, total)
}

/** Local dsh filesystem with descriptor-relative access and repeated root/parent identity checks. */
export class AnchoredLocalFileSystem extends LocalFileSystem {
  private readonly roots: readonly BoundRoot[]

  constructor(ctx: Context, config: { cwd: string; readRoots: readonly string[]; writeRoots: readonly string[] }) {
    super(ctx, { cwd: config.cwd, diffBasisMaxBytes: DIFF_BASIS_MAX_BYTES })
    if (process.platform !== 'linux' && (config.readRoots.length || config.writeRoots.length)) throw new Error('Descriptor-anchored native filesystem access requires Linux')
    const configured = new Map<string, { readable: boolean; writable: boolean }>()
    for (const path of config.readRoots) configured.set(path, { readable: true, writable: configured.get(path)?.writable ?? false })
    for (const path of config.writeRoots) configured.set(path, { readable: configured.get(path)?.readable ?? false, writable: true })
    const roots: BoundRoot[] = []
    try {
      for (const [configuredPath, access] of configured) {
        const path = realpathSync.native(configuredPath)
        const info = statSync(path, { bigint: true })
        const exactFile = info.isDirectory() ? undefined : path
        const directory = exactFile ? dirname(path) : path
        const directoryInfo = statSync(directory, { bigint: true })
        const fd = openSync(directory, constants.O_RDONLY | O_DIRECTORY | O_NOFOLLOW)
        try {
          const opened = fstatSync(fd, { bigint: true })
          if (opened.dev !== directoryInfo.dev || opened.ino !== directoryInfo.ino) throw new Error(`Authorized root changed during startup: ${directory}`)
          roots.push({ path: directory, fd, mountId: mountIdForDescriptor(fd), device: opened.dev, inode: opened.ino,
            ...(exactFile ? { exactFile } : {}), ...access })
        } catch (error) {
          closeSync(fd)
          throw error
        }
      }
    } catch (error) {
      for (const root of roots) closeSync(root.fd)
      throw error
    }
    this.roots = roots
  }

  close(): void {
    for (const root of this.roots) closeSync(root.fd)
  }

  override async watch(_target: FsTarget, _changed: (error?: Error) => void, _signal: AbortSignal): Promise<() => Promise<void>> {
    throw new FsError('filesystem watching is unavailable for descriptor-anchored sessions', 'FS_PERMISSION_DENIED')
  }

  override async writeText(
    target: FsTarget,
    content: string,
    expected?: FsWriteIntent,
    signal?: AbortSignal,
  ): Promise<FsWriteOutcome> {
    const parent = await this.parent(target.targetKey, target.displayPath, true)
    try {
      this.assertParentCurrent(parent, target.displayPath)
      const existing = await this.existing(parent, target.displayPath)
      try {
        this.checkWriteIntent(existing, expected, target.displayPath)
        const before = existing ? await this.readDiffBasis(existing, signal) : null
        const published = await this.publish(parent, target.displayPath, content, existing?.mode, expected?.kind === 'createIfAbsent', signal)
        return {
          operation: existing ? 'update' : 'create',
          version: published,
          before,
          after: normalizeLineEndings(content),
        }
      } finally {
        await existing?.handle.close()
      }
    } catch (error) {
      return normalizePathError(error, target.displayPath, 'write')
    } finally {
      await parent.close()
    }
  }

  override async editText(
    target: FsTarget,
    edit: FsEditRequest,
    expected?: { version: FsVersion },
    signal?: AbortSignal,
  ): Promise<FsEditOutcome> {
    const parent = await this.parent(target.targetKey, target.displayPath, false)
    try {
      this.assertParentCurrent(parent, target.displayPath)
      const existing = await this.existing(parent, target.displayPath)
      if (!existing) throw new FsError(`cannot edit "${target.displayPath}": file changed since it was read`, 'FS_STALE_VERSION')
      try {
        if (expected && existing.version !== expected.version) throw new FsError(`cannot edit "${target.displayPath}": file changed since it was read`, 'FS_STALE_VERSION')
        const info = await existing.handle.stat()
        if (!info.isFile()) throw new FsError(`cannot edit "${target.displayPath}": not a regular file`, 'FS_NOT_REGULAR_FILE')
        const raw = await readTextBytes(existing.handle, target.displayPath, 'edit', signal)
        if (raw.includes(0)) throw new FsError(`cannot edit "${target.displayPath}": binary file`, 'FS_NOT_TEXT')
        let decoded: string
        try { decoded = new TextDecoder('utf-8', { fatal: true }).decode(raw) }
        catch (error) { throw new FsError(`cannot edit "${target.displayPath}": invalid UTF-8`, 'FS_NOT_TEXT', { cause: error }) }
        const before = normalizeLineEndings(decoded)
        const crlf = decoded.slice(0, 4096).split('\r\n').length - 1 > decoded.slice(0, 4096).split('\n').length - 1 - (decoded.slice(0, 4096).split('\r\n').length - 1)
        const oldString = normalizeLineEndings(edit.oldString)
        if (!oldString) throw new FsError('old_string must be a non-empty string', 'FS_EDIT_NOT_FOUND')
        const count = before.split(oldString).length - 1
        if (!count) throw new FsError(`old_string was not found in "${target.displayPath}"`, 'FS_EDIT_NOT_FOUND')
        if (!edit.replaceAll && count > 1) throw new FsError(`old_string matched ${count} times in "${target.displayPath}"`, 'FS_AMBIGUOUS_EDIT')
        const after = edit.replaceAll ? before.split(oldString).join(normalizeLineEndings(edit.newString))
          : before.replace(oldString, normalizeLineEndings(edit.newString))
        const published = await this.publish(parent, target.displayPath, restoreLineEndings(after, crlf), existing.mode, false, signal)
        return { version: published, before, after }
      } finally {
        await existing.handle.close()
      }
    } catch (error) {
      return normalizePathError(error, target.displayPath, 'write')
    } finally {
      await parent.close()
    }
  }

  override async stat(target: FsTarget, signal?: AbortSignal): Promise<FsInfo | undefined> {
    if (signal?.aborted) throw new FsError('stat aborted', 'FS_ABORTED')
    const parent = await this.parent(target.targetKey, target.displayPath, false, 'read')
    try {
      this.assertParentCurrent(parent, target.displayPath)
      if (!parent.name) {
        const info = await stat(fdPath(parent.fd), { bigint: true })
        this.assertParentCurrent(parent, target.displayPath)
        signal?.throwIfAborted()
        return { version: versionOf(info), type: 'directory', size: Number(info.size) }
      }
      let entry: BigIntStats
      try { entry = await lstat(fdPath(parent.fd, parent.name), { bigint: true }) }
      catch (error) { if (isCode(error, 'ENOENT')) return undefined; throw error }
      if (entry.isSymbolicLink()) {
        this.assertParentCurrent(parent, target.displayPath)
        return { version: versionOf(entry), type: 'other', size: Number(entry.size) }
      }
      if (entry.isFile()) {
        const handle = await open(fdPath(parent.fd, parent.name), constants.O_RDONLY | O_NOFOLLOW | O_NONBLOCK)
        try {
          ensureSameMount(handle.fd, parent.mountId, target.displayPath)
          const info = await handle.stat({ bigint: true })
          if (!info.isFile()) throw new FsError(`cannot stat "${target.displayPath}": target changed type`, 'FS_PERMISSION_DENIED')
          this.assertParentCurrent(parent, target.displayPath)
          signal?.throwIfAborted()
          return { version: versionOf(info), type: 'file', size: Number(info.size) }
        } finally { await handle.close() }
      }
      if (entry.isDirectory()) {
        const handle = await open(fdPath(parent.fd, parent.name), constants.O_RDONLY | O_DIRECTORY | O_NOFOLLOW | O_NONBLOCK)
        try {
          ensureSameMount(handle.fd, parent.mountId, target.displayPath)
          const info = await handle.stat({ bigint: true })
          this.assertParentCurrent(parent, target.displayPath)
          signal?.throwIfAborted()
          return { version: versionOf(info), type: 'directory', size: Number(info.size) }
        } finally { await handle.close() }
      }
      this.assertParentCurrent(parent, target.displayPath)
      signal?.throwIfAborted()
      return { version: versionOf(entry), type: 'other', size: Number(entry.size) }
    } catch (error) {
      return normalizePathError(error, target.displayPath, 'read')
    } finally { await parent.close() }
  }

  override async lstat(path: string, opts?: { cwd?: string }, signal?: AbortSignal): Promise<FsPathInfo | undefined> {
    if (signal?.aborted) throw new FsError('lstat aborted', 'FS_ABORTED')
    const displayPath = isAbsolute(path) ? path : resolve(opts?.cwd ?? this.config.cwd, path)
    const parent = await this.parent(displayPath, displayPath, false, 'read')
    try {
      this.assertParentCurrent(parent, displayPath)
      if (!parent.name) {
        const info = await stat(fdPath(parent.fd), { bigint: true })
        this.assertParentCurrent(parent, displayPath)
        signal?.throwIfAborted()
        return { version: versionOf(info), type: 'directory', size: Number(info.size) }
      }
      let info: BigIntStats
      try { info = await lstat(fdPath(parent.fd, parent.name), { bigint: true }) }
      catch (error) { if (isCode(error, 'ENOENT')) return undefined; throw error }
      const handle = await open(fdPath(parent.fd, parent.name), O_PATH | O_NOFOLLOW | O_NONBLOCK)
      try {
        ensureSameMount(handle.fd, parent.mountId, displayPath)
        const opened = await handle.stat({ bigint: true })
        if (opened.dev !== info.dev || opened.ino !== info.ino) {
          throw new FsError(`cannot lstat "${displayPath}": target changed during inspection`, 'FS_PERMISSION_DENIED')
        }
        info = opened
      } finally { await handle.close() }
      this.assertParentCurrent(parent, displayPath)
      signal?.throwIfAborted()
      return { version: versionOf(info), type: info.isSymbolicLink() ? 'symlink' : info.isFile() ? 'file' : info.isDirectory() ? 'directory' : 'other', size: Number(info.size) }
    } catch (error) {
      return normalizePathError(error, displayPath, 'read')
    } finally { await parent.close() }
  }

  override async readText(target: FsTarget, signal?: AbortSignal): Promise<string> {
    const opened = await this.openRegular(target, signal)
    try {
      const bytes = await readTextBytes(opened.handle, target.displayPath, 'read', signal)
      signal?.throwIfAborted()
      this.assertParentCurrent(opened.parent, target.displayPath)
      if (bytes.includes(0)) throw new FsError(`cannot read "${target.displayPath}": binary file`, 'FS_NOT_TEXT')
      try { return new TextDecoder('utf-8', { fatal: true }).decode(bytes) }
      catch (error) { throw new FsError(`cannot read "${target.displayPath}": invalid UTF-8`, 'FS_NOT_TEXT', { cause: error }) }
    } catch (error) {
      if (error instanceof Error && error.name === 'AbortError') throw new FsError('read aborted', 'FS_ABORTED', { cause: error })
      throw error
    } finally { await opened.handle.close(); await opened.parent.close() }
  }

  override async streamText(target: FsTarget, signal?: AbortSignal): Promise<AsyncIterable<string>> {
    const opened = await this.openRegular(target, signal)
    const { handle, parent } = opened
    const displayPath = target.displayPath
    try { assertTextFileSize((await handle.stat({ bigint: true })).size, displayPath, 'read') }
    catch (error) { await handle.close(); await parent.close(); throw error }
    const assertParentCurrent = () => this.assertParentCurrent(parent, displayPath)
    const stream = async function* (): AsyncIterable<string> {
      const decoder = new TextDecoder('utf-8', { fatal: true })
      const buffer = Buffer.allocUnsafe(FILE_READ_CHUNK_BYTES)
      let total = 0
      try {
        while (true) {
          if (signal?.aborted) throw new FsError('read aborted', 'FS_ABORTED')
          const readLength = Math.min(buffer.length, MAX_TEXT_FILE_BYTES + 1 - total)
          const { bytesRead } = await handle.read(buffer, 0, readLength, null)
          if (!bytesRead) break
          assertParentCurrent()
          total += bytesRead
          assertTextFileSize(BigInt(total), displayPath, 'read')
          const chunk = buffer.subarray(0, bytesRead)
          if (chunk.includes(0)) throw new FsError(`cannot read "${displayPath}": binary file`, 'FS_NOT_TEXT')
          yield decoder.decode(chunk, { stream: true })
        }
        assertParentCurrent()
        try { yield decoder.decode() }
        catch (error) { throw new FsError(`cannot read "${displayPath}": invalid UTF-8`, 'FS_NOT_TEXT', { cause: error }) }
      } catch (error) {
        if (error instanceof Error && error.name === 'AbortError') throw new FsError('read aborted', 'FS_ABORTED', { cause: error })
        if (error instanceof TypeError) throw new FsError(`cannot read "${displayPath}": invalid UTF-8`, 'FS_NOT_TEXT', { cause: error })
        throw error
      } finally { await handle.close(); await parent.close() }
    }
    return stream()
  }

  override async readBytes(target: FsTarget, signal: AbortSignal | undefined, maxBytes: number): Promise<Uint8Array> {
    if (!Number.isSafeInteger(maxBytes) || maxBytes < 0) throw new FsError('maxBytes must be a non-negative safe integer', 'FS_TOO_LARGE')
    const opened = await this.openRegular(target, signal)
    try {
      const info = await opened.handle.stat({ bigint: true })
      if (info.size > BigInt(maxBytes)) throw new FsError(`cannot read "${target.displayPath}": content exceeds the ${maxBytes}-byte limit`, 'FS_TOO_LARGE')
      const chunks: Buffer[] = []
      let total = 0
      while (total <= maxBytes) {
        if (signal?.aborted) throw new FsError('read aborted', 'FS_ABORTED')
        const chunk = Buffer.allocUnsafe(Math.min(64 * 1024, maxBytes + 1 - total))
        const { bytesRead } = await opened.handle.read(chunk, 0, chunk.length, null)
        if (!bytesRead) break
        chunks.push(chunk.subarray(0, bytesRead))
        total += bytesRead
      }
      if (total > maxBytes) throw new FsError(`cannot read "${target.displayPath}": content exceeds the ${maxBytes}-byte limit`, 'FS_TOO_LARGE')
      this.assertParentCurrent(opened.parent, target.displayPath)
      return Buffer.concat(chunks, total)
    } catch (error) {
      return normalizePathError(error, target.displayPath, 'read')
    } finally { await opened.handle.close(); await opened.parent.close() }
  }

  override async readByteRange(target: FsTarget, range: { offset: number; length: number }, signal?: AbortSignal): Promise<Uint8Array> {
    if (!Number.isSafeInteger(range.offset) || range.offset < 0 || !Number.isSafeInteger(range.length) || range.length < 0
      || !Number.isSafeInteger(range.offset + range.length)) {
      throw new FsError('byte range must use non-negative safe integers', 'FS_IO_ERROR')
    }
    const opened = await this.openRegular(target, signal)
    try {
      if (!range.length) { this.assertParentCurrent(opened.parent, target.displayPath); return new Uint8Array(0) }
      const chunks: Buffer[] = []
      let total = 0
      while (total < range.length) {
        if (signal?.aborted) throw new FsError('read aborted', 'FS_ABORTED')
        const chunk = Buffer.allocUnsafe(Math.min(64 * 1024, range.length - total))
        const { bytesRead } = await opened.handle.read(chunk, 0, chunk.length, range.offset + total)
        if (!bytesRead) break
        chunks.push(chunk.subarray(0, bytesRead))
        total += bytesRead
      }
      this.assertParentCurrent(opened.parent, target.displayPath)
      return Buffer.concat(chunks, total)
    } catch (error) {
      return normalizePathError(error, target.displayPath, 'read')
    } finally { await opened.handle.close(); await opened.parent.close() }
  }

  override async listDir(target: FsTarget, signal?: AbortSignal): Promise<FsDirEntry[]> {
    if (signal?.aborted) throw new FsError('list aborted', 'FS_ABORTED')
    const parent = await this.parent(target.targetKey, target.displayPath, false, 'read')
    let directory: FileHandle | undefined
    try {
      this.assertParentCurrent(parent, target.displayPath)
      directory = parent.name
        ? await open(fdPath(parent.fd, parent.name), constants.O_RDONLY | O_DIRECTORY | O_NOFOLLOW | O_NONBLOCK)
        : await open(fdPath(parent.fd), constants.O_RDONLY | O_DIRECTORY | O_NONBLOCK)
      ensureSameMount(directory.fd, parent.mountId, target.displayPath)
      const entries = await readdir(fdPath(directory.fd), { withFileTypes: true })
      const result: FsDirEntry[] = []
      for (const entry of entries.sort((a, b) => a.name.localeCompare(b.name))) {
        if (signal?.aborted) throw new FsError('list aborted', 'FS_ABORTED')
        const path = fdPath(directory.fd, entry.name)
        let info = await lstat(path, { bigint: true })
        const entryHandle = await open(path, O_PATH | O_NOFOLLOW | O_NONBLOCK)
        try {
          ensureSameMount(entryHandle.fd, parent.mountId, resolve(target.displayPath, entry.name))
          const opened = await entryHandle.stat({ bigint: true })
          if (opened.dev !== info.dev || opened.ino !== info.ino) {
            throw new FsError(`cannot list "${target.displayPath}": an entry changed during inspection`, 'FS_PERMISSION_DENIED')
          }
          info = opened
        } finally { await entryHandle.close() }
        const type = info.isFile() ? 'file' : info.isDirectory() ? 'directory' : 'other'
        result.push({ name: entry.name, type, target: {
          targetKey: FsTargetKey(resolve(String(target.targetKey), entry.name)),
          displayPath: resolve(target.displayPath, entry.name),
        }, version: versionOf(info), ...(type === 'file' ? { size: Number(info.size) } : {}) })
      }
      this.assertParentCurrent(parent, target.displayPath)
      return result
    } catch (error) {
      return normalizePathError(error, target.displayPath, 'read')
    } finally {
      await directory?.close()
      await parent.close()
    }
  }

  private async parent(targetPath: string, displayPath: string, createParents: boolean, permission: 'read' | 'write' = 'write'): Promise<ParentHandle> {
    const root = this.rootFor(targetPath, permission)
    this.assertRootCurrent(root, displayPath)
    let path = relative(root.path, targetPath)
    if (root.exactFile) {
      if (targetPath !== root.exactFile) throw new FsError(`cannot write outside admitted file "${root.exactFile}"`, 'FS_PERMISSION_DENIED')
      path = basename(root.exactFile)
    }
    if (path === '' && !root.exactFile) return { fd: root.fd, name: '', mountId: root.mountId, root, relativePath: [], close: async () => undefined }
    const parts = path.split(sep)
    const name = parts.pop()
    if (!name || name === '.' || name === '..' || parts.some(part => !part || part === '.' || part === '..')) {
      throw new FsError(`cannot securely resolve "${displayPath}"`, 'FS_PERMISSION_DENIED')
    }
    let currentFd = root.fd
    let currentHandle: FileHandle | undefined
    try {
      for (const part of parts) {
        const child = fdPath(currentFd, part)
        if (createParents) {
          this.assertRootCurrent(root, displayPath)
          try { await mkdir(child) }
          catch (error) { if (!isCode(error, 'EEXIST')) throw error }
        }
        const next = await open(child, constants.O_RDONLY | O_DIRECTORY | O_NOFOLLOW | O_NONBLOCK)
        try { ensureSameMount(next.fd, root.mountId, displayPath) }
        catch (error) { await next.close(); throw error }
        await currentHandle?.close()
        currentHandle = next
        currentFd = next.fd
      }
      this.assertRootCurrent(root, displayPath)
      const handle = { fd: currentFd, name, mountId: root.mountId, root, relativePath: [...parts],
        close: async () => { await currentHandle?.close() } }
      this.assertParentCurrent(handle, displayPath)
      return handle
    } catch (error) {
      await currentHandle?.close()
      return normalizePathError(error, displayPath, permission)
    }
  }

  private rootFor(path: string, permission: 'read' | 'write'): BoundRoot {
    const root = [...this.roots].filter(candidate => candidate[permission === 'read' ? 'readable' : 'writable']
      && (candidate.exactFile ? candidate.exactFile === path : isWithin(path, candidate.path)))
      .sort((left, right) => right.path.length - left.path.length)[0]
    if (!root) throw new FsError(`target is outside startup-pinned administrator ${permission} roots`, 'FS_PERMISSION_DENIED')
    return root
  }

  private assertRootCurrent(root: BoundRoot, displayPath: string): void {
    let fd: number | undefined
    try {
      fd = openSync(root.path, constants.O_RDONLY | O_DIRECTORY | O_NOFOLLOW | O_NONBLOCK)
      const info = fstatSync(fd, { bigint: true })
      if (!info.isDirectory() || info.dev !== root.device || info.ino !== root.inode) {
        throw new FsError(`cannot access "${displayPath}": its authorized root changed after startup`, 'FS_PERMISSION_DENIED')
      }
      ensureSameMount(fd, root.mountId, displayPath)
    } catch (error) {
      if (error instanceof FsError) throw error
      throw new FsError(`cannot securely access "${displayPath}": its authorized root is no longer at the pinned path`, 'FS_PERMISSION_DENIED', { cause: error })
    } finally {
      if (fd !== undefined) closeSync(fd)
    }
  }

  private assertParentCurrent(parent: ParentHandle, displayPath: string): void {
    // An open directory fd survives rename, so confirm it is still reachable from its pinned root.
    let currentFd = parent.root.fd
    let openedFd: number | undefined
    try {
      this.assertRootCurrent(parent.root, displayPath)
      for (const part of parent.relativePath) {
        const nextFd = openSync(fdPath(currentFd, part), constants.O_RDONLY | O_DIRECTORY | O_NOFOLLOW | O_NONBLOCK)
        if (openedFd !== undefined) closeSync(openedFd)
        openedFd = nextFd
        currentFd = nextFd
        ensureSameMount(currentFd, parent.root.mountId, displayPath)
      }
      const current = fstatSync(currentFd, { bigint: true })
      const pinned = fstatSync(parent.fd, { bigint: true })
      if (!current.isDirectory() || current.dev !== pinned.dev || current.ino !== pinned.ino) {
        throw new FsError(`cannot access "${displayPath}": its parent directory moved outside the admitted path`, 'FS_PERMISSION_DENIED')
      }
      ensureSameMount(parent.fd, parent.root.mountId, displayPath)
      this.assertRootCurrent(parent.root, displayPath)
    } catch (error) {
      if (error instanceof FsError) throw error
      throw new FsError(`cannot securely access "${displayPath}": its parent directory changed or is unavailable`, 'FS_PERMISSION_DENIED', { cause: error })
    } finally {
      if (openedFd !== undefined) closeSync(openedFd)
    }
  }

  private async openRegular(target: FsTarget, signal?: AbortSignal): Promise<OpenedFile> {
    if (signal?.aborted) throw new FsError('read aborted', 'FS_ABORTED')
    const parent = await this.parent(target.targetKey, target.displayPath, false, 'read')
    let handle: FileHandle | undefined
    let keepParent = false
    try {
      this.assertParentCurrent(parent, target.displayPath)
      let entry: BigIntStats
      try { entry = await lstat(fdPath(parent.fd, parent.name), { bigint: true }) }
      catch (error) { if (isCode(error, 'ENOENT')) throw new FsError(`cannot read "${target.displayPath}": not found`, 'FS_NOT_FOUND', { cause: error }); throw error }
      if (!entry.isFile()) throw new FsError(`cannot read "${target.displayPath}": not a regular file`, 'FS_NOT_REGULAR_FILE')
      handle = await open(fdPath(parent.fd, parent.name), constants.O_RDONLY | O_NOFOLLOW | O_NONBLOCK)
      ensureSameMount(handle.fd, parent.mountId, target.displayPath)
      const info = await handle.stat({ bigint: true })
      if (!info.isFile()) { await handle.close(); throw new FsError(`cannot read "${target.displayPath}": target changed type`, 'FS_PERMISSION_DENIED') }
      ensureSingleLink(info, target.displayPath)
      this.assertParentCurrent(parent, target.displayPath)
      if (signal?.aborted) throw new FsError('read aborted', 'FS_ABORTED')
      keepParent = true
      return { handle, parent }
    } catch (error) {
      await handle?.close()
      return normalizePathError(error, target.displayPath, 'read')
    } finally { if (!keepParent) await parent.close() }
  }

  private async existing(parent: ParentHandle, displayPath: string): Promise<ExistingFile | undefined> {
    if (!parent.name) throw new FsError(`cannot write "${displayPath}": not a regular file`, 'FS_NOT_REGULAR_FILE')
    const path = fdPath(parent.fd, parent.name)
    let entry
    try { entry = await lstat(path, { bigint: true }) }
    catch (error) { if (isCode(error, 'ENOENT')) return undefined; throw error }
    if (!entry.isFile()) throw new FsError(`cannot write "${displayPath}": not a regular file`, 'FS_NOT_REGULAR_FILE')
    const handle = await open(path, constants.O_RDONLY | O_NOFOLLOW | O_NONBLOCK)
    try {
      ensureSameMount(handle.fd, parent.mountId, displayPath)
      const info = await handle.stat({ bigint: true })
      if (!info.isFile()) throw new FsError(`cannot write "${displayPath}": not a regular file`, 'FS_NOT_REGULAR_FILE')
      ensureSingleLink(info, displayPath)
      return { handle, version: versionOf(info), mode: Number(info.mode & 0o777n), size: Number(info.size) }
    } catch (error) {
      await handle.close()
      throw error
    }
  }

  private checkWriteIntent(existing: ExistingFile | undefined, expected: FsWriteIntent | undefined, displayPath: string): void {
    if (expected?.kind === 'replaceIfVersion' && (!existing || existing.version !== expected.version)) {
      throw new FsError(`cannot write "${displayPath}": file changed since it was read`, 'FS_STALE_VERSION')
    }
    if (expected?.kind === 'createIfAbsent' && existing) {
      throw new FsError(`cannot overwrite existing "${displayPath}" without reading it first`, 'FS_NOT_OBSERVED')
    }
  }

  private async readDiffBasis(existing: ExistingFile, signal?: AbortSignal): Promise<string | null> {
    if (existing.size >= DIFF_BASIS_MAX_BYTES) return null
    if (signal?.aborted) throw new FsError('read aborted', 'FS_ABORTED')
    const buffer = Buffer.allocUnsafe(existing.size + 1)
    let total = 0
    while (total < buffer.length) {
      if (signal?.aborted) throw new FsError('read aborted', 'FS_ABORTED')
      const { bytesRead } = await existing.handle.read(buffer, total, buffer.length - total, null)
      if (!bytesRead) break
      total += bytesRead
    }
    if (total !== existing.size || total >= DIFF_BASIS_MAX_BYTES) return null
    const bytes = buffer.subarray(0, total)
    if (bytes.includes(0)) return null
    try { return normalizeLineEndings(new TextDecoder('utf-8', { fatal: true }).decode(bytes)) }
    catch { return null }
  }

  private async publish(parent: ParentHandle, displayPath: string, content: string, mode: number | undefined, createIfAbsent: boolean, signal?: AbortSignal): Promise<FsVersion> {
    signal?.throwIfAborted()
    this.assertParentCurrent(parent, displayPath)
    const stageName = `.ncc-${process.pid}-${randomUUID()}`
    const stagePath = fdPath(parent.fd, stageName)
    let stageHandle: FileHandle | undefined
    let stageCreated = false
    try {
      await mkdir(stagePath, { mode: 0o700 })
      stageCreated = true
      const stage = await open(stagePath, constants.O_RDONLY | O_DIRECTORY | O_NOFOLLOW)
      stageHandle = stage
      ensureSameMount(stage.fd, parent.mountId, displayPath)
      const tempPath = fdPath(stage.fd, 'content')
      const handle = await open(tempPath, constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL | O_NOFOLLOW, 0o600)
      try {
        ensureSameMount(handle.fd, parent.mountId, displayPath)
        await handle.writeFile(content, { encoding: 'utf8', ...(signal ? { signal } : {}) })
        await handle.sync()
        if (mode !== undefined) await handle.chmod(mode)
      } finally { await handle.close() }
      signal?.throwIfAborted()
      this.assertParentCurrent(parent, displayPath)
      if (createIfAbsent) {
        try { await link(tempPath, fdPath(parent.fd, parent.name)) }
        catch (error) {
          if (isCode(error, 'EEXIST')) throw new FsError(`cannot overwrite existing "${displayPath}" without reading it first`, 'FS_NOT_OBSERVED', { cause: error })
          throw error
        }
      }
      else await rename(tempPath, fdPath(parent.fd, parent.name))
      const installed = await open(fdPath(parent.fd, parent.name), constants.O_RDONLY | O_NOFOLLOW | O_NONBLOCK)
      try {
        ensureSameMount(installed.fd, parent.mountId, displayPath)
        const info = await installed.stat({ bigint: true })
        if (!info.isFile()) throw new FsError(`cannot write "${displayPath}": not a regular file`, 'FS_NOT_REGULAR_FILE')
        return versionOf(info)
      } finally { await installed.close() }
    } finally {
      // A replaced staging path may be a mountpoint; only unlink through its pinned descriptor.
      let cleanupError: unknown
      if (stageHandle) {
        try { await unlink(fdPath(stageHandle.fd, 'content')) }
        catch (error) { if (!isCode(error, 'ENOENT', 'EISDIR', 'EBUSY', 'ENOTDIR')) cleanupError = error }
        try { await stageHandle.close() }
        catch (error) { cleanupError ??= error }
      }
      if (stageCreated) {
        try { await rmdir(stagePath) }
        catch (error) { if (!isCode(error, 'ENOENT', 'ENOTDIR', 'EBUSY', 'ENOTEMPTY')) cleanupError ??= error }
      }
      if (cleanupError) throw cleanupError
    }
  }
}

export function anchoredFileSystemPlugin(config: { cwd: string; readRoots: readonly string[]; writeRoots: readonly string[] }) {
  return {
    name: 'ncc-anchored-local-filesystem',
    apply(ctx: Context) {
      const fs = new AnchoredLocalFileSystem(ctx, config)
      ctx.effect(() => () => fs.close())
    },
  }
}
