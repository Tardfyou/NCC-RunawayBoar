import { createHash } from 'node:crypto'
import { execFileSync, spawn, type ChildProcess } from 'node:child_process'
import { lstatSync, readFileSync, realpathSync } from 'node:fs'
import { join } from 'node:path'
import { packageDirectory } from '../ingress/document.js'
import type { BwrapLauncher } from './launcher.js'

const python = '/usr/bin/python3'
const scriptName = 'production-bwrap.py'
const maximumResponseBytes = 2_000_000

export interface BwrapSupervisorLauncher {
  readonly scriptPath: string
  readonly scriptSha256: string
  readonly bwrapSha256: string
  readonly endpoint: string
}

export type BwrapExecutorLauncher = BwrapLauncher | BwrapSupervisorLauncher

export function isBwrapSupervisorLauncher(launcher: BwrapExecutorLauncher): launcher is BwrapSupervisorLauncher {
  return 'scriptPath' in launcher
}

export interface BwrapSupervisorOptions {
  readonly scratchRoot: string
  readonly readRoots: readonly string[]
  readonly writeRoots: readonly string[]
  readonly targetRoots: readonly string[]
  readonly requireTaskAttestation?: boolean
}

export interface BwrapSupervisor {
  readonly launcher: BwrapSupervisorLauncher
  registerTask(pid: number): Promise<void>
  close(): Promise<void>
}

export interface SupervisedBwrapReply {
  readonly exitCode: number
  readonly stdout: Buffer
  readonly stderr: Buffer
  readonly attested?: boolean
}

export type SupervisedBwrapRequest =
  | { readonly kind: 'attest' }
  | { readonly kind: 'probe' }
  | { readonly kind: 'shell'; readonly command: string; readonly cwd: string;
      readonly files: readonly { readonly source: string; readonly targets: readonly string[]; readonly writable: boolean; readonly fdIndex: number }[];
      readonly timeoutMs: number; readonly maxOutputBytes: number }
  | { readonly kind: 'git'; readonly snapshot: string; readonly snapshotIdentity: { readonly dev: string; readonly ino: string };
      readonly args: readonly string[]; readonly inputBase64: string;
      readonly timeoutMs: number; readonly maxOutputBytes: number }

interface WireReply {
  readonly ok: boolean
  readonly error?: string
  readonly attested?: boolean
  readonly exitCode?: number
  readonly stdoutBase64?: string
  readonly stderrBase64?: string
}

function sha256(path: string): string {
  return createHash('sha256').update(readFileSync(path)).digest('hex')
}

function helperPath(): string {
  const path = join(packageDirectory(), 'scripts', scriptName)
  if (realpathSync.native(path) !== path) throw new Error('Supervisor helper path is not canonical')
  return path
}

function parseReply(raw: Buffer, expectAttestation = false): SupervisedBwrapReply {
  if (raw.length > maximumResponseBytes) throw new Error('Bubblewrap supervisor response exceeded its limit')
  let value: WireReply
  try { value = JSON.parse(raw.toString('utf8')) as WireReply }
  catch { throw new Error('Bubblewrap supervisor returned an invalid response') }
  if (!value || typeof value !== 'object' || typeof value.ok !== 'boolean') throw new Error('Bubblewrap supervisor returned an invalid response')
  if (!value.ok) throw new Error('Bubblewrap supervisor refused the request (' + (['request-frame', 'binary-identity', 'request-validation', 'probe-validation', 'shell-validation', 'git-validation', 'attestation-validation', 'bwrap-execution', 'response-frame'].includes(value.error ?? '') ? value.error : 'unknown') + ')')
  if (!Number.isSafeInteger(value.exitCode) || value.exitCode! < 0 || typeof value.stdoutBase64 !== 'string' || typeof value.stderrBase64 !== 'string') {
    throw new Error('Bubblewrap supervisor returned an invalid response')
  }
  if (expectAttestation ? value.attested !== true : value.attested !== undefined) throw new Error('Bubblewrap supervisor returned an invalid response')
  const stdout = Buffer.from(value.stdoutBase64, 'base64'), stderr = Buffer.from(value.stderrBase64, 'base64')
  if (stdout.toString('base64') !== value.stdoutBase64 || stderr.toString('base64') !== value.stderrBase64) throw new Error('Bubblewrap supervisor returned invalid output')
  return { exitCode: value.exitCode!, stdout, stderr, ...(expectAttestation ? { attested: true } : {}) }
}

