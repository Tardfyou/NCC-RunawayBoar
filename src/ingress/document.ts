import { spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import { constants, closeSync, existsSync, fstatSync, openSync, readFileSync, readlinkSync, readSync, statSync } from 'node:fs'
import { dirname, extname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { z } from 'zod'
import type { FileResource } from '../core/resources.js'
import { ResourceResolver } from '../core/resources.js'

const wheelDigest = 'eb049195e46f014fc155f566fa20e09d70d4646a9891164ac25fa0cbcfcdbcb5'
const parsedSchema = z.strictObject({ schemaVersion: z.literal(1), digest: z.string().regex(/^[a-f0-9]{64}$/u),
  fragments: z.array(z.strictObject({ kind: z.enum(['document', 'pdf-metadata']), locator: z.string().min(1).max(4096), text: z.string() })).max(128),
  isolation: z.strictObject({ net: z.string(), pid: z.string(), mnt: z.string(), noCapabilities: z.literal(true), routes: z.literal(0), hostHomeVisible: z.literal(false) }) })
export type ParsedDocument = Readonly<z.infer<typeof parsedSchema>>

export function packageDirectory(): string {
  let directory = dirname(fileURLToPath(import.meta.url))
  for (let depth = 0; depth < 6; depth++, directory = dirname(directory)) {
    const manifest = resolve(directory, 'package.json')
    if (existsSync(manifest) && JSON.parse(readFileSync(manifest, 'utf8')).name === '@ncc/runawayboar') return directory
  }
  throw new Error('Cannot locate the trusted parser package')
}

/** Byte/page/CPU/memory/output-bounded, no-network parser with only one input descriptor and pinned code. */
export class DocumentParser {
  readonly #worker: string
  readonly #wheel: string
  readonly #workerDigest: string
  readonly version: string
  constructor(readonly resources: ResourceResolver, assetsDirectory = packageDirectory(), readonly bubblewrapPath = '/usr/bin/bwrap') {
    if (!bubblewrapPath.startsWith('/') || bubblewrapPath.includes('\u0000')) throw new Error('Invalid document Bubblewrap path')
    this.#worker = resolve(assetsDirectory, 'scripts/parse-document.py')
    this.#wheel = resolve(assetsDirectory, 'vendor/python/pypdf-6.1.3-py3-none-any.whl')
    this.#workerDigest = hash(readFileSync(this.#worker))
    if (hash(readFileSync(this.#wheel)) !== wheelDigest) throw new Error('Pinned PDF wheel digest mismatch')
    this.version = 'bwrap-document-python/1:' + this.#workerDigest + ':' + wheelDigest
  }
  async parse(resource: FileResource, signal: AbortSignal): Promise<ParsedDocument> {
    if (!resource.exists || !resource.regular || resource.hardlinked) throw new Error('Document must be an existing singly linked regular file')
    const format = extname(resource.canonicalPath).toLowerCase()
    const kind = format === '.pdf' ? 'pdf' : format === '.docx' ? 'docx' : ['.txt', '.md', '.csv', '.xml', '.json'].includes(format) ? 'text' : undefined
    if (!kind) throw new Error('Unsupported document extension')
    signal.throwIfAborted()
    const fds: number[] = []
    const open = (path: string, limit: number) => {
      const fd = openSync(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK); fds.push(fd)
      const stat = fstatSync(fd)
      if (!stat.isFile() || stat.size > limit || stat.nlink !== 1) throw new Error('Parser input/code type or size exceeded')
      return fd
    }
    try {
      const input = open(resource.canonicalPath, 4_194_304), worker = open(this.#worker, 65_536), wheel = open(this.#wheel, 1_048_576)
      if (this.resources.file(resource.canonicalPath, '/').fingerprint !== resource.fingerprint) throw new Error('Document changed after admission')
      const pinned = fstatSync(input, { bigint: true }), current = statSync(resource.canonicalPath, { bigint: true })
      if (pinned.dev !== current.dev || pinned.ino !== current.ino || pinned.size !== current.size || pinned.mtimeNs !== current.mtimeNs || pinned.ctimeNs !== current.ctimeNs) throw new Error('Document descriptor differs from the admitted object')
      const digest = hash(readBounded(input, 4_194_304))
      if (hash(readBounded(worker, 65_536)) !== this.#workerDigest || hash(readBounded(wheel, 1_048_576)) !== wheelDigest) throw new Error('Parser code or dependency changed')
      const args = ['--unshare-all', '--unshare-user', '--die-with-parent', '--new-session', '--disable-userns', '--cap-drop', 'ALL', '--clearenv',
        '--ro-bind', '/usr', '/usr', '--symlink', 'usr/bin', '/bin', '--symlink', 'usr/lib', '/lib', '--symlink', 'usr/lib64', '/lib64', '--proc', '/proc', '--dev', '/dev',
        '--size', '8388608', '--tmpfs', '/tmp', '--ro-bind-fd', '3', '/input', '--ro-bind-fd', '4', '/parser.py', '--ro-bind-fd', '5', '/pypdf.whl',
        '--chdir', '/', '--', '/usr/bin/python3', '-I', '-B', '/parser.py', kind]
      const output = await new Promise<string>((resolveOutput, reject) => {
        const child = spawn(this.bubblewrapPath, args, { env: {}, stdio: ['ignore', 'pipe', 'pipe', ...fds] })
        const chunks: Buffer[] = []; let size = 0, failure: Error | undefined
        const stop = (message: string) => { failure ??= new Error(message); child.kill('SIGKILL') }
        const abort = () => stop('Document parser cancelled')
        const timer = setTimeout(() => stop('Document parser deadline exceeded'), 5000)
        signal.addEventListener('abort', abort, { once: true }); if (signal.aborted) abort()
        child.stdout!.on('data', (chunk: Buffer) => { size += chunk.length; if (size > 262_144) stop('Document output budget exceeded'); else chunks.push(chunk) })
        child.stderr!.on('data', (chunk: Buffer) => { size += chunk.length; if (size > 262_144) stop('Document diagnostic budget exceeded') })
        child.on('error', () => { failure ??= new Error('Document isolation unavailable') })
        child.on('close', code => {
          clearTimeout(timer); signal.removeEventListener('abort', abort)
          if (failure || code !== 0) reject(failure ?? new Error('Document parser rejected the input'))
          else {
            try { resolveOutput(new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(chunks))) }
            catch { reject(new Error('Document parser returned invalid UTF-8')) }
          }
        })
      })
      signal.throwIfAborted()
      const parsed = parsedSchema.parse(JSON.parse(output))
      if (parsed.digest !== digest || parsed.fragments.reduce((sum, item) => sum + Buffer.byteLength(item.text), 0) > 131_072) throw new Error('Document parsed bytes or source digest differ')
      for (const namespace of ['net', 'pid', 'mnt'] as const) if (parsed.isolation[namespace] === readlinkSync('/proc/self/ns/' + namespace)) throw new Error('Document namespace isolation did not hold')
      return parsed
    } finally { for (const fd of fds) closeSync(fd) }
  }
}
function hash(bytes: Uint8Array): string { return createHash('sha256').update(bytes).digest('hex') }
function readBounded(fd: number, maxBytes: number): Buffer {
  const bytes = Buffer.alloc(maxBytes + 1)
  let length = 0, count: number
  while (length <= maxBytes && (count = readSync(fd, bytes, length, maxBytes + 1 - length, null)) > 0) length += count
  if (length > maxBytes) throw new Error('Document or parser asset changed beyond its byte budget')
  return bytes.subarray(0, length)
}
