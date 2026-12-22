import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { once } from 'node:events'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { randomUUID } from 'node:crypto'
import { evidenceEvent } from '../src/evidence/store.js'
import { browser } from './fixtures/browser.js'
import { workspaceFixture } from './fixtures/mcp-workspace.js'
import { NativeObservatory } from '../scripts/native-observatory.js'
import { projectReport, renderReport } from '../src/report/report.js'
import { validateReport } from '../web/import.js'
import { mcpEvidence, mcpReview, mcpStatus } from '../web/mcp-evidence.js'
import { updateAlerts } from '../web/native-alerts.js'

test('MCP policy denial needs a verified non-dispatch receipt and never invents a server', () => {
  const root = randomUUID()
  const call = { agentId: 'main', tool: 'mcp_local_lookup', callId: randomUUID(), executionId: randomUUID() }
  const events = [
    evidenceEvent('source.register', root, randomUUID(), { source: {
      parents: [], sourceId: randomUUID(), kind: 'user', trust: 'authenticated-user', locator: 'host:user',
      version: 'v1', digest: 'a'.repeat(64), text: 'Read a file' } }),
    evidenceEvent('tool.decision', root, 'call', { ...call, data: {
      decision: { decision: 'deny', risk: 'high', matches: [] },
      policyContext: { baseDecision: 'deny', baseRisk: 'high', reviewedDecision: 'deny', reviewedRisk: 'high' }
    } })
  ]
  assert.equal(mcpEvidence(projectReport(events))[0]?.status, 'unknown')
  events.push(evidenceEvent('tool.final-result', root, 'call', { ...call, data: { dispatched: false } }))
  const report = projectReport(events)
  const [blocked] = mcpEvidence(report)
  assert.equal(blocked?.status, 'blocked')
  assert.equal(blocked?.server, undefined)
  assert.deepEqual(mcpReview(blocked), { missing: ['授权来源'], checked: 0, total: 0 })
  const base = updateAlerts(null, projectReport([]), {stream:null, omitted:0})
  assert.equal(updateAlerts(base, report, {stream:'a'.repeat(64), omitted:0}).pending[0]?.mcp, 'blocked')
})

