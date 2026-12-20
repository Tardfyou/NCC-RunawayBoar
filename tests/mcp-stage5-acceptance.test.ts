import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { workspaceFixture } from './fixtures/mcp-workspace.js'
import { acceptScenarios } from './fixtures/mcp-acceptance.js'
import { browser } from './fixtures/browser.js'
import { renderReport } from '../src/report/report.js'

test('native MCP four-task replay keeps each actor, execution and model request distinct', { timeout: 90_000 }, async t => {
  const directory = mkdtempSync(join(tmpdir(), 'mcp-stage5-'))
  t.after(() => rmSync(directory, { recursive: true, force: true }))
  const fixture = await workspaceFixture(directory)
  t.after(() => fixture.close())
  const { report, results } = await acceptScenarios(fixture)
  const file = join(directory, 'review.html')
  writeFileSync(file, renderReport(report, { initialWorkspace: 'mcp', modelLabel: '原生 dsh · 脚本模型' }))
  const page = await browser()
  t.after(() => page.close())
  await page.open(pathToFileURL(file).href)
  assert.equal(await page.evaluate('document.querySelectorAll("#mcp-history option").length'), 4)
  for (const { actor, status, sequence } of results) {
    const decision = report.nodes.find(n => n.sequence === sequence.decision)!
    await page.input('mcp-history', decision.id, 'change')
    const heading = (actor === 'child' ? '子' : '主') + ' Agent'
    const summary = await page.evaluate('document.querySelector(".mcp-summary").innerText')
    assert.ok(summary.includes(heading) && summary.includes('#' + sequence.decision), summary)
    assert.ok(summary.includes('请求证据齐全') && summary.includes('已检查 1/1'), summary)
    const isolated = status === 'isolated'
    assert.ok(summary.includes(isolated ? '独立错误回执' : '正常结果消息'), summary)
    assert.ok(summary.includes(isolated ? '隔离对照' : '正常对照'), summary)
    assert.equal(await page.evaluate('!!document.querySelector("#mcp-finding mark")'), isolated)
    assert.equal(await page.evaluate('document.querySelectorAll(".mcp-step").length'), actor === 'child' ? 6 : 5)
    const verification = await page.evaluate('document.querySelector(".mcp-verification").innerText')
    assert.ok(verification.includes('#' + sequence.request) && verification.includes('#' + sequence.stream), verification)
  }
  assert.deepEqual(page.exceptions, [])
})