function validateLauncher(launcher: BwrapSupervisorLauncher): string {
  const path = helperPath()
  if (launcher.scriptPath !== path || !/^[a-f0-9]{64}$/u.test(launcher.scriptSha256) || sha256(path) !== launcher.scriptSha256
    || !/^[a-f0-9]{64}$/u.test(launcher.bwrapSha256) || !launcher.endpoint.startsWith('/') || Buffer.byteLength(launcher.endpoint) > 100) {
    throw new Error('Bubblewrap supervisor identity changed')
  }
  const endpoint = lstatSync(launcher.endpoint)
  if (!endpoint.isSocket() || endpoint.uid !== process.getuid?.() || (endpoint.mode & 0o077) !== 0) throw new Error('Bubblewrap supervisor endpoint is not private')
  return path
}

function requestBytes(request: SupervisedBwrapRequest): Buffer {
  const bytes = Buffer.from(JSON.stringify(request), 'utf8')
  if (bytes.length > 1_500_000) throw new Error('Bubblewrap supervisor request exceeded its limit')
  return bytes
}

export async function runSupervisedBwrap(request: SupervisedBwrapRequest, launcher: BwrapSupervisorLauncher,
  descriptors: readonly number[] = [], options: { readonly signal?: AbortSignal; readonly timeoutMs: number } ): Promise<SupervisedBwrapReply> {
  const script = validateLauncher(launcher), input = requestBytes(request)
  if (!Number.isSafeInteger(options.timeoutMs) || options.timeoutMs < 1 || options.timeoutMs > 65_000) throw new Error('Invalid supervisor client timeout')
  options.signal?.throwIfAborted()
  const expectedDescriptors = request.kind === 'shell' ? request.files.length : 0
  if (descriptors.length !== expectedDescriptors || descriptors.length > 128) throw new Error('Bubblewrap supervisor descriptor count mismatch')
  return await new Promise<SupervisedBwrapReply>((resolve, reject) => {
    const child = spawn(python, [script, '--client', launcher.endpoint], {
      env: { PATH: '/usr/bin:/bin', LANG: 'C.UTF-8' },
      stdio: ['pipe', 'pipe', 'ignore', ...descriptors],
    })
    const output: Buffer[] = []
    let size = 0, failure: Error | undefined
    const stop = (error: Error) => { failure ??= error; child.kill('SIGKILL') }
    const abort = () => stop(new Error('Bubblewrap supervisor request cancelled'))
    const timer = setTimeout(() => stop(new Error('Bubblewrap supervisor client deadline exceeded')), options.timeoutMs)
    options.signal?.addEventListener('abort', abort, { once: true })
    if (options.signal?.aborted) abort()
    child.stdout!.on('data', (chunk: Buffer) => {
      size += chunk.length
      if (size > maximumResponseBytes) stop(new Error('Bubblewrap supervisor response exceeded its limit'))
      else output.push(chunk)
    })
    child.once('error', error => { failure ??= error })
    child.once('close', code => {
      clearTimeout(timer)
      options.signal?.removeEventListener('abort', abort)
      if (failure) { reject(failure); return }
      if (code !== 0 && !output.length) { reject(new Error('Bubblewrap supervisor client failed')); return }
      try { resolve(parseReply(Buffer.concat(output), request.kind === 'attest')) }
      catch (error) { reject(error) }
    })
    child.stdin!.end(input)
  })
}

