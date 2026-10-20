import { createHash } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { constants, closeSync, fstatSync, lstatSync, mkdirSync, mkdtempSync, openSync, readdirSync, readSync, realpathSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { tmpdir } from 'node:os'
import { deflateSync, inflateSync } from 'node:zlib'
import { z } from 'zod'
import { canonicalJson, digestJson } from '../core/identity.js'
import { ResourceResolver } from '../core/resources.js'
import { LinuxSandbox } from './sandbox.js'
import { bwrapExecutable, type BwrapLauncher } from './launcher.js'
import { isBwrapSupervisorLauncher, runSupervisedBwrapSync, type BwrapExecutorLauncher } from './supervisor.js'

const oid = /^[0-9a-f]{40}$/u
const name = /^[A-Za-z][A-Za-z0-9_-]{0,47}$/u
export const gitInputSchema = z.strictObject({ repository: z.string().min(1).max(4096), message: z.string().min(1).max(8192).optional(),
  remote: z.string().regex(name).optional(), refspec: z.string().max(512).optional() })
export interface GitRepository { readonly path: string; readonly remotes: readonly { readonly name: string; readonly directory: string }[] }
export interface GitOptions { readonly repositories: readonly GitRepository[] }
export type GitOperation = 'status' | 'commit' | 'push'
interface RepositoryState {
  readonly path: string; readonly gitDirectory: string; readonly identity: string; readonly configDigest: string
  readonly head: string; readonly branch: string; readonly parent: string | null; readonly index: Buffer | null
  readonly objects: readonly { readonly name: string; readonly bytes: Buffer }[]; readonly digest: string
}
export interface GitPlan {
  readonly operation: GitOperation; readonly repository: string; readonly branch: string; readonly parent: string | null
  readonly tree: string; readonly commit: string | null; readonly message: string | null
  readonly remote: string | null; readonly remoteDirectory: string | null; readonly refspec: string | null; readonly remoteOld: string | null
  readonly localDigest: string; readonly remoteDigest: string | null; readonly profileVersion: string
  readonly entries: readonly { readonly path: string; readonly content: string }[]
  readonly stagedSummary: string
  readonly publication: readonly string[]
  readonly historicalFiles: readonly { readonly path: string; readonly blob: string }[]
  readonly blobs: Readonly<Record<string, string>>
}
export interface GitResult { readonly operation: GitOperation; readonly repository: string; readonly branch: string; readonly tree: string; readonly commit: string | null; readonly remote: string | null; readonly refspec: string | null; readonly previous: string | null; readonly isolation: 'linux-bwrap-private-git-snapshot'; readonly stagedSummary: string }

function readFile(path: string, maxBytes: number): Buffer {
  const fd = openSync(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK)
  try {
    const before = fstatSync(fd, { bigint: true })
    if (!before.isFile() || before.nlink !== 1n || before.size > BigInt(maxBytes)) throw new Error('Git file type, link or byte budget rejected')
    const buffer = Buffer.alloc(Number(before.size) + 1), count = readSync(fd, buffer, 0, buffer.length, 0), after = fstatSync(fd, { bigint: true })
    if (count !== Number(before.size) || before.ino !== after.ino || before.size !== after.size || before.mtimeNs !== after.mtimeNs || before.ctimeNs !== after.ctimeNs) throw new Error('Git file changed while reading')
    return buffer.subarray(0, count)
  } finally { closeSync(fd) }
}
function optional(path: string, max: number): Buffer | null { try { return readFile(path, max) } catch (error) { if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null; throw error } }
function inflateObject(bytes: Buffer): Buffer {
  const result = inflateSync(bytes, { maxOutputLength: 1_048_576, info: true }) as unknown as { buffer: Buffer; engine: { bytesWritten: number } }
  if (result.engine.bytesWritten !== bytes.length) throw new Error('Trailing compressed Git object data')
  return result.buffer
}
function directory(path: string): string {
  const real = realpathSync.native(path), stat = lstatSync(path)
  if (!stat.isDirectory() || stat.isSymbolicLink() || resolve(path) !== real) throw new Error('Git directory aliases and linked worktrees are unsupported')
  return real
}
function refName(input: string): string {
  if (!/^refs\/heads\/[A-Za-z0-9][A-Za-z0-9._/-]{0,200}$/u.test(input) || input.includes('..') || input.includes('//') || input.includes('@{') || input.endsWith('.')
    || input.split('/').some(part => !part || part.startsWith('.') || part.endsWith('.lock'))) throw new Error('Only exact ordinary branch refs are supported')
  return input
}
function readRef(gitDirectory: string, branch: string): string | null {
  refName(branch)
  let current = gitDirectory
  for (const part of branch.split('/').slice(0, -1)) {
    current = join(current, part)
    try { directory(current) } catch (error) { if ((error as NodeJS.ErrnoException).code === 'ENOENT') break; throw error }
  }
  const loose = optional(join(gitDirectory, branch), 128)
  if (loose) { const value = loose.toString('ascii').trim(); if (!oid.test(value)) throw new Error('Symbolic or invalid publication ref'); return value }
  const packed = optional(join(gitDirectory, 'packed-refs'), 262_144)?.toString('ascii') ?? ''
  const matches = packed.split('\n').filter(line => line.endsWith(' ' + branch))
  if (matches.length > 1) throw new Error('Ambiguous packed Git ref')
  if (!matches.length) return null
  const value = matches[0]!.split(' ')[0]!
  if (!oid.test(value)) throw new Error('Invalid packed Git ref')
  return value
}

/** Bounded local publication backend. Original repository config/hooks/filters never enter a Git process. */
export class GitExecutor {
  readonly version: string
  readonly #repositories = new Map<string, GitRepository>()
  readonly #plans = new WeakMap<GitPlan, { readonly objects: readonly { readonly oid: string; readonly bytes: Buffer }[] }>()
  readonly #used = new WeakSet<GitPlan>()
  #deadline = 0
  constructor(input: GitOptions, readonly launcher?: BwrapExecutorLauncher) {
    const config = JSON.parse(canonicalJson(input, 65_536)) as GitOptions
    if (!config.repositories.length || config.repositories.length > 16) throw new Error('Invalid Git repository budget')
    for (const repository of config.repositories) {
      const path = directory(repository.path)
      directory(join(path, '.git'))
      if (this.#repositories.has(path) || repository.remotes.length > 8 || new Set(repository.remotes.map(remote => remote.name)).size !== repository.remotes.length) throw new Error('Duplicate Git repository/remote or budget exceeded')
      const remotes = repository.remotes.map(remote => {
        if (!name.test(remote.name)) throw new Error('Invalid Git remote identity')
        return Object.freeze({ name: remote.name, directory: directory(remote.directory) })
      })
      this.#repositories.set(path, Object.freeze({ path, remotes: Object.freeze(remotes) }))
    }
    this.version = digestJson([...this.#repositories.values()])
  }
  async probe(signal?: AbortSignal): Promise<void> { await new LinuxSandbox(new ResourceResolver('/'), '/usr/bin/bwrap', this.launcher).probe(signal) }
  #state(path: string, bare: boolean, selectedRef?: string): RepositoryState {
    const canonical = directory(path), gitDirectory = bare ? canonical : directory(join(canonical, '.git'))
    for (const forbidden of ['commondir', 'shallow', 'objects/info/alternates', 'objects/info/http-alternates']) if (optional(join(gitDirectory, forbidden), 65_536)) throw new Error('Git alternates, shallow or linked repositories are unsupported')
    const head = readFile(join(gitDirectory, 'HEAD'), 512).toString('ascii')
    const branch = selectedRef ?? refName(/^ref: (refs\/heads\/[^\r\n]+)\n?$/u.exec(head)?.[1] ?? '')
    const parent = readRef(gitDirectory, branch), index = bare ? null : optional(join(gitDirectory, 'index'), 2_097_152)
    if (index) validateIndex(index)
    const objects: { name: string; bytes: Buffer }[] = []
    let bytes = 0, nodes = 0
    const visit = (root: string, prefix: string): void => {
      for (const entry of readdirSync(root, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
        if (++nodes > 8192) throw new Error('Git object count budget exceeded')
        const relative = prefix + entry.name, target = join(root, entry.name)
        if (entry.isDirectory() && (prefix === '' && (/^[0-9a-f]{2}$/u.test(entry.name) || ['pack', 'info'].includes(entry.name)))) { directory(target); visit(target, relative + '/'); continue }
        if (prefix === 'info/' && ['packs', 'commit-graph'].includes(entry.name)) continue
        if (!entry.isFile() || !/^(?:[0-9a-f]{2}\/[0-9a-f]{38}|pack\/pack-[0-9a-f]{40}\.(?:pack|idx|rev))$/u.test(relative)) throw new Error('Unsupported Git object layout')
        const content = readFile(target, 16_777_216); bytes += content.length
        if (bytes > 33_554_432) throw new Error('Git object byte budget exceeded')
        objects.push({ name: relative, bytes: content })
      }
    }
    directory(join(gitDirectory, 'objects')); visit(join(gitDirectory, 'objects'), '')
    const identity = [canonical, gitDirectory].map(target => { const stat = statSync(target, { bigint: true }); return String(stat.dev) + ':' + stat.ino }).join('/')
    const configDigest = digestJson(optional(join(gitDirectory, 'config'), 65_536)?.toString('base64') ?? null)
    const body = { path: canonical, gitDirectory, identity, configDigest, head, branch, parent, index: index?.toString('base64') ?? null,
      objects: objects.map(object => ({ name: object.name, hash: createHash('sha256').update(object.bytes).digest('hex') })) }
    return { ...body, index, objects, digest: digestJson(body) }
  }
  #snapshot<T>(local: RepositoryState, remote: RepositoryState | null, use: (root: string) => T): T {
    const root = mkdtempSync(join(tmpdir(), 'ncc-git-snapshot-'))
    try {
      mkdirSync(join(root, 'objects')); mkdirSync(join(root, 'refs', 'heads'), { recursive: true })
      writeFileSync(join(root, 'HEAD'), local.head, { mode: 0o600 })
      writeFileSync(join(root, 'config'), '[core]\nrepositoryformatversion = 0\nbare = true\n[extensions]\n', { mode: 0o600 })
      if (local.index) writeFileSync(join(root, 'index'), local.index, { mode: 0o600 })
      if (local.parent) { mkdirSync(dirname(join(root, local.branch)), { recursive: true }); writeFileSync(join(root, local.branch), local.parent + '\n', { mode: 0o600 }) }
      for (const state of [local, ...(remote ? [remote] : [])]) for (const object of state.objects) {
        const target = join(root, 'objects', object.name)
        mkdirSync(dirname(target), { recursive: true })
        try { writeFileSync(target, object.bytes, { flag: 'wx', mode: 0o600 }) }
        catch (error) {
          if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error
          const existing = readFile(target, 16_777_216)
          if (existing.equals(object.bytes)) continue
          // Git object identity hashes the inflated header/content. Native Git and our
          // publisher may choose different zlib encodings for the same immutable object.
          // Compare bounded raw bytes AND their OID before merging duplicate loose names.
          let identical = false
          if (/^[0-9a-f]{2}\/[0-9a-f]{38}$/u.test(object.name)) {
            try {
              const first = inflateObject(existing)
              const second = inflateObject(object.bytes)
              identical = first.equals(second) && createHash('sha1').update(first).digest('hex') === object.name.replace('/', '')
            } catch { /* Invalid or oversized compressed objects remain rejected. */ }
          }
          if (!identical) throw new Error('Git object identity collision')
        }
      }
      return use(root)
    } finally {
      // Only this invocation's private directory is owned here. Neither plans nor execution retain it.
      // This also covers a partially constructed snapshot and a rejected Git command/content scan.
      rmSync(root, { recursive: true, force: true })
    }
  }
  #runBytes(snapshot: string, args: readonly string[], input?: string): Buffer {
    const remaining = this.#deadline - Date.now()
    if (remaining <= 0) throw new Error('Git planning deadline exceeded')
    const timeout = Math.min(5000, remaining)
    if (this.launcher && isBwrapSupervisorLauncher(this.launcher)) {
      const identity = statSync(snapshot, { bigint: true })
      const result = runSupervisedBwrapSync({ kind: 'git', snapshot, snapshotIdentity: { dev: String(identity.dev), ino: String(identity.ino) },
        args, inputBase64: Buffer.from(input ?? '', 'utf8').toString('base64'),
        timeoutMs: timeout, maxOutputBytes: 1_048_576 }, this.launcher, timeout + 5000)
      if (result.exitCode !== 0) throw new Error('Git command failed under the production supervisor')
      return result.stdout
    }
    return execFileSync(bwrapExecutable(this.launcher as BwrapLauncher | undefined), ['--unshare-all', '--unshare-user', '--die-with-parent', '--new-session', '--disable-userns', '--cap-drop', 'ALL', '--clearenv',
      '--ro-bind', '/usr', '/usr', '--symlink', 'usr/bin', '/bin', '--symlink', 'usr/lib', '/lib', '--symlink', 'usr/lib64', '/lib64', '--proc', '/proc', '--dev', '/dev',
      '--size', '16777216', '--tmpfs', '/tmp', '--dir', '/nonexistent', '--bind', snapshot, '/git', '--chdir', '/',
      '--setenv', 'PATH', '/usr/bin:/bin', '--setenv', 'HOME', '/nonexistent', '--setenv', 'GIT_CONFIG_NOSYSTEM', '1', '--setenv', 'GIT_CONFIG_GLOBAL', '/dev/null',
      '--setenv', 'GIT_NO_REPLACE_OBJECTS', '1', '--setenv', 'GIT_TERMINAL_PROMPT', '0', '--setenv', 'GIT_AUTHOR_NAME', 'NCC Agent', '--setenv', 'GIT_AUTHOR_EMAIL', 'agent@example.invalid',
      '--setenv', 'GIT_COMMITTER_NAME', 'NCC Agent', '--setenv', 'GIT_COMMITTER_EMAIL', 'agent@example.invalid',
      '--', '/usr/bin/git', '--git-dir=/git', '-c', 'core.hooksPath=/nonexistent', '-c', 'core.attributesFile=/dev/null', '-c', 'protocol.allow=never', ...args],
    { env: {}, input, timeout, maxBuffer: 1_048_576, stdio: ['pipe', 'pipe', 'pipe'] })
  }
  #run(snapshot: string, args: readonly string[], input?: string): string { return new TextDecoder('utf-8', { fatal: true }).decode(this.#runBytes(snapshot, args, input)) }
  plan(operation: GitOperation, raw: unknown, cwd: string): GitPlan {
    this.#deadline = Date.now() + 15_000
    const input = gitInputSchema.parse(raw), repository = directory(resolve(cwd, input.repository))
    const configured = this.#repositories.get(repository)
    if (!configured) throw new Error('Git repository is outside the host publication profile')
    if (operation === 'commit' ? !input.message || input.remote !== undefined || input.refspec !== undefined : input.message !== undefined) throw new Error('Git arguments do not match the operation')
    if (operation === 'status' && (input.remote !== undefined || input.refspec !== undefined)) throw new Error('Status cannot select a remote')
    const local = this.#state(repository, false)
    let remote: RepositoryState | null = null, remoteDirectory: string | null = null, refspec: string | null = null
    if (operation === 'push') {
      const destination = configured.remotes.find(remote => remote.name === input.remote)
      if (!destination || !input.refspec?.startsWith('HEAD:')) throw new Error('Push requires an exact configured remote and HEAD branch refspec')
      refspec = 'HEAD:' + refName(input.refspec.slice(5)); remoteDirectory = destination.directory
      remote = this.#state(remoteDirectory, true, refspec.slice(5))
      if (!local.parent) throw new Error('Cannot push an unborn branch')
    }
    return this.#snapshot(local, remote, snapshot => {
      // Only sanitized private objects/index/refs enter Git. Repository config, hooks and worktree are absent.
      this.#run(snapshot, ['fsck', '--full', '--strict', '--no-reflogs', '--no-dangling'])
      const tree = this.#run(snapshot, operation === 'push' ? ['rev-parse', local.parent! + '^{tree}'] : ['write-tree']).trim()
      if (!oid.test(tree)) throw new Error('Invalid Git tree identity')
      let commit = operation === 'push' ? local.parent : null
      if (operation === 'commit') commit = this.#run(snapshot, ['commit-tree', tree, ...(local.parent ? ['-p', local.parent] : [])], input.message! + '\n').trim()
      if (commit !== null && !oid.test(commit)) throw new Error('Invalid Git commit identity')
      if (operation === 'push' && remote!.parent) this.#run(snapshot, ['merge-base', '--is-ancestor', remote!.parent, commit!])
      const listing = this.#run(snapshot, ['ls-tree', '-rz', '--full-tree', tree]).split('\0').filter(Boolean)
      if (listing.length > 128) throw new Error('Git tree entry budget exceeded')
      let total = 0
      const entries = listing.map(line => {
        const match = /^(100644|100755) blob ([0-9a-f]{40})\t(.+)$/u.exec(line)
        if (!match || !match[3] || /[\u0000-\u001f\u007f]/u.test(match[3]) || match[3].split('/').some(part => !part || part === '.' || part === '..' || part.toLowerCase() === '.git')) throw new Error('Unsupported Git tree mode or path')
        const content = this.#run(snapshot, ['cat-file', 'blob', match[2]!])
        total += Buffer.byteLength(content)
        if (total > 262_144 || content.includes('\0') || Buffer.from(content).toString('utf8') !== content) throw new Error('Git publication requires bounded UTF-8 text blobs')
        return Object.freeze({ path: match[3]!, content })
    })
    const stagedSummary = local.parent ? this.#run(snapshot, ['diff-tree', '--no-commit-id', '--name-status', '-r', '--no-renames', local.parent, tree]) : entries.map(entry => 'A\t' + entry.path).join('\n')
    const objects: { oid: string; bytes: Buffer }[] = [], publication: string[] = []
    const trees = new Map<string, { name: string; oid: string; directory: boolean }[]>(), roots = new Set<string>()
    const blobs: Record<string, string> = Object.create(null) as Record<string, string>
    const historicalFiles: { readonly path: string; readonly blob: string }[] = []
    if (commit) {
      const ids = this.#run(snapshot, ['rev-list', '--objects', '--no-object-names', commit]).trim().split('\n')
      if (ids.length > 512 || ids.some(id => !oid.test(id))) throw new Error('Git reachable object budget exceeded')
      const batch = this.#runBytes(snapshot, ['cat-file', '--batch'], ids.join('\n') + '\n')
      let offset = 0, total = 0
      for (const id of ids) {
        const end = batch.indexOf(10, offset), header = batch.subarray(offset, end).toString('ascii'), match = /^([0-9a-f]{40}) (blob|tree|commit) ([0-9]+)$/u.exec(header)
        if (end < 0 || !match || match[1] !== id) throw new Error('Git object batch identity mismatch')
        const size = Number(match[3]), content = batch.subarray(end + 1, end + 1 + size)
        offset = end + 1 + size + 1; total += content.length
        if (!Number.isSafeInteger(size) || size > 262_144 || total > 524_288 || content.length !== size || batch[offset - 1] !== 10) throw new Error('Git reachable content budget exceeded')
        const raw = Buffer.concat([Buffer.from(match[2]! + ' ' + size + '\0'), content])
        if (createHash('sha1').update(raw).digest('hex') !== id) throw new Error('Git object hash mismatch')
        if (match[2] === 'tree') {
          let entryOffset = 0
          const children: { name: string; oid: string; directory: boolean }[] = []
          while (entryOffset < content.length) {
            const zero = content.indexOf(0, entryOffset)
            if (zero < 0 || zero + 21 > content.length) throw new Error('Malformed historical Git tree')
            const entry = new TextDecoder('utf-8', { fatal: true }).decode(content.subarray(entryOffset, zero))
            if (!/^(?:40000|100644|100755) [^/\u0000-\u001f\u007f]+$/u.test(entry)) throw new Error('Historical symlink, submodule or non-text tree name unsupported')
            const separator = entry.indexOf(' '), name = entry.slice(separator + 1)
            if (name === '.' || name === '..' || name.toLowerCase() === '.git') throw new Error('Invalid historical Git path')
            children.push({ name, oid: content.subarray(zero + 1, zero + 21).toString('hex'), directory: entry.startsWith('40000 ') })
            publication.push(entry)
            entryOffset = zero + 21
          }
          trees.set(id, children)
        } else {
          const text = new TextDecoder('utf-8', { fatal: true }).decode(content)
          if (text.includes('\0')) throw new Error('Binary historical Git content unsupported')
          if (match[2] === 'blob') blobs[id] = text
          else {
            const root = /^tree ([0-9a-f]{40})\n/u.exec(text)?.[1]
            if (!root) throw new Error('Invalid historical Git commit tree')
            roots.add(root)
          }
          publication.push(text)
        }
        objects.push({ oid: id, bytes: deflateSync(raw) })
        publication.push(raw.toString('base64'))
      }
      if (offset !== batch.length) throw new Error('Git object batch has extra bytes')
    }
    // rev-list object names are only hints: the same blob/tree can have multiple historical paths.
    // Walk every distinct commit root with each complete prefix, preserving alias paths too.
    let pathBytes = 0, visits = 0
    const paths = new Set<string>()
    const walk = (tree: string, prefix: string, ancestry: ReadonlySet<string>): void => {
      if (++visits > 4096 || ancestry.has(tree) || ancestry.size >= 64) throw new Error('Git historical tree traversal budget exceeded')
      const children = trees.get(tree)
      if (!children) throw new Error('Missing historical Git tree')
      for (const child of children) {
        const path = prefix + child.name
        if (Buffer.byteLength(path) > 4096) throw new Error('Historical Git path byte budget exceeded')
        if (child.directory) walk(child.oid, path + '/', new Set([...ancestry, tree]))
        else {
          if (!Object.hasOwn(blobs, child.oid)) throw new Error('Missing historical Git blob')
          const key = child.oid + ':' + path
          if (paths.has(key)) continue
          paths.add(key); pathBytes += Buffer.byteLength(key)
          if (paths.size > 2048 || pathBytes > 262_144) throw new Error('Git historical path budget exceeded')
          historicalFiles.push(Object.freeze({ path, blob: child.oid }))
        }
      }
    }
    for (const root of roots) walk(root, '', new Set())
    const plan: GitPlan = Object.freeze({ operation, repository, branch: local.branch, parent: local.parent, tree, commit, message: input.message ?? null,
      remote: input.remote ?? null, remoteDirectory, refspec, remoteOld: remote?.parent ?? null, localDigest: local.digest, remoteDigest: remote?.digest ?? null,
      profileVersion: this.version, entries: Object.freeze(entries), stagedSummary, publication: Object.freeze(publication),
      historicalFiles: Object.freeze(historicalFiles), blobs: Object.freeze(blobs) })
    this.#plans.set(plan, { objects }); return plan
    })
  }
  binding(plan: GitPlan): unknown {
    const original = this.#plans.get(plan)
    if (!original || this.#used.has(plan) || plan.profileVersion !== this.version) throw new Error('Git plan is foreign or already consumed')
    const local = this.#state(plan.repository, false), remote = plan.remoteDirectory ? this.#state(plan.remoteDirectory, true, plan.refspec!.slice(5)) : null
    return { plan, localDigest: local.digest, remoteDigest: remote?.digest ?? null }
  }
  execute(plan: GitPlan, signal: AbortSignal): GitResult {
    signal.throwIfAborted()
    const admitted = this.#plans.get(plan)
    if (!admitted || this.#used.has(plan) || plan.profileVersion !== this.version) throw new Error('Git plan is foreign or already consumed')
    const local = this.#state(plan.repository, false), remote = plan.remoteDirectory ? this.#state(plan.remoteDirectory, true, plan.refspec!.slice(5)) : null
    if (local.digest !== plan.localDigest || (remote?.digest ?? null) !== plan.remoteDigest) throw new Error('Git repository/index/config/ref/remote changed after admission')
    this.#used.add(plan)
    if (plan.operation !== 'status') {
      const destination = plan.operation === 'commit' ? local.gitDirectory : remote!.gitDirectory, branch = plan.operation === 'commit' ? plan.branch : plan.refspec!.slice(5)
      const expected = plan.operation === 'commit' ? plan.parent : plan.remoteOld
      this.#publish(admitted.objects, destination, branch, expected, plan.commit!, signal)
    }
    return { operation: plan.operation, repository: plan.repository, branch: plan.branch, tree: plan.tree, commit: plan.commit, remote: plan.remote, refspec: plan.refspec,
      previous: plan.operation === 'push' ? plan.remoteOld : plan.parent, isolation: 'linux-bwrap-private-git-snapshot', stagedSummary: plan.stagedSummary }
  }
  #publish(objects: readonly { readonly oid: string; readonly bytes: Buffer }[], destination: string, branch: string, expected: string | null, commit: string, signal: AbortSignal): void {
    const target = join(destination, branch), parent = dirname(target)
    // Only an already existing ref parent is writable; no recursive directory effects during publication.
    directory(parent)
    const parentFd = openSync(parent, constants.O_RDONLY | constants.O_DIRECTORY | constants.O_NOFOLLOW)
    let lockFd: number | undefined
    try {
      const pinned = fstatSync(parentFd, { bigint: true }), live = statSync(parent, { bigint: true })
      if (pinned.dev !== live.dev || pinned.ino !== live.ino || readRef(destination, branch) !== expected) throw new Error('Git publication ref changed')
      const pinnedTarget = '/proc/self/fd/' + parentFd + '/' + target.slice(parent.length + 1), lock = pinnedTarget + '.lock'
      lockFd = openSync(lock, constants.O_CREAT | constants.O_EXCL | constants.O_WRONLY | constants.O_NOFOLLOW, 0o600)
      // Import immutable snapshot objects; no remote receive hook, helper or repository config is executed.
      for (const object of objects) {
        signal.throwIfAborted()
        const objectDirectory = join(destination, 'objects', object.oid.slice(0, 2))
        try { mkdirSync(objectDirectory, { mode: 0o700 }) } catch (error) { if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error }
        directory(objectDirectory)
        const fd = openSync(objectDirectory, constants.O_RDONLY | constants.O_DIRECTORY | constants.O_NOFOLLOW)
        try {
          const path = '/proc/self/fd/' + fd + '/' + object.oid.slice(2)
          try { writeFileSync(path, object.bytes, { flag: 'wx', mode: 0o444 }) }
          catch (error) { if ((error as NodeJS.ErrnoException).code !== 'EEXIST'
            || !inflateObject(readFile(path, 16_777_216)).equals(inflateObject(object.bytes))) throw new Error('Git object changed during import') }
        } finally { closeSync(fd) }
      }
      signal.throwIfAborted()
      if (readRef(destination, branch) !== expected) throw new Error('Git publication lost compare-and-swap')
      const finalParent = statSync(parent, { bigint: true })
      if (finalParent.dev !== pinned.dev || finalParent.ino !== pinned.ino) throw new Error('Git publication parent changed')
      writeFileSync(lockFd, commit + '\n')
      closeSync(lockFd); lockFd = undefined
      renameSync(lock, pinnedTarget)
    } finally {
      if (lockFd !== undefined) closeSync(lockFd)
      closeSync(parentFd)
      // A failed publication may leave imported objects and a .lock; preserve evidence, never silently roll back.
    }
  }
}

function validateIndex(index: Buffer): void {
  if (index.length < 32 || index.toString('ascii', 0, 4) !== 'DIRC' || ![2, 3].includes(index.readUInt32BE(4)) || index.readUInt32BE(8) > 256) throw new Error('Unsupported Git index version or entry budget')
  const hash = createHash('sha1').update(index.subarray(0, -20)).digest()
  if (!hash.equals(index.subarray(-20))) throw new Error('Git index checksum mismatch')
  let offset = 12
  for (let i = 0; i < index.readUInt32BE(8); i++) {
    const start = offset
    if (offset + 62 > index.length - 20) throw new Error('Truncated Git index')
    const flags = index.readUInt16BE(offset + 60)
    if (flags & 0xc000) throw new Error('Extended/assume-valid Git indexes are unsupported')
    offset = index.indexOf(0, offset + 62)
    if (offset < 0) throw new Error('Unterminated Git index path')
    offset = start + Math.ceil((offset + 1 - start) / 8) * 8
  }
  while (offset < index.length - 20) {
    if (offset + 8 > index.length - 20) throw new Error('Truncated Git index extension')
    const signature = index.toString('ascii', offset, offset + 4), size = index.readUInt32BE(offset + 4)
    if (!['TREE', 'REUC'].includes(signature) || offset + 8 + size > index.length - 20) throw new Error('Split, sparse or unknown Git index extension')
    offset += 8 + size
  }
  if (offset !== index.length - 20) throw new Error('Invalid Git index length')
}
