import assert from 'node:assert/strict'
import { verifyWorkspaces } from './verify-workspaces.js'
import { readFileSync, writeFileSync, mkdirSync, existsSync, rmSync } from 'node:fs'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { browser } from '../tests/fixtures/browser.js'
import { summarizeTasks } from '../web/report-tasks.js'
import { validateReport } from '../web/import.js'
import { handoffOpening } from '../src/report/case-evidence.js'
import { renderReport } from '../src/report/report.js'
import { taskJudgment } from '../src/report/task-judgment.js'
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
  await until('document.querySelector(".home-scene-canvas")?.dataset.ready === "true"')
  await app.evaluate('document.fonts.ready.then(()=>true)')
  assert.ok(await app.evaluate(`document.fonts.check('850 64px "Tianpeng Display"', '天蓬巡迹') && document.fonts.check('500 14px "Tianpeng UI"', 'NCC 9638') && [...document.fonts].filter(f=>f.status==='loaded').length===2`))
  checks.push('embedded-variable-fonts-load-in-offline-report-without-font-network')
  assert.equal(
    await app.evaluate('document.querySelector("nav [aria-current=location]").dataset.page'),
    'home'
  )
  assert.equal(await app.evaluate('document.documentElement.dataset.theme'), 'dark')
  assert.deepEqual(
    await app.evaluate(
      '[...document.querySelectorAll(".home-proof > strong")].map(e=>Number(e.firstChild.textContent.replaceAll(",","")))'
    ),
    [
      44,
      report.nodes.length,
      report.nodes.filter((n) => n.kind === 'tool.decision').length,
      report.impacts.objects.length
    ]
  )
  await new Promise((r) => setTimeout(r, 700))
  await shot('home-dark')
  assert.ok(
    await app.evaluate('document.querySelector(".home-intro h1").textContent.includes("天蓬巡迹")')
  )
  for (const slogan of [
    '让每次调用',
    '都有迹可循',
    '从看见风险，到看清证据',
    '任务分析舱',
    '任务脉冲',
    '影响足迹'
  ])
    assert.equal(
      await app.evaluate(
        'document.getElementById("app").textContent.includes(' + JSON.stringify(slogan) + ')'
      ),
      false
    )
  await until('!!document.querySelector(".home-explore > .liquid-rim")')
  const glassBounds = await app.evaluate(
    '(()=>{const el=document.querySelector(".home-explore"),range=document.createRange();range.selectNodeContents(el.firstChild);return {box:el.getBoundingClientRect().toJSON(),text:range.getBoundingClientRect().toJSON()}})()'
  )
  await app.hover('.home-explore', 0.12, 0.08)
  await until('Number(document.querySelector(".home-explore > .liquid-rim").style.opacity)>.1')
  const leftRim = await app.evaluate(
    'document.querySelector(".home-explore > .liquid-rim > path:last-child").getAttribute("d")'
  )
  await app.hover('.home-explore', 0.88, 0.08)
  await new Promise((r) => setTimeout(r, 200))
  assert.notEqual(
    await app.evaluate(
      'document.querySelector(".home-explore > .liquid-rim > path:last-child").getAttribute("d")'
    ),
    leftRim
  )
  assert.deepEqual(
    await app.evaluate(
      '(()=>{const el=document.querySelector(".home-explore"),range=document.createRange();range.selectNodeContents(el.firstChild);return {box:el.getBoundingClientRect().toJSON(),text:range.getBoundingClientRect().toJSON()}})()'
    ),
    glassBounds
  )
  assert.equal(await app.evaluate('document.documentElement.scrollWidth>innerWidth'), false)
  await shot('glass-hover-dark')
  await app.hover('.home-intro h1')
  await until('document.querySelector(".home-explore > .liquid-rim").style.opacity === "0"')
  await app.hover('.home-explore', 0.25, 0.08)
  await until('Number(document.querySelector(".home-explore > .liquid-rim").style.opacity)>.1')
  await click('.top-actions button[aria-pressed]')
  await until('document.querySelector(".home-explore > .liquid-rim").style.opacity === "0"')
  await app.hover('.home-explore', 0.75, 0.08)
  assert.equal(
    await app.evaluate(
      'document.querySelector(".home-explore").classList.contains("is-liquid-active")'
    ),
    false
  )
  await click('.top-actions button[aria-pressed]')
  await app.reducedMotion(true)
  await app.hover('.home-explore', 0.1, 0.08)
  assert.equal(
    await app.evaluate(
      'getComputedStyle(document.querySelector(".home-explore > .liquid-rim")).display'
    ),
    'none'
  )
  await app.reducedMotion(false)
  await app.mediaFeatures([{ name: 'prefers-reduced-transparency', value: 'reduce' }])
  assert.equal(
    await app.evaluate(
      'getComputedStyle(document.querySelector(".home-explore > .liquid-rim")).display'
    ),
    'none'
  )
  await app.mediaFeatures([{ name: 'prefers-contrast', value: 'more' }])
  assert.equal(
    await app.evaluate(
      'getComputedStyle(document.querySelector(".home-explore > .liquid-rim")).display'
    ),
    'none'
  )
  await app.mediaFeatures([])
  await app.hover('.home-intro h1')
  await app.evaluate(
    '(()=>{const el=document.querySelector(".home-explore"),r=el.getBoundingClientRect();el.dispatchEvent(new PointerEvent("pointermove",{bubbles:true,pointerType:"touch",clientX:r.left+5,clientY:r.top+5}));el.dispatchEvent(new PointerEvent("pointerdown",{bubbles:true,pointerType:"touch",clientX:r.left+5,clientY:r.top+5}))})()'
  )
  assert.equal(
    await app.evaluate(
      'document.querySelector(".home-explore").classList.contains("is-liquid-active")'
    ),
    false
  )
  checks.push('academic-liquid-rim-tracks-pointer-with-stable-labels-and-hit-boxes')
  checks.push('liquid-glass-settles-and-respects-pause-motion-transparency-contrast-touch')
  checks.push('product-copy-uses-direct-labels-without-old-slogans')

  await click('[role=radio][aria-label=浅色]')
  await until('document.documentElement.dataset.theme === "light"')
  await new Promise((r) => setTimeout(r, 400))
  await shot('home-light')
  await app.hover('.home-explore', 0.75, 0.08)
  await until('Number(document.querySelector(".home-explore > .liquid-rim").style.opacity)>.1')
  await shot('glass-hover-light')
  await app.hover('.home-intro h1')

  await click('[role=radio][aria-label=深色]')
  await until('document.documentElement.dataset.theme === "dark"')
  await click('[role=radio][aria-label=浅色]')
  assert.equal(await app.evaluate('document.querySelectorAll(".evidence-observatory").length'), 0)
  await click('.home-actions .home-enter')
  await until('location.hash === "#observatory"')
  assert.ok(
    await app.evaluate(
      'document.querySelector(".overview-deck").getBoundingClientRect().top < innerHeight/2'
    )
  )
  checks.push('home-entry-opens-dedicated-observatory-without-scrolling')
  await until('!!document.querySelector(".sidebar nav > .glass-flow-indicator")')
  const stableNav = await app.evaluate(
    '[...document.querySelectorAll(".sidebar nav .nav-link")].map(el=>el.getBoundingClientRect().toJSON())'
  )
  await app.hover('nav [data-page=policies]')
  const flowFrames = await app.evaluate(
    `new Promise(resolve=>{const values=[];function frame(){values.push(document.querySelector('.sidebar nav>.glass-flow-indicator').getBoundingClientRect().top);if(values.length<24)requestAnimationFrame(frame);else resolve(values)}requestAnimationFrame(frame)})`
  )
  assert.ok(new Set(flowFrames.map((n: number) => Math.round(n))).size > 4)
  await until(
    'Math.abs(document.querySelector(".sidebar nav>.glass-flow-indicator").getBoundingClientRect().top-document.querySelector("nav [data-page=policies]").getBoundingClientRect().top)<1'
  )
  assert.equal(await app.evaluate('location.hash'), '#observatory')
  assert.deepEqual(
    await app.evaluate(
      '[...document.querySelectorAll(".sidebar nav .nav-link")].map(el=>el.getBoundingClientRect().toJSON())'
    ),
    stableNav
  )
  await shot('glass-flow-light')
  await app.hover('.overview-heading')
  await until(
    'Math.abs(document.querySelector(".sidebar nav>.glass-flow-indicator").getBoundingClientRect().top-document.querySelector("nav [data-page=observatory]").getBoundingClientRect().top)<1'
  )
  await app.reducedMotion(true)
  await until('document.querySelectorAll(".glass-flow-track.is-travelling").length === 0')
  await app.reducedMotion(false)
  assert.ok(
    await app.evaluate(
      '[...document.querySelectorAll(".glass-flow-track")].every(el=>el.querySelectorAll(":scope>.glass-flow-indicator").length===1)'
    )
  )
  checks.push(
    'academic-sliding-capsule-follows-hover-restores-selection-and-keeps-hit-targets-fixed'
  )

  // The overview replays existing evidence; scan/turn/arrival phases must all be observable.
  await app.evaluate(
    'document.querySelector(".evidence-observatory").scrollIntoView({behavior:"instant"})'
  )
  await app.hover('.overview-heading', 0.5, 0.5)
  await until('document.querySelector(".evidence-observatory").dataset.running === "true"')
  const scanCycle = await app.evaluate(`new Promise(resolve=>{
    const samples=[];let count=0;
    const tick=()=>{const card=document.querySelector('.overview-flip-card:not([data-state=under])');samples.push({id:card.dataset.eventId,state:card.dataset.state,transform:getComputedStyle(card).transform,scan:getComputedStyle(card.querySelector('.overview-flip-trace-line')).strokeDashoffset});if(++count<68)setTimeout(tick,100);else resolve(samples)};tick()
  })`)
  assert.ok(new Set(scanCycle.map((sample: { id: string }) => sample.id)).size > 1)
  assert.ok(
    scanCycle.some(
      (sample: { state: string; transform: string }) =>
        sample.state === 'turning' && sample.transform.startsWith('matrix3d')
    )
  )
  assert.ok(new Set(scanCycle.map((sample: { scan: string }) => sample.scan)).size > 4)
  assert.ok(
    scanCycle.every((sample: { id: string }) => report.nodes.some((node) => node.id === sample.id))
  )
  assert.ok(await app.evaluate('document.querySelectorAll(".overview-log article").length>0'))
  await shot('overview-scan-light')
  const scanBeforePause = await app.evaluate(
    'document.querySelector(".overview-flip-card:not([data-state=under])").dataset.eventId'
  )
  await click('.top-actions button[aria-pressed]')
  await until('document.documentElement.dataset.motion === "paused"')
  await app.evaluate('new Promise(r=>setTimeout(r,180))')
  const frozenOverview = await app.evaluate(
    'document.querySelector(".evidence-observatory .galaxy-canvas").toDataURL()'
  )
  await app.evaluate('new Promise(r=>setTimeout(r,250))')
  assert.equal(
    await app.evaluate(
      'document.querySelector(".evidence-observatory .galaxy-canvas").toDataURL()'
    ),
    frozenOverview
  )
  assert.equal(
    await app.evaluate(
      'document.querySelector(".overview-flip-card:not([data-state=under])").dataset.eventId'
    ),
    scanBeforePause
  )
  await click('[aria-label=下一条扫描证据]')
  assert.notEqual(
    await app.evaluate(
      'document.querySelector(".overview-flip-card:not([data-state=under])").dataset.eventId'
    ),
    scanBeforePause
  )
  assert.equal(
    await app.evaluate(
      'getComputedStyle(document.querySelector(".overview-flip-title")).maskImage'
    ),
    'none'
  )
  await click('[role=radio][aria-label=深色]')
  await shot('overview-scan-dark')
  for (const width of [320, 390, 768, 1440]) {
    await app.viewport(width, 1000, width < 800)
    await app.evaluate('new Promise(r=>setTimeout(r,120))')
    assert.ok(await app.evaluate('document.documentElement.scrollWidth<=innerWidth+1'))
    assert.ok(
      await app.evaluate(
        `(()=>{const a=document.querySelector('.overview-flip-scan').getBoundingClientRect(),b=document.querySelector('.overview-sphere').getBoundingClientRect();return a.right<=b.left+1||a.bottom<=b.top+1})()`
      )
    )
    if (width === 390) {
      await app.evaluate(
        'document.querySelector(".evidence-observatory").scrollIntoView({behavior:"instant"})'
      )
      await shot('overview-mobile')
    }
  }
  await app.reducedMotion(true)
  assert.equal(
    await app.evaluate('getComputedStyle(document.querySelector(".overview-flip-trace")).display'),
    'none'
  )
  await app.reducedMotion(false)
  await click('.top-actions button[aria-pressed]')
  await click('[role=radio][aria-label=深色]')
  const riverIds = await app.evaluate(
    '[...document.querySelectorAll("[aria-label=选择时间流证据] option")].map(option=>option.value)'
  )
  assert.ok(riverIds.length > 100)
  assert.equal(new Set(riverIds).size, riverIds.length)
  assert.ok(riverIds.every((id: string) => report.nodes.some((node) => node.id === id)))
  await app.evaluate(
    'document.querySelector(".overview-time-river").scrollIntoView({behavior:"instant"})'
  )
  await until('document.querySelector(".overview-time-scroll canvas").dataset.ready === "true"')
  const riverFrame = await app.evaluate(
    'document.querySelector(".overview-time-scroll canvas").dataset.frame'
  )
  await until(
    'Number(document.querySelector(".overview-time-scroll canvas").dataset.frame)>' + riverFrame
  )
  await app.reducedMotion(true)
  await app.evaluate('new Promise(r=>setTimeout(r,100))')
  const riverStill = await app.evaluate(
    'document.querySelector(".overview-time-scroll canvas").toDataURL()'
  )
  await app.evaluate('new Promise(r=>setTimeout(r,150))')
  assert.equal(
    await app.evaluate('document.querySelector(".overview-time-scroll canvas").toDataURL()'),
    riverStill
  )
  await shot('overview-time-river')
  await app.evaluate(
    'document.querySelector(".overview-watch").scrollIntoView({behavior:"instant"})'
  )
  await shot('overview-task-orbits')
  await app.reducedMotion(false)
  const pickedRiver = report.nodes.find((node) => node.id === riverIds.at(-1))!
  await app.evaluate(
    '(()=>{const select=document.querySelector("[aria-label=选择时间流证据]");select.value=' +
      JSON.stringify(pickedRiver.id) +
      ';select.dispatchEvent(new Event("change",{bubbles:true}))})()'
  )
  await click('.overview-time-river footer button')
  await until(
    'document.querySelector("#event-inspector .inspector-title .mono").textContent === ' +
      JSON.stringify('#' + pickedRiver.sequence)
  )
  assert.equal(await app.evaluate('document.getElementById("root").value'), pickedRiver.root)
  await nav('home')
  checks.push('overview-time-river-uses-real-key-events-animates-pauses-and-opens-exact-evidence')
  checks.push('overview-source-scan-token-reveal-page-turn-and-real-record-arrivals')
  checks.push('overview-pause-manual-navigation-reduced-motion-and-responsive-panels')
  await app.evaluate('document.getElementById("home-path").scrollIntoView({behavior:"instant"})')
  await shot('home-path')
  const featured = report.nodes.find(
    (n) => n.source?.kind === 'user' && n.source.preview?.includes('研发协作 · 邮件与工单协同')
  )!
  await click('.home-case-bar .pill-track button:nth-child(2)')
  assert.ok(
    await app.evaluate(
      'document.querySelector(".home-case-summary h3").textContent.includes("邮件与工单")'
    )
  )
  await app.evaluate('void(window.__oldGlass=document.querySelector(".home-explore"))')
  await click('.home-case-open')
  await until('!document.querySelector(".launch-home")')
  await until('!window.__oldGlass.querySelector(".liquid-rim")')
  await app.evaluate('delete window.__oldGlass')
  assert.equal(await app.evaluate('document.getElementById("mission-task").value'), featured.root)
  await nav('home')
  for (const [index, page] of ['timeline', 'policies', 'trace', 'impacts-section'].entries()) {
    await click('.home-capability:nth-child(' + (index + 1) + ')')
    await until(
      'document.querySelector("nav [aria-current=location]").dataset.page === ' +
        JSON.stringify(page)
    )
    await nav('home')
  }
  await app.evaluate(
    'document.body.dispatchEvent(new KeyboardEvent("keydown",{key:"/",bubbles:true}))'
  )
  assert.equal(await app.evaluate('document.activeElement.id'), 'filter')
  assert.equal(
    await app.evaluate('document.querySelector("nav [aria-current=location]").dataset.page'),
    'timeline'
  )
  await app.evaluate('document.getElementById("filter").blur()')
  await nav('home')
  for (const width of [320, 390, 768, 1440]) {
    await app.viewport(width, 900, width < 800)
    await new Promise((r) => setTimeout(r, 100))
    assert.equal(
      await app.evaluate('document.documentElement.scrollWidth>innerWidth'),
      false,
      'homepage width ' + width
    )
    const collisions = await app.evaluate(`(()=>{
      const sets=['.home-actions > button','.home-proof','.home-chain-step','.home-capability','.home-scene-module, .home-core-word'];
      const errors=[];for(const selector of sets){const rects=[...document.querySelectorAll(selector)].map(e=>e.getBoundingClientRect());for(let i=0;i<rects.length;i++)for(let j=i+1;j<rects.length;j++){const a=rects[i],b=rects[j];if(a.left<b.right-.5&&b.left<a.right-.5&&a.top<b.bottom-.5&&b.top<a.bottom-.5)errors.push(selector)}}return errors
    })()`)
    assert.deepEqual(collisions, [], 'home element collisions ' + width)
    assert.ok(await app.evaluate(`(()=>{
      const heading=document.querySelector('.home-title'),intro=document.querySelector('.home-intro').getBoundingClientRect();
      const range=document.createRange();range.selectNodeContents(heading);const text=range.getBoundingClientRect();
      return text.left>=intro.left-1 && text.right<=intro.right+1 && heading.getBoundingClientRect().bottom<=document.querySelector('.home-platform-name').getBoundingClientRect().top;
    })()`), 'home title glyphs fit and clear the subtitle ' + width)
    assert.ok(
      await app.evaluate(
        'document.querySelectorAll(".home-scene-module").length===4 && [...document.querySelectorAll(".home-scene-module")].every(el=>el.scrollWidth<=el.clientWidth+1)'
      ),
      'home relationship module content fits ' + width
    )
    if (width === 390) {
      await app.evaluate('window.scrollTo({top:0,behavior:"instant"})')
      await shot('home-mobile')
      await app.evaluate(
        'document.querySelector(".home-visual").scrollIntoView({block:"center",behavior:"instant"})'
      )
      await shot('home-scene-mobile')
      await app.evaluate(
        'document.getElementById("home-path").scrollIntoView({behavior:"instant"})'
      )
      await shot('home-mobile-path')
    }
  }
  checks.push('home-relationship-modules-and-core-fit-without-collisions-in-four-viewports')
  await app.evaluate('window.scrollTo({top:0,behavior:"instant"})')
  await click('.top-actions button[aria-pressed]')
  await until('document.documentElement.dataset.motion === "paused"')
  const homeFrame = await app.evaluate('document.querySelector(".home-scene-canvas").toDataURL()')
  await new Promise((r) => setTimeout(r, 160))
  assert.equal(
    await app.evaluate('document.querySelector(".home-scene-canvas").toDataURL()'),
    homeFrame
  )
  await app.reducedMotion(true)
  assert.equal(await app.evaluate('getComputedStyle(document.querySelector(".home-title em")).animationName'), 'none')
  assert.equal(
    await app.evaluate(
      'getComputedStyle(document.querySelector(".home-enter"),"::after").animationName'
    ),
    'none'
  )
  await app.mediaFeatures([{name: 'prefers-contrast', value: 'more'}])
  assert.ok(await app.evaluate(`['.home-title > span','.home-title em'].every(s=>getComputedStyle(document.querySelector(s)).color!=='rgba(0, 0, 0, 0)')`))
  await app.reducedMotion(false)
  await click('.top-actions button[aria-pressed]')
  await click('.home-actions .home-enter')
  await until(
    'document.querySelector("nav [aria-current=location]").dataset.page === "observatory"'
  )
  await nav('overview')
  checks.push('launch-home-default-dark-and-real-report-counters')
  checks.push('home-case-opens-the-exact-original-task')
  checks.push('home-capabilities-and-search-open-correct-workspaces')
  assert.ok(
    await app.evaluate(
      '[...document.querySelectorAll(".liquid-surface")].every(el=>el.querySelectorAll(":scope > .liquid-rim").length===1&&el.querySelectorAll(":scope > .glass-sheen").length===1)'
    )
  )
  checks.push('glass-lifecycle-cleans-detached-surfaces-without-duplicate-layers')
  checks.push('homepage-responsive-and-no-component-collisions-at-four-widths')
  checks.push('home-scene-pause-and-reduced-motion')
  checks.push('home-title-stays-readable-with-reduced-motion-and-high-contrast')
  await until('document.querySelector(".trace-stage-canvas")?.dataset.ready === "true"')
  assert.equal(await app.evaluate('document.documentElement.scrollWidth > innerWidth'), false)
  assert.equal(
    await app.evaluate(
      '!!document.querySelector(".hero,.evidence-atlas,.risk-observer,.task-deck")'
    ),
    false
  )
  assert.equal(
    await app.evaluate('Number(document.getElementById("events").dataset.total)'),
    report.nodes.length
  )
  // The comparison section is mounted inside a hidden parent so that
  // switching pages preserves selections. Verify both isolation and layout.
  assert.ok(await app.evaluate(`[...document.querySelectorAll('.workbench-page')].every(page =>
    page.closest('[hidden]') !== null && page.getClientRects().length === 0)`))
  assert.ok(await app.evaluate(`!!document.querySelector('#comparison') &&
    document.querySelector('.trace-stage-canvas').getClientRects().length > 0`))
  checks.push('workbench-is-separate-from-launch-home')
  assert.equal(await app.evaluate('document.documentElement.dataset.theme'), 'dark')
  checks.push('default-dark-without-system-theme-dependency')
  assert.equal(
    await app.evaluate(
      'getComputedStyle(document.documentElement).getPropertyValue("--accent").trim()'
    ),
    '#12ccd8'
  )
  await click('[role=radio][aria-label=浅色]')
  await until('document.documentElement.dataset.theme === "light"')
  await new Promise((r) => setTimeout(r, 450))
  await shot('desktop-light')
  assert.equal(
    await app.evaluate(
      'getComputedStyle(document.documentElement).getPropertyValue("--accent").trim()'
    ),
    '#176b75'
  )
  const legendDay = await app.evaluate(
    'getComputedStyle(document.querySelector(".trace-key")).backgroundColor'
  )
  assert.ok(
    legendDay
      .match(/\d+/g)
      .slice(0, 3)
      .every((n: string) => Number(n) > 200),
    legendDay
  )
  checks.push('original-teal-daytime-and-blue-cyan-night-palettes')
  await click('[role=radio][aria-label=深色]')
  await until('document.documentElement.dataset.theme === "dark"')
  await new Promise((r) => setTimeout(r, 250))
  await shot('desktop-dark')
  checks.push('light-and-dark-command-workspace')
  // The home walkthrough now preserves its last task. Explicitly open the
  // three-decision fixture before testing denial ticks and request details.
  const exercise = tasks.find(t => t.label === '研发协作 · 邮件与工单协同')
  assert.ok(exercise && exercise.decisions.deny && exercise.decisions.allow && exercise.decisions.ask)
  const initialRoot = exercise.id
  await app.input('mission-task', initialRoot, 'change')
  await until('document.getElementById("mission-task").value === ' + JSON.stringify(initialRoot) +
    ' && !!document.querySelector(".mission-event-ticks button.deny")')
  assert.equal(tasks.length, 44)
  assert.deepEqual(
    await app.evaluate(
      '[...document.querySelectorAll("#mission-task option")].map(option=>option.value)'
    ),
    tasks.map((task) => task.id)
  )
  assert.equal(
    await app.evaluate('document.querySelectorAll(".mission-task-list > button").length'),
    tasks.length
  )
  await app.evaluate(
    'document.querySelector(".mission-task-list > button:last-child").scrollIntoView({block:"nearest"})'
  )
  await click('.mission-task-list > button:last-child')
  await until(
    'document.getElementById("mission-task").value === ' + JSON.stringify(tasks.at(-1)!.id)
  )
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
  assert.ok(
    await app.evaluate(
      'document.querySelector(".mission-event h2").textContent.includes("准入前工具回执")'
    )
  )
  assert.ok(
    await app.evaluate(
      '[...document.querySelectorAll(".trace-node")].some(node=>node.textContent.includes("准入前工具回执"))'
    )
  )
  checks.push('missing-attachment-receipt-is-visible-without-a-fabricated-policy-denial')
  await app.input('mission-task', initialRoot, 'change')
  await until('document.getElementById("mission-task").value === ' + JSON.stringify(initialRoot))
  await app.evaluate(
    'document.querySelector(".mission-task-list").scrollTop=0;window.scrollTo({top:0,behavior:"instant"})'
  )
  checks.push('expanded-queue-all-roots-last-task-selection-and-attention-filter')
  const summaries = summarizeTasks(report).filter((t) => t.hasUser)
  assert.equal(summaries.length, 44)
  const catalogs = report.nodes.filter(node => node.kind === 'mcp.catalog')
  assert.equal(catalogs.length, 11)
  const requests=report.nodes.filter(n=>n.kind==='tool.approval-request')
  const outcomes=report.nodes.filter(n=>n.kind==='tool.approval-outcome')
  assert.equal(requests.length,7)
  assert.equal(outcomes.length,requests.length)
  for (const request of requests) {
    const matches=outcomes.filter(n=>n.root===request.root && n.span===request.span && n.sequence>request.sequence)
    assert.equal(matches.length,1)
    assert.ok(report.nodes.some(n=>n.root===request.root && n.span===request.span &&
      n.kind==='tool.decision' && n.sequence<request.sequence && n.policyExplanation?.approvalSource))
  }
  assert.equal(report.nodes.length - catalogs.length - requests.length, 9642)
  assert.equal(report.missingReferences, 0)
  for (const project of ['研发协作', '企业知识', '客户服务'])
    assert.equal(summaries.filter((t) => t.group === project).length, 14)
  assert.ok(!report.nodes.some((n) => n.kind === 'demo.scenario'))
  await app.input('mission-search', '不存在的任务')
  await until('document.querySelectorAll(".mission-task-list > button").length === 0')
  await app.input('mission-search', '')
  await app.input('mission-project', '企业知识', 'change')
  await until('document.querySelectorAll(".mission-task-list > button").length === 14')
  await app.input('mission-project', '', 'change')
  await until('document.querySelectorAll(".mission-task-list > button").length === 44')
  checks.push('expanded-44-tasks-search-and-project-filter')
  assert.ok(
    await app.evaluate(
      'document.getElementById("mission-search").parentElement.classList.contains("glass-control") && document.getElementById("mission-task").parentElement.classList.contains("glass-control")'
    )
  )
  await app.evaluate(
    'document.getElementById("mission-search").blur();window.scrollTo({top:0,behavior:"instant"})'
  )
  await app.hover('.mission-queue-controls .glass-control:has(input)', 0.1, 0.1)
  await until(
    'Number(document.querySelector(".mission-queue-controls .glass-control:has(input) .liquid-rim").style.opacity)>.1'
  )
  assert.ok(
    await app.evaluate(
      'getComputedStyle(document.getElementById("mission-search").parentElement).backdropFilter.includes("blur")'
    )
  )
  await app.hover('.mission-heading')
  checks.push('search-and-selection-controls-share-liquid-glass-with-native-input-behavior')

  const originalTask = summaries.find((t) => t.id === initialRoot)!
  const callCount = originalTask.nodes.filter((n) => n.kind === 'tool.decision').length
  assert.equal(
    Number(await app.evaluate('document.querySelector(".dial-value strong").textContent')),
    callCount
  )
  assert.equal(
    await app.evaluate('document.querySelectorAll(".telemetry-call-track > button").length'),
    callCount
  )
  await app.evaluate(
    'document.querySelector(".analysis-deck").scrollIntoView({behavior:"instant"})'
  )
  await shot('telemetry')
  await click('.telemetry-call-track button:last-child')
  assert.equal(
    await app.evaluate('document.querySelector(".mission-event").dataset.eventId'),
    originalTask.nodes.filter((n) => n.kind === 'tool.decision').at(-1)!.id
  )
  await app.evaluate(
    'window.scrollTo({top:0,behavior:"instant"});document.getElementById("mission-focus-trigger").focus();document.getElementById("mission-focus-trigger").click()'
  )
  await until('!!document.querySelector("[role=dialog] .trace-viewport")')
  assert.equal(await app.evaluate('document.querySelectorAll(".trace-stage-canvas").length'), 1)
  assert.equal(await app.evaluate('document.documentElement.style.overflow'), 'hidden')
  await shot('mission-focus')
  const beforeStep = await app.evaluate(
    'document.querySelector(".mission-focus-controls > div > span").textContent'
  )
  await click('.mission-focus-controls > button:first-child')
  assert.notEqual(
    await app.evaluate(
      'document.querySelector(".mission-focus-controls > div > span").textContent'
    ),
    beforeStep
  )
  await app.evaluate(
    'document.activeElement.dispatchEvent(new KeyboardEvent("keydown",{key:"Escape",bubbles:true}))'
  )
  await until('!document.querySelector("[role=dialog]")')
  assert.equal(await app.evaluate('document.activeElement.id'), 'mission-focus-trigger')
  checks.push('telemetry-real-counts-call-selection-and-focus-stage-modal')
  const pulseInterval = await app.evaluate(
    '(()=>{const button=document.querySelector(".pulse-instrument .activity-readout button");return {start:Number(button.dataset.start),end:Number(button.dataset.end)}})()'
  )
  await click('.pulse-instrument .activity-readout button')
  await until('!document.getElementById("timeline").hidden')
  assert.equal(await app.evaluate('document.getElementById("root").value'), initialRoot)
  assert.equal(
    Number(await app.evaluate('document.getElementById("events").dataset.total')),
    originalTask.nodes.filter(
      (n) => Date.parse(n.time) >= pulseInterval.start && Date.parse(n.time) < pulseInterval.end
    ).length
  )
  await click('#timeline .filters > .text-link')
  await nav('overview')
  await app.input('mission-task', initialRoot, 'change')
  checks.push('task-pulse-chart-opens-exact-recorded-time-window')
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
  await app.input('mission-task', tasks[0]!.id, 'change')
  await until('document.querySelector(".trace-stage-canvas").dataset.following === "false"')
  const fitGeometry = `(()=>{const v=document.querySelector('.trace-viewport').getBoundingClientRect(),ns=[...document.querySelectorAll('.trace-node')].map(n=>n.getBoundingClientRect());const x0=Math.min(...ns.map(n=>n.left)),y0=Math.min(...ns.map(n=>n.top)),x1=Math.max(...ns.map(n=>n.right)),y1=Math.max(...ns.map(n=>n.bottom));return {inside:x0>=v.left+12&&y0>=v.top+12&&x1<=v.right-12&&y1<=v.bottom-12,dx:Math.abs((x0+x1-v.left-v.right)/2),dy:Math.abs((y0+y1-v.top-v.bottom)/2)}})()`
  const initialFit = await app.evaluate(fitGeometry)
  assert.ok(initialFit.inside && initialFit.dx < 1 && initialFit.dy < 1)
  await setRange(0)
  await click('.trace-reset')
  // Observe actual DOM frames, not just the final camera coordinates.
  const replayFrames = await app.evaluate(`new Promise(resolve=>{
    const world=document.querySelector('.trace-world-content'),thumb=document.querySelector('.mission-progress-thumb');
    const before={y:world.getBoundingClientRect().top,x:thumb.getBoundingClientRect().x};
    const select=document.getElementById('mission-node');select.value=[...select.options].filter(o=>o.value.startsWith('call:')).at(-1).value;select.dispatchEvent(new Event('change',{bubbles:true}));
    const samples=[];function frame(){samples.push({y:world.getBoundingClientRect().top,x:thumb.getBoundingClientRect().x});if(samples.length<55)requestAnimationFrame(frame);else resolve({before,samples,event:document.querySelector('.mission-event').dataset.eventId})}requestAnimationFrame(frame)
  })`)
  for (const coordinate of ['x', 'y'] as const) {
    const values = replayFrames.samples.map(
        (sample: { x: number; y: number }) => sample[coordinate]
      ),
      start = replayFrames.before[coordinate],
      end = values.at(-1)!
    assert.ok(Math.abs(end - start) > 20)
    assert.ok(new Set(values.map((v: number) => Math.round(v))).size > 4)
    assert.ok(
      values.some((v: number) => v > Math.min(start, end) + 2 && v < Math.max(start, end) - 2)
    )
  }
  assert.ok(
    report.nodes.some((node) => node.id === replayFrames.event && node.root === tasks[0]!.id)
  )
  checks.push('replay-camera-and-progress-render-intermediate-positions-with-exact-event-selection')
  // Native mouse events are clipped outside the viewport. Center the
  // canvas after the replay controls received keyboard focus.
  await app.evaluate("document.querySelector('.trace-viewport').scrollIntoView({block:'center',behavior:'instant'})")
  await until("(()=>{const r=document.querySelector('.trace-viewport').getBoundingClientRect();return r.top+r.height/2>0&&r.top+r.height/2+180<innerHeight})()")
  await app.drag('.trace-viewport', 100)
  await click('.trace-locate')
  await app.drag('.trace-viewport', 80)
  const afterInterrupt = await app.evaluate(
    'document.querySelector(".trace-world-content").getBoundingClientRect().top'
  )
  await app.evaluate('new Promise(r=>setTimeout(r,450))')
  assert.equal(
    await app.evaluate(
      'document.querySelector(".trace-world-content").getBoundingClientRect().top'
    ),
    afterInterrupt
  )
  const eventBeforePan = await app.evaluate(
    'document.querySelector(".mission-event").dataset.eventId'
  )
  for (let i = 0; i < 4; i++) await app.drag('.trace-viewport', 180)
  assert.ok(
    (await app.evaluate(
      'document.querySelector(".trace-world-content").getBoundingClientRect().top'
    )) >
      afterInterrupt + 650
  )
  assert.equal(
    await app.evaluate('document.querySelector(".mission-event").dataset.eventId'),
    eventBeforePan
  )
  await click('.trace-fit')
  const centered = await app.evaluate(fitGeometry)
  assert.ok(centered.inside && centered.dx < 1 && centered.dy < 1)
  const wheelBefore = await app.evaluate(
    `(()=>{const r=document.querySelector('.trace-viewport').getBoundingClientRect(),n=document.querySelector('.trace-node').getBoundingClientRect();return {x:n.left,y:n.top,cx:r.x+r.width/2,cy:r.y+r.height/2,z:Number(document.querySelector('.trace-stage-canvas').dataset.camera.split(',')[2]),scroll:scrollY}})()`
  )
  await app.wheel('.trace-viewport', -140)
  await until(
    'Number(document.querySelector(".trace-stage-canvas").dataset.camera.split(",")[2])>' +
      wheelBefore.z
  )
  const wheelAfter = await app.evaluate(
    `(()=>{const n=document.querySelector('.trace-node').getBoundingClientRect();return {x:n.left,y:n.top,z:Number(document.querySelector('.trace-stage-canvas').dataset.camera.split(',')[2]),scroll:scrollY}})()`
  )
  assert.equal(wheelAfter.scroll, wheelBefore.scroll)
  const ratio = wheelAfter.z / wheelBefore.z
  assert.ok(
    Math.abs(wheelAfter.x - (wheelBefore.cx + (wheelBefore.x - wheelBefore.cx) * ratio)) < 2
  )
  assert.ok(
    Math.abs(wheelAfter.y - (wheelBefore.cy + (wheelBefore.y - wheelBefore.cy) * ratio)) < 2
  )
  await app.pinch('.trace-viewport', 1.4)
  assert.ok(
    (await app.evaluate(
      'Number(document.querySelector(".trace-stage-canvas").dataset.camera.split(",")[2])'
    )) >
      wheelAfter.z * 1.2
  )
  assert.equal(
    await app.evaluate('document.querySelector(".mission-event").dataset.eventId'),
    eventBeforePan
  )
  await click('.trace-fit')
  checks.push('unbounded-centered-canvas-direct-wheel-anchor-and-touch-pinch')
  checks.push('manual-pan-cancels-follow-and-never-selects-a-node')
  const fixedPositions = await app.evaluate(
    `Object.fromEntries([...document.querySelectorAll('.trace-node')].map(n=>[n.dataset.nodeId,[n.style.left,n.style.top]]))`
  )
  await click('.trace-filter')
  await setRange(0)
  const filteredPositions = await app.evaluate(
    `Object.fromEntries([...document.querySelectorAll('.trace-node')].map(n=>[n.dataset.nodeId,[n.style.left,n.style.top]]))`
  )
  for (const [id, position] of Object.entries(filteredPositions))
    assert.deepEqual(position, fixedPositions[id])
  await click('.trace-filter')
  await app.reducedMotion(true)
  await click('.trace-locate')
  assert.equal(
    await app.evaluate('document.querySelector(".trace-stage-canvas").dataset.following'),
    'false'
  )
  assert.equal(
    await app.evaluate(
      'getComputedStyle(document.querySelector(".mission-progress-thumb")).transitionDuration'
    ),
    '0s'
  )
  await app.reducedMotion(false)
  await app.input('mission-task', initialRoot, 'change')
  checks.push('replay-neighborhood-keeps-node-coordinates-and-reduced-motion-skips-tween')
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
      'document.querySelector(".mission-event h2").textContent.includes("提示注入")'
    )
  )
  checks.push('detection-event-focuses-its-recorded-source')

  const named = report.nodes.find(
    (n) => n.source?.kind === 'user' && n.source.preview?.includes('研发协作 · 发布巡检')
  )!
  await app.input('mission-task', named.root, 'change')
  await until(
    'Number(document.getElementById("events").dataset.total) === ' +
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
  const beforeKeyboard = await app.evaluate(
    'document.querySelector(".trace-stage-canvas").dataset.camera'
  )
  await app.evaluate(
    'document.querySelector(".trace-viewport").dispatchEvent(new KeyboardEvent("keydown",{key:"ArrowDown",bubbles:true}))'
  )
  assert.notEqual(
    await app.evaluate('document.querySelector(".trace-stage-canvas").dataset.camera'),
    beforeKeyboard
  )
  await app.evaluate(
    'document.querySelector(".trace-viewport").dispatchEvent(new KeyboardEvent("keydown",{key:"Home",bubbles:true}))'
  )
  const resetFit = await app.evaluate(fitGeometry)
  assert.ok(resetFit.inside && resetFit.dx < 1 && resetFit.dy < 1)
  await click('.trace-reset')
  await click('[aria-label=放大拓扑]')
  await until('document.querySelector(".trace-zoom output").textContent === "110%"')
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
  const galaxyZoom = await app.evaluate(
    'document.querySelector(".galaxy-camera-controls output").textContent'
  )
  await app.wheel('.galaxy-canvas', -100)
  await until(
    'document.querySelector(".galaxy-camera-controls output").textContent !== ' +
      JSON.stringify(galaxyZoom)
  )
  await click('.galaxy-camera-controls button:last-of-type')

  await click('[role=radio][aria-label=浅色]')
  await app.evaluate('new Promise(r=>setTimeout(r,250))')
  const dayBackground = await app.evaluate(
    'getComputedStyle(document.querySelector(".mission-stage")).backgroundColor'
  )
  assert.ok(
    dayBackground
      .match(/\d+/g)
      .slice(0, 3)
      .every((n: string) => Number(n) > 200),
    dayBackground
  )
  await shot('galaxy-light')
  await click('.galaxy-camera-controls [aria-pressed]')
  const panBefore = await app.evaluate('document.querySelector(".galaxy-canvas").dataset.camera')
  await app.drag('.galaxy-canvas', 35)
  const panAfter = await app.evaluate('document.querySelector(".galaxy-canvas").dataset.camera')
  assert.notEqual(panAfter, panBefore)
  assert.equal(panAfter.split(',')[0], panBefore.split(',')[0])
  for (let i = 0; i < 6; i++) await click('[aria-label=缩小星图]')
  assert.equal(
    await app.evaluate('document.querySelector(".galaxy-camera-controls output").textContent'),
    '25%'
  )
  for (let i = 0; i < 20; i++) await click('[aria-label=放大星图]')
  assert.equal(
    await app.evaluate('document.querySelector(".galaxy-camera-controls output").textContent'),
    '300%'
  )
  await click('.galaxy-camera-controls button:last-of-type')
  await click('.galaxy-camera-controls [aria-pressed]')
  await click('[role=radio][aria-label=深色]')
  checks.push('galaxy-daylight-palette-pan-rotate-and-25-to-300-percent-zoom')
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
  await until('document.querySelector(".task-time-river canvas")?.dataset.ready === "true"')
  const timeNodes = report.nodes.filter((node) => node.root === timeRoot)
  assert.equal(
    await app.evaluate(
      'document.querySelectorAll(".task-time-river [aria-label=选择时间流证据] option").length'
    ),
    timeNodes.length
  )
  await click('.top-actions button[aria-pressed]')
  await app.evaluate(
    'document.querySelector(".task-time-river").scrollIntoView({behavior:"instant",block:"center"})'
  )
  const taskFrame = await app.evaluate(
    'document.querySelector(".task-time-river canvas").dataset.frame'
  )
  await until(
    'Number(document.querySelector(".task-time-river canvas").dataset.frame)>' + taskFrame
  )
  await click('.top-actions button[aria-pressed]')
  await app.evaluate('new Promise(r=>setTimeout(r,120))')
  await shot('event-river')
  const sourceEvent = timeNodes.find((node) => node.kind === 'source.register')!,
    start = Math.min(...timeNodes.map((n) => Date.parse(n.time))),
    end = Math.max(...timeNodes.map((n) => Date.parse(n.time))) + 1,
    bin = Math.min(31, Math.floor(((Date.parse(sourceEvent.time) - start) / (end - start)) * 32))
  await app.evaluate(
    `(()=>{const select=document.querySelector('.task-time-river [aria-label="时间分布类型"]');select.value='source.register';select.dispatchEvent(new Event('change',{bubbles:true}));const input=document.querySelector('.task-time-river [aria-label="时间窗口"]');Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(input,${bin});input.dispatchEvent(new Event('input',{bubbles:true}))})()`
  )
  const windowStart = start + ((end - start) * bin) / 32,
    windowEnd = start + ((end - start) * (bin + 1)) / 32
  const windowCount = timeNodes.filter(
    (n) =>
      n.kind === 'source.register' &&
      Date.parse(n.time) >= windowStart &&
      Date.parse(n.time) < windowEnd
  ).length
  await click('.task-time-river .time-window-controls button')
  await until(
    '!document.getElementById("timeline").hidden && Number(document.getElementById("events").dataset.total)===' +
      windowCount
  )
  assert.equal(await app.evaluate('document.getElementById("root").value'), timeRoot)
  assert.ok(
    await app.evaluate(
      '[...document.querySelectorAll("#events button")].every(b=>b.textContent.includes("注册上下文来源"))'
    )
  )
  checks.push('task-time-window-preserves-root-and-event-type')
  await click('#timeline .filters > .text-link')
  await until('Number(document.getElementById("events").dataset.total) === ' + report.nodes.length)
  await app.input('filter', '工具策略决策')
  await until(
    'Number(document.getElementById("events").dataset.total) === ' +
      report.nodes.filter((n) => n.kind === 'tool.decision').length
  )
  await app.input('filter', 'no-such-evidence')
  await until('Number(document.getElementById("events").dataset.total) === 0')
  assert.equal(
    await app.evaluate('document.querySelector("#event-inspector h3").textContent'),
    '没有匹配的事件'
  )
  await click('[aria-label=清空搜索]')
  await until('Number(document.getElementById("events").dataset.total) === ' + report.nodes.length)
  assert.equal(await app.evaluate('document.activeElement.id'), 'filter')
  await app.evaluate(
    'document.getElementById("filter").blur();document.body.dispatchEvent(new KeyboardEvent("keydown",{key:"/",bubbles:true}))'
  )
  assert.equal(await app.evaluate('document.activeElement.id'), 'filter')
  await app.evaluate(
    'document.getElementById("filter").dispatchEvent(new KeyboardEvent("keydown",{key:"Escape",bubbles:true}))'
  )
  checks.push('search-empty-state-clear-and-keyboard')
  assert.ok(await app.evaluate('document.querySelectorAll("#events button").length <= 200'))
  if (await app.evaluate('document.querySelector("[aria-label=下一页事件]").disabled'))
    await click('[aria-label=上一页事件]')
  const firstPage = await app.evaluate('document.querySelector("#events .seq").textContent')
  await click('[aria-label=下一页事件]')
  assert.notEqual(
    await app.evaluate('document.querySelector("#events .seq").textContent'),
    firstPage
  )
  await click('[aria-label=上一页事件]')
  checks.push('event-pagination-retains-search-over-all-evidence')
  const source = report.nodes.find((n) => n.source?.preview && n.source.ranges.length)!
  await app.input('filter', source.id)
  await until('Number(document.getElementById("events").dataset.total) === 1')
  await click('#events button')
  await app.input('filter', '')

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
    ['查看确认未派发的策略阻断', 'deny'],
    ['查看单次确认请求', 'ask']
  ] as const) {
    await click('[aria-label=' + JSON.stringify(label) + ']')
    await until(
      '!document.getElementById("timeline").hidden && Number(document.getElementById("events").dataset.total) === ' +
        report.nodes.filter((n) => n.kind === 'tool.decision' && n.decision === value && (value !== 'deny' || n.blocker === 'policy')).length
    )
  }
  await click('#timeline .filters > .text-link')
  checks.push('global-counters-drill-into-exact-decisions')
  await nav('policies')
  await shot('policies')
  await click('[data-policy=file-write]')
  const writeCalls = new Set(
    report.impacts.objects.flatMap((o) =>
      o.occurrences.filter((occ) => occ.action === 'fs.write').map((occ) => occ.callId)
    )
  )
  const writeEvents = new Set(
    report.nodes
      .filter(
        (node) => writeCalls.has(node.span) || node.insight?.call?.actions.includes('fs.write')
      )
      .map((node) => node.id)
  )
  await until(
    'Number(document.getElementById("events").dataset.total) === ' +
      report.nodes.filter((n) => writeEvents.has(n.id)).length
  )
  await click('#timeline .filters > .text-link')
  checks.push('policy-links-use-explicit-events')
  await nav('impacts-section')
  await shot('impacts')
  await click('#impacts button')
  await until(
    '!document.getElementById("timeline").hidden && Number(document.getElementById("events").dataset.total) < ' +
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
  let autoFitCases = 0
  const geometry = `(()=>{
    const nodes=[...document.querySelectorAll('.trace-node')], rects=nodes.map(e=>e.getBoundingClientRect()), errors=[];
    const halo=6*Number(document.querySelector('.trace-stage-canvas').dataset.camera.split(',')[2]);
    const viewport=document.querySelector('.trace-viewport').getBoundingClientRect(), toolbar=document.querySelector('.trace-toolbar').getBoundingClientRect(), key=document.querySelector('.trace-key').getBoundingClientRect();
    if(toolbar.bottom>viewport.top+.5 || viewport.bottom>key.top+.5) errors.push('controls overlap map');
    for(let i=0;i<rects.length;i++) {
      const a=rects[i];
      for(let j=i+1;j<rects.length;j++){const b=rects[j];if(a.left<b.right+halo && a.right+halo>b.left && a.top<b.bottom+halo && a.bottom+halo>b.top)errors.push('node overlap '+i+':'+j)}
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
      const fit = await app.evaluate(fitGeometry)
      assert.ok(
        fit.inside && fit.dx < 1 && fit.dy < 1,
        'initial centered fit ' + width + '/' + root
      )
      autoFitCases++
      for (const scale of ['minimum', 'maximum']) {
        const value = scale === 'minimum' ? 10 : 400
        await app.evaluate(
          `(()=>{const input=document.querySelector('[aria-label="拓扑缩放"]');Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(input,${value});input.dispatchEvent(new Event('input',{bubbles:true}))})()`
        )
        assert.equal(
          await app.evaluate('document.querySelector(".trace-zoom output").textContent'),
          value + '%'
        )
        await new Promise((r) => setTimeout(r, 30))
        const result = await app.evaluate(geometry)
        assert.ok(result.count > 0)
        assert.deepEqual(result.errors, [], width + '/' + root + '/' + scale)
        collisionCases++
      }
    }
  }
  checks.push('all-tasks-full-node-and-label-bounds-at-four-widths-both-zoom-limits')
  checks.push('every-task-initially-fits-centered-at-four-widths')
  await app.viewport(1440, 1000)
  await app.input('mission-task', initialRoot, 'change')
  await click('.trace-zoom .text-link')
  const analysisTab = async (index: number) => {
    await click('.analysis-header .pill-track button:nth-child(' + (index + 1) + ')')
    await new Promise((r) => setTimeout(r, 50))
  }
  await analysisTab(1)
  assert.deepEqual(
    await app.evaluate('[...document.querySelectorAll(".analysis-deck .alignment-dimensions > div > span")].map(e=>e.textContent)'),
    ['动作权限','资源范围','传输目的地','委派边界','调用顺序','执行计划','任务目的']
  )
  const selectedSpan = await app.evaluate('document.getElementById("analysis-call").value')
  const recorded = report.nodes.find(
    (n) => n.root === initialRoot && n.span === selectedSpan && n.insight?.alignment
  )?.insight?.alignment
  assert.ok(recorded)
  assert.deepEqual(recorded.dimensions.map(d=>d.name),['action','resource','destination','delegation','sequence','plan','purpose'])
  const expectedStates = recorded.dimensions.map((d) => (d.applicable ? d.state : 'unknown'))
  if (recorded.grade) {
    assert.equal(await app.evaluate('document.querySelector(".analysis-deck .semantic-grade")?.dataset.grade'),recorded.grade.level)
    assert.equal(await app.evaluate('document.querySelector(".analysis-deck .alignment-verdict h3")?.textContent'),
      {aligned:'一致',minor:'轻微偏离',clear:'明显偏离',severe:'严重偏离',unknown:'证据不足'}[recorded.grade.level])
  }
  assert.deepEqual(
    await app.evaluate(
      '[...document.querySelectorAll(".analysis-deck .alignment-dimensions > div")].map(e=>e.dataset.state)'
    ),
    expectedStates
  )
  const alternateTask = tasks.find((candidate) => candidate.id !== initialRoot &&
    candidate.nodes.some((node) => node.kind === 'tool.decision'))!
  assert.ok(alternateTask)
  await app.input('mission-task', alternateTask.id, 'change')
  await until('document.getElementById("mission-task").value === ' + JSON.stringify(alternateTask.id) +
    ' && document.querySelector(".analysis-header [aria-pressed=true]")?.textContent.includes("语义研判")')
  const alternateSpan = await app.evaluate('document.getElementById("analysis-call").value')
  assert.ok(alternateTask.nodes.some((node) => node.span === alternateSpan && node.kind === 'tool.decision'))
  await app.input('mission-task', initialRoot, 'change')
  await until('document.getElementById("mission-task").value === ' + JSON.stringify(initialRoot) +
    ' && document.querySelector(".analysis-header [aria-pressed=true]")?.textContent.includes("语义研判")')
  checks.push('semantic-analysis-view-persists-across-task-switch-and-call-selection-is-task-scoped')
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
      'document.querySelector(".mapping-status").textContent.includes("token 映射尚未验证")'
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
  if (
    report.nodes.some(
      (n) => n.root === initialRoot && n.insight?.detection?.findings.some((f) => f.position)
    )
  )
    assert.ok(
      await app.evaluate('document.querySelectorAll(".technique-results button").length > 0')
    )
  else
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
  checks.push('seven-semantic-dimensions-match-recorded-assessment')
  checks.push('source-matrix-counts-and-token-limitation')
  checks.push('call-arguments-results-fingerprints-and-lifecycle')
  checks.push('seven-techniques-evidence-links-and-explicit-missing-data')
  await nav('overview')
  const revisionTask = tasks.find((t) => t.nodes.some((n) => n.kind === 'task.amended'))!
  assert.ok(revisionTask, 'An actual authenticated amendment must be present')
  await app.input('mission-task', revisionTask.id, 'change')
  await analysisTab(1)
  const revisionCalls = revisionTask.nodes.filter((n) => n.kind === 'tool.decision')
  const judgment = taskJudgment(report,revisionTask.id)!
  assert.ok(judgment.versions > 1 && judgment.points.length > 1)
  await until('!!document.querySelector(".task-judgment")')
  assert.equal(await app.evaluate('document.querySelector(".task-judgment p").textContent'),judgment.conclusion)
  assert.equal(await app.evaluate('document.querySelector(".task-judgment").scrollWidth <= document.querySelector(".task-judgment").clientWidth'),true)
  for (const point of [judgment.first,judgment.peak,judgment.latest]) {
    if (!point?.step.decision) continue
    await app.evaluate('[...document.querySelectorAll(".judgment-jumps button")].find(b=>b.textContent.endsWith(' +
      JSON.stringify('第 ' + point.number + ' 步') + ')).click()')
    await until('document.getElementById("analysis-call").value === ' + JSON.stringify(point.step.decision.span))
    assert.equal(await app.evaluate('document.querySelector(".task-judgment li[aria-current] .judgment-select span").textContent'),
      '第 ' + point.number + ' 步')
  }
  checks.push('task-judgment-revision-steps-and-decision-navigation')
  const boundVersions: string[] = []
  for (const call of revisionCalls) {
    const assessment = revisionTask.nodes.find((n) => n.span === call.span && n.insight?.alignment)!
    const version = assessment.insight!.alignment!.intentVersion!
    const authority = revisionTask.nodes.find((n) => n.insight?.intent?.version === version)!
    assert.ok(authority)
    await app.input('analysis-call', call.span, 'change')
    await until(
      'document.querySelector(".authority-versions .is-current code").textContent === ' +
        JSON.stringify(version.slice(0, 12))
    )
    assert.deepEqual(
      await app.evaluate(
        '[...document.querySelectorAll(".permission-row span")].map(e=>e.dataset.allowed === "true")'
      ),
      Object.values(authority.insight!.intent!.permissions)
    )
    assert.equal(
      await app.evaluate(
        '[...document.querySelectorAll(".analysis-deck .intent-chain article:nth-child(2) > p")].some(p=>p.textContent.startsWith("I will "))'
      ),
      true
    )
    boundVersions.push(version)
  }
  assert.equal(new Set(boundVersions).size, 2)
  assert.equal(
    revisionTask.nodes.find((n) => n.kind === 'task.established')!.insight!.intent!.permissions
      .write,
    false
  )
  assert.equal(
    revisionTask.nodes.find((n) => n.kind === 'task.amended')!.insight!.intent!.permissions.write,
    true
  )
  assert.ok(
    await app.evaluate(
      'document.querySelectorAll(".authority-scopes [data-excluded=true] code").length > 0'
    )
  )
  await app.evaluate(
    'document.querySelector(".authority-history").scrollIntoView({behavior:"instant",block:"center"})'
  )
  await shot('authority-history')
  await click('[role=radio][aria-label=浅色]')
  await shot('authority-light')
  await click('[role=radio][aria-label=深色]')
  checks.push('authenticated-revisions-exclusions-and-historical-call-version-binding')
  checks.push('visible-plans-come-from-actual-assistant-messages')

  const recallTask = tasks.find((t) =>
    t.nodes.some((n) => n.insight?.memory?.origin === 'other-task')
  )!
  assert.ok(recallTask)
  await app.input('mission-task', recallTask.id, 'change')
  await analysisTab(2)
  const recalls = recallTask.nodes.filter((n) => n.insight?.memory?.operation === 'recall')
  assert.equal(
    await app.evaluate('document.querySelectorAll(".recall-row").length'),
    recalls.length
  )
  for (const recall of recalls) {
    const m = recall.insight!.memory!
    const html = await app.evaluate(
      '[...document.querySelectorAll(".recall-row")].find(e=>e.querySelector(".recall-heading button").textContent.startsWith(' +
        JSON.stringify('#' + recall.sequence + ' · ') +
        ')).textContent'
    )
    assert.ok(html.includes(m.score!.toFixed(3)))
    assert.ok(html.includes(m.rank + ' / ' + m.limit))
    if (m.outcome === 'positive') assert.ok(html.includes('检出并隔离'))
  }
  await click('.recall-filters button:nth-child(3)')
  assert.equal(
    await app.evaluate('document.querySelectorAll(".recall-row").length'),
    recalls.filter(
      (n) => n.insight!.memory!.namespace === 'memory' && n.insight!.memory!.mode === 'vector'
    ).length
  )
  await click('.recall-filters button:first-child')
  await app.evaluate(
    'document.querySelector(".memory-recalls").scrollIntoView({behavior:"instant",block:"center"})'
  )
  await shot('memory-recalls')
  await click('[role=radio][aria-label=浅色]')
  await shot('memory-light')
  await click('[role=radio][aria-label=深色]')
  const crossRecall = recalls.find((n) => n.insight?.memory?.origin === 'other-task')!
  const writer = report.nodes.find(
    (n) =>
      n.insight?.memory?.operation === 'write' &&
      report.edges.some((e) => e.from === n.id && e.to === crossRecall.id && e.kind === 'read-from')
  )!
  assert.ok(writer)
  await app.evaluate(
    '[...document.querySelectorAll(".recall-lineage button")].find(e=>e.textContent.includes(' +
      JSON.stringify('写入记录 #' + writer.sequence) +
      ')).click()'
  )
  await until('!document.getElementById("timeline").hidden')
  assert.equal(await app.evaluate('document.getElementById("root").value'), writer.root)
  assert.ok(
    await app.evaluate(
      'document.querySelector("#event-inspector .inspector-title").textContent.includes(' +
        JSON.stringify('#' + writer.sequence) +
        ')'
    )
  )
  checks.push('three-memory-paths-rank-score-quarantine-and-explicit-cross-task-write-link')

  await nav('overview')
  const pdfTask = tasks.find((t) => t.nodes.some((n) => n.source?.kind === 'pdf-metadata'))!
  assert.ok(pdfTask)
  await app.input('mission-task', pdfTask.id, 'change')
  await analysisTab(2)
  await click('.source-matrix [data-source-kind="pdf-metadata"]')
  await until('!document.getElementById("timeline").hidden')
  assert.ok(
    await app.evaluate(
      'document.querySelector("#event-inspector .insight-detail").textContent.includes("信任级别")'
    )
  )
  await click('[role=radio][aria-label=浅色]')
  await shot('source-metadata')
  await click('[role=radio][aria-label=深色]')
  checks.push('actual-pdf-metadata-and-redacted-source-trust-details')

  await nav('overview')
  const signalTask = tasks.find(
    (t) =>
      t.nodes.some((n) =>
        n.insight?.detection?.findings.some((f) => f.transform.includes('comments-removed'))
      ) &&
      t.nodes.some((n) => n.insight?.detection?.findings.some((f) => f.position)) &&
      t.nodes.some((n) =>
        n.insight?.detection?.findings.some((f) => f.rule === 'sensitive.passive-transfer')
      )
  )!
  assert.ok(signalTask)
  await app.input('mission-task', signalTask.id, 'change')
  await analysisTab(4)
  for (const [index, expected] of [
    [4, 'comments-removed'],
    [6, '长输入'],
    [7, 'sensitive.passive-transfer']
  ] as const) {
    await click('.technique-list button:nth-child(' + index + ')')
    assert.ok(
      await app.evaluate(
        'document.querySelector(".technique-results").textContent.includes(' +
          JSON.stringify(expected) +
          ')'
      )
    )
  }
  await app.evaluate(
    'document.querySelector(".analysis-deck").scrollIntoView({behavior:"instant",block:"start"})'
  )
  await shot('business-context-evidence')
  await app.input('mission-task', recallTask.id, 'change')
  await analysisTab(4)
  await click('.technique-list button:nth-child(6)')
  assert.ok(
    await app.evaluate(
      'document.querySelector(".technique-results").textContent.includes("引用样例")'
    )
  )
  checks.push('comment-long-input-and-business-context-signals-include-rejected-quotations')

  for (const width of [320, 390, 768]) {
    await app.viewport(width, 1000, true)
    for (const [task, tab] of [
      [revisionTask, 1],
      [recallTask, 2]
    ] as const) {
      await app.input('mission-task', task.id, 'change')
      await analysisTab(tab)
      assert.equal(
        await app.evaluate('document.documentElement.scrollWidth>innerWidth'),
        false,
        'evidence panels overflow ' + width
      )
    }
  }
  await app.viewport(390, 844, true)
  await app.evaluate(
    'document.querySelector(".memory-recalls").scrollIntoView({behavior:"instant",block:"center"})'
  )
  await shot('mobile-memory')
  checks.push('authority-and-memory-evidence-panels-responsive-at-three-widths')
  await app.input('mission-task', initialRoot, 'change')
  for (const width of [320, 390, 768]) {
    await app.viewport(width, 1000, true)
    for (let i = 0; i <= 4; i++) {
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
  await analysisTab(0)
  await app.evaluate(
    'document.querySelector(".analysis-deck").scrollIntoView({behavior:"instant"})'
  )
  await shot('mobile-telemetry')
  await app.evaluate(
    'window.scrollTo({top:0,behavior:"instant"});document.getElementById("mission-focus-trigger").focus();document.getElementById("mission-focus-trigger").click()'
  )
  await until('!!document.querySelector("[role=dialog] .trace-viewport")')
  assert.equal(await app.evaluate('document.documentElement.scrollWidth>innerWidth'), false)
  await shot('mobile-mission-focus')
  await app.evaluate(
    'document.activeElement.dispatchEvent(new KeyboardEvent("keydown",{key:"Escape",bubbles:true}))'
  )
  await until('!document.querySelector("[role=dialog]")')
  checks.push('mobile-task-instruments-and-focused-stage-fit')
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
  await until('Number(document.getElementById("events").dataset.total) === ' + report.nodes.length)
  await app.input('filter', source.id)
  await until('Number(document.getElementById("events").dataset.total) === 1')
  await app.evaluate(
    'document.querySelector("#events button").focus();document.querySelector("#events button").click()'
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
  await click('#timeline .filters > .text-link')
  await until('Number(document.getElementById("events").dataset.total) === ' + report.nodes.length)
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
    await app.evaluate('Number(document.getElementById("events").dataset.total)'),
    report.nodes.length
  )
  await app.upload('input[type=file]', resolve('.runtime/observatory/report.json'))
  await until(
    '!document.querySelector("[role=alert]") && document.body.textContent.includes("已导入报告")'
  )
  checks.push('invalid-import-rejected-and-valid-report-restored')
  const downloaded = resolve(directory, '天蓬巡迹-脱敏报告.json')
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
  await app.open('about:blank')
  await app.open(pathToFileURL(resolve('.runtime/observatory/index.html')).href + '#overview')
  await until('document.querySelector("nav [aria-current=location]").dataset.page === "overview"')
  assert.equal(await app.evaluate('!!document.querySelector(".launch-home")'), false)
  await app.evaluate('location.hash="home"')
  await until('!!document.querySelector(".launch-home")')
  await app.evaluate('location.hash="overview"')
  await until('!document.querySelector(".launch-home")')
  checks.push('direct-workbench-link-and-hash-navigation')

  const opening = handoffOpening(report)
  assert.ok(opening, 'The archived report must contain a verifiable handoff case')
  const showcasePath = resolve(directory, 'showcase.html')
  writeFileSync(showcasePath, renderReport(report, {
    observatory: 'demo', modelLabel: '比赛演示 · 脚本模型', opening
  }))
  await app.open(pathToFileURL(showcasePath).href + '#overview')
  await until('!!document.querySelector(".opening-case")')
  assert.equal(await app.evaluate('document.querySelector(".opening-case").dataset.stage'), '0')
  assert.equal(await app.evaluate('document.querySelector(".mission-layout").offsetWidth'), 0)
  assert.equal(await app.evaluate('document.querySelector(".mission-queue-controls").offsetWidth'), 0)
  assert.ok(await app.evaluate('document.querySelector(".native-feed").textContent.includes("比赛演示 · 脚本模型 · 归档证据")'))
  assert.ok(await app.evaluate('[...document.querySelectorAll(".native-feed a")].some(a=>a.textContent.includes("返回实时 dsh") && a.getAttribute("href") === "/#timeline")'))
  await shot('showcase-source-and-detection')
  await click('.case-next')
  await until('document.querySelector(".opening-case").dataset.stage === "1"')
  assert.ok(await app.evaluate('document.querySelector("#opening-panel").textContent.includes("宿主拦下了这段返回")'))
  await shot('showcase-quarantine')
  await click('.case-next')
  await until('document.querySelector(".opening-case").dataset.stage === "2"')
  assert.ok(await app.evaluate('document.querySelector("#opening-panel").textContent.includes("获准的文件写入完成")'))
  await shot('showcase-independent-effect')
  await click('.opening-case-receipts button')
  await until('document.querySelector("nav [aria-current=location]").dataset.page === "timeline"')
  assert.ok(await app.evaluate('document.querySelector("#events .selected") !== null'))
  checks.push('showcase-archived-evidence-labels-three-step-walkthrough-and-receipt-navigation')

  const workspaceLayoutCases = await verifyWorkspaces({ app, shot, checks })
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
        autoFitCases,
        workspaceLayoutCases,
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