export function runSupervisedBwrapSync(request: SupervisedBwrapRequest, launcher: BwrapSupervisorLauncher,
  timeoutMs: number): SupervisedBwrapReply {
  const script = validateLauncher(launcher), input = requestBytes(request)
  if (!Number.isSafeInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > 65_000) throw new Error('Invalid supervisor client timeout')
  let output: Buffer
  try {
    output = execFileSync(python, [script, '--client', launcher.endpoint], {
      env: { PATH: '/usr/bin:/bin', LANG: 'C.UTF-8' }, input, timeout: timeoutMs, maxBuffer: maximumResponseBytes, encoding: 'buffer',
    })
  } catch (error) {
    const bytes = (error as NodeJS.ErrnoException & { stdout?: Buffer }).stdout
    if (bytes?.length) return parseReply(Buffer.from(bytes), request.kind === 'attest')
    throw new Error('Bubblewrap supervisor client failed')
  }
  return parseReply(output, request.kind === 'attest')
}

export async function startProductionBwrapSupervisor(options: BwrapSupervisorOptions): Promise<BwrapSupervisor> {
  const scratchRoot = realpathSync.native(options.scratchRoot), scratchStat = lstatSync(scratchRoot)
  if (scratchRoot !== options.scratchRoot || !scratchStat.isDirectory() || scratchStat.isSymbolicLink()
    || (scratchStat.mode & 0o777) !== 0o700 || scratchStat.uid !== process.getuid?.()) throw new Error('Supervisor scratch root must be private and canonical')
  const canonicalRoots = (paths: readonly string[]) => [...new Set(paths.map(path => {
    const resolved = realpathSync.native(path), stat = lstatSync(resolved)
    if (resolved !== path || !stat.isDirectory() || stat.isSymbolicLink()) throw new Error('Supervisor scope roots must be canonical directories')
    return resolved
  }))]
  const readRoots = canonicalRoots(options.readRoots), writeRoots = canonicalRoots(options.writeRoots), targetRoots = canonicalRoots(options.targetRoots)
  for (const root of [...readRoots, ...writeRoots, ...targetRoots]) {
    const relative = root === scratchRoot || root.startsWith(scratchRoot + '/')
    const parent = scratchRoot.startsWith(root === '/' ? '/' : root + '/')
    if (relative || parent) throw new Error('Supervisor scratch root overlaps an Agent grant')
  }
  const endpoint = join(scratchRoot, 'ncc-bwrap.sock')
  if (Buffer.byteLength(endpoint) > 100) throw new Error('Supervisor socket path exceeds the Unix socket limit')
  const scriptPath = helperPath(), scriptSha256 = sha256(scriptPath), bwrapPath = '/usr/bin/bwrap'
  const bwrapSha256 = sha256(bwrapPath)
  const launcher = Object.freeze({ scriptPath, scriptSha256, bwrapSha256, endpoint })
  const child: ChildProcess = spawn(python, [scriptPath, '--serve', endpoint], {
    cwd: scratchRoot, env: { PATH: '/usr/bin:/bin', LANG: 'C.UTF-8' }, stdio: ['pipe', 'pipe', 'ignore'],
  })
  let childClosed = false
  const exited = new Promise<void>(resolve => child.once('close', () => { childClosed = true; resolve() }))
  let buffered = '', readyResolve: (() => void) | undefined, readyReject: ((error: Error) => void) | undefined
  const registrations = new Map<number, { resolve(): void; reject(error: Error): void; timer: NodeJS.Timeout }>()
  let taskRegistered = false
  const ready = new Promise<void>((resolve, reject) => { readyResolve = resolve; readyReject = reject })
  child.stdout!.on('data', (chunk: Buffer) => {
    buffered += chunk.toString('utf8')
    let newline: number
    while ((newline = buffered.indexOf('\n')) >= 0) {
      const line = buffered.slice(0, newline)
      buffered = buffered.slice(newline + 1)
      if (line === 'ready') readyResolve?.()
      else if (line.startsWith('registered:')) {
        const pid = Number(line.slice('registered:'.length)), pending = registrations.get(pid)
        if (pending) {
          clearTimeout(pending.timer); registrations.delete(pid); pending.resolve()
        }
      }
    }
  })
  const rejectPending = (error: Error) => {
    readyReject?.(error)
    for (const pending of registrations.values()) { clearTimeout(pending.timer); pending.reject(error) }
    registrations.clear()
  }
  child.once('error', () => rejectPending(new Error('Supervisor process failed to start')))
  child.once('close', () => rejectPending(new Error('Supervisor exited before becoming ready')))
  const config = JSON.stringify({ scratchRoot, readRoots, writeRoots, targetRoots, bwrapPath, bwrapSha256,
    requireTaskAttestation: options.requireTaskAttestation === true }) + '\n'
  child.stdin!.write(config)
  const timer = setTimeout(() => readyReject?.(new Error('Supervisor startup deadline exceeded')), 5000)
  try { await ready }
  catch (error) { child.kill('SIGKILL'); await exited; throw error }
  finally { clearTimeout(timer) }
  let closing: Promise<void> | undefined
  return {
    launcher,
    registerTask(pid) {
      if (options.requireTaskAttestation !== true || taskRegistered || !Number.isSafeInteger(pid) || pid < 2) {
        return Promise.reject(new Error('Invalid supervisor task registration'))
      }
      taskRegistered = true
      return new Promise<void>((resolve, reject) => {
        const timer = setTimeout(() => {
          registrations.delete(pid)
          reject(new Error('Supervisor task registration deadline exceeded'))
        }, 5000)
        registrations.set(pid, { resolve, reject, timer })
        child.stdin!.write(JSON.stringify({ kind: 'register-task', pid }) + '\n', error => {
          if (!error) return
          const pending = registrations.get(pid)
          if (pending) { clearTimeout(pending.timer); registrations.delete(pid); pending.reject(error) }
        })
      })
    },
    close() {
      if (closing) return closing
      closing = (async () => {
        if (!childClosed) child.stdin!.end()
        let timerId: NodeJS.Timeout | undefined
        await Promise.race([exited, new Promise<void>(resolve => { timerId = setTimeout(resolve, 5000) })])
        if (timerId) clearTimeout(timerId)
        if (!childClosed) { child.kill('SIGKILL'); await exited }
      })()
      return closing
    },
  }
}

