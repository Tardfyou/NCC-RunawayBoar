import { createHash } from 'node:crypto'
import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process'
import { createServer, connect } from 'node:net'
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import type { SshConnection } from './contracts.js'
import { sshConnection } from './contracts.js'

const ownedTunnels = new Set<ChildProcessWithoutNullStreams>()
// Normal parent exit must not outpace the asynchronous TERM grace period.
// This one hook targets only children created here, including pending tunnels.
process.once('exit', () => {
  for (const child of ownedTunnels)
    if (child.pid && child.exitCode === null && child.signalCode === null)
      child.kill('SIGKILL')
})

export interface HostKey {
  algorithm: string
  fingerprint: string
  line: string
}
export class SshIdentityError extends Error {}
export function parseHostKeys(output: string): HostKey[] {
  if (Buffer.byteLength(output) > 32_768)
    throw new Error('主机密钥响应超过限制。')
  return output.split(/\r?\n/u).flatMap((line) => {
    if (!line || line.startsWith('#')) return []
    const fields = line.trim().split(/\s+/u)
    if (
      fields.length !== 3 ||
      !['ssh-ed25519', 'ecdsa-sha2-nistp256', 'ssh-rsa'].includes(fields[1]!) ||
      !/^[A-Za-z0-9+/]+={0,2}$/u.test(fields[2]!)
    )
      return []
    const decoded = Buffer.from(fields[2]!, 'base64')
    if (decoded.length < 16 || decoded.length > 8192) return []
    const length = decoded.readUInt32BE(0)
    if (length > 64 || decoded.subarray(4, 4 + length).toString() !== fields[1])
      return []
    return [
      {
        algorithm: fields[1]!,
        fingerprint:
          'SHA256:' +
          createHash('sha256')
            .update(decoded)
            .digest('base64')
            .replace(/=+$/u, ''),
        line
      }
    ]
  })
}
export function sshExecutable(command: 'ssh' | 'ssh-keyscan'): string {
  return process.platform === 'win32'
    ? join(
        process.env.SystemRoot ?? 'C:\\Windows',
        'System32',
        'OpenSSH',
        command + '.exe'
      )
    : '/usr/bin/' + command
}
async function captured(executable: string, args: string[]): Promise<string> {
  return new Promise((resolve, reject) => {
    const child = spawn(executable, args, {
      stdio: ['ignore', 'pipe', 'ignore'],
      windowsHide: true
    })
    let output = '',
      bytes = 0
    const timer = setTimeout(() => {
      child.kill()
      reject(new Error('SSH 主机检测超时。'))
    }, 12_000)
    child.stdout.on('data', (chunk) => {
      bytes += chunk.length
      if (bytes > 32_768) child.kill()
      else output += chunk.toString()
    })
    child.once('error', () => {
      clearTimeout(timer)
      reject(new Error('系统 OpenSSH 不可用。'))
    })
    child.once('close', (code) => {
      clearTimeout(timer)
      code === 0 && bytes <= 32_768
        ? resolve(output)
        : reject(new Error('无法读取 SSH 主机密钥。'))
    })
  })
}
export async function scanHost(input: SshConnection): Promise<HostKey[]> {
  const spec = sshConnection.parse(input)
  const keys = parseHostKeys(
    await captured(sshExecutable('ssh-keyscan'), [
      '-T',
      '5',
      '-p',
      String(spec.port),
      '-t',
      'ed25519,ecdsa,rsa',
      spec.host
    ])
  )
  if (!keys.length) throw new Error('服务器未返回可用主机密钥。')
  return keys
}
export function sshArguments(
  spec: SshConnection,
  localPort: number,
  knownHosts: string
): string[] {
  sshConnection.parse(spec)
  if (!Number.isSafeInteger(localPort) || localPort < 1024 || localPort > 65535)
    throw new Error('Invalid local port')
  // -o has its own config parser even when spawn receives a single argv item.
  // Keep the pinned file one literal path, including spaces and percent signs.
  if (/[\0\r\n]/u.test(knownHosts) || knownHosts.includes('${'))
    throw new Error('SSH 主机密钥保存路径包含不支持的字符。')
  const pinnedFile = '"' + knownHosts.replace(/%/gu, '%%').replace(/[\\"]/gu, '\\$&') + '"'
  return [
    '-F',
    'none',
    '-N',
    '-T',
    '-p',
    String(spec.port),
    '-l',
    spec.user,
    '-L',
    `127.0.0.1:${localPort}:127.0.0.1:${spec.remotePort}`,
    '-o',
    'StrictHostKeyChecking=yes',
    '-o',
    'UserKnownHostsFile=' + pinnedFile,
    '-o',
    'GlobalKnownHostsFile=' +
      (process.platform === 'win32' ? 'NUL' : '/dev/null'),
    '-o',
    'BatchMode=yes',
    '-o',
    'ForwardAgent=no',
    '-o',
    'ClearAllForwardings=no',
    '-o',
    'ExitOnForwardFailure=yes',
    '-o',
    'ServerAliveInterval=15',
    '-o',
    'ServerAliveCountMax=3',
    '-o',
    'ConnectTimeout=10',
    '-o',
    'ControlMaster=no',
    '-o',
    'ProxyCommand=none',
    '-o',
    'ProxyJump=none',
    '-o',
    'PermitLocalCommand=no',
    ...(spec.keyPath ? ['-o', 'IdentitiesOnly=yes', '-i', spec.keyPath] : []),
    '--',
    spec.host
  ]
}
export function trustHost(
  spec: SshConnection,
  key: HostKey,
  directory: string
) {
  const parsed = parseHostKeys(key.line)
  if (parsed.length !== 1 || parsed[0]!.fingerprint !== key.fingerprint)
    throw new Error('无效主机指纹。')
  const keyHost = key.line.trim().split(/\s+/u)[0]
  if (keyHost !== spec.host && keyHost !== `[${spec.host}]:${spec.port}`)
    throw new Error('主机密钥不属于此连接。')
  mkdirSync(directory, { recursive: true, mode: 0o700 })
  const path = join(directory, spec.id + '.known_hosts')
  try {
    const previous = readFileSync(path, 'utf8')
    if (previous.trim() !== key.line.trim())
      throw new Error('已保存的主机密钥发生变化；请先由管理员核验。')
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
    writeFileSync(path, key.line.trim() + '\n', { mode: 0o600, flag: 'wx' })
  }
}
export async function openTunnel(
  spec: SshConnection,
  directory: string,
  signal?: AbortSignal
): Promise<{
  port: number
  child: ChildProcessWithoutNullStreams
  close(): void
}> {
  signal?.throwIfAborted()
  const reserve = createServer()
  let port: number, abortReserve: (() => void) | undefined
  try {
    await new Promise<void>((resolve, reject) => {
      abortReserve = () => reject(signal?.reason ?? new Error('连接已取消。'))
      signal?.addEventListener('abort', abortReserve, { once: true })
      reserve.once('listening', resolve)
      reserve.once('error', reject)
      reserve.listen(0, '127.0.0.1')
    })
    signal?.throwIfAborted()
    port = (reserve.address() as { port: number }).port
  } finally {
    if (abortReserve) signal?.removeEventListener('abort', abortReserve)
    await new Promise<void>((resolve) => reserve.close(() => resolve()))
  }
  signal?.throwIfAborted()
  const child = spawn(
    sshExecutable('ssh'),
    sshArguments(spec, port, join(directory, spec.id + '.known_hosts')),
    { stdio: 'pipe', windowsHide: true, signal }
  )
  ownedTunnels.add(child)
  child.stdout.resume()
  let diagnostics = ''
  child.stderr.on('data', (bytes: Buffer) => {
    if (diagnostics.length < 8192)
      diagnostics += bytes.toString().slice(0, 8192 - diagnostics.length)
  })
  let exited = false, closed = false,
    forceKill: ReturnType<typeof setTimeout> | undefined
  const childClosed = new Promise<void>((resolve) => child.once('close', () => {
    closed = true
    ownedTunnels.delete(child)
    if (forceKill) clearTimeout(forceKill)
    resolve()
  }))
  const close = () => {
    if (closed) return
    child.kill()
    forceKill ??= setTimeout(() => { if (!closed) child.kill('SIGKILL') }, 500)
    forceKill.unref()
  }
  child.once('exit', () => {
    exited = true
  })
  child.on('error', () => {
    exited = true
  })
  try {
    for (let tries = 0; tries < 100; tries++) {
      signal?.throwIfAborted()
      if (
        exited &&
        /REMOTE HOST IDENTIFICATION HAS CHANGED|Host key verification failed/iu.test(
          diagnostics
        )
      )
        throw new SshIdentityError(
          'SSH 主机密钥不符，已停止自动连接。请与管理员重新核验。'
        )
      if (exited)
        throw new Error('SSH 连接失败。请核验主机密钥、账号与 SSH agent/密钥。')
      const ready = await new Promise<boolean>((resolve) => {
        const socket = connect({ port, host: '127.0.0.1', signal }),
          finish = (result: boolean) => {
            socket.destroy()
            resolve(result)
          }
        socket.setTimeout(100)
        socket.once('connect', () => finish(true))
        socket.once('error', () => finish(false))
        socket.once('timeout', () => finish(false))
      })
      signal?.throwIfAborted()
      if (ready)
        return {
          port,
          child,
          close
        }
      await delay(100, undefined, { signal })
    }
    throw new Error('SSH 隧道启动超时。')
  } catch (error) {
    const failure = signal?.aborted ? signal.reason : error
    close()
    try {
      await Promise.race([childClosed, delay(1500, undefined, { ref: false }).then(() => {
        throw new Error('SSH 子进程尚未确认退出。')
      })])
    } catch (cleanupError) {
      throw new AggregateError([failure, cleanupError], 'SSH 连接取消后尚未确认子进程退出。')
    }
    throw failure
  }
}
