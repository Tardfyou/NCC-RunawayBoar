import { spawn } from 'node:child_process'
import { constants, closeSync, fstatSync, openSync, realpathSync, statSync, readlinkSync } from 'node:fs'
import { basename, dirname, isAbsolute, resolve } from 'node:path'
import type { FileResource } from '../core/resources.js'
import { ResourceResolver } from '../core/resources.js'
import { analyzeShell, type ShellAnalysis } from '../core/shell.js'
import { bwrapExecutable, type BwrapLauncher } from './launcher.js'
import { isBwrapSupervisorLauncher, runSupervisedBwrap, type BwrapExecutorLauncher } from './supervisor.js'

export interface SandboxFile { readonly resource: FileResource; readonly writable: boolean }
export interface SandboxPlan { readonly command: string; readonly cwd: string; readonly analysis: ShellAnalysis; readonly files: readonly SandboxFile[] }
export interface SandboxResult { readonly stdout: string; readonly stderr: string; readonly exitCode: number; readonly signal: string | null; readonly isolation: 'linux-bwrap-exact-files'; readonly created: readonly string[] }

const SHELL_RLIMITS = [
  ['Max cpu time', 10, 10, 'seconds'],
  ['Max file size', 67_108_864, 67_108_864, 'bytes'],
  ['Max core file size', 0, 0, 'bytes'],
  ['Max processes', 64, 64, 'processes'],
  ['Max open files', 256, 256, 'files'],
  ['Max address space', 2_147_483_648, 2_147_483_648, 'bytes'],
] as const

/** Exact regular files only. Directory-wide grants, network and Git need separate executors. */
export class LinuxSandbox {
  readonly executable: string
  constructor(readonly resources: ResourceResolver, executable = '/usr/bin/bwrap', readonly launcher?: BwrapExecutorLauncher) {
    this.executable = realpathSync.native(executable)
    if (this.executable !== '/usr/bin/bwrap' || !statSync(this.executable).isFile()) throw new Error('Pinned system Bubblewrap required')
  }
  plan(command: string, cwd: string): SandboxPlan {
    const canonicalCwd = realpathSync.native(cwd)
    const analysis = analyzeShell(command, { cwd: canonicalCwd, variables: { HOME: '/nonexistent', PATH: '/usr/bin:/bin', LANG: 'C.UTF-8', LC_ALL: 'C.UTF-8' } })
    if (!analysis.analyzable || analysis.dangerous) throw new Error('Shell command is dangerous or cannot be analyzed')
    if (analysis.actions.some(action => !['exec', 'fs.read', 'fs.write'].includes(action.kind))) throw new Error('Network and Git require their dedicated executors')
    if (analysis.commands.some(command => ['mkdir', 'mv'].includes(basename(command.executable)))) throw new Error('Directory creation and rename require dedicated filesystem adapters')
    const files = new Map<string, SandboxFile>()
    for (const action of analysis.actions) {
      if (action.kind === 'exec') continue
      if (!action.target || !isAbsolute(action.target)) throw new Error('Missing exact shell resource')
      const resource = this.resources.file(action.target, canonicalCwd)
      const writable = action.kind === 'fs.write'
      const previous = files.get(resource.canonicalPath)
      if ((resource.exists && !resource.regular) || (!resource.exists && !writable && !previous?.writable)) throw new Error('Shell mounts require regular files')
      if (writable && resource.forbiddenWrite) throw new Error('Sensitive or hardlinked shell write forbidden')
      if (!resource.exists && !statSync(dirname(resource.canonicalPath)).isDirectory()) throw new Error('Shell output requires an existing parent')
      if (['/proc', '/dev', '/usr', '/bin', '/lib', '/lib64'].some(path => resource.canonicalPath === path || resource.canonicalPath.startsWith(path + '/'))) throw new Error('Shell resources cannot replace runtime mounts')
      files.set(resource.canonicalPath, { resource, writable: writable || previous?.writable === true })
    }
    if (files.size > 128) throw new Error('Shell file mount budget exceeded')
    return Object.freeze({ command, cwd: canonicalCwd, analysis, files: Object.freeze([...files.values()]) })
  }

