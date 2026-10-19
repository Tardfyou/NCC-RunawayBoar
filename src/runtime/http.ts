import { lookup } from 'node:dns/promises'
import type { LookupAddress } from 'node:dns'
import { request as httpRequest } from 'node:http'
import { request as httpsRequest } from 'node:https'
import { isIP } from 'node:net'
import ipaddr from 'ipaddr.js'
import { z } from 'zod'
import { digestJson } from '../core/identity.js'

const headerName = /^[!#$%&'*+.^_`|~0-9A-Za-z-]+$/u
export const httpInputSchema = z.strictObject({
  url: z.string().min(1).max(16_384), method: z.enum(['GET', 'POST']).default('GET'),
  headers: z.record(z.string(), z.string()).default({}), body: z.string().nullable().default(null),
})
export type HttpInput = Readonly<z.infer<typeof httpInputSchema>>
export interface HttpPlan {
  readonly input: HttpInput; readonly addresses: readonly { readonly address: string; readonly family: 4 | 6 }[]
  readonly transportVersion: string
}
export interface HttpResponse {
  readonly url: string; readonly status: number; readonly headers: Readonly<Record<string, string>>; readonly body: string
  readonly remoteAddress: string; readonly bytes: number
}
export interface HttpTransport {
  readonly timeoutMs: number
  readonly maxResponseBytes: number
  readonly maxRedirects: number
  readonly version: string
  normalize(input: unknown): HttpInput
  outbound(input: HttpInput): unknown
  plan(input: HttpInput, signal: AbortSignal): Promise<HttpPlan>
  send(plan: HttpPlan, signal: AbortSignal): Promise<HttpResponse>
}
export interface HttpOptions {
  readonly timeoutMs?: number; readonly maxResponseBytes?: number; readonly maxRedirects?: number
  /** Exact administrator exceptions for internal services; never populated from model arguments. */
  readonly privateAddresses?: readonly { readonly origin: string; readonly address: string }[]
}
export type HttpResolver = (hostname: string, options: { all: true; order: 'verbatim' }) => Promise<LookupAddress[]>
const nat64Lengths = [32, 40, 48, 56, 64, 96] as const
function ipv4At(bytes: number[], length: number): string | undefined {
  if (length === 96) return bytes.slice(12, 16).join('.')
  if (bytes[8] !== 0) return undefined
  const head = 8 - length / 8
  return [...bytes.slice(length / 8, 8), ...bytes.slice(9, 13 - head)].join('.')
}
function canonicalAddress(input: string): string {
  const address = ipaddr.parse(input.replace(/^\[|\]$/gu, ''))
  return address instanceof ipaddr.IPv6 && address.isIPv4MappedAddress() ? address.toIPv4Address().toString() : address.toString()
}
export function publicHttpAddress(input: string): boolean {
  try { return ipaddr.parse(canonicalAddress(input)).range() === 'unicast' } catch { return false }
}

/** One-hop transport: no redirects, proxies, cookies, retries or ambient credentials are implicit. */
export class PinnedHttpTransport implements HttpTransport {
  readonly #issued = new WeakSet<HttpPlan>()
  readonly #used = new WeakSet<HttpPlan>()
  readonly #private = new Map<string, Set<string>>()
  readonly timeoutMs: number
  readonly maxResponseBytes: number
  readonly maxRedirects: number
  readonly version: string
  constructor(options: HttpOptions = {}, readonly resolver: HttpResolver = lookup) {
    this.timeoutMs = options.timeoutMs ?? 10_000
    this.maxResponseBytes = options.maxResponseBytes ?? 65_536
    this.maxRedirects = options.maxRedirects ?? 5
    if (!Number.isSafeInteger(this.timeoutMs) || this.timeoutMs < 1 || this.timeoutMs > 60_000
      || !Number.isSafeInteger(this.maxResponseBytes) || this.maxResponseBytes < 1 || this.maxResponseBytes > 65_536
      || !Number.isSafeInteger(this.maxRedirects) || this.maxRedirects < 0 || this.maxRedirects > 10) throw new Error('Invalid HTTP resource limits')
    if ((options.privateAddresses?.length ?? 0) > 128) throw new Error('Too many internal HTTP address exceptions')
    for (const entry of options.privateAddresses ?? []) {
      const origin = new URL(entry.origin)
      if (!['http:', 'https:'].includes(origin.protocol) || origin.username || origin.password || origin.pathname !== '/' || origin.search || origin.hash || !isIP(entry.address)) throw new Error('HTTP exceptions require an exact origin and IP')
      const addresses = this.#private.get(origin.origin) ?? new Set<string>()
      addresses.add(canonicalAddress(entry.address)); this.#private.set(origin.origin, addresses)
    }
    this.version = digestJson({ timeoutMs: this.timeoutMs, maxResponseBytes: this.maxResponseBytes, maxRedirects: this.maxRedirects,
      privateAddresses: [...this.#private].map(([origin, addresses]) => ({ origin, addresses: [...addresses].sort() })), transport: 'node-direct-pinned-http/1' })
  }
  normalize(input: unknown): HttpInput {
    const parsed = httpInputSchema.parse(input), url = new URL(parsed.url)
    if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.hash || /[\s\u0000-\u001f\u007f]/u.test(parsed.url)) throw new Error('HTTP URL must have no credentials, whitespace or fragment')
    if (Buffer.byteLength(parsed.body ?? '') > 65_536 || (parsed.method === 'GET' && parsed.body !== null)) throw new Error('HTTP body exceeds its limit or is attached to GET')
    const headers: Record<string, string> = Object.create(null)
    if (Object.keys(parsed.headers).length > 32) throw new Error('Too many HTTP request headers')
    for (const [raw, value] of Object.entries(parsed.headers)) {
      const name = raw.toLowerCase()
      if (!headerName.test(raw) || /[\u0000-\u001f\u007f]/u.test(value) || /^(?:host|connection|content-length|transfer-encoding|accept-encoding|upgrade|expect|trailer|te|proxy-.*)$/u.test(name) || Object.hasOwn(headers, name)) throw new Error('Invalid, duplicate or transport-owned HTTP header')
      headers[name] = value
    }
    if (Buffer.byteLength(JSON.stringify(headers)) > 8192) throw new Error('HTTP header budget exceeded')
    return Object.freeze({ url: url.href, method: parsed.method, headers: Object.freeze(headers), body: parsed.body })
  }
  /** Data check includes header names, which themselves can carry an encoded secret. */
  outbound(input: HttpInput): unknown { return { url: input.url, headers: Object.entries(input.headers).flat(), body: input.body ?? '' } }

  async plan(input: HttpInput, signal: AbortSignal): Promise<HttpPlan> {
    const normalized = this.normalize(input), url = new URL(normalized.url), hostname = url.hostname.replace(/^\[|\]$/gu, '')
    const timed = AbortSignal.any([signal, AbortSignal.timeout(this.timeoutMs)])
    const resolve = (name: string) => abortable(this.resolver(name, { all: true, order: 'verbatim' }), timed)
    timed.throwIfAborted()
    const literal = isIP(hostname)
    const answers = literal ? [{ address: hostname, family: literal }] : await resolve(hostname)
    if (!answers.length || answers.length > 32) throw new Error('Invalid HTTP DNS answer count')
    // RFC 7050 discovers network-specific DNS64 prefixes; RFC 6052 defines embedded IPv4 placement.
    const prefixes: { bytes: number[]; length: number }[] = []
    if (answers.some(answer => answer.family === 6)) {
      for (const entry of await resolve('ipv4only.arpa')) {
        if (isIP(entry.address) !== 6) continue
        const bytes = ipaddr.parse(entry.address).toByteArray()
        for (const length of nat64Lengths) if (['192.0.0.170', '192.0.0.171'].includes(ipv4At(bytes, length) ?? '')) prefixes.push({ bytes: bytes.slice(0, length / 8), length })
      }
    }
    const addresses = answers.map(answer => {
      if ((answer.family !== 4 && answer.family !== 6) || isIP(answer.address) !== answer.family) throw new Error('Invalid HTTP DNS address')
      const address = canonicalAddress(answer.address)
      const exception = this.#private.get(url.origin)?.has(address) === true
      if (!publicHttpAddress(address) && !exception) throw new Error('HTTP destination is not public and has no exact administrator exception')
      if (answer.family === 6 && !exception) {
        const bytes = ipaddr.parse(answer.address).toByteArray()
        for (const prefix of prefixes) if (prefix.bytes.every((value, index) => bytes[index] === value)) {
          const translated = ipv4At(bytes, prefix.length)
          if (!translated || !publicHttpAddress(translated)) throw new Error('HTTP DNS64 destination translates to a non-public address')
        }
      }
      return Object.freeze({ address, family: isIP(address) as 4 | 6 })
    })
    timed.throwIfAborted()
    const plan = Object.freeze({ input: normalized, addresses: Object.freeze(addresses), transportVersion: this.version })
    this.#issued.add(plan); return plan
  }

  async send(plan: HttpPlan, signal: AbortSignal): Promise<HttpResponse> {
    if (!this.#issued.has(plan) || this.#used.has(plan) || plan.transportVersion !== this.version) throw new Error('HTTP plan is foreign, changed or already used')
    signal.throwIfAborted(); this.#used.add(plan)
    const url = new URL(plan.input.url), peer = plan.addresses[0]!
    const timed = AbortSignal.any([signal, AbortSignal.timeout(this.timeoutMs)])
    return await new Promise<HttpResponse>((resolve, reject) => {
      const request = (url.protocol === 'https:' ? httpsRequest : httpRequest)({
        protocol: url.protocol, hostname: peer.address, family: peer.family, port: url.port || (url.protocol === 'https:' ? 443 : 80),
        path: url.pathname + url.search, method: plan.input.method, agent: false, signal: timed, maxHeaderSize: 16_384,
        ...(url.protocol === 'https:' && !isIP(url.hostname.replace(/^\[|\]$/gu, '')) ? { servername: url.hostname } : {}),
        headers: { host: url.host, 'user-agent': 'NCC-RunawayBoar/0.1', 'accept-encoding': 'identity', ...plan.input.headers },
      }, response => {
        const chunks: Buffer[] = [], headers: Record<string, string> = Object.create(null)
        let bytes = 0
        const fail = (message: string) => { request.destroy(); response.destroy(); reject(new Error(message)) }
        try {
          if (canonicalAddress(response.socket.remoteAddress ?? '') !== peer.address) { fail('HTTP connected peer differs from the admitted address'); return }
        } catch { fail('HTTP connected peer has no valid address'); return }
        if (response.rawHeaders.length > 256) { fail('HTTP response header budget exceeded'); return }
        for (let n = 0; n < response.rawHeaders.length; n += 2) {
          const key = response.rawHeaders[n]!.toLowerCase(), value = response.rawHeaders[n + 1]!
          if (key === 'location' && Object.hasOwn(headers, key)) { fail('Ambiguous HTTP redirect header'); return }
          headers[key] = headers[key] === undefined ? value : headers[key] + '\n' + value
        }
        if (headers['content-encoding'] && headers['content-encoding'] !== 'identity') { fail('Compressed HTTP responses require an adapted decoder'); return }
        response.on('data', (chunk: Buffer) => {
          bytes += chunk.byteLength
          if (bytes > this.maxResponseBytes) fail('HTTP response byte budget exceeded; partial content is not published')
          else chunks.push(chunk)
        })
        response.on('error', reject)
        response.on('end', () => {
          try {
            const contentType = headers['content-type'] ?? 'text/plain; charset=utf-8'
            if (!/^(?:text\/|application\/(?:json|xml|xhtml\+xml))/iu.test(contentType) || /charset\s*=\s*"?(?!utf-?8\b|us-ascii\b)[^;\s"]+/iu.test(contentType)) throw new Error('Unsupported HTTP response content type or charset')
            const body = new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(chunks))
            resolve(Object.freeze({ url: url.href, status: response.statusCode ?? 0, headers: Object.freeze(headers), body, remoteAddress: peer.address, bytes }))
          } catch (error) { reject(error) }
        })
      })
      request.on('error', reject)
      request.end(plan.input.body ?? undefined)
    })
  }
}

async function abortable<T>(operation: Promise<T>, signal: AbortSignal): Promise<T> {
  signal.throwIfAborted()
  return new Promise<T>((resolve, reject) => {
    const abort = () => reject(signal.reason)
    signal.addEventListener('abort', abort, { once: true })
    operation.then(resolve, reject).finally(() => signal.removeEventListener('abort', abort))
  })
}

/** A cross-origin hop carries neither credentials nor the previous request body. */
export function redirectedHttpInput(input: HttpInput, response: HttpResponse): HttpInput | null {
  if (![301, 302, 303, 307, 308].includes(response.status)) return null
  const location = response.headers.location
  if (!location) throw new Error('HTTP redirect has no Location')
  const target = new URL(location, input.url)
  const crossOrigin = target.origin !== new URL(input.url).origin
  const get = crossOrigin || response.status === 303 || ([301, 302].includes(response.status) && input.method === 'POST')
  return { url: target.href, method: get ? 'GET' : input.method, headers: crossOrigin ? {} : input.headers, body: get ? null : input.body }
}