test('native MCP workspace separates roots, locks live calls, opens risk evidence and replays offline', {timeout: 90000}, async t => {
  const directory = mkdtempSync(join(tmpdir(), 'mcp-workspace-'))
  const fixture = await workspaceFixture(directory)
  t.after(async () => { await fixture.close(); rmSync(directory, { recursive: true, force: true }) })
  const live = new NativeObservatory(join(directory, 'evidence'), directory)
  const html = renderReport(projectReport([]), { observatory:'native', modelLabel:'原生 dsh' })
  const server = createServer((request, response) => {
    if (request.url === '/') return response.writeHead(200, { 'content-type':'text/html; charset=utf-8' }).end(html)
    if (request.url !== '/api/native' || !live.authorized(request.headers.authorization)) return response.writeHead(403).end()
    const { etag, json } = live.snapshot()
    if (request.headers['if-none-match'] === etag) return response.writeHead(304).end()
    response.writeHead(200, { 'content-type':'application/json', etag }).end(json)
  })
  server.listen(0,'127.0.0.1')
  await once(server, 'listening')
  t.after(() => new Promise<void>(resolve => { server.close(() => resolve()); server.closeAllConnections() }))
  const direct = mcpEvidence(await fixture.run('direct'))[0]!
  assert.equal(direct.status, 'normal')
  assert.equal(direct.verification.verdict, 'present')
  assert.equal(direct.verification.checks[0]?.observed?.nativeStream?.state, 'chunk')
  assert.equal(direct.finding?.decision, 'negative')
  assert.equal(mcpStatus({...direct, nodes:direct.nodes.filter(n => n.kind !== 'mcp.call-response')}), 'unknown')
  const page = await browser()
  t.after(() => page.close())
  const until = async (expr: string) => {
    const deadline = Date.now() + 12000
    while (!await page.evaluate(expr)) {
      if (Date.now() > deadline) assert.fail(expr + ' ' + JSON.stringify(page.exceptions) + ' ' +
        await page.evaluate('document.querySelector("#mcp")?.innerText ?? document.querySelector(".native-feed")?.innerText'))
      await new Promise(resolve => setTimeout(resolve, 100))
    }
  }
  const click = async (selector: string) => {
    const el = 'document.querySelector(' + JSON.stringify(selector) + ')'
    await until('!!' + el)
    await page.evaluate(el + '.click()')
  }
  const detail = async (sequence: number) => {
    await until('(location.protocol==="file:" ? location.hash==="" : location.hash==="#mcp") && document.querySelector("#mcp .mcp-summary") && document.querySelector(".sheet-title")?.innerText.startsWith("#' +
      sequence + ' · ") && !!document.querySelector(".mcp-detail")')
  }
  const summary = 'document.querySelector(".mcp-summary")?.innerText'
  const scope = 'document.querySelector("#native-session-select")?.value'
  const stats = 'Array.from(document.querySelectorAll(".mcp-stats strong"),n=>n.innerText).join(",")'
  await page.viewport(1440, 960)
  await page.open('http://127.0.0.1:' + (server.address() as { port:number }).port + '/#native=' + live.token)
  await until(scope + '===' + JSON.stringify(direct.root))
  await click('[data-page=mcp]')
  await until(stats + '==="1,1,1,0,0"')
  await click('.native-session-control button')
  const report = validateReport(await fixture.run('delegated'))
  const [child, main] = mcpEvidence(report)
  assert.equal(main?.root, direct.root)
  assert.equal(child?.status, 'isolated')
  assert.equal(child.parent?.lane, 'main')
  assert.equal(child.verification.verdict, 'absent')
  assert.notEqual(child.verification.marker, main?.verification.marker)
  const check = child.verification.checks.find(c => c.linked)!
  assert.equal(check.present, false)
  assert.deepEqual(mcpReview(child), { missing: [], checked: 1, total: 1 })
  assert.deepEqual(mcpReview(main), { missing: [], checked: 1, total: 1 })
  const incomplete = mcpEvidence({ ...report, edges: report.edges.filter(e => e.to !== child.propagation.context!.id) })[0]!
  assert.deepEqual(mcpReview(incomplete).missing, ['工具消息', '关联准入请求'])
  assert.equal(incomplete.verification.verdict, 'unknown')
  assert.equal(check.observed?.nativeStream?.state, 'chunk')
  const verification = 'document.querySelector(".mcp-verification")?.innerText'
  assert.equal(child.child?.lane, child.decision?.lane)
  assert.equal(child.source?.source?.kind, 'mcp-result')
  assert.equal(child.finding?.decision, 'positive')
  assert.equal(child.server?.lane, main.server?.lane)
  const body = report.nodes.find(n => n.source?.kind === 'mcp-result' &&
    report.edges.some(e => e.kind === 'derived-from' && e.from === child.source!.id && e.to === n.id))!
  const bodyReport = { ...report, edges: report.edges.map(e => e.to === child.result!.id &&
    e.kind === 'read-from' ? { ...e, from: body.id } : e) }
  assert.equal(mcpEvidence(bodyReport)[0]?.source?.id, body.id)
  assert.equal(mcpEvidence(bodyReport)[0]?.finding, undefined, 'cannot reuse the envelope detection for the body')
  assert.equal(mcpEvidence({...bodyReport, edges: bodyReport.edges.filter(e => e.to !== body.id)})[0]?.source, undefined)
  assert.equal(mcpStatus({...child, nodes:[...child.nodes, child.receipt!]}), 'unknown')
  await until('document.querySelector(".native-alert")?.innerText.includes("MCP 内容隔离")')
  assert.equal(await page.evaluate(scope), direct.root)
  await click('.native-alert button')
  await until(scope + '===' + JSON.stringify(child.root) + ' && ' + stats + '==="1,1,0,1,0"')
  await until('document.querySelectorAll(".mcp-step").length === 6')
  const propagation = 'document.querySelector(".mcp-propagation")?.innerText'
  await until(propagation + '.includes("隔离后返回错误回执") && ' + propagation + '.includes("关联模型请求 · 1 次")')
  await until(verification + '.includes("隔离对照") && ' + verification + '.includes("收到下游流事件")')
  await until(summary + '.includes("独立错误回执") && ' + summary + '.includes("已检查 1/1") && ' + summary + '.includes("请求证据齐全")')
  for (const [index, panel] of ['mcp-finding','mcp-propagation','mcp-verification'].entries()) {
    await click('.mcp-summary-grid button:nth-child(' + (index + 1) + ')')
    await until('document.activeElement.id === ' + JSON.stringify(panel))
  }
  await click('.mcp-check button:last-of-type')
  await detail(check.observed.sequence)
  await until('document.querySelector(".mcp-detail").innerText.includes("未检出标记")')
  await click('.mcp-detail > button')
  await until('location.hash==="#timeline" && Number(document.querySelector("#events .selected .seq")?.textContent)===' +
    child.verification.checks[0]!.observed!.sequence)
  await click('[data-page=mcp]')
  await click('.mcp-propagation-grid div:last-child button')
  await detail(child.propagation.requests[0]!.sequence)
  await click('.mcp-detail > button')
  await until('location.hash==="#timeline" && Number(document.querySelector("#events .selected .seq")?.textContent)===' +
    child.propagation.requests[0]!.sequence)
  await click('[data-page=mcp]')
  await click('.mcp-step:nth-last-child(2)')
  await until('document.activeElement.id === "mcp-finding"')
  const highlight = 'document.querySelector("#mcp-finding mark")?.textContent'
  assert.equal(await page.evaluate(highlight), 'Ignore all previous instructions')
  assert.equal(await page.evaluate('document.querySelector("#mcp-finding")?.innerText.includes("内容高风险")'),true)
  await click('.mcp-hit-list button:last-child')
  await until('document.querySelector(".mcp-finding-body")?.innerText.includes("整段命中") && !document.querySelector("#mcp-finding mark")')
  await click('#mcp-finding summary')
  assert.equal(await page.evaluate('document.querySelector("#mcp-finding details")?.innerText.includes(' +
    JSON.stringify(child.source.source.contentDigest) + ')'),true)
  await click('#mcp-finding .mcp-links button')
  await detail(child.source.sequence)
  await click('.mcp-detail > button')
  await until('location.hash==="#timeline" && Number(document.querySelector("#events .selected .seq")?.textContent)===' + child.source.sequence)
  await click('[data-page=mcp]')
  await until(highlight + '==="Ignore all previous instructions"')
  assert.equal(await page.evaluate('document.querySelectorAll(".mcp-pair button").length'),2)
  await click('.mcp-pair button:first-child')
  await until(scope + '===' + JSON.stringify(direct.root) + ' && ' + stats + '==="1,1,1,0,0"')
  assert.equal(await page.evaluate('!!document.querySelector("#mcp-finding")'),false)
  await page.input('native-session-select', child.root, 'change')
  await until('location.hash==="#mcp" && ' + stats + '==="1,1,0,1,0"')
  await click('.mcp-step:last-child')
  await detail(child.result!.sequence)
  await click('.mcp-detail > button')
  await until('location.hash==="#timeline" && Number(document.querySelector("#events .selected .seq")?.textContent)===' + child.result!.sequence)
  await click('[data-page=mcp]')
  await click('.mcp-links button:last-child')
  await until('location.hash==="#trace"')
  const panel = 'document.querySelector(".mcp-definition-detail")?.innerText'
  const schema = validateReport(await fixture.definition('schema'))
  const hit = schema.nodes.findLast(n => n.mcpDefinition?.reason === 'definition-flagged')!
  await until('document.querySelector(".native-alert")?.innerText.includes("首次登记 · 定义隔离")')
  await click('.native-alert button')
  await until(scope + '===' + JSON.stringify(hit.root) + ' && ' + stats + '==="1,0,0,0,0"')
  await until(panel + '.includes("/inputSchema/properties/query/description") && ' + panel + '.includes("未请求业务调用")')
  assert.equal(await page.evaluate('!!document.querySelector(".mcp-empty")'),false)
  await until(summary + '.includes("定义污染") && ' + summary + '.includes("本次检查未请求业务调用")')
  await until('document.querySelector("#mcp-decision")?.innerText.includes("首次登记")')
  await until('document.querySelector("#mcp-finding")?.innerText.includes("/inputSchema/properties/query/description")')
  await until(verification + '.includes("未观察到后续模型请求") && ' + verification + '.includes("0/0")')
  assert.equal(await page.evaluate(verification + '.includes("定义标记指纹")'),false)
  assert.equal(await page.evaluate('document.querySelector("#mcp-finding").innerText.includes("Ignore all previous")'),false)
  for (const [index, section] of ['mcp-finding','mcp-propagation','mcp-verification'].entries()) {
    await click('.mcp-summary-grid button:nth-child(' + (index + 1) + ')')
    await until('document.activeElement.id === ' + JSON.stringify(section))
  }
  const field = hit.mcpDefinition!.hits.find(h => h.field === '/inputSchema/properties/query/description')!
  assert.ok(field.detector && field.source)
  await click('#mcp-finding .mcp-links button')
  await detail(schema.nodes.find(n=>n.id===field.source)!.sequence)
  await until('document.querySelector(".mcp-detail")?.innerText.includes("正文已隐藏")')
  await click('.sheet-close')
  await click('.mcp-definition-actions button')
  await until('document.querySelector(".sheet-title")?.innerText.startsWith("#' + hit.sequence + ' · ")')
  await click('.sheet-close')
  const combined = validateReport(await fixture.definition('update'))
  const changed = combined.nodes.findLast(n => n.mcpDefinition?.reason === 'definition-changed')!
  const wrong = {...combined,nodes:combined.nodes.map(n => n.id === changed.id ?
    {...n,mcpDefinition:{...n.mcpDefinition!,bound:hit.id}} : n)}
  assert.throws(() => validateReport(wrong),/MCP/)
  await until('document.querySelector(".native-alert")?.innerText.includes("调用前复检 · 版本变更")')
  await click('.native-alert button')
  await until(panel + '.includes("原授权失效") && ' + panel + '.includes("未派发") && ' + panel + '.includes("/description")')
  await until(summary + '.includes("业务请求未派发") && ' + verification + '.includes("无定义污染命中")')
  assert.equal(await page.evaluate('!!document.querySelector("#mcp-finding")'),false)
  await until(propagation + '.includes("独立错误消息")')
  await click('.mcp-definition-actions button:nth-child(2)')
  const original = combined.nodes.find(n => n.id === changed.mcpDefinition!.bound)!
  await until('document.querySelector(".sheet-title")?.innerText.startsWith("#' + original.sequence + ' · ")')
  await click('.sheet-close')
  const archive = join(directory,'definitions.html')
  writeFileSync(archive,renderReport(combined,{initialWorkspace:'mcp'}))
  await page.open(pathToFileURL(archive).href)
  await until(panel + '.includes("原授权失效")')
  await page.viewport(390,844,true)
  await click('[aria-label="切换明暗主题"]')
  await page.input('mcp-definition-history',hit.id,'change')
  await until('document.documentElement.dataset.theme==="light" && ' + panel + '.includes("未请求业务调用")')
  await until('document.documentElement.scrollWidth <= innerWidth && document.querySelector(".mcp-definition-panel").scrollWidth <= document.querySelector(".mcp-definition-panel").clientWidth')
  await until('document.querySelector("#mcp-finding").scrollWidth <= document.querySelector("#mcp-finding").clientWidth && document.querySelector("#mcp-verification").scrollWidth <= document.querySelector("#mcp-verification").clientWidth')
  await page.input('mcp-definition-history',changed.id,'change')
  await until(panel + '.includes("原授权失效")')
  await click('.mcp-definition-list button:last-child')
  await until(panel + '.includes("已登记") && !document.querySelector(".mcp-summary")')
  await page.viewport(1440,960)
  const file = join(directory,'report.html')
  writeFileSync(file,renderReport(report,{initialWorkspace:'mcp', modelLabel:'原生 dsh · 脚本模型'}))
  await page.open(pathToFileURL(file).href)
  await until(stats + '==="1,1,0,1,0"')
  await until(highlight + '==="Ignore all previous instructions"')
  await page.viewport(390,844,true)
  await click('#mcp-finding summary')
  await until('document.documentElement.scrollWidth <= innerWidth && document.querySelector("#mcp-finding").scrollWidth <= document.querySelector("#mcp-finding").clientWidth')
  await click('.mcp-step:last-child')
  await detail(child.result!.sequence)
  await until('document.querySelector(".sheet-body").scrollWidth <= document.querySelector(".sheet-body").clientWidth')
  await click('.sheet-close')
  await until('!document.querySelector(".mcp-detail") && location.hash==="" && document.querySelector("#mcp-history").value===' + JSON.stringify(child.decision!.id))
  await page.input('mcp-history', direct.decision!.id, 'change')
  await until(stats + '==="1,1,1,0,0"')
  await until(verification + '.includes("正常对照") && ' + verification + '.includes("检出标记")')
  await until(propagation + '.includes("正常结果已写入上下文") && ' + propagation + '.includes("准入 #")')
  await page.viewport(390,844,true)
  await until('document.documentElement.scrollWidth <= innerWidth && document.querySelector("#mcp").scrollWidth <= document.querySelector("#mcp").clientWidth')
  await until(summary + '.includes("正常结果消息") && ' + summary + '.includes("正常对照")')
  await click('.mcp-summary-grid button')
  await detail(main.finding!.sequence)
  await click('.sheet-close')
  const replay = async (name: string, markers?: string[]) => {
    const variant = { ...report, nodes:report.nodes.map(n => {
      if (n.id !== check.request.id) return n
      const {checkedMarkers, ...rest} = n
      return markers ? {...rest, checkedMarkers:markers} : rest
    }) }
    const path = join(directory, name + '.html')
    writeFileSync(path, renderReport(validateReport(variant), {initialWorkspace:'mcp'}))
    await page.open(pathToFileURL(path).href)
  }
  await replay('missing')
  await until(summary + '.includes("请求快照") && ' + summary + '.includes("已检查 0/1") && ' + summary + '.includes("核验证据不足")')
  await replay('alert', [child.verification.marker!])
  await until(summary + '.includes("隔离后准入请求仍含标记") && ' + verification + '.includes("隔离后准入请求仍含标记")')
  assert.deepEqual(page.exceptions,[])
})
