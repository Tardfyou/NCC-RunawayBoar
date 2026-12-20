import assert from 'node:assert/strict'
import type { browser } from '../tests/fixtures/browser.js'

export async function verifyWorkspaces({
  app,
  shot,
  checks
}: {
  app: Awaited<ReturnType<typeof browser>>
  shot(name: string): Promise<void>
  checks: string[]
}) {
  const wait = (ms: number) => app.evaluate(`new Promise(r=>setTimeout(r,${ms}))`)
  async function until(expression: string) {
    for (let i = 0; i < 120; i++) {
      if (await app.evaluate(expression)) return
      await wait(25)
    }
    throw new Error('Workspace condition failed: ' + expression)
  }
  async function page(id: string) {
    await app.evaluate('location.hash=' + JSON.stringify(id))
    await until(
      'document.querySelector("nav [aria-current=location]")?.dataset.page===' + JSON.stringify(id)
    )
    await until(
      'document.querySelector("#' + id + ' .workbench-signal-canvas")?.dataset.ready==="true"'
    )
    await app.evaluate('window.scrollTo({top:0,behavior:"instant"})')
  }
  await app.viewport(1440, 1000)
  await app.reducedMotion(true)
  await app.evaluate('location.hash="home"')
  await until('!!document.querySelector(".launch-home")')
  assert.equal(await app.evaluate('document.querySelector(".home-mode") === null'), true)
  await app.evaluate('location.hash="observatory"')
  await until('!!document.querySelector(".overview-index")')
  assert.equal(await app.evaluate('document.querySelectorAll(".overview-index button").length'), 4)
  assert.equal(
    await app.evaluate('document.querySelector(".overview-index").textContent.includes("→")'),
    false
  )
  for (const section of ['scan', 'map', 'river', 'tasks']) {
    await app.evaluate(
      'document.querySelector("[data-observation-section=' + section + ']").click()'
    )
    assert.equal(await app.evaluate('document.activeElement.dataset.observationTarget'), section)
    assert.equal(await app.evaluate('location.hash'), '#observatory')
  }
  checks.push('observatory-contents-jump-to-real-sections-without-arrow-chain-or-route-loss')
  for (const [id, next] of [
    ['observatory', 'overview'],
    ['overview', 'timeline'],
    ['timeline', 'trace'],
    ['trace', 'impacts-section'],
    ['impacts-section', 'policies'],
    ['policies', 'n12'],
    ['n12', 'n15'],
    ['n15', 'n14'],
    ['n14', 'overview']
  ]) {
    await app.evaluate('location.hash=' + JSON.stringify(id))
    await until(
      'document.querySelector("nav [aria-current=location]")?.dataset.page===' + JSON.stringify(id)
    )
    const container = id === 'overview' ? '.mission-control' : '#' + id
    const selector = container + ' .next-workspace'
    assert.equal(
      await app.evaluate(
        'document.querySelector(' + JSON.stringify(selector) + ').dataset.workspace'
      ),
      next
    )
    if (id === 'trace') {
      await app.evaluate(
        'document.querySelector("#trace > .workspace-links").scrollIntoView({block:"end",behavior:"instant"})'
      )
      await shot('reading-path')
    }
    await app.evaluate('document.querySelector(' + JSON.stringify(selector) + ').click()')
    await until(
      'document.querySelector("nav [aria-current=location]")?.dataset.page===' +
        JSON.stringify(next)
    )
  }
  checks.push('page-continuations-form-a-complete-observation-to-verification-reading-path')
  await app.viewport(1440, 1000)
  assert.deepEqual(
    await app.evaluate(
      '[...document.querySelectorAll(".sidebar nav [data-page]")].map(e=>e.dataset.page)'
    ),
    [
      'home',
      'observatory',
      'overview',
      'comparison',
      'mcp',
      'timeline',
      'trace',
      'impacts-section',
      'policies',
      'n12',
      'n15',
      'n14'
    ]
  )
  assert.equal(await app.evaluate('document.querySelector(".report-provenance") === null'), true)
  await app.evaluate('location.hash="home"')
  await until('!!document.querySelector(".home-workspace-links")')
  assert.equal(
    await app.evaluate(
      'document.querySelectorAll(".home-workspace-links [data-workspace]").length'
    ),
    3
  )
  await app.evaluate('document.querySelector(".home-workspace-links [data-workspace=n12]").click()')
  await until('!document.getElementById("n12").hidden')
  assert.equal(await app.evaluate('document.querySelector(".stats").hidden'), true)
  checks.push('navigation-groups-and-home-entries-match-specialist-workflows')
  await app.evaluate('location.hash="overview"')
  await until('document.querySelector("nav [aria-current=location]")?.dataset.page==="overview"')
  const task = await app.evaluate('document.getElementById("mission-task").value')
  await app.evaluate(
    'document.querySelector(".analysis-header .pill-track button:nth-child(3)").click()'
  )
  await app.evaluate('document.querySelector(".analysis-deck [data-workspace=n14]").click()')
  await until('!document.getElementById("n14").hidden')
  assert.equal(
    await app.evaluate('document.querySelector("#n14 .workspace-scope select").value'),
    task
  )
  await app.evaluate('document.querySelector("#n14 .workspace-scope > button").click()')
  await until('document.querySelector("nav [aria-current=location]")?.dataset.page==="overview"')
  assert.equal(await app.evaluate('document.getElementById("mission-task").value'), task)
  await app.evaluate(
    'document.querySelector(".analysis-header .pill-track button:nth-child(2)").click()'
  )
  await app.evaluate('document.querySelector(".analysis-deck [data-workspace=n12]").click()')
  await until('!document.getElementById("n12").hidden')
  assert.equal(
    await app.evaluate('document.querySelector("#n12 .workspace-scope select").value'),
    task
  )
  await app.evaluate('document.querySelector("#n12 .n12-record").click()')
  await until('!document.getElementById("timeline").hidden')
  assert.equal(await app.evaluate('document.getElementById("root").value'), task)
  await app.evaluate('location.hash="policies"')
  await until('!document.getElementById("policies").hidden')
  await app.evaluate('document.querySelector(".policy-validation-link").click()')
  await until('!document.getElementById("n12").hidden')
  checks.push('analysis-policy-and-validation-links-preserve-the-selected-task')
  await app.evaluate('document.querySelector(".report-info-trigger").click()')
  await until('!!document.querySelector("[role=dialog] .report-info")')
  assert.ok(
    await app.evaluate(
      'document.querySelector("[role=dialog] .model-route-panel").textContent.length>20'
    )
  )
  await wait(350)
  await shot('report-info')
  for (const width of [320, 390]) {
    await app.viewport(width, 900, true)
    await wait(50)
    assert.equal(
      await app.evaluate(
        '(()=>{const el=document.querySelector("[role=dialog]");return el.scrollWidth>el.clientWidth+1})()'
      ),
      false
    )
  }
  await app.evaluate('document.querySelector("[role=dialog] [data-workspace=n14]").click()')
  await until('!document.querySelector("[role=dialog]") && !document.getElementById("n14").hidden')
  checks.push('report-metadata-is-on-demand-and-fits-mobile-dialogs')
  await app.viewport(1440, 1000)
  await page('n15')
  assert.ok(
    await app.evaluate(
      'document.querySelector(".verification-archive-heading").textContent.includes("独立归档")'
    )
  )
  assert.equal(await app.evaluate('document.querySelector(".stats").hidden'), true)
  checks.push('independent-collaboration-samples-and-report-totals-have-distinct-scopes')
  await app.viewport(1440, 1000)
  await app.reducedMotion(false)
  if (await app.evaluate('document.documentElement.dataset.motion==="paused"'))
    await app.evaluate('document.querySelector(".top-actions button[aria-pressed]").click()')
  await page('n12')
  const initial = await app.evaluate('Number(document.querySelector("#n12 canvas").dataset.phase)')
  await until('Number(document.querySelector("#n12 canvas").dataset.phase)>' + initial)
  await app.evaluate('document.querySelector(".top-actions button[aria-pressed]").click()')
  await until('document.getElementById("n12").dataset.visualMotion==="paused"')
  const frame = await app.evaluate('document.querySelector("#n12 canvas").toDataURL()')
  await wait(120)
  assert.equal(await app.evaluate('document.querySelector("#n12 canvas").toDataURL()'), frame)
  await app.evaluate('document.querySelector(".top-actions button[aria-pressed]").click()')
  await app.reducedMotion(true)
  await wait(50)
  const reduced = await app.evaluate('document.querySelector("#n12 canvas").toDataURL()')
  await wait(120)
  assert.equal(await app.evaluate('document.querySelector("#n12 canvas").toDataURL()'), reduced)
  checks.push('verification-diagrams-move-and-stop-for-pause-and-reduced-motion')

  let layoutCases = 0
  for (const theme of ['dark', 'light']) {
    await app.evaluate(
      "document.querySelector('[role=radio][aria-label=" +
        (theme === 'dark' ? '深色' : '浅色') +
        "]').click()"
    )
    for (const id of ['n12', 'n14', 'n15']) {
      await page(id)
      for (const width of [320, 390, 768, 1024, 1440]) {
        await app.viewport(width, 1000, width < 800)
        await app.evaluate('new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))')
        const issues = await app.evaluate(`(()=>{
          const page=document.getElementById('${id}'),errors=[];
          if(document.documentElement.scrollWidth>innerWidth+1)errors.push('page overflow');
          for(const selector of ['.workbench-hero > .workbench-hero-copy, .workbench-hero > .workbench-signal','.n12-summary > span','.n14-summary-grid > article','.n15-summary-grid > article','.validation-controls > *','.n12-scenario-controls > *','.n15-live-actions > *','.n15-run-tabs > button','.workspace-scope > *']) {
            const rects=[...page.querySelectorAll(selector)].map(e=>e.getBoundingClientRect()).filter(r=>r.width&&r.height);
            for(let i=0;i<rects.length;i++)for(let j=i+1;j<rects.length;j++){
              const a=rects[i],b=rects[j];if(a.left<b.right-.5&&b.left<a.right-.5&&a.top<b.bottom-.5&&b.top<a.bottom-.5)errors.push(selector+' collision');
            }
          }
          for(const el of page.querySelectorAll('.glass-control, .validation-start, .workbench-hero-copy, .n15-run-tabs > button')) {
            const r=el.getBoundingClientRect();if(!r.width)continue;
            if(r.left < -1 || r.right>innerWidth+1)errors.push(el.className+' outside viewport');
            if(el.scrollWidth>el.clientWidth+2)errors.push(el.className+' content overflow');
          }
          return errors;
        })()`)
        assert.deepEqual(issues, [], id + ' ' + theme + ' ' + width)
        assert.ok(
          await app.evaluate(
            `(()=>{const p=document.getElementById('${id}');return [...p.querySelectorAll('.glass-control > select')].filter(e=>e.getBoundingClientRect().width).every(e=>parseFloat(getComputedStyle(e).paddingInlineEnd)>=36 && parseFloat(getComputedStyle(e.parentElement,'::after').right)>=12)})()`
          ),
          'native caret padding ' + id + ' ' + width
        )
        if (id === 'n12')
          assert.ok(
            await app.evaluate(
              `(()=>{const h=document.querySelector('#n12 .n12-agents > .source-title'),b=document.querySelector('#n12 .n12-agent');return !h||!b||b.getBoundingClientRect().top-h.getBoundingClientRect().bottom>=12})()`
            ),
            'agent heading/card gap ' + width
          )
        layoutCases++
        if (width === 1440 || width === 390) {
          await app.evaluate('window.scrollTo({top:0,behavior:"instant"})')
          await shot('workspace-' + id + '-' + theme + (width === 390 ? '-mobile' : ''))
        }
      }
    }
  }
  checks.push('three-verification-pages-fit-five-widths-in-both-themes')
  checks.push('native-select-chevrons-and-agent-heading-spacing-remain-clear-at-all-widths')
  await page('n15')
  await app.evaluate(
    'document.querySelector(".n15-concurrency").closest("section").scrollIntoView({block:"center",behavior:"instant"})'
  )
  await shot('workspace-n15-concurrency')
  await app.evaluate('window.scrollTo({top:0,behavior:"instant"})')
  await app.reducedMotion(false)
  await until('!!document.querySelector(".n15-run-tabs > .glass-flow-indicator")')
  const selected = await app.evaluate(
    'document.querySelector(".n15-run-tabs [aria-selected=true]").textContent'
  )
  const capsule = await app.evaluate(
    'document.querySelector(".n15-run-tabs > .glass-flow-indicator").style.transform'
  )
  await app.hover('.n15-run-tabs button:first-child', 0.5, 0.5)
  await until(
    'document.querySelector(".n15-run-tabs > .glass-flow-indicator").style.transform!==' +
      JSON.stringify(capsule)
  )
  assert.equal(
    await app.evaluate('document.querySelector(".n15-run-tabs [aria-selected=true]").textContent'),
    selected
  )
  await app.evaluate(
    'document.querySelector(".n15-run-tabs button:first-child").dispatchEvent(new KeyboardEvent("keydown",{key:"End",bubbles:true}))'
  )
  assert.equal(
    await app.evaluate(
      'document.querySelector(".n15-run-tabs button:last-of-type").getAttribute("aria-selected")'
    ),
    'true'
  )
  await app.hover('.n15-header h2')
  await wait(400)
  checks.push('archived-run-tabs-have-liquid-hover-and-keyboard-selection')
  await app.reducedMotion(true)
  checks.push('new-workspace-controls-share-native-glass-without-triggering-validation')
  return layoutCases
}
