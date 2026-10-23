/** Host-only boundaries for the native Mac maintenance probe. No VM actions. */
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { createHash, randomUUID } from 'node:crypto'
import { lstatSync, mkdirSync, readFileSync, realpathSync, statfsSync, writeFileSync } from 'node:fs'
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path'
import { assertHostDirectory } from '../src/desktop/local-host.js'
import { assertLimaSocketPath } from '../src/desktop/local-paths.js'

const digest = (bytes: string | Buffer) => createHash('sha256').update(bytes).digest('hex')
export function insideMacProbe(path: string, parent: string) {
  const rel = relative(parent, path)
  return !!rel && rel !== '..' && !rel.startsWith('..' + sep) && !isAbsolute(rel)
}
export function probeFile(path: string, maximum = Number.MAX_SAFE_INTEGER) {
  assertHostDirectory(dirname(path))
  const stat = lstatSync(path, { bigint: true })
  assert(stat.isFile() && !stat.isSymbolicLink() && stat.nlink === 1n && stat.size <= BigInt(maximum))
  assert.equal(realpathSync.native(path), resolve(path))
  return stat
}
export function createMacProbeRoot(parent: string, name: string) {
  const base = assertHostDirectory(parent).directory
  assert(/^tm-[a-f0-9]{12}$/u.test(name))
  const directory = join(base, name)
  // Refuse long roots before any product preparation, using the production guard.
  assertLimaSocketPath(join(directory, 'l'))
  mkdirSync(directory, { mode: 0o700 }) // Exclusive; never adopt an old root.
  const root = assertHostDirectory(directory)
  assert.equal(Number(lstatSync(directory).mode & 0o777), 0o700)
  const markerPath = join(directory, 'owner.json'), body = JSON.stringify({ nonce: randomUUID(), directory })
  writeFileSync(markerPath, body, { flag: 'wx', mode: 0o600, flush: true })
  const marker = probeFile(markerPath)
  return { root, marker: { path: markerPath, sha256: digest(body), dev: String(marker.dev), ino: String(marker.ino) } }
}
export function checkMacProbeRoot(owned: ReturnType<typeof createMacProbeRoot>) {
  assert.deepEqual(assertHostDirectory(owned.root.directory), owned.root)
  assert.equal(Number(lstatSync(owned.root.directory).mode & 0o777), 0o700)
  const marker = probeFile(owned.marker.path, 8192)
  assert.equal(Number(marker.mode & 0o777n), 0o600)
  assert.equal(String(marker.dev), owned.marker.dev)
  assert.equal(String(marker.ino), owned.marker.ino)
  assert.equal(digest(readFileSync(owned.marker.path)), owned.marker.sha256)
}
export function sampleMacSpace(directory: string, requiredBytes: number) {
  assertHostDirectory(directory)
  assert(Number.isSafeInteger(requiredBytes) && requiredBytes >= 0)
  const stat = statfsSync(directory), availableBytes = stat.bavail * stat.bsize
  return { directory, volumeDevice: String(lstatSync(directory, { bigint: true }).dev), availableBytes, requiredBytes, passed: availableBytes >= requiredBytes }
}
export function assertMacGuestAbsent(directory: string) {
  const home = assertHostDirectory(join(directory, 'lima')).directory
  try { lstatSync(join(home, 'tianpeng')) }
  catch (error) { if ((error as NodeJS.ErrnoException).code === 'ENOENT') return; throw error }
  throw new Error('Guest directory or alias remains; removal is unconfirmed')
}
export type ProbeCommandRecord = { label: string; timeoutMs: number; exitCode: number | null; timedOut: boolean; stdoutBytes: number; stderrBytes: number }
/** Only the explicitly spawned client is killed. No raw argv/input/output enters records. */
export async function runMacProbeCommand(records: ProbeCommandRecord[], label: string, executable: string, args: string[], env: NodeJS.ProcessEnv, timeoutMs = 30000, input?: string) {
  assert(/^[a-z0-9-]+$/u.test(label))
  const record: ProbeCommandRecord = { label, timeoutMs, exitCode: null, timedOut: false, stdoutBytes: 0, stderrBytes: 0 }
  records.push(record)
  return await new Promise<{ code: number | null; text: string }>((resolve, reject) => {
    const child = spawn(executable, args, { env, stdio: ['pipe', 'pipe', 'pipe'] })
    const chunks: Buffer[] = []; let settled = false
    const finish = (error?: Error, code: number | null = null) => {
      if (settled) return
      settled = true; clearTimeout(timer); record.exitCode = code
      if (error) reject(error); else resolve({ code, text: Buffer.concat(chunks).toString('utf8') })
    }
    const timer = setTimeout(() => {
      record.timedOut = true; child.kill('SIGKILL')
      finish(new Error(label + ': client timeout; outcome unknown'))
    }, timeoutMs)
    child.stdout.on('data', (chunk: Buffer) => {
      record.stdoutBytes += chunk.length
      if (record.stdoutBytes > 2 * 1024 ** 2) { child.kill('SIGKILL'); finish(new Error(label + ': output limit')) }
      else chunks.push(chunk)
    })
    child.stderr.on('data', (chunk: Buffer) => { record.stderrBytes += chunk.length })
    child.stdin.on('error', () => {})
    child.once('error', () => finish(new Error(label + ': client unavailable')))
    child.once('close', code => finish(undefined, code))
    child.stdin.end(input)
  })
}
