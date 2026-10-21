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
  await until('document.querySelector(".halftone").dataset.ready === "true"')
  // Capture the settled upstream canvas entrance, not its intentionally partial first frame.
  await new Promise((r) => setTimeout(r, 2100))
  writeFileSync(resolve(directory, 'desktop-light.png'), await app.screenshot())
  await app.evaluate('document.querySelector("[role=radio][aria-label=深色]").click()')
  await until('document.documentElement.dataset.theme === "dark"')
  await new Promise((r) => setTimeout(r, 250))
  writeFileSync(resolve(directory, 'desktop-dark.png'), await app.screenshot())
  checks.push('light-dark-theme')
  await app.input('filter', 'tool.decision')
  await until(
    'document.querySelectorAll("#events button").length === ' +
      report.nodes.filter((n) => n.kind === 'tool.decision').length
  )
  await app.input('filter', 'not-an-existing-event')
  await until('document.querySelectorAll("#events button").length === 0')
  assert.equal(
    await app.evaluate('document.querySelector("#event-inspector h3").textContent'),
    '没有匹配的事件'
  )
  assert.equal(await app.evaluate('document.getElementById("details")'), null)
  await app.input('filter', '')
  await until('document.querySelectorAll("#events button").length === ' + report.nodes.length)
  checks.push('event-search-empty-and-reset')
  const namedTask = report.nodes.find(
    (n) => n.source?.kind === 'user' && n.source.preview?.includes('研发协作 · 发布巡检')
  )
  assert.ok(namedTask, 'Showcase includes named project workflows')
  await app.input('root', namedTask.root, 'change')
  await until(
    'document.querySelectorAll("#events button").length === ' +
      report.nodes.filter((n) => n.root === namedTask.root).length
  )
  assert.ok(
    await app.evaluate(
      'document.getElementById("root").selectedOptions[0].textContent.includes("研发协作 · 发布巡检")'
    )
  )
  assert.equal(
    await app.evaluate('document.querySelectorAll("#graph .graph-node").length'),
    report.nodes.filter((n) => n.root === namedTask.root).length
  )
  await app.input('root', '', 'change')
  await until('document.querySelectorAll("#events button").length === ' + report.nodes.length)
  checks.push('named-project-task-filter-on-expanded-showcase')
  const taskRoots = new Set(
    report.nodes.filter((n) => n.source?.kind === 'user').map((n) => n.root)
  )
  assert.equal(await app.evaluate('document.querySelectorAll(".task-card").length'), taskRoots.size)
  await app.evaluate(
    '[...document.querySelectorAll("[aria-label=任务业务线] button")].find(b=>b.textContent.includes("研发协作")).click()'
  )
  const engineering = report.nodes.filter(
    (n) => n.source?.kind === 'user' && n.source.preview?.startsWith('研发协作 · ')
  )
  await until('document.querySelectorAll(".task-card").length === ' + engineering.length)
  const supportTask = engineering.find((n) => n.source?.preview?.includes('邮件与工单协同'))!
  assert.ok(supportTask)
  await app.evaluate(
    '[...document.querySelectorAll(".task-card")].find(b=>b.textContent.includes("邮件与工单协同")).click()'
  )
  await until(
    'document.querySelector(".task-spotlight").dataset.taskId === ' +
      JSON.stringify(supportTask.root)
  )
  const supportDecisions = report.nodes.filter(
    (n) => n.root === supportTask.root && n.kind === 'tool.decision'
  )
  assert.equal(
    await app.evaluate('Number(document.querySelector(".decision-donut strong").textContent)'),
    supportDecisions.length
  )
  await app.evaluate('document.querySelector(".task-actions button:nth-child(2)").click()')
  await until(
    'document.querySelectorAll("#events button").length === ' +
      supportDecisions.filter((n) => n.decision === 'deny').length
  )
  assert.equal(await app.evaluate('document.getElementById("root").value'), supportTask.root)
  await app.evaluate('document.querySelector("#timeline .filters > .text-link").click()')
  await until('document.querySelectorAll("#events button").length === ' + report.nodes.length)
  await app.evaluate('document.querySelector(".task-filters .toggle-chip").click()')
  const attentionRoots = engineering.filter((task) =>
    report.nodes.some(
      (n) =>
        n.root === task.root &&
        ((n.kind === 'tool.decision' && ['ask', 'deny'].includes(n.decision ?? '')) ||
          (n.kind === 'detector.result' && n.decision === 'positive'))
    )
  )
  await until('document.querySelectorAll(".task-card").length === ' + attentionRoots.length)
  const previousTask = await app.evaluate(
    'document.querySelector(".task-spotlight").dataset.taskId'
  )
  await app.evaluate('document.querySelector("[aria-label=下一个任务]").click()')
  await until(
    'document.querySelector(".task-spotlight").dataset.taskId !== ' + JSON.stringify(previousTask)
  )
  await app.evaluate('document.getElementById("tasks").scrollIntoView({behavior:"instant"})')
  await new Promise((r) => setTimeout(r, 400))
  writeFileSync(resolve(directory, 'tasks.png'), await app.screenshot())
  await app.evaluate(
    'document.querySelector(".task-filters .toggle-chip").click();document.querySelector("[aria-label=任务业务线] button").click()'
  )
  await until('document.querySelectorAll(".task-card").length === ' + taskRoots.size)
  checks.push('task-explorer-project-attention-counts-and-decision-drilldown')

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
  await until(
    '(() => { const list = document.getElementById("events").getBoundingClientRect(), row = document.querySelector("#events .selected").getBoundingClientRect(); return row.top >= list.top && row.bottom <= list.bottom })()'
  )
  await app.evaluate('document.querySelector("#trace .tabs button:nth-child(2)").click()')
  await until('document.querySelector("#graph svg").getAttribute("aria-label").includes("时序图")')
  await app.evaluate('document.querySelector("#trace .tabs button:nth-child(1)").click()')
  await until('document.querySelector("#graph svg").getAttribute("aria-label").includes("因果图")')
  checks.push('dag-sequence-toggle')
  const neighbors = new Set([
    source.id,
    ...report.edges
      .filter((e) => e.kind !== 'recorded-after' && (e.from === source.id || e.to === source.id))
      .flatMap((e) => [e.from, e.to])
  ])
  await app.evaluate('document.querySelector(".graph-scope button:nth-child(2)").click()')
  await until('document.querySelectorAll("#graph .graph-node").length === ' + neighbors.size)
  assert.deepEqual(
    await app.evaluate(
      '[...document.querySelectorAll("#graph .graph-node")].map(n => n.getAttribute("aria-label"))'
    ),
    report.nodes.filter((n) => neighbors.has(n.id)).map((n) => `事件 ${n.sequence} ${n.kind}`)
  )
  assert.equal(
    await app.evaluate('document.querySelectorAll("#events button").length'),
    report.nodes.length
  )
  assert.ok(
    await app.evaluate(
      'document.querySelector(".graph-context-label").textContent.includes("直接上游")'
    )
  )
  await app.evaluate('document.querySelector("#trace .tabs button:nth-child(2)").click()')
  await until('document.querySelector("#graph svg").getAttribute("aria-label").includes("时序图")')
  assert.equal(
    await app.evaluate('document.querySelectorAll("#graph .graph-node").length'),
    neighbors.size
  )
  assert.ok(
    await app.evaluate(
      '(() => { const lanes=document.querySelector("#graph .lane-strip").getBoundingClientRect(), graph=document.querySelector("#graph svg").getBoundingClientRect(); return Math.abs(lanes.left-graph.left)<1 && graph.top>=lanes.bottom-1 })()'
    )
  )
  await app.evaluate(
    'document.querySelector(".graph-scope button").click();document.querySelector("#trace .tabs button").click()'
  )
  await until('document.querySelectorAll("#graph .graph-node").length === ' + report.nodes.length)
  checks.push('graph-neighborhood-exact-explicit-edges-and-layouts')
  assert.equal(await app.evaluate('document.querySelectorAll(".node-wave").length'), 3)
  const pulseBefore = await app.evaluate(
    'getComputedStyle(document.querySelector(".node-wave")).transform'
  )
  await new Promise((r) => setTimeout(r, 180))
  assert.notEqual(
    await app.evaluate('getComputedStyle(document.querySelector(".node-wave")).transform'),
    pulseBefore
  )
  assert.equal(
    await app.evaluate(
      'document.querySelector(".node-beacon").closest(".graph-node").getAttribute("aria-pressed")'
    ),
    'true'
  )
  const flowingEdges = report.edges.filter(
    (edge) => edge.kind !== 'recorded-after' && (edge.from === source.id || edge.to === source.id)
  ).length
  assert.equal(await app.evaluate('document.querySelectorAll(".dag-flow").length'), flowingEdges)
  await app.reducedMotion(true)
  await until('getComputedStyle(document.querySelector(".node-wave")).opacity === "0"')
  assert.equal(
    await app.evaluate('getComputedStyle(document.querySelector(".node-wave")).animationName'),
    'none'
  )
  await app.reducedMotion(false)
  await until('getComputedStyle(document.querySelector(".node-wave")).animationName === "ripple"')
  checks.push('selected-node-wave-motion-and-system-reduced-motion')

  await app.evaluate('document.querySelector(".top-actions button[aria-pressed]").click()')
  await until('document.documentElement.dataset.motion === "paused"')
  const stillCanvas = await app.evaluate('document.querySelector(".river canvas").toDataURL()')
  await new Promise((resolve) => setTimeout(resolve, 180))
  assert.equal(
    await app.evaluate('document.querySelector(".river canvas").toDataURL()'),
    stillCanvas
  )
  checks.push('manual-animation-pause')
  await app.evaluate('document.querySelector(".galaxy-stage").scrollIntoView({behavior:"instant"})')
  await until('document.querySelector(".galaxy-canvas").dataset.ready === "true"')
  const galaxyStill = await app.evaluate('document.querySelector(".galaxy-canvas").toDataURL()')
  await new Promise((r) => setTimeout(r, 150))
  assert.equal(
    await app.evaluate('document.querySelector(".galaxy-canvas").toDataURL()'),
    galaxyStill
  )
  const cameraBefore = await app.evaluate('document.querySelector(".galaxy-canvas").dataset.camera')
  await app.drag('.galaxy-canvas', 45)
  assert.notEqual(
    await app.evaluate('document.querySelector(".galaxy-canvas").dataset.camera'),
    cameraBefore
  )
  await app.evaluate(
    'document.querySelector(".galaxy-canvas").dispatchEvent(new KeyboardEvent("keydown",{key:"Home",bubbles:true}))'
  )
  assert.equal(
    await app.evaluate('document.querySelector(".galaxy-canvas").dataset.camera'),
    '-0.4000,0.5600'
  )
  const galaxyOption = await app.evaluate(
    'document.querySelector(".galaxy-access option:last-child").value'
  )
  await app.evaluate(
    '(()=>{const select=document.querySelector(".galaxy-access select");select.value=' +
      JSON.stringify(galaxyOption) +
      ';select.dispatchEvent(new Event("change",{bubbles:true}))})()'
  )
  assert.equal(
    await app.evaluate('document.querySelector(".galaxy-access select").value'),
    galaxyOption
  )
  await app.evaluate(
    'document.querySelector(".evidence-atlas").scrollIntoView({behavior:"instant"})'
  )
  writeFileSync(resolve(directory, 'atlas.png'), await app.screenshot())
  checks.push('galaxy-real-groups-drag-keyboard-and-animation-pause')
  const firstStream = report.nodes.filter((n) => n.kind === 'source.register')
  assert.equal(
    await app.evaluate('Number(document.querySelector(".stream-count").textContent)'),
    firstStream.length
  )
  await app.evaluate(
    'document.querySelector(".stream-lane").focus();document.querySelector(".stream-lane").dispatchEvent(new KeyboardEvent("keydown",{key:"ArrowRight",bubbles:true}));document.querySelector(".stream-lane").dispatchEvent(new KeyboardEvent("keydown",{key:"Enter",bubbles:true}))'
  )
  await until(
    'document.querySelectorAll("#events button").length > 0 && !!document.querySelector("[aria-label=清除时间区间]")'
  )
  assert.ok(
    await app.evaluate(
      '[...document.querySelectorAll("#events button")].every(button=>button.textContent.includes("注册上下文来源"))'
    )
  )
  await app.evaluate(
    'document.querySelector("#timeline .filters > .text-link").click();document.querySelector(".event-river").scrollIntoView({behavior:"instant"})'
  )
  await until('document.querySelectorAll("#events button").length === ' + report.nodes.length)
  writeFileSync(resolve(directory, 'event-river.png'), await app.screenshot())
  checks.push('event-river-counts-keyboard-window-and-type-drilldown')
  const incidents = report.nodes.filter(
    (n) => n.kind === 'tool.decision' && ['deny', 'ask'].includes(n.decision ?? '')
  )
  assert.equal(
    await app.evaluate('document.querySelectorAll(".incident-tabs button").length'),
    incidents.length
  )
  await app.evaluate('document.querySelector(".incident-tabs button:nth-child(2)").click()')
  await until(
    'document.querySelector(".risk-center").textContent === ' +
      JSON.stringify('#' + incidents[1]!.sequence)
  )
  await app.evaluate(
    'document.querySelector(".risk-dot").dispatchEvent(new MouseEvent("click",{bubbles:true}))'
  )
  assert.ok(await app.evaluate('!!document.querySelector(".risk-evidence.active")'))
  await app.evaluate(
    'document.querySelector(".risk-observer").scrollIntoView({behavior:"instant"})'
  )
  writeFileSync(resolve(directory, 'risk-orbit.png'), await app.screenshot())
  checks.push('risk-orbit-call-switch-and-linked-evidence')

  assert.equal(
    await app.evaluate('getComputedStyle(document.querySelector(".node-wave")).opacity'),
    '0'
  )
  assert.equal(
    await app.evaluate('getComputedStyle(document.querySelector(".node-wave")).animationName'),
    'none'
  )
  assert.ok(
    await app.evaluate(
      'Number(getComputedStyle(document.querySelector(".selected-ring")).opacity)>0'
    )
  )
  checks.push('paused-node-retains-static-selection-without-waves')

  await app.evaluate(
    'document.querySelector("#timeline .pill-track button").focus(); document.activeElement.dispatchEvent(new KeyboardEvent("keydown",{key:"ArrowRight",bubbles:true}))'
  )
  await until(
    'document.querySelectorAll("#events button").length === ' +
      report.nodes.filter((n) => n.decision === 'allow').length
  )
  assert.equal(
    await app.evaluate(
      'document.getAnimations().filter(a => a.playState === "running" && a.effect?.target?.classList?.contains("pill-thumb")).length'
    ),
    0
  )
  await app.evaluate(
    'document.activeElement.dispatchEvent(new KeyboardEvent("keydown",{key:"Home",bubbles:true}))'
  )
  await until('document.querySelectorAll("#events button").length === ' + report.nodes.length)
  checks.push('sliding-tabs-keyboard-and-motion-pause')
  await app.evaluate(
    'new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))'
  )
  const canvases = await app.evaluate(
    '[...document.querySelectorAll(".halftone-canvas,.issue-dots")].map(c => c.toDataURL())'
  )
  await new Promise((r) => setTimeout(r, 180))
  assert.deepEqual(
    await app.evaluate(
      '[...document.querySelectorAll(".halftone-canvas,.issue-dots")].map(c => c.toDataURL())'
    ),
    canvases
  )
  checks.push('halftone-and-decision-dots-pause')
  const decisions = report.nodes.filter((n) => n.kind === 'tool.decision').slice(-48)
  assert.ok(decisions.length)
  await app.evaluate(
    '(() => { const canvas = document.querySelector(".issue-dots"), r = canvas.getBoundingClientRect(); canvas.dispatchEvent(new MouseEvent("click", {clientX:r.left + r.width / 32, clientY:r.top + 10, bubbles:true})) })()'
  )
  await until(
    'document.querySelector(".inspector-title .mono").textContent === ' +
      JSON.stringify('#' + decisions[0]!.sequence)
  )
  await app.input('decision-jump', decisions.at(-1)!.id, 'change')
  await until(
    'document.querySelector(".inspector-title .mono").textContent === ' +
      JSON.stringify('#' + decisions.at(-1)!.sequence)
  )
  checks.push('decision-dot-and-accessible-select-navigation')
  await app.input('filter', '  工具策略决策  ')
  await until(
    'document.querySelectorAll("#events button").length === ' +
      report.nodes.filter((n) => n.kind === 'tool.decision').length
  )
  await app.evaluate('document.querySelector("[aria-label=清空搜索]").click()')
  await until('document.querySelectorAll("#events button").length === ' + report.nodes.length)
  assert.equal(await app.evaluate('document.activeElement.id'), 'filter')
  await app.input('filter', 'temporary')
  await app.evaluate(
    'document.getElementById("filter").dispatchEvent(new KeyboardEvent("keydown", {key:"Escape", bubbles:true}))'
  )
  await until('document.querySelectorAll("#events button").length === ' + report.nodes.length)
  await app.evaluate(
    'document.body.dispatchEvent(new KeyboardEvent("keydown", {key:"/", bubbles:true}))'
  )
  assert.equal(await app.evaluate('document.activeElement.id'), 'filter')
  await app.evaluate('document.getElementById("filter").blur()')
  checks.push('chinese-search-clear-shortcuts-and-no-stale-inspector')
  for (const [label, decision] of [
    ['查看强制阻断', 'deny'],
    ['查看单次确认请求', 'ask']
  ]) {
    await app.evaluate('document.querySelector("[aria-label=' + label + ']").click()')
    await until(
      'document.querySelectorAll("#events button").length === ' +
        report.nodes.filter((n) => n.kind === 'tool.decision' && n.decision === decision).length
    )
    assert.equal(
      await app.evaluate('document.querySelector("#event-inspector h3").textContent'),
      '工具策略决策'
    )
  }
  await app.evaluate('document.querySelector("#timeline .filters > .text-link").click()')
  await until('document.querySelectorAll("#events button").length === ' + report.nodes.length)
  checks.push('metric-cards-filter-exact-decisions')
  const writeEvents = new Set(
    report.impacts.objects.flatMap((o) =>
      o.occurrences.filter((o) => o.action === 'fs.write').flatMap((o) => o.eventIds)
    )
  )
  await app.evaluate('document.querySelector("[data-policy=file-write]").click()')
  await until(
    'document.querySelectorAll("#events button").length === ' +
      report.nodes.filter((n) => writeEvents.has(n.id)).length
  )
  assert.match(
    String(await app.evaluate('document.querySelector(".filter-chip").textContent')),
    /敏感路径写入/u
  )
  await app.evaluate('document.querySelector("[aria-label=清除策略筛选]").click()')
  await until('document.querySelectorAll("#events button").length === ' + report.nodes.length)
  checks.push('policy-drilldown-uses-explicit-call-events')
  const scan = await app.evaluate('document.querySelector(".follow .mono").textContent')
  await app.evaluate('document.querySelector("[aria-label=下一个来源]").click()')
  await until('document.querySelector(".follow .mono").textContent !== ' + JSON.stringify(scan))
  assert.equal(await app.evaluate('document.documentElement.dataset.motion'), 'paused')
  assert.equal(
    await app.evaluate('getComputedStyle(document.querySelector(".scan-card")).opacity'),
    '1'
  )
  await app.evaluate('document.querySelector("[aria-label=上一个来源]").click()')
  await until('document.querySelector(".follow .mono").textContent === ' + JSON.stringify(scan))
  checks.push('source-controls-retain-manual-pause')
  await app.evaluate(
    'document.querySelectorAll("#events button")[' +
      index +
      '].click(); document.getElementById("timeline").scrollIntoView({behavior:"instant"})'
  )
  await until(
    'document.querySelector("nav [aria-current=location]").textContent.includes("检测与决策")'
  )
  assert.equal(await app.evaluate('document.querySelector(".raw-record").open'), false)
  writeFileSync(resolve(directory, 'evidence.png'), await app.screenshot())
  await app.evaluate('document.querySelector(".raw-record summary").click()')
  assert.equal(await app.evaluate('document.querySelector(".raw-record").open'), true)
  await app.evaluate('document.querySelector(".raw-record summary").click()')
  checks.push('scroll-navigation-and-structured-evidence')
  await app.evaluate(
    'document.querySelector(".activity-panel").scrollIntoView({behavior:"instant"})'
  )
  const interval = await app.evaluate(
    '(() => { const b = document.querySelector(".activity-readout button"); return {start:Number(b.dataset.start),end:Number(b.dataset.end)} })()'
  )
  const intervalNodes = report.nodes.filter(
    (n) => Date.parse(n.time) >= interval.start && Date.parse(n.time) < interval.end
  )
  assert.ok(intervalNodes.length > 0)
  await app.evaluate('document.querySelector(".activity-readout button").click()')
  await until('document.querySelectorAll("#events button").length === ' + intervalNodes.length)
  assert.ok(await app.evaluate('!!document.querySelector("[aria-label=清除时间区间]")'))
  await app.evaluate(
    'document.querySelector("#graph .graph-node").dispatchEvent(new MouseEvent("click",{bubbles:true}))'
  )
  assert.equal(
    await app.evaluate('document.querySelectorAll("#events button").length'),
    intervalNodes.length
  )
  const intervalAnchor = intervalNodes[0]!
  const intervalNeighbors = new Set([
    intervalAnchor.id,
    ...report.edges
      .filter(
        (e) =>
          e.kind !== 'recorded-after' &&
          (e.from === intervalAnchor.id || e.to === intervalAnchor.id)
      )
      .flatMap((e) => [e.from, e.to])
  ])
  await app.evaluate('document.querySelector(".graph-scope button:nth-child(2)").click()')
  await until(
    'document.querySelectorAll("#graph .graph-node").length === ' +
      intervalNodes.filter((n) => intervalNeighbors.has(n.id)).length
  )
  assert.deepEqual(
    await app.evaluate(
      '[...document.querySelectorAll("#graph .graph-node")].map(n => n.getAttribute("aria-label"))'
    ),
    intervalNodes
      .filter((n) => intervalNeighbors.has(n.id))
      .map((n) => `事件 ${n.sequence} ${n.kind}`)
  )
  assert.equal(
    await app.evaluate('document.querySelectorAll("#events button").length'),
    intervalNodes.length
  )
  await app.evaluate('document.querySelector(".graph-scope button").click()')
  checks.push('graph-neighborhood-keeps-time-filter-boundary')
  await app.evaluate('document.querySelector("[aria-label=清除时间区间]").click()')
  await until('document.querySelectorAll("#events button").length === ' + report.nodes.length)
  checks.push('activity-time-window-and-graph-selection-preserve-filters')
  await app.evaluate(
    'document.querySelector(".activity-panel .pill-track button:nth-child(2)").click()'
  )
  await until(
    'document.querySelector(".activity-panel .pill-track [aria-pressed=true]").textContent.includes("工具决策")'
  )
  const toolInterval = await app.evaluate(
    '(() => { const b = document.querySelector(".activity-readout button"); return {start:Number(b.dataset.start),end:Number(b.dataset.end)} })()'
  )
  await app.evaluate('document.querySelector(".activity-readout button").click()')
  await until(
    'document.querySelectorAll("#events button").length === ' +
      report.nodes.filter(
        (n) =>
          n.kind === 'tool.decision' &&
          Date.parse(n.time) >= toolInterval.start &&
          Date.parse(n.time) < toolInterval.end
      ).length
  )
  await app.evaluate(
    'document.querySelector("#timeline .filters > .text-link").click(); document.querySelector(".activity-panel .pill-track button").click()'
  )
  await until('document.querySelectorAll("#events button").length === ' + report.nodes.length)
  await app.evaluate(
    'document.querySelector(".activity-plot").focus(); document.querySelector(".activity-plot").dispatchEvent(new KeyboardEvent("keydown",{key:"ArrowRight",bubbles:true}))'
  )
  await until('!!document.querySelector(".activity-tooltip")')
  await app.evaluate(
    'document.querySelector(".activity-plot").dispatchEvent(new KeyboardEvent("keydown",{key:"Escape",bubbles:true})); document.querySelector(".activity-panel").scrollIntoView({behavior:"instant"})'
  )
  await until('!document.querySelector(".activity-tooltip")')
  await app.evaluate('document.activeElement.blur()')
  writeFileSync(resolve(directory, 'activity.png'), await app.screenshot())
  checks.push('activity-series-and-keyboard-selection')
  await app.evaluate(
    'document.getElementById("graph-focus-trigger").focus(); document.getElementById("graph-focus-trigger").click()'
  )
  await until(
    '!!document.querySelector("[role=dialog] #graph") && document.querySelector("[role=dialog]").contains(document.activeElement)'
  )
  assert.equal(await app.evaluate('document.documentElement.style.overflow'), 'hidden')
  await app.evaluate('document.querySelector("[role=dialog] .tabs button:nth-child(2)").click()')
  await until(
    'document.querySelector("[role=dialog] #graph svg").getAttribute("aria-label").includes("时序图")'
  )
  for (let i = 0; i < 7; i++)
    await app.evaluate(
      'document.activeElement.dispatchEvent(new KeyboardEvent("keydown",{key:"Tab",bubbles:true}))'
    )
  assert.ok(
    await app.evaluate('document.querySelector("[role=dialog]").contains(document.activeElement)')
  )
  await app.evaluate('document.querySelector("[role=dialog] .tabs button").click()')
  await until(
    'document.querySelector("[role=dialog] #graph svg").getAttribute("aria-label").includes("因果图")'
  )
  await app.evaluate('document.querySelector("[role=dialog]").focus()')
  await app.evaluate(
    'document.querySelector("[role=dialog] .graph-scope button:nth-child(2)").click()'
  )
  await until(
    'document.querySelector("[role=dialog] .graph-scope button:nth-child(2)").getAttribute("aria-pressed") === "true"'
  )
  writeFileSync(resolve(directory, 'focus.png'), await app.screenshot())
  await app.evaluate('document.querySelector("[role=dialog] .graph-scope button").click()')
  await until('document.querySelectorAll("#graph .graph-node").length === ' + report.nodes.length)

  await app.evaluate('document.querySelector("[role=dialog] .tabs button:nth-child(2)").click()')
  await until(
    'document.querySelector("[role=dialog] #graph svg").getAttribute("aria-label").includes("时序图")'
  )
  await app.evaluate(
    'document.activeElement.dispatchEvent(new KeyboardEvent("keydown",{key:"Escape",bubbles:true}))'
  )
  await until('!document.querySelector("[role=dialog]")')
  assert.equal(await app.evaluate('document.activeElement.id'), 'graph-focus-trigger')
  assert.equal(await app.evaluate('document.documentElement.style.overflow'), '')
  await until('document.querySelector("#graph svg").getAttribute("aria-label").includes("时序图")')
  await app.evaluate('document.querySelector("#trace .tabs button").click()')
  checks.push('graph-focus-sheet-layout-focus-trap-and-restore')
  await app.evaluate('document.querySelector(".top-actions button[aria-pressed]").click()')
  await until('document.documentElement.dataset.motion === "running"')
  await app.evaluate(
    'document.getElementById("graph-focus-trigger").focus();document.getElementById("graph-focus-trigger").click()'
  )
  await until('!!document.querySelector("[role=dialog] #graph")')
  await app.evaluate('document.querySelector("[role=dialog] .sheet-close").click()')
  await until('!document.querySelector("[role=dialog]")')
  await app.evaluate(
    '(() => { const nodes=[...document.querySelectorAll("#graph .node-circle")];const node=nodes.reduce((a,b)=>Number(a.getAttribute("cy"))>Number(b.getAttribute("cy"))?a:b);node.parentElement.dispatchEvent(new MouseEvent("click",{bubbles:true})) })()'
  )
  await app.evaluate(
    'document.getElementById("graph").scrollTo({top:0,left:0});document.querySelector("#trace .graph-toolbar .btn:last-child").click()'
  )
  await until(
    '(() => { const view=document.getElementById("graph").getBoundingClientRect(),node=document.querySelector("#graph .node-circle.selected").getBoundingClientRect(); return node.top>=view.top && node.bottom<=view.bottom })()'
  )
  await app.evaluate('document.querySelector(".top-actions button[aria-pressed]").click()')
  await until('document.documentElement.dataset.motion === "paused"')
  checks.push('animated-sheet-exit-retains-inline-graph-controls')
  for (const width of [320, 768]) {
    await app.viewport(width, 844, true)
    await app.evaluate('window.scrollTo({top:0,behavior:"instant"})')
    assert.equal(await app.evaluate('document.documentElement.scrollWidth > innerWidth'), false)
  }
  checks.push('compact-phone-and-tablet-no-overflow')
  await app.viewport(390, 844, true)
  await app.evaluate('window.scrollTo({top:0,behavior:"instant"})')
  assert.equal(await app.evaluate('document.documentElement.scrollWidth > innerWidth'), false)
  writeFileSync(resolve(directory, 'mobile.png'), await app.screenshot())
  checks.push('mobile-no-horizontal-overflow')
  await app.evaluate('document.querySelector(".galaxy-stage").scrollIntoView({behavior:"instant"})')
  assert.equal(await app.evaluate('document.documentElement.scrollWidth > innerWidth'), false)
  writeFileSync(resolve(directory, 'mobile-atlas.png'), await app.screenshot())
  await app.evaluate('window.scrollTo({top:0,behavior:"instant"})')

  await app.evaluate('document.getElementById("tasks").scrollIntoView({behavior:"instant"})')
  assert.equal(await app.evaluate('document.documentElement.scrollWidth > innerWidth'), false)
  writeFileSync(resolve(directory, 'mobile-tasks.png'), await app.screenshot())
  await app.evaluate('window.scrollTo({top:0,behavior:"instant"})')
  checks.push('mobile-task-explorer-no-overflow')

  await app.evaluate(
    'document.getElementById("outline-trigger").focus();document.getElementById("outline-trigger").click()'
  )
  await until('!!document.querySelector("[role=dialog] .outline-list")')
  assert.equal(await app.evaluate('document.querySelectorAll(".outline-entry").length'), 5)
  assert.ok(
    await app.evaluate(
      'document.querySelector(".outline-entry[aria-current=location]").textContent.includes("安全观测台")'
    )
  )
  writeFileSync(resolve(directory, 'mobile-navigation.png'), await app.screenshot())
  await app.evaluate('document.querySelectorAll(".outline-entry")[2].click()')
  await until('!document.querySelector("[role=dialog]") && location.hash === "#trace"')
  await until('document.querySelector("#outline-trigger").textContent.includes("全链路溯源")')
  assert.equal(await app.evaluate('document.documentElement.style.overflow'), '')
  assert.equal(await app.evaluate('document.activeElement.id'), 'outline-trigger')
  assert.ok(
    await app.evaluate(
      'Math.abs(document.getElementById("trace").getBoundingClientRect().top - parseFloat(getComputedStyle(document.getElementById("trace")).scrollMarginTop) - parseFloat(getComputedStyle(document.documentElement).scrollPaddingTop)) < 3'
    )
  )
  await app.evaluate('document.getElementById("outline-trigger").click()')
  await until('!!document.querySelector(".outline-entry[aria-current=location]")')
  assert.ok(
    await app.evaluate(
      'document.querySelector(".outline-entry[aria-current=location]").textContent.includes("全链路溯源")'
    )
  )
  await app.evaluate('document.querySelector(".sheet-close").click()')
  await until('!document.querySelector("[role=dialog]")')
  checks.push('mobile-outline-navigation-hash-focus-and-scroll-margin')

  await app.evaluate(
    'document.querySelectorAll("#events button")[' +
      index +
      '].focus(); document.querySelectorAll("#events button")[' +
      index +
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
  await app.evaluate('document.querySelector("[role=dialog] [aria-label=查看下一条事件]").click()')
  await until(
    'document.querySelector(".inspector-title .mono").textContent === ' +
      JSON.stringify('#' + report.nodes[index + 1]!.sequence)
  )
  await app.evaluate('document.querySelector("[role=dialog] [aria-label=查看上一条事件]").click()')
  await until(
    'document.querySelector(".inspector-title .mono").textContent === ' +
      JSON.stringify('#' + source.sequence)
  )
  for (let i = 0; i < 4; i++)
    await app.evaluate(
      'document.activeElement.dispatchEvent(new KeyboardEvent("keydown",{key:"Tab",bubbles:true}))'
    )
  assert.equal(await app.evaluate('document.activeElement.tagName'), 'SUMMARY')
  await app.evaluate('document.querySelector("[role=dialog]").focus()')
  writeFileSync(resolve(directory, 'mobile-detail.png'), await app.screenshot())
  await app.drag('.sheet-grip', 150)
  await until('!document.querySelector("[role=dialog]")')
  assert.equal(await app.evaluate('document.documentElement.style.overflow'), '')
  assert.ok(await app.evaluate('!!document.activeElement.closest("#events")'))
  await app.evaluate(
    'document.querySelector(".mobile-detail-teaser").focus(); document.querySelector(".mobile-detail-teaser").click()'
  )
  await until('!!document.querySelector("[role=dialog]")')
  await app.evaluate('document.querySelector(".sheet-backdrop").click()')
  await until('!document.querySelector("[role=dialog]")')
  assert.ok(await app.evaluate('document.activeElement.classList.contains("mobile-detail-teaser")'))
  checks.push('mobile-detail-sheet-source-navigation-keyboard-and-drag-dismiss')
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
        screenshots: [
          'desktop-light.png',
          'desktop-dark.png',
          'evidence.png',
          'activity.png',
          'focus.png',
          'mobile.png',
          'mobile-detail.png',
          'mobile-navigation.png',
          'tasks.png',
          'mobile-tasks.png',
          'atlas.png',
          'event-river.png',
          'risk-orbit.png',
          'mobile-atlas.png'
        ],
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
