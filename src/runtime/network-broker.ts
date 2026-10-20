import { createServer, createConnection, type Server, type Socket } from 'node:net'
import { lstatSync, realpathSync, unlinkSync } from 'node:fs'
import { basename, dirname, resolve } from 'node:path'
import { createHash, randomUUID, timingSafeEqual } from 'node:crypto'
import { chmod } from 'node:fs/promises'
import { z } from 'zod'
import { canonicalJson } from '../core/identity.js'
import { PinnedHttpTransport, httpInputSchema, type HttpInput, type HttpOptions, type HttpPlan, type HttpResponse, type HttpTransport } from './http.js'

const maximumFrameBytes = 1_048_576
const maximumPendingPlans = 128
const planLifetimeMs = 60_000
const channelSchema = z.enum(['model', 'network'])
const clientKeySchema = z.string().regex(/^[a-f0-9]{64}$/u)
const addressSchema = z.strictObject({ address: z.string().min(1).max(64), family: z.union([z.literal(4), z.literal(6)]) })
const requestSchema = z.discriminatedUnion('operation', [
  z.strictObject({ version: z.literal(1), clientKey: clientKeySchema, operation: z.literal('plan'), channel: channelSchema, input: httpInputSchema }),
  z.strictObject({ version: z.literal(1), clientKey: clientKeySchema, operation: z.literal('send'), channel: channelSchema, planId: z.string().uuid() }),
])
const responseSchema = z.strictObject({ url: z.string().max(16_384), status: z.number().int().min(0).max(999),
  headers: z.record(z.string(), z.string()), body: z.string().max(65_536), remoteAddress: z.string().max(64), bytes: z.number().int().min(0).max(65_536) })

type Channel = z.infer<typeof channelSchema>
type BrokerRequest = z.infer<typeof requestSchema>
interface BrokerReply { readonly ok: boolean; readonly value?: unknown; readonly error?: 'request-rejected' | 'transport-failed' | 'broker-closed' }
interface PendingPlan { readonly channel: Channel; readonly transport: PinnedHttpTransport; readonly plan: HttpPlan; readonly expiresAt: number }

function frame(value: unknown): Buffer {
  const payload = Buffer.from(JSON.stringify(value), 'utf8')
  if (payload.byteLength > maximumFrameBytes) throw new Error('Network broker frame exceeds its limit')
  const result = Buffer.allocUnsafe(payload.byteLength + 4)
  result.writeUInt32BE(payload.byteLength, 0)
  payload.copy(result, 4)
  return result
}

function parseFrame(payload: Buffer): unknown {
  try { return JSON.parse(payload.toString('utf8')) as unknown }
  catch { throw new Error('Network broker returned invalid JSON') }
}

function rpc(socketPath: string, request: unknown, signal: AbortSignal, timeoutMs: number): Promise<unknown> {
  signal.throwIfAborted()
  const bytes = frame(request)
  return new Promise((resolve, reject) => {
    const socket = createConnection(socketPath)
    let settled = false, received = Buffer.alloc(0), timer: NodeJS.Timeout
    const finish = (error?: Error, value?: unknown) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      signal.removeEventListener('abort', abort)
      socket.destroy()
      error ? reject(error) : resolve(value)
    }
    const abort = () => finish(signal.reason instanceof Error ? signal.reason : new Error('Network broker request aborted'))
    timer = setTimeout(() => finish(new Error('Network broker request timed out')), timeoutMs + 5_000)
    signal.addEventListener('abort', abort, { once: true })
    socket.once('connect', () => socket.write(bytes))
    socket.on('data', (chunk: Buffer) => {
      received = Buffer.concat([received, chunk])
      if (received.byteLength > maximumFrameBytes + 4) { finish(new Error('Network broker response exceeded its limit')); return }
      if (received.byteLength < 4) return
      const size = received.readUInt32BE(0)
      if (size > maximumFrameBytes) { finish(new Error('Network broker response exceeded its limit')); return }
      if (received.byteLength < size + 4) return
      if (received.byteLength !== size + 4) { finish(new Error('Network broker returned trailing data')); return }
      try { finish(undefined, parseFrame(received.subarray(4))) }
      catch (error) { finish(error as Error) }
    })
    socket.once('error', error => finish(error))
    socket.once('close', () => { if (!settled) finish(new Error('Network broker closed the connection')) })
    if (signal.aborted) abort()
  })
}

function brokerValue(value: unknown): unknown {
  const reply = z.strictObject({ ok: z.boolean(), value: z.unknown().optional(), error: z.string().optional() }).parse(value)
  if (!reply.ok) throw new Error('Network broker request failed (' + (reply.error === 'request-rejected' || reply.error === 'transport-failed' || reply.error === 'broker-closed' ? reply.error : 'unknown') + ')')
  if (!Object.hasOwn(reply, 'value')) throw new Error('Network broker response is missing a value')
  return reply.value
}

export class BrokeredHttpTransport implements HttpTransport {
  readonly #normalizer: PinnedHttpTransport
  readonly #clientKey: string
  readonly #issued = new WeakMap<HttpPlan, string>()
  readonly #used = new WeakSet<HttpPlan>()
  readonly version: string
  readonly timeoutMs: number
  readonly maxResponseBytes: number
  readonly maxRedirects: number

