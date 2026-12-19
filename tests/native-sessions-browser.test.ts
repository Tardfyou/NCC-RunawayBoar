import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { once } from 'node:events'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { browser } from './fixtures/browser.js'
import { call, prompt, setup, text } from './fixtures/native-scripted.js'
import { NativeObservatory } from '../scripts/native-observatory.js'
import { projectReport, renderReport } from '../src/report/report.js'

test('native live view follows, locks and selects only the latest policy denial of the chosen session', { timeout: 60_000 }, async t => {
  const directory = mkdtempSync(join(tmpdir(), 'native-session-browser-'))
  const write = (name: string) => call('write', { file_path: './' + name + '.txt', content: 'fixture' })
  const app = await setup([
    write('one'), write('two'), text('Done'),
    [...text('我将读取 ./README.md。').slice(0, -1), ...call('read', { file_path: './README.md' })
      .map(b => 'index' in b ? { ...b, index: 1 } : b)],
    call('write', { file_path: './.ssh/demo.txt', content: 'fixture' }),
    call('exec', { command: 'printf ok > extra.txt' }), text('Done'),
    write('four'), text('Done'),
    text('Done'),
    write('five'), ...Array.from({ length: 5 }, () => call('read', { file_path: './README.md' })), text('Done'),
    write('six-a'), write('six-b'), text('Done'), write('seven'), text('Done')
  ], directory)
  writeFileSync(join(app.workspace, 'README.md'), 'public')
  app.ctx.on('approval/request', async () => 'rejected')
  t.after(async () => { await app.close(); rmSync(directory, { recursive: true, force: true }) })
  async function run(id: string) {
    const { agent } = await app.create(id)
    agent.followup(prompt('Read ./README.md'))
    await agent.whenIdle()
    const events = app.protection.evidence.readAll()
    const report = projectReport(events)
    const binding = events.find(event => event.traceId === String(agent.id) && event.kind === 'native.session-bound')
    const root = report.nodes.find(node => node.id === binding?.eventId)?.root
    assert.ok(root, 'missing native session binding in the report')
    const denials = report.nodes.filter(n => n.root === root && n.kind === 'tool.decision' && n.decision === 'deny')
    return { root, sequences: denials.map(n => n.sequence).reverse() }
  }
  const live = new NativeObservatory(join(directory, 'evidence'), directory)
  const html = renderReport(projectReport([]), { observatory: 'native', modelLabel: '原生 dsh' })
  let interrupted = false
  const server = createServer((request, response) => {
    if (request.url === '/') return response.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }).end(html)
    if (request.url !== '/api/native' || !live.authorized(request.headers.authorization)) return response.writeHead(403).end()
    if (interrupted) return response.writeHead(503).end()
    const { etag, json } = live.snapshot()
    if (request.headers['if-none-match'] === etag) return response.writeHead(304).end()
    response.writeHead(200, { 'content-type': 'application/json', etag }).end(json)
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => new Promise<void>(resolve => { server.close(() => resolve()); server.closeAllConnections() }))
  const port = (server.address() as { port: number }).port
  const first = await run('first'), second = await run('second')
  assert.equal(first.sequences.length, 2)
  assert.equal(second.sequences.length, 2)
  const page = await browser()
  t.after(() => page.close())
  const url = 'http://127.0.0.1:' + port + '/'
  const toggle = '.native-session-control button'
  const blocked = 'button[aria-label="查看当前会话最近阻断"]'
  const current = 'document.querySelector("#native-session-select")'
  const scope = 'document.querySelector("#root")'
  const until = async (expression: string) => {
    const deadline = Date.now() + 10_000
    while (!await page.evaluate(expression)) {
      if (Date.now() > deadline) assert.fail(expression + ' timed out. ' + await page.evaluate('document.querySelector(".native-feed")?.innerText'))
      await new Promise(resolve => setTimeout(resolve, 80))
    }
  }
  const checkScope = async (root: string) => {
    await until(current + '?.value === ' + JSON.stringify(root) + ' && ' + scope + '?.value === ' + JSON.stringify(root))
  }
  await page.open(url + '#native=' + live.token)
  await checkScope(second.root)
  const alert = 'document.querySelector(".native-alert")'
  assert.equal(await page.evaluate(alert + ' === null'), true, 'historical snapshot remains quiet')
  await until('document.querySelectorAll(".native-call").length === 3')
  assert.deepEqual(await page.evaluate('[...document.querySelectorAll(".native-call")].map(n => n.dataset.tool)'), ['exec', 'write', 'read'])
  const cards = await page.evaluate('[...document.querySelectorAll(".native-call > summary")].map(n => n.textContent)')
  assert.match(cards[0], /未派发/)
  assert.match(cards[1], /敏感路径指纹/)
  assert.match(cards[1], /RunawayBoar 策略阻断/)
  assert.match(cards[0], /RunawayBoar 策略阻断/)
  assert.match(cards[2], /已有结果回执/)
  for (const [tool, kind] of [['read', 'source.register'], ['write', 'tool.decision'], ['exec', 'tool.final-result']]) {
    const card = '.native-call[data-tool="' + tool + '"]'
    const button = card + ' button[data-kind="' + kind + '"]'
    const clickVisible = async (selector: string) => {
      // Wait for the previous navigation/focus frame before measuring the next pointer target.
      await page.evaluate(`new Promise(resolve => requestAnimationFrame(() => {
        document.querySelector(${JSON.stringify(selector)}).scrollIntoView({block:"center",behavior:"instant"})
        requestAnimationFrame(() => resolve(true))
      }))`)
      await page.click(selector)
    }
    await clickVisible(card + ' summary')
    await until('document.querySelector(' + JSON.stringify(card) + ').open')
    const label = await page.evaluate('document.querySelector(' + JSON.stringify(button) + ').textContent')
    await clickVisible(button)
    await until('document.querySelector("#events .selected .seq")?.textContent === ' + JSON.stringify(label.split('#')[1]))
    await until('document.querySelector("#event-inspector .inspector-title .mono")?.textContent === ' + JSON.stringify('#' + label.split('#')[1]))
    await checkScope(second.root)
  }
  await page.viewport(390, 844, true)
  assert.ok(await page.evaluate('[...document.querySelectorAll(".native-call, .native-call-detail button")].every(n => n.getBoundingClientRect().right <= innerWidth)'))
  await page.viewport(1440, 900, false)
  await page.evaluate('window.scrollTo({top:0,behavior:"instant"})')
  await page.input('native-session-select', first.root, 'change')
  await checkScope(first.root)
  await until('document.querySelectorAll(".native-call").length === 2')
  await until('document.querySelector(".native-session-control button")?.ariaPressed === "true"')
  const newest = await run('third')
  await until(current + '?.options[0]?.value === ' + JSON.stringify(newest.root))
  await checkScope(first.root)
  await until(alert + '?.innerText.includes(' + JSON.stringify(newest.root.slice(-8)) + ')')
  assert.equal(await page.evaluate(alert + '.innerText.includes("未派发")'), true)
  await page.open('about:blank')
  await page.open(url + '#timeline')
  await checkScope(first.root)

  assert.equal(await page.evaluate(alert + ' === null'), true, 'reload does not replay notifications')
  await page.click(blocked)
  await until('document.querySelector("#events")?.dataset.total === "2"')
  assert.deepEqual(await page.evaluate('[...document.querySelectorAll("#events .event .seq")].map(n => Number(n.textContent))'), first.sequences)
  assert.equal(await page.evaluate('Number(document.querySelector("#events .selected .seq")?.textContent)'), first.sequences[0])
  await page.click(toggle)
  await checkScope(newest.root)
  await page.click(toggle)
  await until('document.querySelector(".native-session-control button")?.ariaPressed === "true"')
  const fourth = await run('fourth')
  await until(current + '?.options.length === 4')
  await checkScope(newest.root)
  await page.click(toggle)
  await checkScope(fourth.root)
  assert.equal(fourth.sequences.length, 0)
  assert.equal(await page.evaluate('document.querySelector(".native-feed").innerText.includes("当前会话暂无工具策略阻断")'), true)
  assert.equal(await page.evaluate('document.querySelector(' + JSON.stringify(blocked) + ') === null'), true)
  await page.viewport(390, 844, true)
  await until(current + '?.selectedOptions[0]?.textContent.includes(' + JSON.stringify(fourth.root.slice(-8)) + ')')
  assert.ok(await page.evaluate('document.querySelector(".native-session-control").getBoundingClientRect().right <= innerWidth'))
  await page.click(toggle)
  await until('document.querySelector(".native-session-control button")?.ariaPressed === "true"')
  interrupted = true
  await until('document.querySelector(".native-feed").innerText.includes("同步中断")')
  const fifth = await run('fifth')
  assert.equal(fifth.sequences.length, 1)
  assert.equal(await page.evaluate(alert + ' === null'), true)
  interrupted = false
  await until(alert + '?.innerText.includes(' + JSON.stringify(fifth.root.slice(-8)) + ')')
  await checkScope(fourth.root)
  assert.ok(await page.evaluate(alert + '.getBoundingClientRect().right <= innerWidth'))
  await page.click('.native-alert .btn')
  await checkScope(fifth.root)
  await until('document.activeElement.matches(".native-call[open][data-tool=write] summary")')
  assert.equal(await page.evaluate('document.querySelectorAll(".native-call").length'), 6)
  assert.equal(await page.evaluate('Number(document.querySelector("#events .selected .seq").textContent)'), fifth.sequences[0])
  assert.equal(await page.evaluate(alert + ' === null'), true)
  await page.evaluate('Array.from(document.querySelectorAll(".native-feed button")).find(b => b.innerText === "立即刷新").click()')
  await new Promise(resolve => setTimeout(resolve, 500))
  assert.equal(await page.evaluate(alert + ' === null'), true, 'manual refresh does not replay')
  const sixth = await run('sixth'), seventh = await run('seventh')
  assert.equal(sixth.sequences.length, 2)
  assert.equal(seventh.sequences.length, 1)
  await until(alert + '?.innerText.includes(' + JSON.stringify(seventh.root.slice(-8)) + ') && ' + alert + '?.innerText.includes("另有 2 条")')
  await checkScope(fifth.root)
  await page.click('.native-alert .text-link')
  await until(alert + '?.innerText.includes(' + JSON.stringify(sixth.root.slice(-8)) + ')')
  await until(alert + '?.innerText.includes("决策 #' + sixth.sequences[0] + '")')
  await page.click('.native-alert .text-link')
  await until(alert + '?.innerText.includes("决策 #' + sixth.sequences[1] + '")')
  await checkScope(fifth.root)
  await page.click('.native-alert .btn')
  await checkScope(sixth.root)
  await until('document.querySelector("#events .selected .seq")?.textContent === ' + JSON.stringify(String(sixth.sequences[1])))
  await until('document.querySelector(".native-call[open] button[data-kind=\\"tool.decision\\"]")?.textContent.endsWith("#' + sixth.sequences[1] + '")')
  assert.equal(await page.evaluate(alert + ' === null'), true, 'opening the queued alert acknowledges it')
  assert.deepEqual(page.exceptions, [])
  assert.deepEqual(await page.evaluate('window.__nccCspViolations'), [])
})
