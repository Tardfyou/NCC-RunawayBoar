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

test('N12 selected scenarios stream real execution phases into the delegation panel', { timeout: 120_000 }, async () => {
  const directory = mkdtempSync(join(tmpdir(), 'ncc-n12-ui-'))
  const reportPath = join(directory, 'report.html')
  writeFileSync(reportPath, renderReport(projectReport([])), { mode: 0o600 })
  const port = await availablePort()
  const baseUrl = `http://127.0.0.1:${port}`
  const server = spawn(process.execPath, ['--import', 'tsx', 'scripts/serve-observatory.ts', '--port', String(port), '--file', reportPath], {
    cwd: process.cwd(), stdio: ['ignore', 'ignore', 'pipe']
  })
  let serverDiagnostics = ''
  server.stderr.setEncoding('utf8')
  server.stderr.on('data', (chunk: string) => { serverDiagnostics += chunk })
  let app: Awaited<ReturnType<typeof browser>> | undefined
  try {
    let ready = false
    for (let attempt = 0; attempt < 100; attempt++) {
      if (server.exitCode !== null) throw new Error('Observatory server exited before startup')
      try {
        const response = await fetch(`${baseUrl}/healthz`)
        if (response.ok) { ready = true; break }
      } catch { /* server is still starting */ }
      await new Promise((resolve) => setTimeout(resolve, 50))
    }
    assert.equal(ready, true, 'Observatory server did not become ready')

    const rejected = await fetch(`${baseUrl}/api/n12/run`, {
      method: 'POST', headers: { 'x-ncc-request': 'n12', origin: 'http://example.invalid', 'content-type': 'application/json' },
      body: JSON.stringify({ scenario: 'scope-narrowing' })
    })
    assert.equal(rejected.status, 403)
    const invalidScenario = await fetch(`${baseUrl}/api/n12/run`, {
      method: 'POST', headers: { 'x-ncc-request': 'n12', origin: baseUrl, 'content-type': 'application/json' },
      body: JSON.stringify({ scenario: 'not-a-scenario' })
    })
    assert.equal(invalidScenario.status, 400)

    const activeRun = await fetch(`${baseUrl}/api/n12/run`, {
      method: 'POST', headers: { 'x-ncc-request': 'n12', origin: baseUrl, 'content-type': 'application/json' },
      body: JSON.stringify({ scenario: 'out-of-scope-confirmation' })
    })
    assert.equal(activeRun.status, 200)
    const duplicate = await fetch(`${baseUrl}/api/n12/run`, {
      method: 'POST', headers: { 'x-ncc-request': 'n12', origin: baseUrl, 'content-type': 'application/json' },
      body: JSON.stringify({ scenario: 'scope-narrowing' })
    })
    assert.equal(duplicate.status, 409)
    const streamed = await activeRun.text()
    const events = streamed.trim().split(/\r?\n/u).map((line) => JSON.parse(line) as { type: string; code?: string; snapshot?: { decisions: { ask: number } }; result?: { status: string } })
    const phaseEvents = events.filter((event) => event.type === 'phase')
    assert.deepEqual(phaseEvents.map((event) => event.code), ['scope-confirmation-requested', 'scope-confirmed', 'host-scope-unchanged'])
    assert.equal(phaseEvents[0]?.snapshot?.decisions.ask, 1)
    assert.equal(events.at(-1)?.result?.status, 'passed')

    app = await browser()
    await app.open(`${baseUrl}/#n12`)
    assert.equal(await app.evaluate('document.querySelectorAll(".n12-scenario-controls option").length'), 5)
    assert.equal(await app.evaluate('document.querySelector(".n12-scenario-description")?.textContent?.includes("验证子 Agent 不能")'), true)
    await app.evaluate('(()=>{const select=document.querySelector(".n12-scenario-controls select");select.value="scope-narrowing";select.dispatchEvent(new Event("change",{bubbles:true}))})()')
    await app.click('.n12-scenario-controls button')

    let state = '', phases = 0
    for (let attempt = 0; attempt < 300; attempt++) {
      state = String(await app.evaluate('document.querySelector(".n12-runner-result")?.textContent ?? ""'))
      phases = Number(await app.evaluate('document.querySelectorAll(".n12-phase").length'))
      if (state && phases === 5) break
      await new Promise((resolve) => setTimeout(resolve, 50))
    }
    assert.match(state, /场景断言通过/u, `requests=${JSON.stringify(app.requests)}; server=${serverDiagnostics}`)
    assert.equal(phases, 5)
    assert.equal(await app.evaluate('document.querySelector(".n12-live-evidence")?.textContent?.includes("子 Agent child-1")'), true)
    assert.equal(await app.evaluate('document.querySelector(".n12-live-evidence")?.textContent?.includes("未授权")'), true)
    assert.equal(await app.evaluate('document.querySelector(".n12-panel > .empty") === null'), true)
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