  constructor(readonly socketPath: string, readonly channel: Channel, options: HttpOptions = {}, clientKey: string) {
    if (!socketPath.startsWith('/') || socketPath.includes('\u0000')) throw new Error('Invalid network broker socket path')
    this.#clientKey = clientKeySchema.parse(clientKey)
    this.#normalizer = new PinnedHttpTransport(options)
    this.timeoutMs = this.#normalizer.timeoutMs
    this.maxResponseBytes = this.#normalizer.maxResponseBytes
    this.maxRedirects = this.#normalizer.maxRedirects
    this.version = createHash('sha256').update(canonicalJson({ channel, options, transport: 'host-network-broker/1' })).digest('hex')
  }

  normalize(input: unknown): HttpInput { return this.#normalizer.normalize(input) }
  outbound(input: HttpInput): unknown { return this.#normalizer.outbound(input) }

  async plan(input: HttpInput, signal: AbortSignal): Promise<HttpPlan> {
    const normalized = this.normalize(input)
    const value = brokerValue(await rpc(this.socketPath, { version: 1, clientKey: this.#clientKey,
      operation: 'plan', channel: this.channel, input: normalized }, signal, this.timeoutMs))
    const result = z.strictObject({ planId: z.string().uuid(), input: httpInputSchema, addresses: z.array(addressSchema).min(1).max(32) }).parse(value)
    if (canonicalJson(result.input) !== canonicalJson(normalized)) throw new Error('Network broker changed the admitted HTTP input')
    const plan = Object.freeze({ input: normalized, addresses: Object.freeze(result.addresses), transportVersion: this.version })
    this.#issued.set(plan, result.planId)
    return plan
  }

  async send(plan: HttpPlan, signal: AbortSignal): Promise<HttpResponse> {
    const planId = this.#issued.get(plan)
    if (!planId || this.#used.has(plan) || plan.transportVersion !== this.version) throw new Error('HTTP plan is foreign, changed or already used')
    signal.throwIfAborted()
    this.#used.add(plan)
    const value = brokerValue(await rpc(this.socketPath, { version: 1, clientKey: this.#clientKey,
      operation: 'send', channel: this.channel, planId }, signal, this.timeoutMs))
    const response = responseSchema.parse(value)
    if (response.bytes > this.maxResponseBytes || response.url !== plan.input.url || response.remoteAddress !== plan.addresses[0]?.address) {
      throw new Error('Network broker response differs from the admitted HTTP plan')
    }
    return Object.freeze({ ...response, headers: Object.freeze(response.headers) })
  }
}

export interface NetworkBrokerOptions {
  readonly socketPath: string
  readonly clientKey: string
  readonly modelEndpoint: string
  readonly modelTransport?: HttpOptions
  readonly networkTransport?: HttpOptions
  readonly networkMaximumOrigins?: readonly string[]
}

export interface NetworkBroker {
  readonly socketPath: string
  close(): Promise<void>
}

export async function startNetworkBroker(options: NetworkBrokerOptions): Promise<NetworkBroker> {
  const clientKey = clientKeySchema.parse(options.clientKey)
  const expectedClientKey = Buffer.from(clientKey, 'hex')
  if (!options.socketPath.startsWith('/') || options.socketPath.includes('\u0000') || Buffer.byteLength(options.socketPath) > 100
    || resolve(options.socketPath) !== options.socketPath || basename(options.socketPath) !== 'broker.sock') throw new Error('Invalid network broker socket path')
  const directory = dirname(options.socketPath), directoryStat = lstatSync(directory)
  if (!directoryStat.isDirectory() || directoryStat.isSymbolicLink() || (directoryStat.mode & 0o077) !== 0
    || directoryStat.uid !== process.getuid?.() || realpathSync.native(directory) !== directory) throw new Error('Network broker directory must be private and canonical')
  const modelUrl = new URL(options.modelEndpoint)
  if (modelUrl.href !== options.modelEndpoint || modelUrl.username || modelUrl.password || modelUrl.search || modelUrl.hash
    || !['https:', 'http:'].includes(modelUrl.protocol) || (modelUrl.protocol === 'http:' && !['127.0.0.1', '[::1]', 'localhost'].includes(modelUrl.hostname))) {
    throw new Error('Invalid pinned model endpoint for network broker')
  }
  if (options.networkTransport && !options.networkMaximumOrigins) throw new Error('Network broker requires a profile origin ceiling')
  if ((options.networkMaximumOrigins?.length ?? 0) > 128) throw new Error('Too many network broker origin ceilings')
  const networkMaximumOrigins = new Set((options.networkMaximumOrigins ?? []).map(value => {
    const url = new URL(value)
    if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.pathname !== '/' || url.search || url.hash) {
      throw new Error('Network broker ceilings must be exact HTTP origins')
    }
    return url.origin
  }))
  const routes = new Map<Channel, PinnedHttpTransport>([
    ['model', new PinnedHttpTransport({ ...options.modelTransport, maxRedirects: 0 })],
    ...(options.networkTransport ? [['network', new PinnedHttpTransport(options.networkTransport)] as const] : []),
  ])
  const pending = new Map<string, PendingPlan>()
  const active = new Set<AbortController>()
  const sockets = new Set<Socket>()
  let requestCount = 0, closed = false
  const server: Server = createServer(socket => {
    if (closed || sockets.size >= maximumPendingPlans) { socket.destroy(); return }
    sockets.add(socket)
    socket.on('error', () => { socket.destroy() })
    socket.setTimeout(10_000, () => socket.destroy())
    const controller = new AbortController()
    active.add(controller)
    let received = Buffer.alloc(0), handling = false, replied = false
    socket.once('close', () => {
      if (!replied) controller.abort(new Error('Network broker client disconnected'))
      active.delete(controller)
      sockets.delete(socket)
    })
    const reply = (value: BrokerReply) => {
      if (replied || socket.destroyed) return
      replied = true
      try { socket.end(frame(value)) }
      catch { socket.destroy() }
    }
    const handle = async (raw: unknown) => {
      const request = requestSchema.parse(raw) as BrokerRequest
      if (closed || ++requestCount > 4096) { reply({ ok: false, error: closed ? 'broker-closed' : 'request-rejected' }); return }
      if (!timingSafeEqual(Buffer.from(request.clientKey, 'hex'), expectedClientKey)) {
        reply({ ok: false, error: 'request-rejected' }); return
      }
      const transport = routes.get(request.channel)
      if (!transport) { reply({ ok: false, error: 'request-rejected' }); return }
      if (request.operation === 'plan') {
        const input = transport.normalize(request.input)
        if (request.channel === 'model' && (input.url !== modelUrl.href || input.method !== 'POST')) throw new Error('Model route differs from its configured endpoint')
        if (request.channel === 'network' && !networkMaximumOrigins.has(new URL(input.url).origin)) {
          throw new Error('Network origin exceeds the profile ceiling')
        }
        for (const [id, entry] of pending) if (entry.expiresAt < Date.now()) pending.delete(id)
        if (pending.size >= maximumPendingPlans) throw new Error('Too many pending network plans')
        const plan = await transport.plan(input, controller.signal)
        controller.signal.throwIfAborted()
        if (closed) throw new Error('Network broker closed during planning')
        const planId = randomUUID()
        pending.set(planId, { channel: request.channel, transport, plan, expiresAt: Date.now() + planLifetimeMs })
        reply({ ok: true, value: { planId, input: plan.input, addresses: plan.addresses } })
        return
      }
      const entry = pending.get(request.planId)
      if (!entry || entry.channel !== request.channel || entry.expiresAt < Date.now()) { pending.delete(request.planId); reply({ ok: false, error: 'request-rejected' }); return }
      pending.delete(request.planId)
      const response = await entry.transport.send(entry.plan, controller.signal)
      reply({ ok: true, value: response })
    }
    socket.on('data', (chunk: Buffer) => {
      if (handling || replied) { socket.destroy(); return }
      received = Buffer.concat([received, chunk])
      if (received.byteLength > maximumFrameBytes + 4) { reply({ ok: false, error: 'request-rejected' }); return }
      if (received.byteLength < 4) return
      const size = received.readUInt32BE(0)
      if (size > maximumFrameBytes) { reply({ ok: false, error: 'request-rejected' }); return }
      if (received.byteLength < size + 4) return
      if (received.byteLength !== size + 4) { reply({ ok: false, error: 'request-rejected' }); return }
      handling = true
      socket.setTimeout(65_000)
      try { void handle(parseFrame(received.subarray(4))).catch(() => reply({ ok: false, error: 'transport-failed' })) }
      catch { reply({ ok: false, error: 'request-rejected' }) }
    })
  })
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject)
    server.listen(options.socketPath, () => { server.removeListener('error', reject); resolve() })
  })
  let socketStat: ReturnType<typeof lstatSync>
  try {
    await chmod(options.socketPath, 0o600)
    socketStat = lstatSync(options.socketPath)
    if (!socketStat.isSocket() || (socketStat.mode & 0o077) !== 0 || socketStat.uid !== process.getuid?.()) throw new Error('Network broker socket is not private')
  } catch (error) {
    await new Promise<void>(resolve => server.close(() => resolve()))
    try { if (lstatSync(options.socketPath).isSocket()) unlinkSync(options.socketPath) } catch { /* The socket may already be absent. */ }
    throw error
  }
  let closing: Promise<void> | undefined
  return Object.freeze({
    socketPath: options.socketPath,
    close() {
      return closing ??= (async () => {
        closed = true
        for (const controller of active) controller.abort(new Error('Network broker closed'))
        pending.clear()
        for (const socket of sockets) socket.destroy()
        await new Promise<void>(resolve => server.close(() => resolve()))
        try {
          const current = lstatSync(options.socketPath)
          if (current.dev === socketStat.dev && current.ino === socketStat.ino && current.isSocket()) unlinkSync(options.socketPath)
        } catch { /* The broker socket may already be absent. */ }
      })()
    },
  })
}
