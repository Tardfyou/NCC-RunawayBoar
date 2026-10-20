import { createServer } from 'node:http'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { parseArgs } from 'node:util'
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
readFileSync(filename) // Fail startup before listening if the initial report is missing.
const server = createServer((req, res) => {
  // SSH and editor forwarding may assign a different local port on the client.
  const host = /^(?:127\.0\.0\.1|localhost|\[::1\])(?::(\d{1,5}))?$/iu.exec(req.headers.host ?? '')
  if (!host || (host[1] !== undefined && (Number(host[1]) < 1 || Number(host[1]) > 65535))) {
    res.writeHead(403)
    res.end()
    return
  }
  if (!['GET', 'HEAD'].includes(req.method ?? '')) {
    res.writeHead(405)
    res.end()
    return
  }
  if (req.url !== '/' && req.url !== '/index.html') {
    res.writeHead(404)
    res.end()
    return
  }
  res.writeHead(200, {
    'content-type': 'text/html; charset=utf-8',
    'cache-control': 'no-store',
    'x-content-type-options': 'nosniff',
    'referrer-policy': 'no-referrer',
    'x-frame-options': 'DENY'
  })
  try {
    res.end(req.method === 'HEAD' ? undefined : readFileSync(filename))
  } catch {
    res.destroy()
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
