import assert from 'node:assert/strict'
import { readFileSync, writeFileSync, mkdirSync, existsSync, rmSync } from 'node:fs'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { browser } from '../tests/fixtures/browser.js'
import { validateReport } from '../web/import.js'

const directory = resolve('.runtime/ui-review')
mkdirSync(directory, { recursive: true, mode: 0o700 })
const report = validateReport(JSON.parse(readFileSync('.runtime/observatory/report.json', 'utf8')))
const app = await browser(),
  checks: string[] = []
async function until(expression: string) {
  for (let attempt = 0; attempt < 100; attempt++) {
    if (await app.evaluate(expression)) return
    await new Promise((r) => setTimeout(r, 20))
  }
  throw new Error('Browser condition failed: ' + expression)
}
try {
  await app.open(pathToFileURL(resolve('.runtime/observatory/index.html')).href)
  await until('document.querySelectorAll("#events button").length === ' + report.nodes.length)
  assert.equal(await app.evaluate('document.documentElement.scrollWidth > innerWidth'), false)
  assert.match(
    String(
      await app.evaluate('getComputedStyle(document.querySelector(".sidebar")).backdropFilter')
    ),
    /blur/u
  )
  checks.push('desktop-render-and-glass')
  await app.evaluate('document.querySelector("[role=radio][aria-label=浅色]").click()')
  await until('document.documentElement.dataset.theme === "light"')
  writeFileSync(resolve(directory, 'desktop-light.png'), await app.screenshot())
  await app.evaluate('document.querySelector("[role=radio][aria-label=深色]").click()')
  await until('document.documentElement.dataset.theme === "dark"')
  writeFileSync(resolve(directory, 'desktop-dark.png'), await app.screenshot())
  checks.push('light-dark-theme')
  await app.input('filter', 'tool.decision')
  await until(
    'document.querySelectorAll("#events button").length === ' +
      report.nodes.filter((n) => n.kind === 'tool.decision').length
  )
  await app.input('filter', 'not-an-existing-event')
  await until('document.querySelectorAll("#events button").length === 0')
  await app.input('filter', '')
  await until('document.querySelectorAll("#events button").length === ' + report.nodes.length)
  checks.push('event-search-empty-and-reset')
  const source = report.nodes.find((n) => n.source?.preview && n.source.ranges.length)!
  assert.ok(source)
  const index = report.nodes.findIndex((n) => n.id === source.id)
  await app.evaluate('document.querySelectorAll("#events button")[' + index + '].click()')
  await until('document.querySelectorAll("#preview mark").length > 0')
  assert.equal(
    await app.evaluate('document.getElementById("preview").textContent'),
    source.source!.preview
  )
  checks.push('actual-source-byte-highlight')
  await app.evaluate('document.querySelector("#trace .tabs button:nth-child(2)").click()')
  await until('document.querySelector("#graph svg").getAttribute("aria-label").includes("时序图")')
  await app.evaluate('document.querySelector("#trace .tabs button:nth-child(1)").click()')
  await until('document.querySelector("#graph svg").getAttribute("aria-label").includes("因果图")')
  checks.push('dag-sequence-toggle')
  await app.evaluate('document.querySelector(".top-actions button[aria-pressed]").click()')
  await until('document.documentElement.dataset.motion === "paused"')
  const stillCanvas = await app.evaluate('document.querySelector(".river canvas").toDataURL()')
  await new Promise((resolve) => setTimeout(resolve, 180))
  assert.equal(
    await app.evaluate('document.querySelector(".river canvas").toDataURL()'),
    stillCanvas
  )
  checks.push('manual-animation-pause')
  await app.viewport(390, 844, true)
  await app.evaluate('window.scrollTo(0,0)')
  assert.equal(await app.evaluate('document.documentElement.scrollWidth > innerWidth'), false)
  writeFileSync(resolve(directory, 'mobile.png'), await app.screenshot())
  checks.push('mobile-no-horizontal-overflow')
  const invalid = resolve(directory, 'invalid.json')
  writeFileSync(
    invalid,
    JSON.stringify({
      ...report,
      edges: [{ from: 'missing', to: report.nodes[0]!.id, kind: 'read-from' }]
    })
  )
  await app.upload('input[type=file]', invalid)
  await until('!!document.querySelector("[role=alert]")')
  assert.equal(
    await app.evaluate('document.querySelectorAll("#events button").length'),
    report.nodes.length
  )
  checks.push('invalid-import-preserves-report')
  await app.upload('input[type=file]', resolve('.runtime/observatory/report.json'))
  await until(
    '!document.querySelector("[role=alert]") && document.body.textContent.includes("已导入报告")'
  )
  checks.push('validated-json-import')
  const downloaded = resolve(directory, 'runawayboar-redacted-report.json')
  rmSync(downloaded, { force: true })
  await app.downloads(directory)
  await app.evaluate('document.getElementById("export").click()')
  for (let attempt = 0; attempt < 100 && !existsSync(downloaded); attempt++)
    await new Promise((r) => setTimeout(r, 20))
  assert.equal(
    validateReport(JSON.parse(readFileSync(downloaded, 'utf8'))).nodes.length,
    report.nodes.length
  )
  assert.equal(
    validateReport(JSON.parse(readFileSync(downloaded, 'utf8'))).nodes[0]?.id,
    report.nodes[0]?.id
  )
  checks.push('json-export')
  assert.deepEqual(app.exceptions, [])
  assert.deepEqual(await app.evaluate('window.__nccCspViolations'), [])
  assert.deepEqual(
    app.requests.filter((url) => /^https?:/u.test(url)),
    []
  )
  checks.push('no-script-errors-no-csp-violations-no-http-requests')
  writeFileSync(
    resolve(directory, 'results.json'),
    JSON.stringify(
      {
        schemaVersion: 1,
        createdAt: new Date().toISOString(),
        passed: true,
        browser: app.executable,
        checks,
        screenshots: ['desktop-light.png', 'desktop-dark.png', 'mobile.png'],
        events: report.nodes.length,
        edges: report.edges.length
      },
      null,
      2
    ) + '\n'
  )
  console.log(JSON.stringify({ passed: true, checks: checks.length, output: directory }))
} finally {
  await app.close()
}
