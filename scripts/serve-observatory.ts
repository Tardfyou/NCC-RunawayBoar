import { createServer } from 'node:http'
import { once } from 'node:events'
import { readFileSync, statSync } from 'node:fs'
import { resolve } from 'node:path'
import { parseArgs } from 'node:util'
import { gzipSync } from 'node:zlib'
import { localBrowser } from '../src/native-dsh/local-browser.js'
import { NativeObservatory } from './native-observatory.js'
import { projectReport, renderReport } from '../src/report/report.js'
import { handoffOpening } from '../src/report/case-evidence.js'
import { validateReport } from '../web/import.js'
import { runN12Scenario } from './n12-validation-runner.js'
import { n12Scenarios, type N12ScenarioId } from '../src/n12/scenarios.js'
import { n14Scenarios, runN14Scenario, type N14ScenarioId } from './n14-validation-runner.js'
import { n15Scenarios, runN15Validation, type N15ScenarioId } from './n15-validation-runner.js'
const { values } = parseArgs({
  options: {
    native: { type: 'boolean' },
    port: { type: 'string', default: '4173' },
    'share-report': { type: 'boolean', default: false },
    file: { type: 'string', default: '.runtime/observatory/index.html' }
  }
})
const port = Number(values.port)
if (values.native && values['share-report'])
  throw new Error('The native evidence feed is local only and cannot be shared as a static report')
if (!Number.isSafeInteger(port) || port < 1024 || port > 65535)
  throw new Error('Port must be an integer between 1024 and 65535')
