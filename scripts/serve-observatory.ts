import { createServer } from 'node:http'
import { readFileSync, statSync } from 'node:fs'
import { resolve } from 'node:path'
import { parseArgs } from 'node:util'
import { gzipSync } from 'node:zlib'
const { values } = parseArgs({
  options: {
    port: { type: 'string', default: '4173' },
    file: { type: 'string', default: '.runtime/observatory/index.html' }
  }
})
const port = Number(values.port)
if (!Number.isSafeInteger(port) || port < 1024 || port > 65535)
  throw new Error('Port must be an integer between 1024 and 65535')
const filename = resolve(values.file!)
let cache: { signature: string; raw: Buffer; gzip: Buffer } | undefined
function report() {
  const stat = statSync(filename, { bigint: true })
  const signature = `${stat.ino}:${stat.size}:${stat.mtimeNs}:${stat.ctimeNs}`
  if (cache?.signature !== signature) {
    const raw = readFileSync(filename)
    cache = { signature, raw, gzip: gzipSync(raw) }
  }
  return cache
}
function acceptsGzip(header: string | undefined) {
  const encodings = new Map(
    (header ?? '').split(',').map((part) => {
      const [name, ...parameters] = part.trim().toLowerCase().split(';')
      const quality = parameters
        .find((parameter) => parameter.trim().startsWith('q='))
        ?.trim()
        .slice(2)
      return [name, quality === undefined ? 1 : Number(quality)] as const
    })
  )
  return (encodings.get('gzip') ?? encodings.get('*') ?? 0) > 0
}
report() // Validate and compress once before announcing readiness.
const server = createServer((req, res) => {
  const host = /^(?:127\.0\.0\.1|localhost|\[::1\])(?::(\d{1,5}))?$/iu.exec(req.headers.host ?? '')
  if (!host || (host[1] !== undefined && (Number(host[1]) < 1 || Number(host[1]) > 65535))) {
    res.writeHead(403).end()
    return
  }
  if (!['GET', 'HEAD'].includes(req.method ?? '')) {
    res.writeHead(405).end()
    return
  }
  if (!['/', '/index.html', '/healthz'].includes(req.url ?? '')) {
    res.writeHead(404).end()
    return
  }
  try {
    const current = report()
    const health = req.url === '/healthz'
    const compressed = !health && acceptsGzip(req.headers['accept-encoding'])
    const body = health
      ? Buffer.from(
          JSON.stringify({ service: 'ncc-observatory', ready: true, bytes: current.raw.length })
        )
      : compressed
        ? current.gzip
        : current.raw
    res.writeHead(200, {
      'content-type': health ? 'application/json; charset=utf-8' : 'text/html; charset=utf-8',
      'cache-control': 'no-store',
      'content-length': body.length,
      vary: 'Accept-Encoding',
      ...(compressed ? { 'content-encoding': 'gzip' } : {}),
      'x-content-type-options': 'nosniff',
      'referrer-policy': 'no-referrer',
      'x-frame-options': 'DENY'
    })
    res.end(req.method === 'HEAD' ? undefined : body)
  } catch {
    res.writeHead(503, { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store' })
    res.end(req.method === 'HEAD' ? undefined : 'Report unavailable. Retry shortly.')
  }
})
server.requestTimeout = 5000
server.headersTimeout = 5000
server.maxConnections = 32
server.listen(port, '127.0.0.1', () =>
  console.log(`RunawayBoar observatory: http://127.0.0.1:${port}`)
)
const close = () => {
  server.close()
  server.closeAllConnections()
}
process.once('SIGINT', close)
process.once('SIGTERM', close)
