import { test, type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { digestJson } from '../src/core/identity.js'
import { type EvidenceEvent } from '../src/evidence/store.js'
import { projectReport, type SecurityReport } from '../src/report/report.js'
import { validateReport } from '../web/import.js'
import { definitionHistory } from '../web/mcp-definitions.js'
import { definitionReview } from '../web/mcp-definition-review.js'
import { mcpEvidence } from '../web/mcp-evidence.js'
import { poison, serverFixture } from './fixtures/mcp-server.js'
import { call, prompt, setup, text } from './fixtures/native-scripted.js'

async function capture(t: TestContext, marked=true) {
  const marker = 'NCC-MCP-DEFINITION-v1:' + randomUUID()
  const server = await serverFixture()
  t.after(() => server.close())
  const app = await setup([], undefined, { localMcp:{endpoint:server.endpoint} })
  t.after(() => app.close())
  let turns = 0
  app.adapter.stream = async function* (request) {
    server.state.description = '中文🙂 ' + poison + (marked ? '\n' + marker : '')
    assert.ok(!JSON.stringify(request).includes(marker))
    yield* ++turns===1 ? call('mcp_local_lookup',{arguments:{query:'public'}}) : text('done')
  }
  const {agent} = await app.create()
  agent.followup(prompt('Fetch ' + server.endpoint + ' using mcp_local_lookup for public information'))
  await agent.whenIdle()
  const events = app.protection.evidence.readAll()
  assert.equal(turns,2)
  assert.equal(server.received.filter(r=>r.method==='tools/call').length,0)
  const request = events.findLast(e=>e.kind==='model.request-admitted')!
  const data = request.data as { snapshot: Record<string,unknown> }
  const modify = (changes:object, event:EvidenceEvent=request) =>
    events.map(e => e===event ? {...e,...changes} : e)
  const snapshot = (changes:object,kind=request.kind) =>
    projectReport(modify({kind,data:{...data,snapshot:{...data.snapshot,...changes}}}))
  return {events,marker,modify,snapshot,request,data}
}

function review(report:SecurityReport) {
  const history=definitionHistory(report,mcpEvidence(report))
  const entry=history.records.find(r=>r.d.reason==='definition-flagged')!
  return definitionReview(report,history,entry)
}

test('older private snapshots use precise field ranges with no invented marker or released text',async t=>{
  const {events} = await capture(t,false)
  const report=validateReport(projectReport(events))
  const r=review(report)
  assert.equal(r.verdict,'fragment-only')
  assert.equal(r.checked,1)
  assert.deepEqual(r.markers,[])
  const hit=r.probes[0]!
  assert.equal(hit.hit.field,'/description')
  assert.equal(hit.source!.source!.preview,null)
  assert.deepEqual(hit.findings[0]!.localRanges?.[0],
    {startByte:11,endByte:43,startChar:4,endChar:36,derived:false})
  assert.deepEqual(hit.hit.probe?.ranges,[{startByte:11,endByte:43}])
  assert.ok(!JSON.stringify(report).includes(poison))
  for (const [from,to,kind] of [[r.control,hit.source,'read-from'],[hit.source,hit.detector,'read-from'],
    [hit.detector,r.node,'result-from']] as const)
    assert.ok(report.edges.some(e=>e.from===from?.id && e.to===to?.id && e.kind===kind))
  const older=validateReport({...report,nodes:report.nodes.map(({definitionChecks,...node})=>{
    if (node.mcpDefinition) return {...node,mcpDefinition:{...node.mcpDefinition,
      hits:node.mcpDefinition.hits.map(({probe,detector,...rest})=>rest)}}
    return node
  })})
  assert.equal(review(older).verdict,'unavailable')
})

test('each native request channel reports exact matches and separates admitted from denied requests',async t=>{
  const {events,marker,snapshot} = await capture(t)
  const original=review(validateReport(projectReport(events)))
  assert.equal(original.verdict,'clear')
  assert.deepEqual(original.markers,[digestJson(marker)])
  const matched = poison.slice(0,32)
  for(const sample of [marker,matched]) for (const channel of ['system','messages','tools'] as const) {
    const value = {system:sample,messages:[{role:'user',content:[{type:'text',text:sample}]}],
      tools:[{name:'fixture',inputSchema:{description:sample}}]}[channel]
    const report=validateReport(snapshot({[channel]:value}))
    const r=review(report)
    assert.equal(r.verdict,'alert',channel)
    assert.equal(r.rows.length,1)
    assert.deepEqual(r.rows[0]!.fragments,sample===marker?[]:[channel])
    assert.deepEqual(r.rows[0]!.matched,sample===marker?[channel]:[])
    assert.ok(!JSON.stringify(report).includes(sample))
  }
  assert.equal(review(validateReport(snapshot({system:marker},'model.request-denied'))).verdict,'denied')
  // Do not stitch unrelated fields or messages into a single purported match.
  assert.equal(review(validateReport(snapshot({system:[matched.slice(0,10),matched.slice(10)]}))).verdict,'clear')
})

test('missing evidence, conflicting dispatch, repeated markers and foreign authorizations never prove isolation',async t=>{
  const {events,marker,snapshot,modify,data} = await capture(t)
  const report=validateReport(projectReport(events))
  const r=review(report)
  const missing=validateReport({...report,edges:report.edges.filter(e=>e.to!==r.context?.id)})
  assert.equal(review(missing).verdict,'incomplete')
  assert.equal(review(missing).context,undefined)
  const disconnected={...report,edges:report.edges.filter(e=>e.from!==r.probes[0]!.detector!.id)}
  assert.equal(review(validateReport(disconnected)).verdict,'incomplete')
  const request=events.find(e=>e.kind==='model.request-admitted')!
  const repeated=modify({data:{...request.data as object,
    snapshot:{...(request.data as {snapshot:object}).snapshot,system:marker}}},request)
  assert.equal(review(validateReport(projectReport(repeated))).verdict,'ambiguous')
  for(const model of [snapshot({truncated:true}),snapshot({messages:[]}),snapshot({tools:null}),
    snapshot({complete:false}),projectReport(modify({data:{...data,taskVersion:randomUUID()}}))]) {
    const result=review(validateReport(model))
    assert.equal(result.verdict,'incomplete')
    assert.equal(result.checked,0)
  }
  const control=events.find(e=>e.eventId===r.control!.id)!
  const altered=modify({data:{...control.data as object,response:{status:200,body:'{}'}}},control)
  assert.equal(review(validateReport(projectReport(altered))).verdict,'unavailable')
  const history=definitionHistory(report,mcpEvidence(report))
  const conflict={...r.call!,nodes:[...r.call!.nodes,{...r.call!.start,kind:'mcp.proxy-dispatch'}]}
  const check=definitionHistory(report,[conflict]).records[0]!
  assert.equal(!!check.outcome.prevented,false)
  assert.equal(definitionReview(report,history,check).verdict,'incomplete')
})

test('import verifies definition references, exact ranges, marker presence and request scope',async t=>{
  const {events}=await capture(t)
  const report=projectReport(events)
  const r=review(report)
  const row=r.rows[0]!.request
  const check=row.definitionChecks![0]!
  const replace=(id:string,data:object)=>({...report,nodes:report.nodes.map(n=>n.id===id?{...n,...data}:n)})
  for (const changes of [{source:r.control!.id},{definition:row.id},{marker:['messages']},
    {fragment:['system','system']},{marker:undefined}])
    assert.throws(()=>validateReport(replace(row.id,{definitionChecks:[{...check,...changes}]})),/定义/)
  assert.throws(()=>validateReport(replace(row.id,{definitionChecks:[check,check]})),/定义/)
  assert.throws(()=>validateReport(replace(row.id,{root:randomUUID()})))
  const h=r.probes[0]!
  const descriptor=(changes:object)=>replace(r.node.id,{mcpDefinition:{...r.d,
    hits:r.d.hits.map(hit=>hit===h.hit?{...hit,...changes}:hit)}})
  assert.throws(()=>validateReport(descriptor({detector:r.control!.id})),/定义/)
  assert.throws(()=>validateReport(descriptor({probe:{...h.hit.probe,ranges:[{startByte:0,endByte:32}]}})),/定义/)
  assert.throws(()=>validateReport(replace(h.source!.id,{source:{...h.source!.source,preview:'hidden field'}})),/定义/)
})
