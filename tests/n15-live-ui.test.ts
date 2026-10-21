import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createServer } from 'node:net'
import { test } from 'node:test'
import { projectReport, renderReport } from '../src/report/report.js'
import { browser } from './fixtures/browser.js'

async function availablePort(): Promise<number> {
  const server = createServer()
  await new Promise<void>((resolve, reject) => server.once('error', reject).listen(0, '127.0.0.1', resolve))
  const port = (server.address() as { port: number }).port
  await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()))
  return port
}

test('N15 selected live scenario streams linked retry, file and credential evidence to the page', { timeout: 120_000 }, async () => {
  const directory = mkdtempSync(join(tmpdir(), 'ncc-n15-live-'))
  const reportPath = join(directory, 'report.html')
  writeFileSync(reportPath, renderReport(projectReport([])), { mode: 0o600 })
  const port = await availablePort()
  const baseUrl = `http://127.0.0.1:${port}`
  const server = spawn(process.execPath, ['--import', 'tsx', 'scripts/serve-observatory.ts', '--port', String(port), '--file', reportPath], {
    cwd: process.cwd(), stdio: ['ignore', 'ignore', 'pipe']
  })
  let app: Awaited<ReturnType<typeof browser>> | undefined
  try {
    let ready = false
    for (let attempt = 0; attempt < 100; attempt++) {
      if (server.exitCode !== null) throw new Error('Observatory server exited before startup')
      try { const response = await fetch(`${baseUrl}/healthz`); if (response.ok) { ready = true; break } }
      catch { /* server is still starting */ }
      await new Promise((resolve) => setTimeout(resolve, 50))
    }
    assert.equal(ready, true)

    const invalidScenario = await fetch(`${baseUrl}/api/n15/run`, {
      method: 'POST', headers: { 'x-ncc-request': 'n15', origin: baseUrl, 'content-type': 'application/json' },
      body: JSON.stringify({ scenario: 'not-a-scenario' })
    })
    assert.equal(invalidScenario.status, 400)

    app = await browser()
    await app.open(`${baseUrl}/#n15`)
    await app.evaluate('(()=>{const select=document.querySelector(".n15-live-runner select");select.value="retry-credential";select.dispatchEvent(new Event("change",{bubbles:true}))})()')
    assert.equal(await app.evaluate('document.querySelector(".n15-live-runner select")?.value'), 'retry-credential')
    await app.click('.n15-live-runner button')
    let running = false
    for (let attempt = 0; attempt < 40; attempt++) {
      running = await app.evaluate('document.querySelector(".n15-live-runner .pill")?.textContent === "运行中"') as boolean
      if (running) break
      await new Promise((resolve) => setTimeout(resolve, 25))
    }
    assert.equal(running, true)
    const duplicate = await fetch(`${baseUrl}/api/n15/run`, {
      method: 'POST', headers: { 'x-ncc-request': 'n15', origin: baseUrl, 'content-type': 'application/json' },
      body: JSON.stringify({ scenario: 'baseline' })
    })
    assert.equal(duplicate.status, 409)

    let detail = ''
    for (let attempt = 0; attempt < 300; attempt++) {
      detail = String(await app.evaluate('document.querySelector(".n15-live-details")?.textContent ?? ""'))
      if (detail.includes('运行事件时间线')) break
      await new Promise((resolve) => setTimeout(resolve, 50))
    }
    assert.match(detail, /断线重试/u)
    assert.match(detail, /已阻断/u)
    assert.match(detail, /凭据值未进入模型/u)
    assert.match(detail, /alpha\.txt/u)
    assert.match(detail, /beta\.txt/u)
    assert.match(detail, /mcp\.proxy-dispatch/u)
    assert.equal(detail.includes('SYNTHETIC_N15_CREDENTIAL'), false)
    assert.equal(detail.includes('/tmp/ncc-parallel-chain-'), false)
    await app.viewport(390, 844, true)
    assert.equal(await app.evaluate('document.documentElement.scrollWidth <= innerWidth'), true)
    assert.deepEqual(app.exceptions, [])
  } finally {
    await app?.close()
    if (server.exitCode === null) await new Promise<void>((resolve) => {
      server.once('exit', () => resolve())
      server.kill('SIGTERM')
    })
    rmSync(directory, { recursive: true, force: true })
  }
})
