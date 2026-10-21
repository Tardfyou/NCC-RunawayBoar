import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { test } from 'node:test'
import { projectReport, renderReport } from '../src/report/report.js'
import { browser } from './fixtures/browser.js'

test('N15 page displays only passed multi-agent validation evidence', { timeout: 25_000 }, async () => {
  const directory = mkdtempSync(join(tmpdir(), 'ncc-n15-ui-'))
  const reportPath = join(directory, 'report.html')
  writeFileSync(reportPath, renderReport(projectReport([])), { mode: 0o600 })
  const app = await browser()
  try {
    await app.open(pathToFileURL(reportPath).href + '#n15')
    assert.equal(await app.evaluate('document.querySelector("#n15")?.hidden'), false)
    assert.equal(await app.evaluate('document.querySelector(".n15-live-runner button")?.textContent?.includes("运行 N15 验证")'), true)
    assert.equal(await app.evaluate('document.querySelectorAll(".n15-live-runner select option").length'), 2)
    assert.equal(await app.evaluate('document.querySelector(".n15-header h2")?.textContent'), '多层 Agent 与 MCP 并发')
    assert.equal(await app.evaluate('document.querySelectorAll(".n15-run-tabs [role=tab]").length'), 3)
    assert.equal(await app.evaluate('document.querySelector(".n15-verified-mark")?.textContent?.includes("已验证开发证据")'), true)
    assert.equal(await app.evaluate('document.querySelector(".n15-agent-tree")?.textContent?.includes("孙 Agent · alpha")'), true)
    assert.equal(await app.evaluate('document.querySelectorAll(".n15-track-bar").length'), 2)
    assert.equal(await app.evaluate('document.querySelector(".n15-overlap-label")?.textContent?.includes("已观察到并发")'), true)
    assert.equal(await app.evaluate('document.querySelectorAll(".n15-file-effect").length'), 2)
    assert.equal(await app.evaluate('document.querySelector(".n15-tests")?.textContent?.includes("5 / 5 通过")'), true)
    assert.equal(await app.evaluate('document.body.textContent.includes("失败样本")'), false)
    await app.click('.n15-run-tabs button:first-child')
    await new Promise((resolve) => setTimeout(resolve, 50))
    assert.equal(await app.evaluate('document.querySelector(".n15-provenance")?.textContent?.includes("run-uqeX2d")'), true)
    await app.viewport(390, 844, true)
    assert.equal(await app.evaluate('document.documentElement.scrollWidth <= innerWidth'), true)
    assert.deepEqual(app.exceptions, [])
  } finally {
    await app.close()
    rmSync(directory, { recursive: true, force: true })
  }
})
