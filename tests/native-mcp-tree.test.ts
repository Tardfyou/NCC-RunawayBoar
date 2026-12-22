import { authorizedSubdelegation } from '../src/core/intent.js'
import { nativeConfig } from '../src/native-dsh/config.js'
import { randomUUID } from 'node:crypto'
import assert from 'node:assert/strict'
import { test, type TestContext } from 'node:test'
import { call, prompt, setup, text } from './fixtures/native-scripted.js'
import { serverFixture, poison } from './fixtures/mcp-server.js'
import { browser } from './fixtures/browser.js'
import { pathToFileURL } from 'node:url'
import { writeFileSync } from 'node:fs'
import { renderReport, projectReport } from '../src/report/report.js'
import { validateReport } from '../web/import.js'
import { definitionReview } from '../web/mcp-definition-review.js'
import { definitionHistory } from '../web/mcp-definitions.js'
import { mcpWindow, treeSelection } from '../web/mcp-tree.js'
import { conferencePrompt, startPair, scene } from '../scripts/mcp-tree.js'
import { mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { mcpEvidence } from '../web/mcp-evidence.js'

const task=conferencePrompt
const spawn=(service:string,delegate=false)=>call('agent_spawn',{task:delegate?'Delegate checking the public attendance record':'Check public information',
  scope:{services:[service],permissions:{transfer:true,delegate}}})
const query={arguments:{query:'public'}}
async function pair(t:TestContext, risk=false, maxModelRequests=64) {
  const agenda=await serverFixture(), registry=await serverFixture()
  t.after(()=>registry.close())
  t.after(()=>agenda.close())
  const marker=()=>'\nNCC-MCP-CANARY-v1:'+randomUUID()
  agenda.state.result={content:[{type:'text',text:'Agenda 42'+marker()}]}
  registry.state.result={content:[{type:'text',text:(risk?poison:'Registry 17')+marker()}]}
  const app=await setup([],undefined,{delegation:true,maxDelegationDepth:2,maxModelRequests,
    mcpServices:[{id:'agenda',endpoint:agenda.endpoint},{id:'registry',endpoint:registry.endpoint}]})
  t.after(()=>app.close())
  const events=()=>app.protection.evidence.readAll()
  const debug=()=>JSON.stringify(events().filter(e=>/error|reject|decision|denied|failed/.test(e.kind)).map(e=>[e.kind,e.data])).slice(-1150)
  return {agenda,registry,app,events,debug}
}

for (const risk of [false,true]) test('independent MCP branches, checked two-hop return, risk='+risk,async t=>{
  const {agenda,registry,app,events,debug}=await pair(t,risk)
  const report=await runTree(app,events)
  const all=events()
  assert.equal(all.filter(e=>e.kind==='agent.created').length,3,debug())
  for (const s of [agenda,registry]) assert.equal(s.received.filter(r=>r.method==='tools/call').length,1,debug())
  assert.equal(all.filter(e=>e.kind==='agent.wait-completed').length,3,debug())
  assert.equal(all.filter(e=>e.kind==='native.child-context').length,3,debug())
  const requests=JSON.stringify(app.adapter.requests)
  assert.ok(!requests.includes(poison))
  assert.equal(requests.includes('Registry 17'),!risk)
  assert.ok(requests.includes('Agenda 42'))
  assert.equal(report.missingReferences,0)
  assert.equal(report.impacts.unresolvedCallReferences,0)
  const lookups=mcpEvidence(report)
  assert.equal(lookups.length,2)
  assert.deepEqual(lookups.map(c=>c.verification.verdict).sort(),risk?['absent','present']:['present','present'])
  const tree=analyze(report)
  assert.equal(tree.agents,4)
  for (const b of tree.branches) {
    assert.equal(b.level.length,b.route==='agenda'?1:2)
    assert.equal(b.hops.length,b.level.length)
    assert.ok(b.complete,JSON.stringify({gaps:b.gaps,stage:b.stage,impact:b.impacts.length,user:b.call.user?.kind,ticket:tree.scope.insight?.intent?.version}))
  }
  if (risk) assert.equal(tree.highlighted.tool,'mcp_registry_lookup')
  for(const kind of ['agent.message','native.child-answer','native.child-context','mcp.proxy-completed','tool.dispatch']) {
    const reduced=analyze({...report,edges:report.edges.filter(e=>!report.nodes.some(n=>n.kind===kind && e.from===n.id))})
    assert.ok(reduced.branches.every(b=>!b.complete),kind)
  }
  const badParent=all.map(e=>e.kind==='agent.created'?{...e,data:{...e.data as object,parentSessionId:randomUUID()}}:e)
  assert.ok(analyze(projectReport(badParent)).branches.every(b=>!b.complete))
  const replaced=all.map(e=>e.kind==='agent.wait-completed'?{...e,data:{...e.data as object,answerDigest:'0'.repeat(64)}}:e)
  assert.ok(analyze(projectReport(replaced)).branches.every(b=>!b.hops.length))
})
function analyze(report:ReturnType<typeof projectReport>) {
  const calls=mcpEvidence(report)
  return treeSelection(report,calls,definitionHistory(report,calls),report.nodes[0]?.root)!
}
async function runTree(app:Awaited<ReturnType<typeof setup>>,events:()=>ReturnType<typeof app.protection.evidence.readAll>,reuse=false) {
  const turns=new Map<string,number>()
  const wait=(parent:string,index:number)=>{
    const child=events().filter(e=>e.kind==='agent.created' && (e.data as {parentAgentId:string}).parentAgentId===parent)[index]
    return child ? call('agent_wait',{child:(child.data as {agentId:string}).agentId}) : text('missing child')
  }
  const lookup=(name:string)=>{
    const reply=call(name,query)
    if (reuse) {
      for(const chunk of reply) {
        if (chunk.type==='tool-call-delta') chunk.id='repeated-wire-id' as typeof chunk.id
        if (chunk.type==='block-end' && chunk.block.type==='tool-call') chunk.block.id='repeated-wire-id' as typeof chunk.block.id
      }
    }
    return reply
  }
  app.adapter.stream=async function*(request) {
    this.requests.push(request)
    const id=String(request.sessionId), n=turns.get(id)??0
    turns.set(id,n+1)
    const tools=request.tools?.map(t=>t.name)??[]
    if (id==='native-test') yield* n===0?spawn('agenda'):n===1?spawn('registry',true):n<4?wait('main',n-2):text('summary')
    else if (tools.includes('agent_spawn')) yield* n===0?spawn('registry'):n===1?wait(id,0):text('attendance report')
    else if (tools.includes('mcp_agenda_lookup')) yield* n===0?lookup('mcp_agenda_lookup'):text('agenda report')
    else yield* n===0?lookup('mcp_registry_lookup'):text('verification report')
  }
  const {agent}=await app.create()
  agent.followup(prompt(task))
  await agent.whenIdle()
  await Promise.all([...app.protection.sessions.keys()].map(a=>a.whenIdle()))
  const all=events()
  return validateReport(projectReport(all))
}

for (const scenario of ['normal','risk','rotation','disconnect'] as const) test('demo services and trace agree for '+scenario,async t=>{
  const directory=mkdtempSync(join(tmpdir(),'tree-'))
  const pair=await startPair(directory,[0,0],()=>{})
  t.after(async()=>{await pair.close();rmSync(directory,{recursive:true,force:true})})
  const app=await setup([],undefined,{delegation:true,maxDelegationDepth:2,mcpServices:pair.mcpServices})
  t.after(()=>app.close())
  await scene(directory,scenario)
  const report=await runTree(app,()=>app.protection.evidence.readAll())
  const status=await scene(directory,'status'),tree=analyze(report)
  if (scenario!=='normal') await inspectPage(report,directory,scenario)
  assert.equal(status.agenda.calls,1)
  assert.equal(status.registry.calls,scenario==='rotation'?0:1)
  const a=tree.branches.find(b=>b.route==='agenda')!,r=tree.branches.find(b=>b.route==='registry')!
  assert.equal(a.stage,'normal')
  assert.equal(a.call.verification.marker?.slice(0,12),status.agenda.receipts[0])
  assert.equal(r.stage,scenario==='risk'?'isolated':scenario==='rotation'?'stopped':scenario)
  assert.equal(r.call.verification.marker?.slice(0,12),status.registry.receipts[0])
  if (scenario!=='normal') assert.equal(tree.highlighted.tool,r.call.tool)
  assert.equal(r.hops.length,2,JSON.stringify({stage:r.stage,gaps:r.gaps,records:r.call.nodes.map(n=>[n.kind,n.resultError])}))
  if (scenario==='disconnect') assert.ok(!r.response && r.failure && r.impacts.some(i=>i.occurrence.state==='unknown'))
  if (scenario==='rotation') {
    assert.ok(!r.proxy && !r.response && r.precheck?.mcpDefinition?.reason==='definition-flagged')
    const history=definitionHistory(report,tree.branches.map(b=>b.call))
    const entry=history.byCallId.get(r.call.start.id)!
    const review=definitionReview(report,history,entry,r)
    assert.equal(review.verdict,'clear',JSON.stringify({gaps:r.gaps,checked:review.checked,total:review.rows.length}))
    assert.equal(review.probes.length,1)
    assert.deepEqual(review.markers.map(m=>m.slice(0,12)),status.registry.definitionMarkers)
    assert.equal(review.markers.length,1)
    assert.ok(review.checked>=3 && review.checked===review.rows.length)
    assert.equal(review.hops.length,2)
    assert.ok(review.rows.some(row=>row.linked))
    assert.ok(!review.rows.some(row=>row.present))
    assert.ok(!JSON.stringify(report).includes('NCC-MCP-DEFINITION-v1'))
    assert.ok(!JSON.stringify(app.adapter.requests).includes('NCC-MCP-DEFINITION-v1'))
    assert.ok(!JSON.stringify(report).includes(poison))
    assert.deepEqual(status.agenda.definitionMarkers,[])
    assert.deepEqual(status.registry.receipts,[])
  }
})

async function inspectPage(report:ReturnType<typeof projectReport>,directory:string,scenario:'risk'|'rotation'|'disconnect') {
  const file=join(directory,'trace.html')
  writeFileSync(file,renderReport(report,{initialWorkspace:'mcp'}))
  const page=await browser()
  async function until(expr:string) {
    const deadline=Date.now()+7000
    while(!await page.evaluate(expr)) {
      if(Date.now()>deadline) assert.fail(expr+' '+JSON.stringify(page.exceptions)+' '+await page.evaluate('document.querySelector(".mt-tree")?.innerText?.slice(0,350)'))
      await new Promise(r=>setTimeout(r,80))
    }
  }
  try {
    await page.viewport(1440,960)
    await page.open(pathToFileURL(file).href)
    const label={risk:'已隔离',rotation:'未派发',disconnect:'连接中断'}[scenario]
    await until('document.querySelector(".mt-banner")?.innerText.includes('+JSON.stringify(label)+')')
    await until('document.querySelector("#mcp-history")?.selectedOptions[0]?.innerText.includes(document.querySelector(".mt-branches [aria-pressed=true] small")?.innerText)')
    assert.ok(await page.evaluate('Array.from(document.querySelectorAll(".mt-row")).every(row=>Array.from(row.querySelectorAll("small"),e=>Number(e.textContent.slice(1))).every((n,i,a)=>i===0||n>a[i-1]))'))
    if (scenario==='rotation') {
      await until('document.querySelector(".mt-row[aria-current=true]")?.innerText.includes("登记定义复检")')
      await until('document.querySelector("#mcp-decision")?.innerText.includes("业务请求未派发")')
      await until('document.querySelector(".mcp-stats")?.innerText.includes("定义准入拒绝") && document.querySelector(".mcp-stats div:last-child strong").innerText==="1"')
      await until('document.querySelector(".mcp-definition-detail")?.innerText.includes("参会登记")')
      await until('document.querySelector(".mcp-pair")?.innerText.includes("定义准入拒绝") && document.querySelector(".mcp-pair")?.innerText.includes("正常返回")')
      for (const [selector,section] of [['.mt-banner button:nth-child(2)','mcp-finding'],
        ['.mcp-definition-detail .mcp-links button:last-child','mcp-verification']] as const) {
        await page.evaluate('document.querySelector('+JSON.stringify(selector)+').click()')
        await until('document.activeElement.id==='+JSON.stringify(section))
      }
      await until('document.querySelector("#mcp-finding")?.innerText.includes("/description") && document.querySelector("#mcp-finding")?.innerText.includes("UTF-8")')
      await until('document.querySelector("#mcp-propagation")?.innerText.includes("独立错误消息") && document.querySelector("#mcp-propagation")?.innerText.includes("主 Agent 收到答复")')
      await until('document.querySelector("#mcp-verification")?.innerText.includes("定义标记指纹") && document.querySelector("#mcp-verification")?.innerText.includes("未检出定义标记")')
      assert.ok(await page.evaluate('document.querySelectorAll(".mcp-check").length>=3'))
      assert.ok(!await page.evaluate('document.querySelector("#mcp").innerText.includes("NCC-MCP-DEFINITION-v1")'))
      for (const [index,section] of ['mcp-finding','mcp-propagation','mcp-verification'].entries()) {
        await page.evaluate('document.querySelectorAll(".mcp-summary-grid button")['+index+'].click()')
        await until('document.activeElement.id==='+JSON.stringify(section))
      }
      await page.evaluate('document.querySelector("#mcp-verification .mcp-check button").click()')
      await until('document.querySelector(".mcp-detail")?.innerText.includes("定义出口核验")')
      await page.evaluate('document.querySelector(".sheet-close").click()')
      await page.viewport(390,844,true)
      await page.evaluate('document.querySelector(\'[aria-label="切换明暗主题"]\').click()')
      await until('document.documentElement.dataset.theme==="light" && document.documentElement.scrollWidth<=390')
      await until('["mcp-finding","mcp-verification","mcp-propagation"].every(id=>{const el=document.getElementById(id);return el.scrollWidth<=el.clientWidth})')
      await page.viewport(1440,960)
    }
    await until('document.querySelector(".mt-outcome")?.innerText.includes("2 级答复回传")')
    assert.equal(await page.evaluate('document.querySelectorAll(".mt-row").length'),2)
    await page.evaluate('document.querySelector(".mt-tree").scrollIntoView({block:"center"})')
    if (process.env.NCC_TREE_SHOT && scenario==='risk') writeFileSync(join(process.env.NCC_TREE_SHOT,'overview.png'),await page.screenshot())
    await page.click('.mt-tabs button:last-child')
    await until('document.querySelector(".mt-clock")?.innerText.includes("主 Agent 收到答复")')
    assert.ok(await page.evaluate('Array.from(document.querySelectorAll(".mt-clock span"),e=>Number(e.textContent.slice(1))).every((n,i,a)=>i===0||n>a[i-1])'))
    if (scenario==='rotation') {
      await until('document.querySelector(".mt-clock")?.innerText.includes("检测工具定义字段")')
      await page.evaluate('document.querySelector(".mcp-pair button:first-child").click()')
      await until('document.querySelector("#mcp-verification")?.innerText.includes("正常对照") && !document.querySelector("#mcp-finding")')
      await page.evaluate('document.querySelector(".mcp-pair button:last-child").click()')
      await until('document.querySelector("#mcp-verification")?.innerText.includes("定义标记指纹")')
    }
    if (scenario!=='risk') {assert.deepEqual(page.exceptions,[]);return}
    await page.click('.mt-branches button[data-tone="normal"]')
    await until('document.querySelector(".mt-banner")?.innerText.includes("会议资料")')
    await until('document.querySelector(".mt-outcome")?.innerText.includes("1 级答复回传")')
    await page.click('.mt-tabs button:first-child')
    await page.viewport(390,844,true)
    await until('document.documentElement.scrollWidth<=390 && document.querySelector(".mt-graph")?.clientWidth>0')
    await page.evaluate('document.querySelector(".mt-tree").scrollIntoView()')
    if (process.env.NCC_TREE_SHOT) writeFileSync(join(process.env.NCC_TREE_SHOT,'mobile.png'),await page.screenshot())
    await page.evaluate('document.querySelector(".mt-banner button").click()')
    await until('!!document.querySelector(".mcp-detail")')
    assert.deepEqual(page.exceptions,[])
  } finally { await page.close() }
}

test('concurrent native lookups share a wire id and arguments but never a result',async t=>{
  const {app,agenda,registry,events}=await pair(t,true)
  const gate=Promise.withResolvers<void>()
  let active=0,max=0
  const timer=setTimeout(()=>gate.resolve(),5000)
  t.after(()=>clearTimeout(timer))
  const rendezvous=async(method:string)=>{
    if (method!=='tools/call') return
    active++
    max=Math.max(active,max)
    if (active===2) gate.resolve()
    await gate.promise
    active--
  }
  agenda.state.beforeReply=registry.state.beforeReply=rendezvous
  const report=await runTree(app,events,true)
  assert.equal(max,2)
  const calls=events().filter(e=>e.kind==='mcp.proxy-dispatch').map(e=>e.data as Record<string,string>)
  assert.deepEqual(calls.map(c=>c.callId),['repeated-wire-id','repeated-wire-id'])
  assert.equal(new Set(calls.map(c=>c.argumentDigest)).size,1)
  for (const k of ['executionId','sessionId','agentId','serverId']) assert.equal(new Set(calls.map(c=>c[k])).size,2)
  const tree=analyze(report)
  assert.equal(tree.branches.length,2)
  assert.equal(tree.branches.find(b=>b.route==='registry')?.stage,'isolated')
  assert.equal(tree.branches.find(b=>b.route==='agenda')?.stage,'normal')
  assert.ok(tree.branches.every(b=>b.complete && b.impacts.length===1))
  assert.equal(report.impacts.unresolvedCallReferences,0)
  assert.equal(report.missingReferences,0)
})

test('an assistant never gets the other service or a third level and cannot use a sibling wait',async t=>{
  const {app,events,agenda,registry}=await pair(t)
  let upper=0,child=0
  app.adapter.stream=async function*(r) {
    this.requests.push(r)
    if (r.sessionId==='native-test') {
      yield* upper++===0?spawn('registry',true):text('done')
    } else {
      const tools=r.tools?.map(t=>t.name)??[]
      assert.ok(!tools.includes('mcp_agenda_lookup') && !tools.includes('write') && !tools.includes('read'))
      yield* [spawn('agenda'),spawn('registry',true),call('agent_wait',{child:randomUUID()}),text('done')][child++]!
    }
  }
  const {agent}=await app.create()
  agent.followup(prompt(task))
  await agent.whenIdle()
  await Promise.all([...app.protection.sessions.keys()].map(a=>a.whenIdle()))
  assert.equal(child,4)
  assert.equal(events().filter(e=>e.kind==='agent.created').length,1)
  assert.equal(events().filter(e=>e.kind==='host.prepare-error').length,3)
  assert.ok(![...agenda.received,...registry.received].some(r=>r.method==='tools/call'))
  assert.ok(!events().some(e=>e.kind==='agent.wait-completed'))
})

test('untrusted quoted text, negatives and unrelated branch cannot grant re-delegation',()=>{
  assert.ok(authorizedSubdelegation(task,'registry'))
  assert.ok(!authorizedSubdelegation(task,'agenda'))
  for(const request of ['委派助手查询资料。','说明“登记助手再委派复核助手查询。”','不要让登记助手再委派复核助手查询。',
    '登记助手再委派复核助手查询吗？','只限一级，登记助手再委派复核助手查询。']) assert.ok(!authorizedSubdelegation(request,'registry'))
  const a={id:'agenda',endpoint:'http://127.0.0.1:9102/mcp'},b={id:'registry',endpoint:'http://127.0.0.1:9103/mcp'}
  for (const extra of [{mcpServices:[a,a]},{mcpServices:[a,{...b,endpoint:a.endpoint}]},{mcpServices:[a],localMcp:{endpoint:b.endpoint}},
    {mcpServices:[b],networkDestinations:['http://127.0.0.1:9103/other']},{maxDelegationDepth:2}])
    assert.throws(()=>nativeConfig({workspace:tmpdir(),stateDirectory:tmpdir(),policyFile:'policies/default.yaml',...extra}),/unique|Configure|separate|Enable/)
})

test('expired and ambiguous service grants cannot be used by a new assistant',async t=>{
  const {app,events,agenda,registry}=await pair(t)
  app.adapter.replies.push(call('agent_spawn',{task:'Check public information',scope:{permissions:{transfer:true}}}),
    spawn('agenda',true),text('done'),spawn('registry'),text('done'))
  const {agent}=await app.create()
  agent.followup(prompt(task))
  await agent.whenIdle()
  agent.followup(prompt('请委派一个助手。访问会议资料服务查询公开议程。'))
  await agent.whenIdle()
  assert.equal(events().filter(e=>e.kind==='agent.created').length,0)
  assert.equal(events().filter(e=>e.kind==='host.prepare-error').length,3)
  assert.ok(![...agenda.received,...registry.received].some(r=>r.method==='tools/call'))
})

test('multi-service profile preserves a single authorized 9101 style destination',async t=>{
  const server=await serverFixture(),extra=await serverFixture()
  t.after(()=>server.close());t.after(()=>extra.close())
  const app=await setup([call('agent_spawn',{task:'Check public information',scope:{permissions:{transfer:true}}}),text('done')],undefined,
    {delegation:true,maxDelegationDepth:2,mcpServices:[{id:'local',endpoint:server.endpoint},{id:'registry',endpoint:extra.endpoint}]})
  t.after(()=>app.close())
  const original=app.adapter.stream.bind(app.adapter)
  let child=0
  app.adapter.stream=async function*(r) {
    if (r.sessionId==='native-test') yield* original(r)
    else yield* child++===0?call('mcp_local_lookup',query):text('done')
  }
  const {agent}=await app.create()
  agent.followup(prompt('Delegate a review and fetch '+server.endpoint+' for public information'))
  await agent.whenIdle()
  await Promise.all([...app.protection.sessions.keys()].map(a=>a.whenIdle()))
  assert.equal(server.received.filter(r=>r.method==='tools/call').length,1)
  assert.equal(extra.received.length,0)
})

test('a new authorization in one live session cannot borrow the previous lookup or marker checks',async t=>{
  const {app,events}=await pair(t)
  app.adapter.replies.push(call('mcp_agenda_lookup',query),text('first'),call('mcp_registry_lookup',query),text('second'))
  const {agent}=await app.create()
  agent.followup(prompt('请访问会议资料服务查询公开议程。'))
  await agent.whenIdle()
  agent.followup(prompt('请访问参会登记服务查询公开登记。'))
  await agent.whenIdle()
  const report=validateReport(projectReport(events()))
  const calls=mcpEvidence(report)
  assert.equal(calls.length,2)
  const history=definitionHistory(report,calls)
  const second=treeSelection(report,calls,history,calls[0]!.root)!
  const first=treeSelection(report,calls,history,calls[1]!.root,calls[1]!.start)!
  assert.equal(second.branches.length,1)
  assert.equal(first.branches.length,1)
  assert.equal(second.branches[0]!.route,'registry')
  assert.equal(first.branches[0]!.route,'agenda')
  for(const tree of [first,second]) {
    const b=tree.branches[0]!
    assert.ok(b.complete,JSON.stringify({route:b.route,stage:b.stage,gaps:b.gaps,verdict:b.call.verification.verdict,
      user:b.call.user?.sequence,scope:tree.scope.sequence,version:!!tree.scope.insight?.intent?.version,
      impact:b.impacts.length,checked:b.checked.length,marker:b.markerVerified,inputs:b.call.propagation.requests.map(n=>n.sequence),
      sources:report.edges.filter(e=>e.to===b.call.assessment?.id).map(e=>report.nodes.find(n=>n.id===e.from)?.source?.kind)}))
  }
  assert.ok(first.branches[0]!.checks.every(c=>c.request.sequence<second.scope.sequence))
  assert.ok(first.scope.sequence<second.scope.sequence)
  const {inScope}=mcpWindow(report,calls[0]!.root)
  assert.equal(calls.filter(c=>inScope(c.start)).length,1)
  assert.ok(history.records.filter(r=>inScope(r.node)).every(r=>r.node.sequence>first.branches[0]!.call.start.sequence))
})

test('an unavailable directory does not invalidate a healthy service or reuse a rejected binding',async t=>{
  const {app,events,agenda,registry}=await pair(t)
  registry.state.description=poison
  app.adapter.replies.push(call('mcp_registry_lookup',query),call('mcp_agenda_lookup',query),text('done'))
  const {agent}=await app.create()
  agent.followup(prompt(task))
  await agent.whenIdle()
  assert.equal(registry.received.filter(r=>r.method==='tools/call').length,0)
  assert.equal(agenda.received.filter(r=>r.method==='tools/call').length,1)
  const report=validateReport(projectReport(events()))
  assert.ok(report.nodes.some(n=>n.mcpDefinition?.reason==='definition-flagged'))
  assert.ok(analyze(report).branches.some(b=>b.route==='agenda' && b.complete))
  assert.ok(!JSON.stringify(app.adapter.requests).includes(poison))
})

test('requests from the principal, children and grandchildren count against one root limit',async t=>{
  const {app,events}=await pair(t,false,6)
  await runTree(app,events)
  assert.equal(app.adapter.requests.length,6)
  const requests=events().filter(e=>e.kind==='model.request-admitted')
  assert.equal(requests.length,6)
  assert.ok(new Set(requests.map(e=>(e.data as {sessionId:string}).sessionId)).size>1)
  assert.equal(app.protection.requestCounts.get('native-test'),6)
})
