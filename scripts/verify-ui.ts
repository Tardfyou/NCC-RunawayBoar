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
  checks: string[] = [],
  screenshots: string[] = []
async function until(expression: string) {
  for (let i = 0; i < 150; i++) {
    if (await app.evaluate(expression)) return
    await new Promise((r) => setTimeout(r, 20))
  }
  throw new Error('Browser condition failed: ' + expression)
}
async function click(selector: string) {
  await app.evaluate('document.querySelector(' + JSON.stringify(selector) + ').click()')
}
async function nav(id: string) {
  await click('nav [data-page="' + id + '"]')
  await until(
    'document.querySelector("nav [aria-current=location]").dataset.page === ' + JSON.stringify(id)
  )
}
async function shot(name: string) {
  screenshots.push(name + '.png')
  writeFileSync(resolve(directory, name + '.png'), await app.screenshot())
}
async function setRange(value: number) {
  await app.evaluate(
    '(()=>{const input=document.getElementById("mission-progress");Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,"value").set.call(input,' +
      JSON.stringify(String(value)) +
      ');input.dispatchEvent(new Event("input",{bubbles:true}))})()'
  )
}
try {
  await app.open(pathToFileURL(resolve('.runtime/observatory/index.html')).href)
  await until('document.querySelector(".trace-stage-canvas")?.dataset.ready === "true"')
  assert.equal(await app.evaluate('document.documentElement.scrollWidth > innerWidth'), false)
  assert.equal(
    await app.evaluate(
      '!!document.querySelector(".hero,.evidence-atlas,.risk-observer,.task-deck")'
    ),
    false
  )
  assert.equal(
    await app.evaluate('document.querySelectorAll("#events button").length'),
    report.nodes.length
  )
  assert.equal(
    await app.evaluate('document.querySelectorAll(".workbench-page:not([hidden])").length'),
    0
  )
  checks.push('task-workspace-replaces-editorial-home')
  await click('[role=radio][aria-label=浅色]')
  await until('document.documentElement.dataset.theme === "light"')
  await new Promise((r) => setTimeout(r, 450))
  await shot('desktop-light')
  await click('[role=radio][aria-label=深色]')
  await until('document.documentElement.dataset.theme === "dark"')
  await new Promise((r) => setTimeout(r, 250))
  await shot('desktop-dark')
  checks.push('light-and-dark-command-workspace')
  const initialRoot = await app.evaluate('document.getElementById("mission-task").value')
  const tickIds = await app.evaluate(
    '[...document.querySelectorAll(".mission-event-ticks button")].map(button=>button.dataset.eventId)'
  )
  assert.ok(tickIds.length > 5)
  assert.ok(
    tickIds.every((id: string) =>
      report.nodes.some((node) => node.id === id && node.root === initialRoot)
    )
  )
  await click('.mission-event-ticks button.deny')
  const denyId = await app.evaluate('document.querySelector(".mission-event").dataset.eventId')
  assert.equal(report.nodes.find((n) => n.id === denyId)?.decision, 'deny')
  assert.ok(
    await app.evaluate('document.querySelector(".mission-event h2").textContent.includes("阻断")')
  )
  checks.push('playback-ticks-are-actual-task-events')
  await setRange(0)
  await until('document.getElementById("mission-progress").value === "0"')
  await click('[aria-label=开始任务回放]')
  await until('Number(document.getElementById("mission-progress").value)>0')
  await click('[aria-label=暂停任务回放]')
  const stopped = await app.evaluate('document.getElementById("mission-progress").value')
  await new Promise((r) => setTimeout(r, 150))
  assert.equal(await app.evaluate('document.getElementById("mission-progress").value'), stopped)
  await click('[aria-label=下一个回放事件]')
  assert.equal(
    Number(await app.evaluate('document.getElementById("mission-progress").value')),
    Number(stopped) + 1
  )
  await click('[aria-label=上一个回放事件]')
  assert.equal(await app.evaluate('document.getElementById("mission-progress").value'), stopped)
  await app.input('mission-speed', '2', 'change')
  checks.push('task-playback-play-pause-scrub-and-step')
  const callNode = await app.evaluate(
    '[...document.querySelectorAll("#mission-node option")].find(option=>option.value.startsWith("call:")).value'
  )
  await app.input('mission-node', callNode, 'change')
  await until('document.getElementById("mission-node").value === ' + JSON.stringify(callNode))
  const focusedEventId = await app.evaluate(
    'document.querySelector(".mission-event").dataset.eventId'
  )
  assert.equal(report.nodes.find((n) => n.id === focusedEventId)?.root, initialRoot)
  checks.push('topology-selection-links-current-evidence')
  await click('.mission-event-ticks button.positive')
  assert.ok(
    await app.evaluate('document.getElementById("mission-node").value.startsWith("source:")')
  )
  assert.ok(
    await app.evaluate(
      'document.querySelector(".mission-event h2").textContent.includes("检出注入")'
    )
  )
  checks.push('detection-event-focuses-its-recorded-source')

  const named = report.nodes.find(
    (n) => n.source?.kind === 'user' && n.source.preview?.includes('研发协作 · 发布巡检')
  )!
  await app.input('mission-task', named.root, 'change')
  await until(
    'document.querySelectorAll("#events button").length === ' +
      report.nodes.filter((n) => n.root === named.root).length
  )
  assert.ok(
    await app.evaluate(
      'document.getElementById("mission-task").selectedOptions[0].textContent.includes("发布巡检")'
    )
  )
  checks.push('task-queue-and-evidence-scope-stay-linked')
  await click('.top-actions button[aria-pressed]')
  await until('document.documentElement.dataset.motion === "paused"')
  await new Promise((r) => setTimeout(r, 80))
  const still = await app.evaluate('document.querySelector(".trace-stage-canvas").toDataURL()')
  await new Promise((r) => setTimeout(r, 150))
  assert.equal(
    await app.evaluate('document.querySelector(".trace-stage-canvas").toDataURL()'),
    still
  )
  const beforeCamera = await app.evaluate(
    'document.querySelector(".trace-stage-canvas").dataset.camera'
  )
  await app.drag('.trace-stage-canvas', 35)
  assert.notEqual(
    await app.evaluate('document.querySelector(".trace-stage-canvas").dataset.camera'),
    beforeCamera
  )
  await app.evaluate(
    'document.querySelector(".trace-stage-canvas").dispatchEvent(new KeyboardEvent("keydown",{key:"Home",bubbles:true}))'
  )
  assert.equal(
    await app.evaluate('document.querySelector(".trace-stage-canvas").dataset.camera'),
    beforeCamera
  )
  checks.push('topology-pause-drag-and-keyboard-reset')
  await app.reducedMotion(true)
  assert.equal(
    await app.evaluate(
      'getComputedStyle(document.querySelector(".border-beam > div")).animationName'
    ),
    'none'
  )
  await app.reducedMotion(false)
  checks.push('reduced-motion-disables-border-animation')
  await click('.mission-viewbar .pill-track button:nth-child(2)')
  await until('document.querySelector(".galaxy-canvas")?.dataset.ready === "true"')
  assert.ok(await app.evaluate('document.querySelectorAll(".galaxy-access option").length>30'))
  const galaxyImage = await app.evaluate('document.querySelector(".galaxy-canvas").toDataURL()')
  await new Promise((r) => setTimeout(r, 100))
  assert.equal(
    await app.evaluate('document.querySelector(".galaxy-canvas").toDataURL()'),
    galaxyImage
  )
  const galaxyCamera = await app.evaluate('document.querySelector(".galaxy-canvas").dataset.camera')
  await app.drag('.galaxy-canvas', 35)
  assert.notEqual(
    await app.evaluate('document.querySelector(".galaxy-canvas").dataset.camera'),
    galaxyCamera
  )
  await shot('galaxy')
  checks.push('dense-global-galaxy-pause-and-camera')
  const globalTask = await app.evaluate(
    'document.querySelector(".galaxy-access option:last-child").value'
  )
  await app.evaluate(
    '(()=>{const select=document.querySelector(".galaxy-access select");select.value=' +
      JSON.stringify(globalTask) +
      ';select.dispatchEvent(new Event("change",{bubbles:true}))})()'
  )
  await until('document.getElementById("mission-task").value === ' + JSON.stringify(globalTask))
  const timeRoot = await app.evaluate('document.getElementById("mission-task").value')
  checks.push('global-node-selection-switches-task-context')

  await click('.mission-viewbar .pill-track button:nth-child(3)')
  await until('!!document.querySelector(".stream-lane")')
  assert.equal(
    Number(await app.evaluate('document.querySelector(".stream-count").textContent')),
    report.nodes.filter((n) => n.root === timeRoot && n.kind === 'source.register').length
  )
  await shot('event-river')
  await app.evaluate(
    'document.querySelector(".stream-lane").focus();document.querySelector(".stream-lane").dispatchEvent(new KeyboardEvent("keydown",{key:"ArrowRight",bubbles:true}));document.querySelector(".stream-lane").dispatchEvent(new KeyboardEvent("keydown",{key:"Enter",bubbles:true}))'
  )
  await until(
    '!document.getElementById("timeline").hidden && document.querySelectorAll("#events button").length>0'
  )
  assert.equal(await app.evaluate('document.getElementById("root").value'), timeRoot)
  assert.ok(
    await app.evaluate(
      '[...document.querySelectorAll("#events button")].every(b=>b.textContent.includes("注册上下文来源"))'
    )
  )
  checks.push('task-time-window-preserves-root-and-event-type')
  await click('#timeline .filters > .text-link')
  await until('document.querySelectorAll("#events button").length === ' + report.nodes.length)
  await app.input('filter', '工具策略决策')
  await until(
    'document.querySelectorAll("#events button").length === ' +
      report.nodes.filter((n) => n.kind === 'tool.decision').length
  )
  await app.input('filter', 'no-such-evidence')
  await until('document.querySelectorAll("#events button").length === 0')
  assert.equal(
    await app.evaluate('document.querySelector("#event-inspector h3").textContent'),
    '没有匹配的事件'
  )
  await click('[aria-label=清空搜索]')
  await until('document.querySelectorAll("#events button").length === ' + report.nodes.length)
  assert.equal(await app.evaluate('document.activeElement.id'), 'filter')
  await app.evaluate(
    'document.getElementById("filter").blur();document.body.dispatchEvent(new KeyboardEvent("keydown",{key:"/",bubbles:true}))'
  )
  assert.equal(await app.evaluate('document.activeElement.id'), 'filter')
  await app.evaluate(
    'document.getElementById("filter").dispatchEvent(new KeyboardEvent("keydown",{key:"Escape",bubbles:true}))'
  )
  checks.push('search-empty-state-clear-and-keyboard')
  const source = report.nodes.find((n) => n.source?.preview && n.source.ranges.length)!,
    sourceIndex = report.nodes.indexOf(source)
  await app.evaluate('document.querySelectorAll("#events button")[' + sourceIndex + '].click()')
  await until('document.querySelectorAll("#preview mark").length>0')
  assert.equal(
    await app.evaluate('document.getElementById("preview").textContent'),
    source.source!.preview
  )
  assert.equal(await app.evaluate('document.querySelector(".raw-record").open'), false)
  await shot('evidence')
  await click('.raw-record summary')
  assert.equal(await app.evaluate('document.querySelector(".raw-record").open'), true)
  await click('.raw-record summary')
  checks.push('source-byte-highlight-and-structured-details')
  await nav('trace')
  await until('!document.getElementById("trace").hidden')
  await click('#trace .graph-scope button:nth-child(2)')
  const neighbors = new Set([
    source.id,
    ...report.edges
      .filter((e) => e.kind !== 'recorded-after' && (e.from === source.id || e.to === source.id))
      .flatMap((e) => [e.from, e.to])
  ])
  assert.equal(
    await app.evaluate('document.querySelectorAll("#graph .graph-node").length'),
    neighbors.size
  )
  await click('#trace .tabs button:nth-child(2)')
  await until('document.querySelector("#graph svg").getAttribute("aria-label").includes("时序图")')
  await click('#trace .tabs button')
  await until('document.querySelector("#graph svg").getAttribute("aria-label").includes("因果图")')
  checks.push('causal-neighborhood-and-sequence-layouts')
  await app.evaluate(
    'document.getElementById("graph-focus-trigger").focus();document.getElementById("graph-focus-trigger").click()'
  )
  await until('!!document.querySelector("[role=dialog] #graph")')
  assert.equal(await app.evaluate('document.documentElement.style.overflow'), 'hidden')
  await shot('focus')
  await app.evaluate(
    'document.activeElement.dispatchEvent(new KeyboardEvent("keydown",{key:"Tab",bubbles:true}))'
  )
  assert.ok(
    await app.evaluate('document.querySelector("[role=dialog]").contains(document.activeElement)')
  )
  await app.evaluate(
    'document.activeElement.dispatchEvent(new KeyboardEvent("keydown",{key:"Escape",bubbles:true}))'
  )
  await until('!document.querySelector("[role=dialog]")')
  assert.equal(await app.evaluate('document.activeElement.id'), 'graph-focus-trigger')
  assert.equal(await app.evaluate('document.documentElement.style.overflow'), '')
  checks.push('graph-focus-dialog-and-focus-restoration')
  await click('.top-actions button[aria-pressed]')
  await until('document.documentElement.dataset.motion === "running"')
  const wave = await app.evaluate(
    'getComputedStyle(document.querySelector(".node-wave")).transform'
  )
  await new Promise((r) => setTimeout(r, 180))
  assert.notEqual(
    await app.evaluate('getComputedStyle(document.querySelector(".node-wave")).transform'),
    wave
  )
  await app.reducedMotion(true)
  assert.equal(
    await app.evaluate('getComputedStyle(document.querySelector(".node-wave")).opacity'),
    '0'
  )
  await app.reducedMotion(false)
  await click('.top-actions button[aria-pressed]')
  await until('document.documentElement.dataset.motion === "paused"')
  assert.equal(
    await app.evaluate('getComputedStyle(document.querySelector(".node-wave")).opacity'),
    '0'
  )
  checks.push('selected-node-waves-and-motion-preferences')
  await click('#trace .graph-scope button')
  for (const [label, value] of [
    ['查看强制阻断', 'deny'],
    ['查看单次确认请求', 'ask']
  ] as const) {
    await click('[aria-label=' + label + ']')
    await until(
      '!document.getElementById("timeline").hidden && document.querySelectorAll("#events button").length === ' +
        report.nodes.filter((n) => n.kind === 'tool.decision' && n.decision === value).length
    )
  }
  await click('#timeline .filters > .text-link')
  checks.push('global-counters-drill-into-exact-decisions')
  await nav('policies')
  await shot('policies')
  await click('[data-policy=file-write]')
  const writeEvents = new Set(
    report.impacts.objects.flatMap((o) =>
      o.occurrences.filter((o) => o.action === 'fs.write').flatMap((o) => o.eventIds)
    )
  )
  await until(
    'document.querySelectorAll("#events button").length === ' +
      report.nodes.filter((n) => writeEvents.has(n.id)).length
  )
  await click('#timeline .filters > .text-link')
  checks.push('policy-links-use-explicit-events')
  await nav('impacts-section')
  await shot('impacts')
  await click('#impacts button')
  await until(
    '!document.getElementById("timeline").hidden && document.querySelectorAll("#events button").length < ' +
      report.nodes.length
  )
  await click('#timeline .filters > .text-link')
  checks.push('impact-object-links-to-event-evidence')
  for (const width of [320, 768, 390]) {
    await app.viewport(width, 844, true)
    await nav('overview')
    assert.equal(await app.evaluate('document.documentElement.scrollWidth>innerWidth'), false)
  }
  await click('.mission-viewbar .pill-track button')
  await shot('mobile')
  await app.evaluate(
    'document.getElementById("outline-trigger").focus();document.getElementById("outline-trigger").click()'
  )
  await until('!!document.querySelector(".outline-list")')
  await shot('mobile-navigation')
  await click('.outline-entry[href="#trace"]')
  await until(
    '!document.querySelector("[role=dialog]") && !document.getElementById("trace").hidden'
  )
  assert.equal(await app.evaluate('document.activeElement.id'), 'outline-trigger')
  checks.push('mobile-layout-and-workspace-navigation')
  await nav('timeline')
  await click('#timeline .filters > .text-link')
  await until('document.querySelectorAll("#events button").length === ' + report.nodes.length)
  await app.evaluate(
    'document.querySelectorAll("#events button")[' +
      sourceIndex +
      '].focus();document.querySelectorAll("#events button")[' +
      sourceIndex +
      '].click()'
  )
  await until('!!document.querySelector("[role=dialog] #preview")')
  assert.equal(
    await app.evaluate('document.querySelector("[role=dialog] #preview").textContent'),
    source.source!.preview
  )
  await app.evaluate(
    'document.body.dispatchEvent(new KeyboardEvent("keydown",{key:"/",bubbles:true}))'
  )
  assert.ok(
    await app.evaluate('document.querySelector("[role=dialog]").contains(document.activeElement)')
  )
  await shot('mobile-detail')
  await app.drag('.sheet-grip', 150)
  await until('!document.querySelector("[role=dialog]")')
  assert.equal(await app.evaluate('document.documentElement.style.overflow'), '')
  checks.push('mobile-evidence-sheet-focus-and-drag-dismiss')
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
  await app.upload('input[type=file]', resolve('.runtime/observatory/report.json'))
  await until(
    '!document.querySelector("[role=alert]") && document.body.textContent.includes("已导入报告")'
  )
  checks.push('invalid-import-rejected-and-valid-report-restored')
  const downloaded = resolve(directory, 'runawayboar-redacted-report.json')
  rmSync(downloaded, { force: true })
  await app.downloads(directory)
  await nav('timeline')
  await click('#export')
  for (let i = 0; i < 100 && !existsSync(downloaded); i++)
    await new Promise((r) => setTimeout(r, 20))
  assert.equal(
    validateReport(JSON.parse(readFileSync(downloaded, 'utf8'))).nodes.length,
    report.nodes.length
  )
  checks.push('redacted-report-export')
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
        screenshots,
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