export function productionBwrapLauncherFromEnvironment(env: NodeJS.ProcessEnv): BwrapSupervisorLauncher | undefined {
  const endpoint = env.NCC_BWRAP_ENDPOINT, scriptSha256 = env.NCC_BWRAP_SCRIPT_SHA256, bwrapSha256 = env.NCC_BWRAP_BINARY_SHA256
  if (endpoint === undefined && scriptSha256 === undefined && bwrapSha256 === undefined) return undefined
  if (!endpoint || !scriptSha256 || !bwrapSha256 || !env.TMPDIR || join(realpathSync.native(env.TMPDIR), 'ncc-bwrap.sock') !== endpoint) {
    throw new Error('Invalid trusted Bubblewrap supervisor configuration')
  }
  const launcher = Object.freeze({ scriptPath: helperPath(), scriptSha256, bwrapSha256, endpoint })
  validateLauncher(launcher)
  return launcher
}

export function attestProductionTaskFromEnvironment(env: NodeJS.ProcessEnv): BwrapSupervisorLauncher {
  const launcher = productionBwrapLauncherFromEnvironment(env)
  if (!launcher) throw new Error('Protected task launch attestation is required')
  const reply = runSupervisedBwrapSync({ kind: 'attest' }, launcher, 5000)
  if (reply.attested !== true) throw new Error('Protected task launch attestation failed')
  return launcher
}