  /** Kernel namespace probe. No command fallback is permitted if Bubblewrap cannot start. */
  async probe(signal?: AbortSignal): Promise<void> {
    const host = Object.fromEntries(['net', 'pid', 'mnt'].map(kind => [kind, readlinkSync('/proc/self/ns/' + kind)]))
    const result = await this.#execute(this.plan('true', '/'), { ...(signal ? { signal } : {}), timeoutMs: 5000 }, true)
    if (result.exitCode !== 0) throw new Error('Bubblewrap isolation probe failed')
    const observed = JSON.parse(result.stdout) as { net: string; pid: string; mnt: string; hostHomeVisible: boolean; noCapabilities: boolean; defaultRoutes: number; limits: string }
    const observedLimits = observed.limits.split(/\r?\n/u).map(line => line.trim().replace(/\s+/gu, ' '))
    const limitsMatch = SHELL_RLIMITS.every(([name, soft, hard, units]) => observedLimits.includes(`${name} ${soft} ${hard} ${units}`))
    if (['net', 'pid', 'mnt'].some(kind => observed[kind as 'net' | 'pid' | 'mnt'] === host[kind]) || observed.hostHomeVisible || !observed.noCapabilities || observed.defaultRoutes !== 0 || !limitsMatch) throw new Error('Kernel isolation probe did not establish required boundaries')
  }

  async execute(plan: SandboxPlan, options: { readonly signal?: AbortSignal; readonly timeoutMs?: number; readonly maxOutputBytes?: number } = {}): Promise<SandboxResult> {
    return this.#execute(plan, options, false)
  }

