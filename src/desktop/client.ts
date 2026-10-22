import { request, type IncomingMessage } from 'node:http'
import { setTimeout as delay } from 'node:timers/promises'
import { z } from 'zod'
import { apiCall, apiRoute, type ApiCall } from './contracts.js'
import type { ServiceEvent } from '../service/protocol.js'

function wire(
  port: number,
  servicePort: number,
  path: string,
  options: {
    headers?: Record<string, string>
    body?: unknown
    signal: AbortSignal
  }
): Promise<IncomingMessage> {
  return new Promise((resolve, reject) => {
    const body =
      options.body === undefined
        ? undefined
        : Buffer.from(JSON.stringify(options.body))
    const outgoing = request(
      {
        hostname: '127.0.0.1',
        port,
        path: '/api/v1' + path,
        method: body ? 'POST' : 'GET',
        signal: options.signal,
        headers: {
          ...options.headers,
          host: '127.0.0.1:' + servicePort,
          ...(body
            ? {
                'content-type': 'application/json',
                'content-length': String(body.length)
              }
            : {})
        }
      },
      resolve
    )
    outgoing.on('error', reject)
    outgoing.end(body)
  })
}
async function boundedText(
  response: IncomingMessage,
  limit = 16_777_216
): Promise<string> {
  if (Number(response.headers['content-length'] ?? 0) > limit) {
    response.destroy()
    throw new Error('服务响应超过限制。')
  }
  const chunks: Buffer[] = []
  let size = 0
  for await (const chunk of response) {
    const bytes = Buffer.from(chunk)
    size += bytes.length
    if (size > limit) {
      response.destroy()
      throw new Error('服务响应超过限制。')
    }
    chunks.push(bytes)
  }
  return Buffer.concat(chunks).toString('utf8')
}
const portNumber = z.number().int().min(1024).max(65535)
const serviceEvent = z.object({
  cursor: z.number().int().positive(),
  taskId: z.uuid(),
  id: z.uuid(),
  kind: z.string().min(1).max(128),
  time: z.iso.datetime(),
  data: z.unknown()
})

export class ServiceIdentityError extends Error {}

/** Main-process client. The canonical service Host is preserved across a differently numbered SSH forwarding port. */
export class ServiceClient {
  constructor(
    readonly port: number,
    readonly token: string,
    readonly instanceId: string,
    readonly servicePort = 4180
  ) {
    portNumber.parse(port)
    portNumber.parse(servicePort)
    z.uuid().parse(instanceId)
    if (!/^[A-Za-z0-9_-]{43}$/u.test(token))
      throw new Error('Invalid service credentials')
  }
  static async pair(port: number, code: string, servicePort = 4180) {
    portNumber.parse(port)
    portNumber.parse(servicePort)
    const response = await wire(port, servicePort, '/pair', {
      headers: { 'x-ncc-request': 'desktop-v1' },
      body: { code },
      signal: AbortSignal.timeout(10_000)
    })
    const text = await boundedText(response, 4096)
    if (response.statusCode !== 200)
      throw new Error('配对失败：请检查一次性配对码及有效期。')
    const result = z
      .object({
        token: z.string().regex(/^[A-Za-z0-9_-]{43}$/u),
        instanceId: z.uuid()
      })
      .parse(JSON.parse(text))
    return new ServiceClient(port, result.token, result.instanceId, servicePort)
  }
  headers() {
    return {
      authorization: 'Bearer ' + this.token,
      'x-ncc-request': 'desktop-v1',
      'x-ncc-instance': this.instanceId
    }
  }
  async request(input: ApiCall, signal?: AbortSignal): Promise<unknown> {
    const route = apiRoute(apiCall.parse(input))
    const response = await wire(this.port, this.servicePort, route.path, {
      headers: this.headers(),
      ...(route.body === undefined ? {} : { body: route.body }),
      signal: signal
        ? AbortSignal.any([signal, AbortSignal.timeout(30_000)])
        : AbortSignal.timeout(30_000)
    })
    const text = await boundedText(response)
    if (
      !response.statusCode ||
      response.statusCode < 200 ||
      response.statusCode >= 300
    ) {
      let message = '服务请求失败，请查询原任务状态。'
      try {
        const error = JSON.parse(text) as { error?: unknown }
        if (typeof error.error === 'string' && error.error.length < 256)
          message = error.error
      } catch {}
      if (
        response.statusCode === 401 ||
        response.statusCode === 403 ||
        (input.operation === 'instance' && response.statusCode === 409)
      )
        throw new ServiceIdentityError(message)
      throw new Error(message)
    }
    const value = route.text ? text : JSON.parse(text)
    if (
      input.operation === 'instance' &&
      !z
        .object({
          protocolVersion: z.literal(1),
          instanceId: z.literal(this.instanceId)
        })
        .safeParse(value).success
    )
      throw new ServiceIdentityError('服务实例或协议版本不兼容。')
    return value
  }
  /** Recover the read-only stream while the pinned service is still reachable. */
  async followEvents(
    after: number,
    signal: AbortSignal,
    emit: (event: ServiceEvent) => void
  ): Promise<void> {
    let cursor = after
    while (!signal.aborted) {
      try {
        await this.events(cursor, signal, (event) => {
          cursor = event.cursor
          emit(event)
        })
      } catch {
        // Only persisted events may be requested again; mutations never enter this loop.
      }
      if (signal.aborted) return
      try {
        await this.request({ operation: 'instance' }, signal)
      } catch (error) {
        if (signal.aborted) return
        throw error
      }
      try {
        await delay(1000, undefined, { signal })
      } catch (error) {
        if (signal.aborted) return
        throw error
      }
    }
  }
  async events(
    after: number,
    signal: AbortSignal,
    emit: (event: ServiceEvent) => void
  ): Promise<void> {
    if (!Number.isSafeInteger(after) || after < 0)
      throw new Error('事件游标无效。')
    const response = await wire(
      this.port,
      this.servicePort,
      '/events?after=' + after,
      { headers: this.headers(), signal }
    )
    if (
      response.statusCode !== 200 ||
      !response.headers['content-type']?.startsWith('text/event-stream')
    ) {
      response.destroy()
      throw new Error('实时事件通道不可用。')
    }
    const decoder = new TextDecoder()
    let buffer = ''
    try {
      for await (const chunk of response) {
        buffer += decoder.decode(chunk, { stream: true })
        if (buffer.length > 2_097_152) throw new Error('事件帧超过限制。')
        let end: number
        while ((end = buffer.indexOf('\n\n')) >= 0) {
          const frame = buffer.slice(0, end)
          buffer = buffer.slice(end + 2)
          const data = frame
            .split('\n')
            .find((line) => line.startsWith('data: '))
          if (data) {
            const event = serviceEvent.parse(JSON.parse(data.slice(6)))
            if (event.cursor <= after) throw new Error('事件游标无效。')
            after = event.cursor
            emit(event)
          }
        }
      }
    } finally {
      response.destroy()
    }
  }
}
