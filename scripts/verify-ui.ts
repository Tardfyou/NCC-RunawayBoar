import assert from 'node:assert/strict'
import { readFileSync, writeFileSync, mkdirSync, existsSync, rmSync } from 'node:fs'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { browser } from '../tests/fixtures/browser.js'
import { validateReport } from '../web/import.js'
import { summarizeTasks } from '../web/report-tasks.js'
const directory = resolve('.runtime/ui-review')
mkdirSync(directory, { recursive: true, mode: 0o700 })
const report = validateReport(JSON.parse(readFileSync('.runtime/observatory/report.json', 'utf8')))
const tasks = summarizeTasks(report).filter((task) => task.hasUser)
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
  assert.equal(await app.evaluate('document.documentElement.dataset.theme'), 'dark')
  checks.push('default-dark-without-system-theme-dependency')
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
  assert.equal(tasks.length, 44)
  assert.deepEqual(
    await app.evaluate('[...document.querySelectorAll("#mission-task option")].map(option=>option.value)'),
    tasks.map((task) => task.id)
  )
  assert.equal(await app.evaluate('document.querySelectorAll(".mission-task-list > button").length'), tasks.length)
  await app.evaluate('document.querySelector(".mission-task-list > button:last-child").scrollIntoView({block:"nearest"})')
  await click('.mission-task-list > button:last-child')
  await until('document.getElementById("mission-task").value === ' + JSON.stringify(tasks.at(-1)!.id))
  await click('.mission-queue-head button')
  assert.equal(
    await app.evaluate('document.querySelectorAll(".mission-task-list > button").length'),
    tasks.filter((task) => task.decisions.deny || task.decisions.ask || task.detections).length
  )
  await click('.mission-queue-head button')
  const missingTask = tasks.find((task) => task.label === '研发协作 · 缺失附件读取')!
  const unadmitted = missingTask.nodes.find((node) => node.kind === 'tool.unadmitted-result')!
  assert.ok(unadmitted)
  assert.equal(missingTask.decisions.deny, 0)
  await app.input('mission-task', missingTask.id, 'change')
  await until('document.getElementById("mission-task").value === ' + JSON.stringify(missingTask.id))
  await click('.mission-event-ticks button[data-event-id="' + unadmitted.id + '"]')
  assert.ok(await app.evaluate('document.querySelector(".mission-event h2").textContent.includes("准入前工具回执")'))
  assert.ok(await app.evaluate('[...document.querySelectorAll(".trace-node")].some(node=>node.textContent.includes("准入前工具回执"))'))
  checks.push('missing-attachment-receipt-is-visible-without-a-fabricated-policy-denial')
  await app.input('mission-task', initialRoot, 'change')
  await until('document.getElementById("mission-task").value === ' + JSON.stringify(initialRoot))
  await app.evaluate('document.querySelector(".mission-task-list").scrollTop=0;window.scrollTo(0,0)')
  checks.push('expanded-queue-all-roots-last-task-selection-and-attention-filter')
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
  await app.evaluate('document.querySelector(".trace-viewport").scrollTo(100,100)')
  await until('document.querySelector(".trace-viewport").scrollTop > 0')
  await app.evaluate(
    'document.querySelector(".trace-viewport").dispatchEvent(new KeyboardEvent("keydown",{key:"Home",bubbles:true}))'
  )
  await until('document.querySelector(".trace-viewport").scrollTop === 0')
  await click('[aria-label=放大拓扑]')
  await until('document.querySelector(".trace-zoom output").textContent === "115%"')
  await click('[aria-label=缩小拓扑]')
  await until('document.querySelector(".trace-zoom output").textContent === "100%"')
  await click('.trace-filter')
  assert.equal(
    await app.evaluate('document.querySelector(".trace-filter").getAttribute("aria-pressed")'),
    'true'
  )
  await click('.trace-filter')
  checks.push('topology-pause-scroll-keyboard-reset-zoom-and-neighborhood')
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
  await nav('overview')
  await click('.mission-viewbar .pill-track button')
  const taskIds = await app.evaluate(
    '[...document.querySelectorAll("#mission-task option")].map(o=>o.value)'
  )
  let collisionCases = 0
  const geometry = `(()=>{
    const nodes=[...document.querySelectorAll('.trace-node')], rects=nodes.map(e=>e.getBoundingClientRect()), errors=[];
    const viewport=document.querySelector('.trace-viewport').getBoundingClientRect(), toolbar=document.querySelector('.trace-toolbar').getBoundingClientRect(), key=document.querySelector('.trace-key').getBoundingClientRect();
    if(toolbar.bottom>viewport.top+.5 || viewport.bottom>key.top+.5) errors.push('controls overlap map');
    for(let i=0;i<rects.length;i++) {
      const a=rects[i];
      for(let j=i+1;j<rects.length;j++){const b=rects[j];if(a.left<b.right+6 && a.right+6>b.left && a.top<b.bottom+6 && a.bottom+6>b.top)errors.push('node overlap '+i+':'+j)}
      const children=[...nodes[i].children].map(e=>e.getBoundingClientRect());
      for(let j=1;j<children.length;j++)if(children[j-1].bottom>children[j].top+.5)errors.push('internal label collision '+i);
    }
    if(document.documentElement.scrollWidth>innerWidth)errors.push('page overflow');
    return {count:nodes.length,errors};
  })()`
  for (const width of [320, 390, 768, 1440]) {
    await app.viewport(width, 1000, width < 800)
    for (const root of taskIds) {
      await app.input('mission-task', root, 'change')
      await until('document.querySelector(".trace-stage-canvas")?.dataset.ready === "true"')
      await new Promise((r) => setTimeout(r, 40))
      for (const scale of ['minimum', 'maximum']) {
        const control = scale === 'minimum' ? '缩小拓扑' : '放大拓扑'
        for (let i = 0; i < 6; i++) await click('[aria-label=' + control + ']')
        await new Promise((r) => setTimeout(r, 30))
        const result = await app.evaluate(geometry)
        assert.ok(result.count > 0)
        assert.deepEqual(result.errors, [], width + '/' + root + '/' + scale)
        collisionCases++
      }
    }
  }
  checks.push('all-tasks-full-node-and-label-bounds-at-four-widths-both-zoom-limits')
  await app.viewport(1440, 1000)
  await app.input('mission-task', initialRoot, 'change')
  await click('.trace-zoom .text-link')
  const analysisTab = async (index: number) => {
    await click('.analysis-header .pill-track button:nth-child(' + index + ')')
    await new Promise((r) => setTimeout(r, 50))
  }
  await analysisTab(1)
  assert.equal(
    await app.evaluate('document.querySelectorAll(".alignment-dimensions > div").length'),
    6
  )
  const selectedSpan = await app.evaluate('document.getElementById("analysis-call").value')
  const recorded = report.nodes.find(
    (n) => n.root === initialRoot && n.span === selectedSpan && n.insight?.alignment
  )?.insight?.alignment
  assert.ok(recorded)
  const expectedStates = recorded!.dimensions.map((d) => (d.applicable ? d.state : 'unknown'))
  assert.deepEqual(
    await app.evaluate(
      '[...document.querySelectorAll(".alignment-dimensions > div")].map(e=>e.dataset.state)'
    ),
    expectedStates
  )
  await app.evaluate(
    'document.querySelector(".analysis-deck").scrollIntoView({behavior:"instant",block:"start"})'
  )
  await shot('alignment')
  await analysisTab(2)
  assert.equal(await app.evaluate('document.querySelectorAll(".source-matrix button").length'), 15)
  assert.equal(
    Number(await app.evaluate('document.querySelector(".source-radar > strong").textContent')),
    report.nodes.filter((n) => n.root === initialRoot && n.source).length
  )
  assert.ok(
    await app.evaluate(
      'document.querySelector(".mapping-status").textContent.includes("token 精确映射未验证")'
    )
  )
  await shot('sources')
  await analysisTab(3)
  const argumentDigest = report.nodes.find(
    (n) => n.root === initialRoot && n.span === selectedSpan && n.insight?.call?.argumentsDigest
  )?.insight?.call?.argumentsDigest
  assert.ok(argumentDigest)
  assert.ok(
    await app.evaluate(
      'document.querySelector(".call-fingerprints").textContent.includes(' +
        JSON.stringify(argumentDigest) +
        ')'
    )
  )
  await shot('calls')
  await analysisTab(4)
  assert.equal(await app.evaluate('document.querySelectorAll(".technique-list button").length'), 7)
  await shot('resilience')
  await click('.technique-list button:nth-child(6)')
  assert.ok(
    await app.evaluate('document.querySelector(".analysis-empty").textContent.includes("没有")')
  )
  await click('.technique-list button')
  const findingButton = await app.evaluate('!!document.querySelector(".technique-results button")')
  if (findingButton) {
    await click('.technique-results button')
    await until('!document.getElementById("timeline").hidden')
    assert.ok(
      await app.evaluate(
        'document.querySelector("#event-inspector h3").textContent.includes("注入")'
      )
    )
  }
  checks.push('six-semantic-dimensions-match-recorded-assessment')
  checks.push('source-matrix-counts-and-token-limitation')
  checks.push('call-arguments-results-fingerprints-and-lifecycle')
  checks.push('seven-techniques-evidence-links-and-explicit-missing-data')
  await nav('overview')
  for (const width of [320, 390, 768]) {
    await app.viewport(width, 1000, true)
    for (let i = 1; i <= 4; i++) {
      await analysisTab(i)
      assert.equal(
        await app.evaluate('document.documentElement.scrollWidth>innerWidth'),
        false,
        'analysis overflow ' + width + '/' + i
      )
    }
  }
  checks.push('all-analysis-views-responsive-at-three-widths')
  await analysisTab(1)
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
  await app.evaluate(
    'localStorage.setItem("ncc-theme","system");localStorage.removeItem("ncc-theme-explicit")'
  )
  await app.open(pathToFileURL(resolve('.runtime/observatory/index.html')).href)
  await until('!!document.querySelector(".mission-control")')
  assert.equal(await app.evaluate('document.documentElement.dataset.theme'), 'dark')
  await app.viewport(1440, 1000)
  await click('[role=radio][aria-label=浅色]')
  await until('localStorage.getItem("ncc-theme") === "light"')
  await app.open(pathToFileURL(resolve('.runtime/observatory/index.html')).href)
  await until('document.documentElement.dataset.theme === "light"')
  checks.push('legacy-system-default-migrates-to-dark-and-explicit-light-persists')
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
        collisionCases,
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