  async #execute(plan: SandboxPlan, options: { readonly signal?: AbortSignal; readonly timeoutMs?: number; readonly maxOutputBytes?: number }, kernelProbe: boolean): Promise<SandboxResult> {
    const timeoutMs = options.timeoutMs ?? 10_000, maxOutputBytes = options.maxOutputBytes ?? 131_072
    if (!Number.isSafeInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > 60_000 || !Number.isSafeInteger(maxOutputBytes) || maxOutputBytes < 1 || maxOutputBytes > 262_144) throw new Error('Invalid sandbox resource budget')
    options.signal?.throwIfAborted()
    // Recompute from command and the actual filesystem, rather than trusting a caller-supplied analysis.
    const current = this.plan(plan.command, plan.cwd)
    if (JSON.stringify(current) !== JSON.stringify(plan)) throw new Error('Shell target changed after admission')
    const launchExecutable = this.launcher && isBwrapSupervisorLauncher(this.launcher) ? undefined : bwrapExecutable(this.launcher as BwrapLauncher | undefined)
    const fds: number[] = [], mountFds: number[] = [], created: string[] = [], parents = new Map<string, number>()
    const args = ['--unshare-all', '--unshare-user', '--die-with-parent', '--new-session', '--disable-userns', '--cap-drop', 'ALL', '--clearenv',
      '--ro-bind', '/usr', '/usr', '--symlink', 'usr/bin', '/bin', '--symlink', 'usr/sbin', '/sbin',
      '--symlink', 'usr/lib', '/lib', '--symlink', 'usr/lib64', '/lib64', '--proc', '/proc', '--dev', '/dev',
      '--size', '16777216', '--tmpfs', '/tmp', '--dir', '/nonexistent',
      '--setenv', 'PATH', '/usr/bin:/bin', '--setenv', 'HOME', '/nonexistent', '--setenv', 'LANG', 'C.UTF-8', '--setenv', 'LC_ALL', 'C.UTF-8']
    try {
      // Pin and verify every output parent before creating anything; our own creations change directory metadata.
      for (const { resource } of current.files) {
        if (resource.exists) continue
        const parentPath = dirname(resource.canonicalPath)
        let parent = parents.get(parentPath)
        if (parent === undefined) {
          parent = openSync(parentPath, constants.O_RDONLY | constants.O_DIRECTORY | constants.O_NOFOLLOW)
          parents.set(parentPath, parent)
        }
        const pinned = fstatSync(parent, { bigint: true }), live = statSync(parentPath, { bigint: true })
        if (pinned.dev !== live.dev || pinned.ino !== live.ino || this.resources.file(resource.canonicalPath, current.cwd).fingerprint !== resource.fingerprint) throw new Error('Shell output parent changed')
      }
      for (const entry of current.files) {
        const resource = entry.resource
        let fd: number
        if (resource.exists) {
          fd = openSync(resource.canonicalPath, (entry.writable ? constants.O_RDWR : constants.O_RDONLY) | constants.O_NOFOLLOW | constants.O_NONBLOCK)
          fds.push(fd)
          const pinned = fstatSync(fd, { bigint: true }), live = statSync(resource.canonicalPath, { bigint: true })
          if (!pinned.isFile() || pinned.dev !== live.dev || pinned.ino !== live.ino || (entry.writable && pinned.nlink !== 1n)
            || this.resources.file(resource.canonicalPath, current.cwd).fingerprint !== resource.fingerprint) throw new Error('Shell file changed while pinning')
        } else {
          // Creation is an admitted effect, never part of planning or confirmation. The parent is pinned.
          const parentPath = dirname(resource.canonicalPath)
          const parent = parents.get(parentPath)!
          const pinned = fstatSync(parent, { bigint: true }), live = statSync(parentPath, { bigint: true })
          if (pinned.dev !== live.dev || pinned.ino !== live.ino) throw new Error('Shell output parent replaced')
          fd = openSync('/proc/self/fd/' + parent + '/' + basename(resource.canonicalPath), constants.O_CREAT | constants.O_EXCL | constants.O_RDWR | constants.O_NOFOLLOW, 0o600)
          fds.push(fd); created.push(resource.canonicalPath)
        }
        for (const target of new Set([resource.canonicalPath, resolve(resource.requestedPath)])) {
          // Bubblewrap consumes each mount descriptor. Pass a separate child descriptor for every alias.
          const childFd = 3 + mountFds.length
          mountFds.push(fd)
          args.push(entry.writable ? '--bind-fd' : '--ro-bind-fd', String(childFd), target)
        }
      }
      args.push('--dir', current.cwd, '--chdir', current.cwd, '--')
      if (kernelProbe) {
        // A fixed trusted probe, never model-selected executable code. Compare kernel namespace identities.
        args.push('/usr/bin/prlimit', '--cpu=10:10', '--as=2147483648:2147483648', '--nproc=64:64', '--fsize=67108864:67108864', '--nofile=256:256', '--core=0:0', '--', '/usr/bin/python3', '-I', '-S', '-c', `import os,json,re
print(json.dumps({
  **{kind:os.readlink('/proc/self/ns/'+kind) for kind in ['net','pid','mnt']},
  'hostHomeVisible':os.path.exists('/home'), 'noCapabilities':bool(re.search(r'^CapEff:\\s*0+$',open('/proc/self/status').read(),re.M)),
  'defaultRoutes':len(open('/proc/net/route').read().strip().splitlines()[1:]),
  'limits':open('/proc/self/limits').read()
}))`)
      } else args.push('/usr/bin/prlimit', '--cpu=10:10', '--as=2147483648:2147483648', '--nproc=64:64', '--fsize=67108864:67108864', '--nofile=256:256', '--core=0:0', '--', '/bin/bash', '--noprofile', '--norc', '-c', current.command)
      if (this.launcher && isBwrapSupervisorLauncher(this.launcher)) {
        const request = kernelProbe ? { kind: 'probe' as const }
          : { kind: 'shell' as const, command: current.command, cwd: current.cwd,
              files: current.files.map((entry, index) => ({ source: entry.resource.canonicalPath,
                targets: [...new Set([entry.resource.canonicalPath, resolve(entry.resource.requestedPath)])], writable: entry.writable, fdIndex: index })),
              timeoutMs, maxOutputBytes }
        const result = await runSupervisedBwrap(request, this.launcher, fds,
          { ...(options.signal ? { signal: options.signal } : {}), timeoutMs: timeoutMs + 5000 })
        return { stdout: result.stdout.toString('utf8'), stderr: result.stderr.toString('utf8'), exitCode: result.exitCode,
          signal: null, isolation: 'linux-bwrap-exact-files', created }
      }
      return await new Promise<SandboxResult>((resolveResult, reject) => {
        const child = spawn(launchExecutable!, args, { env: {}, stdio: ['ignore', 'pipe', 'pipe', ...mountFds], detached: true })
        const stdout: Buffer[] = [], stderr: Buffer[] = []
        let bytes = 0, failure: Error | undefined
        const stop = (error: Error) => { failure ??= error; child.kill('SIGKILL') }
        const abort = () => stop(new Error('Sandbox execution cancelled'))
        const timer = setTimeout(() => stop(new Error('Sandbox execution deadline exceeded')), timeoutMs)
        options.signal?.addEventListener('abort', abort, { once: true })
        if (options.signal?.aborted) abort()
        const collect = (chunks: Buffer[]) => (chunk: Buffer) => {
          bytes += chunk.byteLength
          if (bytes > maxOutputBytes) stop(new Error('Sandbox output budget exceeded'))
          else chunks.push(chunk)
        }
        child.stdout!.on('data', collect(stdout)); child.stderr!.on('data', collect(stderr))
        child.on('error', error => { failure ??= error })
        child.on('close', (code, signal) => {
          clearTimeout(timer); options.signal?.removeEventListener('abort', abort)
          if (failure) reject(failure)
          else resolveResult({ stdout: Buffer.concat(stdout).toString('utf8'), stderr: Buffer.concat(stderr).toString('utf8'), exitCode: code ?? -1,
            signal, isolation: 'linux-bwrap-exact-files', created })
        })
      })
    } finally { for (const fd of [...fds, ...parents.values()]) closeSync(fd) }
  }
}