const filename = resolve(values.native ? '.runtime/observatory/report.json' : values.file!)
const live = values.native ? new NativeObservatory(resolve('.runtime/native-dsh/evidence'), resolve('.runtime/observatory')) : null
function page(html: string) {
  const raw = Buffer.from(html)
  return { raw, gzip: gzipSync(raw) }
}
const nativePage = live && page(renderReport(projectReport([]), { observatory: 'native', modelLabel: '原生 dsh' }))
const archives = new Map<string, { signature: string; raw: Buffer; gzip: Buffer }>()
function report(plans = false, showcase = false) {
  const file = plans ? resolve('.runtime/observatory/plan-demo.json') : filename
  const stat = statSync(file, { bigint: true })
  const signature = `${stat.ino}:${stat.size}:${stat.mtimeNs}:${stat.ctimeNs}`
  const cacheKey = file + (showcase ? ':showcase' : '')
  let cache = archives.get(cacheKey)
  if (cache?.signature !== signature) {
    if (live) {
      const demo = validateReport(JSON.parse(readFileSync(file, 'utf8')))
      const opening = showcase ? handoffOpening(demo) : undefined
      if (showcase && !opening) throw new Error('No verifiable handoff scenario is available')
      cache = { signature, ...page(renderReport(demo, plans
        ? { observatory: 'plans', modelLabel: '带计划示例 · 脚本模型' }
        : { observatory: 'demo', modelLabel: showcase ? '比赛演示 · 脚本模型' : '演示归档 · 脚本模型', ...(opening ? { opening } : {}) })) }
    } else {
      const raw = readFileSync(file)
      cache = { signature, raw, gzip: gzipSync(raw) }
    }
    archives.set(cacheKey, cache)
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
if (!live) report()
let n12Running = false
let n14Running = false
let n15Running = false
const server = createServer(async (req, res) => {
  const host = /^(?:127\.0\.0\.1|localhost|\[::1\])(?::(\d{1,5}))?$/iu.exec(req.headers.host ?? '')
  if (values['share-report'] && req.method !== 'GET' && req.method !== 'HEAD') {
    res.writeHead(405, { allow: 'GET, HEAD' }).end()
    return
  }
  if (values['share-report'] && req.url?.startsWith('/api/')) {
    res.writeHead(404).end()
    return
  }
  if (!values['share-report'] && (!host || (host[1] !== undefined && (Number(host[1]) < 1 || Number(host[1]) > 65535)))) {
    res.writeHead(403).end()
    return
  }

  if (live && (req.url === '/api/native' || req.url === '/api/native/remember')) {
    res.setHeader('Cache-Control', 'no-store')
    res.setHeader('X-Content-Type-Options', 'nosniff')
    const manage = req.url === '/api/native/remember'
    if ((manage ? !['POST', 'DELETE'].includes(req.method ?? '') || req.headers['x-ncc-request'] !== 'native' : req.method !== 'GET')
      || (req.headers.origin && req.headers.origin !== 'http://' + req.headers.host)
      || (req.headers['sec-fetch-site'] && req.headers['sec-fetch-site'] !== 'same-origin')
      || (!live.authorized(req.headers.authorization) &&
          (manage || req.headers.authorization !== undefined || !await localBrowser(req, 'feed')))) {
      res.writeHead(403).end()
      return
    }
    if (manage) {
      if (req.method === 'DELETE') {
        live.forget(req.headers.authorization)
        res.writeHead(204).end()
      } else {
        const ticket = live.remember(req.headers.authorization)
        if (ticket) res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify({ticket}))
        else res.writeHead(403).end()
      }
      return
    }
    try {
      const { etag, json } = live.snapshot()
      res.setHeader('ETag', etag)
      if (req.headers['if-none-match'] === etag) res.writeHead(304).end()
      else res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' }).end(json)
    } catch {
      res.writeHead(503).end()
    }
    return
  }

  if (req.url === '/api/n12/run') {
    const origin = req.headers.origin
    let sameOrigin = origin === undefined
    try {
      const parsed = new URL(origin ?? '')
      sameOrigin = parsed.protocol === 'http:' && parsed.host === req.headers.host
    } catch { /* non-browser local clients may omit Origin */ }
    const fetchSite = req.headers['sec-fetch-site']
    if (req.method !== 'POST' || req.headers['x-ncc-request'] !== 'n12' || !sameOrigin
      || (fetchSite !== undefined && fetchSite !== 'same-origin' && fetchSite !== 'none')
      || (req.headers['content-length'] !== undefined && Number(req.headers['content-length']) > 512)
      || req.headers['transfer-encoding'] !== undefined) {
      req.resume()
      res.writeHead(403, { 'cache-control': 'no-store' }).end()
      return
    }
    if (n12Running) {
      res.writeHead(409, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' })
        .end(JSON.stringify({ error: 'N12 验证正在运行，请等待当前运行结束。' }))
      return
    }

    let body = ''
    req.setEncoding('utf8')
    req.on('data', (chunk) => { body += chunk; if (body.length > 512) req.destroy() })
    await once(req, 'end')
    let scenario: N12ScenarioId
    try {
      const parsed = body ? JSON.parse(body) as { scenario?: unknown } : {}
      if (typeof parsed.scenario !== 'string' || !n12Scenarios.some((item) => item.id === parsed.scenario)) throw new Error('invalid scenario')
      scenario = parsed.scenario as N12ScenarioId
    } catch {
      res.writeHead(400, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' })
        .end(JSON.stringify({ error: '请选择有效的 N12 验证场景。' }))
      return
    }

    n12Running = true
    res.writeHead(200, {
      'content-type': 'application/x-ndjson; charset=utf-8',
      'cache-control': 'no-store',
      'x-content-type-options': 'nosniff',
      'x-accel-buffering': 'no'
    })
    const definition = n12Scenarios.find((item) => item.id === scenario)!
    res.write(JSON.stringify({ type: 'start', scenario, total: definition.steps.length, definition }) + '\n')
    try {
      const result = await runN12Scenario(scenario,
        (check) => { res.write(JSON.stringify({ type: 'check', check }) + '\n') },
        (event) => { res.write(JSON.stringify(event) + '\n') })
      res.end(JSON.stringify({ type: 'done', result }) + '\n')
    } catch (error) {
      res.end(JSON.stringify({ type: 'error', message: error instanceof Error ? error.message : 'N12 验证运行失败。' }) + '\n')
    } finally {
      n12Running = false
    }
    return
  }

  if (req.url === '/api/n14/run') {
    const origin = req.headers.origin
    let sameOrigin = origin === undefined
    try {
      const parsed = new URL(origin ?? '')
      sameOrigin = parsed.protocol === 'http:' && parsed.host === req.headers.host
    } catch { /* local non-browser clients may omit Origin */ }
    if (req.method !== 'POST' || req.headers['x-ncc-request'] !== 'n14' || !sameOrigin
      || (req.headers['sec-fetch-site'] !== undefined && req.headers['sec-fetch-site'] !== 'same-origin' && req.headers['sec-fetch-site'] !== 'none')
      || (req.headers['content-length'] !== undefined && Number(req.headers['content-length']) > 512)
      || req.headers['transfer-encoding'] !== undefined) {
      req.resume(); res.writeHead(403, { 'cache-control': 'no-store' }).end(); return
    }
    if (n14Running) { res.writeHead(409, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' }).end(JSON.stringify({ error: 'N14 验证正在运行，请等待当前运行结束。' })); return }
    let body = ''
    req.setEncoding('utf8')
    req.on('data', (chunk) => { body += chunk; if (body.length > 512) req.destroy() })
    await once(req, 'end')
    let scenario: N14ScenarioId = 'mcp-sources'
    try {
      const parsed = body ? JSON.parse(body) as { scenario?: unknown } : {}
      if (parsed.scenario !== undefined) {
        if (typeof parsed.scenario !== 'string' || !n14Scenarios.some((item) => item.id === parsed.scenario)) throw new Error('invalid scenario')
        scenario = parsed.scenario as N14ScenarioId
      }
    } catch { res.writeHead(400, { 'content-type': 'application/json; charset=utf-8' }).end(JSON.stringify({ error: 'N14 场景参数无效。' })); return }
    n14Running = true
    res.writeHead(200, { 'content-type': 'application/x-ndjson; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', 'x-accel-buffering': 'no' })
    res.write(JSON.stringify({ type: 'start', scenario, scenarios: n14Scenarios }) + '\n')
    try { res.write(JSON.stringify({ type: 'result', result: await runN14Scenario(scenario) }) + '\n'); res.end() }
    catch (error) { res.end(JSON.stringify({ type: 'error', message: error instanceof Error ? error.message : 'N14 验证运行失败。' }) + '\n') }
    finally { n14Running = false }
    return
  }

  if (req.url === '/api/n15/run') {
    const origin = req.headers.origin
    let sameOrigin = origin === undefined
    try {
      const parsed = new URL(origin ?? '')
      sameOrigin = parsed.protocol === 'http:' && parsed.host === req.headers.host
    } catch { /* local non-browser clients may omit Origin */ }
    if (req.method !== 'POST' || req.headers['x-ncc-request'] !== 'n15' || !sameOrigin
      || (req.headers['sec-fetch-site'] !== undefined && req.headers['sec-fetch-site'] !== 'same-origin' && req.headers['sec-fetch-site'] !== 'none')
      || (req.headers['content-length'] !== undefined && Number(req.headers['content-length']) > 512)
      || req.headers['transfer-encoding'] !== undefined) {
      req.resume(); res.writeHead(403, { 'cache-control': 'no-store' }).end(); return
    }
    if (n15Running) { res.writeHead(409, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' }).end(JSON.stringify({ error: 'N15 验证正在运行，请等待当前运行结束。' })); return }
    const chunks: Buffer[] = []
    let bodyBytes = 0
    for await (const chunk of req) {
      const bytes = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)
      bodyBytes += bytes.byteLength
      if (bodyBytes > 512) { res.writeHead(413, { 'cache-control': 'no-store' }).end(); return }
      chunks.push(bytes)
    }
    let scenario: N15ScenarioId = 'baseline'
    try {
      const body = Buffer.concat(chunks).toString('utf8')
      const parsed = body ? JSON.parse(body) as { scenario?: unknown } : {}
      if (parsed.scenario !== undefined) {
        if (typeof parsed.scenario !== 'string' || !n15Scenarios.some((item) => item.id === parsed.scenario)) throw new Error('invalid scenario')
        scenario = parsed.scenario as N15ScenarioId
      }
    } catch { res.writeHead(400, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' }).end(JSON.stringify({ error: 'N15 场景参数无效。' })); return }
    n15Running = true
    res.writeHead(200, { 'content-type': 'application/x-ndjson; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', 'x-accel-buffering': 'no' })
    res.write(JSON.stringify({ type: 'start', scenario, scenarios: n15Scenarios }) + '\n')
    try { res.write(JSON.stringify({ type: 'result', result: await runN15Validation(scenario) }) + '\n'); res.end() }
    catch (error) { res.end(JSON.stringify({ type: 'error', message: error instanceof Error ? error.message : 'N15 验证运行失败。' }) + '\n') }
    finally { n15Running = false }
    return
  }

  if (!['GET', 'HEAD'].includes(req.method ?? '')) {
    res.writeHead(405).end()
    return
  }
  const pathname = new URL(req.url ?? '/', 'http://localhost').pathname
  const archive = live && (pathname === '/demo' || pathname === '/plan-demo' || pathname === '/showcase')
  if (!['/', '/index.html', '/healthz'].includes(pathname) && !archive) {
    res.writeHead(404).end()
    return
  }
  try {
    const current = archive ? report(pathname === '/plan-demo', pathname === '/showcase') : nativePage ?? report()
    const health = pathname === '/healthz'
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
server.timeout = 150_000
server.maxConnections = 32
const address = values['share-report'] ? '0.0.0.0' : '127.0.0.1'
server.listen(port, address, () => {
  live?.publishLink(port)
  console.log(`RunawayBoar observatory: http://${address}:${port}`)
})
const close = () => {
  server.close()
  server.closeAllConnections()
}
process.once('SIGINT', close)
process.once('SIGTERM', close)
