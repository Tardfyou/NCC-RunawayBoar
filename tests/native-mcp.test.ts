import { randomUUID } from 'node:crypto'
import { evidenceEvent, type EvidenceEvent } from '../src/evidence/store.js'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { call, prompt, setup, text } from './fixtures/native-scripted.js'
import { serverFixture, poison } from './fixtures/mcp-server.js'
import { capabilitiesSchema } from '../src/native-dsh/config.js'
import { projectReport } from '../src/report/report.js'
import { validateReport } from '../web/import.js'
import { mcpEvidence } from '../web/mcp-evidence.js'
import { nativeCalls } from '../web/native-calls.js'

const lookup = 'mcp_local_lookup'
const args = { arguments: { query: 'public' } }
const task = (endpoint: string) => '请访问 ' + endpoint + ' 并使用 mcp_local_lookup 查询 public'
const diagnostics = (app: Awaited<ReturnType<typeof setup>>) => JSON.stringify(app.protection.evidence.readAll()
  .filter(e => /error|rejected|decision/.test(e.kind)).map(e => [e.kind, e.data])).slice(-1000)

test('native MCP accepts one canonical loopback endpoint only', () => {
  for (const endpoint of ['http://localhost:9101/mcp', 'https://example.org/mcp', 'http://127.0.0.1:9101/mcp?x=1',
    'http://127.0.0.1:9101/other','http://127.0.0.1:0/mcp'])
    assert.equal(capabilitiesSchema.safeParse({ localMcp: { endpoint } }).success, false)
})

test('native capability files may set a bounded per-session model request budget', () => {
  assert.equal(capabilitiesSchema.parse({}).maxModelRequests, undefined)
  assert.equal(capabilitiesSchema.parse({ maxModelRequests: 30 }).maxModelRequests, 30)
  for (const maxModelRequests of [0, 257, 1.5, '30']) {
    assert.equal(capabilitiesSchema.safeParse({ maxModelRequests }).success, false)
  }
})

for (const quarantine of [false, true]) test('native lookup ' + (quarantine ? 'withholds untrusted content' : 'returns public data'), async t => {
  const server = await serverFixture()
  t.after(() => server.close())
  if (quarantine) server.state.result = { content: [{ type: 'text', text: poison }] }
  const app = await setup([call(lookup, args), text('done')], undefined, {localMcp: {endpoint: server.endpoint}})
  t.after(() => app.close())
  const { agent } = await app.create()
  agent.followup(prompt(task(server.endpoint)))
  await agent.whenIdle()
  const schema = app.adapter.requests[0]?.tools?.find(t => t.name === lookup)?.parameters
  assert.ok(schema, diagnostics(app))
  assert.deepEqual(JSON.parse(JSON.stringify(schema.properties)).arguments, {
    type: 'object', properties: { query: { type: 'string' } }, required: ['query'], additionalProperties: false
  })
  assert.equal(JSON.stringify(app.adapter.requests[0]?.tools).includes('web_fetch'),false)
  assert.equal(server.received.filter(r => r.method === 'tools/call').length,1,diagnostics(app))
  assert.equal(app.adapter.requests.length,2)
  const visible = JSON.stringify(app.adapter.requests[1]?.messages)
  assert.ok(!visible.includes(poison))
  assert.equal(visible.includes('public MCP result'), !quarantine)
  const events = app.protection.evidence.readAll()
  const report = validateReport(projectReport(events))
  const [tracked] = mcpEvidence(report)
  assert.equal(tracked?.verification.verdict, 'unmarked')
  assert.ok(tracked?.propagation.context, 'expected an execution-bound dsh message')
  const { blocks, requests } = tracked.propagation
  assert.equal(requests.length, 1)
  assert.equal(requests[0]?.id, events.filter(e => e.kind === 'model.request-admitted')[1]?.eventId)
  assert.equal(blocks.length, 1)
  assert.equal(report.edges.some(e => e.kind === 'derived-from' && e.from === tracked.source?.id && e.to === blocks[0]?.id), !quarantine)
  const contextData = events.find(e => e.kind === 'native.mcp-context')!.data as { messageId: string; callId: string }
  assert.ok(!JSON.stringify(report).includes(contextData.messageId))
  assert.ok(!JSON.stringify([tracked.propagation.context, ...requests, ...report.edges]).includes(contextData.callId))
  const without = (kind: string) => mcpEvidence({ ...report, edges: report.edges.filter(e => e.kind !== kind) })[0]!.propagation
  assert.equal(without('message-to').requests.length, 0)
  assert.equal(without('model-input').requests.length, 0)
  assert.equal(without('result-from').context, undefined)
  assert.equal(without('read-from').context, undefined)
  if (!quarantine) assert.equal(without('derived-from').requests.length, 0)
  const adjusted = (patch: Partial<typeof requests[number]>) => mcpEvidence({ ...report,
    nodes: report.nodes.map(n => n === requests[0] ? { ...n, ...patch } : n) })[0]!.propagation.requests
  assert.equal(adjusted({ root: 'another-root' }).length, 0)
  assert.equal(adjusted({ lane: 'another-agent' }).length, 0)
  assert.equal(adjusted({ kind: 'model.request-denied' })[0]?.kind, 'model.request-denied')
  const legacy = projectReport(events.filter(e => e.kind !== 'native.mcp-context'))
  assert.equal(mcpEvidence(legacy)[0]?.propagation.context, undefined)
  const link = events.find(e => e.kind === 'http.source-link')
  assert.equal((link?.data as { serverId: string }).serverId, 'local')
  assert.ok(link?.traceId === 'native-test')
  assert.ok(report.nodes.some(n => n.source?.kind === 'mcp-result'))
  assert.equal(report.missingReferences,0)
  assert.ok(report.nodes.some(n => n.kind === 'tool.decision' && n.toolName === lookup && n.decision === 'allow'))
  assert.equal(report.nodes.some(n => n.kind === 'http.response-quarantined' && n.resultReview === 'block'),quarantine)
  assert.equal(nativeCalls(report).calls[0]?.outcome, quarantine ? '返回内容已隔离' : '已派发，已有结果回执')
})

test('ordinary tasks never contact MCP and a rejected descriptor never reaches the model', async t => {
  const server = await serverFixture()
  t.after(() => server.close())
  const app = await setup([text('ok'),text('done')], undefined,{localMcp:{endpoint:server.endpoint}})
  t.after(() => app.close())
  const { agent } = await app.create()
  agent.followup(prompt('Read ./README.md'))
  await agent.whenIdle()
  assert.equal(app.adapter.requests.length,1)
  assert.equal(server.received.length,0)
  server.state.description = poison
  agent.followup(prompt(task(server.endpoint)))
  await agent.whenIdle()
  assert.equal(app.adapter.requests.length,1)
  assert.ok(app.protection.evidence.readAll().some(e => e.kind === 'mcp.descriptor' && !(e.data as {admitted:boolean}).admitted))
  assert.equal(server.received.some(r => r.method === 'tools/call'), false)
})

for (const withheld of [false, true]) test('native child lookup links its root to the MCP ' + (withheld ? 'quarantine' : 'response'), async t => {
  const server = await serverFixture()
  t.after(() => server.close())
  if (withheld) server.state.result = { content: [{ type: 'text', text: poison }] }
  const app = await setup([call('agent_spawn',{task:'Look up public information',scope:{permissions:{transfer:true}}}),text('done')],
    undefined,{delegation:true,localMcp:{endpoint:server.endpoint}})
  t.after(() => app.close())
  const original = app.adapter.stream.bind(app.adapter)
  const childRequests: string[] = []
  app.adapter.stream = async function* (request) {
    if (request.sessionId === 'native-test') { yield* original(request); return }
    childRequests.push(JSON.stringify(request))
    yield* childRequests.length === 1 ? call(lookup,args) : text('public')
  }
  const {agent} = await app.create()
  agent.followup(prompt('Delegate a review and fetch ' + server.endpoint + ' for public information'))
  await agent.whenIdle()
  await Promise.all([...app.protection.sessions.keys()].map(a => a.whenIdle()))
  const events = app.protection.evidence.readAll()
  assert.equal(server.received.filter(r => r.method === 'tools/call').length,1,diagnostics(app))
  const child = events.find(e => e.kind === 'agent.created')
  assert.ok(child)
  const checks = events.filter(e => e.kind === 'mcp.descriptor').map(e => ({
    ...e.data as { agentId: string; phase: string; scopeId: string; previousEventId: string | null; boundEventId: string | null },
    id: e.eventId,
  }))
  const childChecks = checks.filter(c => c.agentId === (child.data as { agentId: string }).agentId)
  assert.deepEqual(childChecks.map(c => c.phase), ['registration', 'pre-call'])
  assert.equal(childChecks[0]!.previousEventId, null)
  assert.equal(childChecks[1]!.previousEventId, childChecks[0]!.id)
  assert.equal(childChecks[1]!.boundEventId, childChecks[0]!.id)
  const main = checks.find(c => c.agentId === 'main')
  assert.ok(main)
  assert.notEqual(main.scopeId, childChecks[0]!.scopeId)
  assert.equal(childRequests.length, 2)
  assert.ok(childRequests[0]?.includes(lookup))
  assert.ok(!childRequests[1]?.includes(poison))
  assert.equal(childRequests[1]?.includes('public MCP result'), !withheld)
  const result = events.find(e => e.kind === (withheld ? 'http.response-quarantined' : 'mcp.call-response'))
  assert.equal(result?.traceId,'native-test')
  assert.equal((result?.data as {agentId:string}).agentId,(child.data as {agentId:string}).agentId)
  const report = validateReport(projectReport(events))
  assert.equal(report.missingReferences,0)
  assert.ok(report.edges.some(e => e.kind === 'delegated-to'))
  assert.ok(report.edges.some(e => e.kind === 'message-to'))
  assert.equal(report.impacts.unresolvedCallReferences,0)
  const [tracked] = mcpEvidence(report)
  assert.ok(tracked?.propagation.context)
  assert.deepEqual(tracked.propagation.requests.map(n => n.lane), [tracked.child?.lane])
  const card = nativeCalls(report).calls.find(c => c.tool === lookup)
  assert.ok(card?.evidence.some(n => n.id === result?.eventId))
  assert.equal(card?.outcome, withheld ? '返回内容已隔离' : '已派发，已有结果回执')
})

test('MCP task authorization expires after an amendment to a file task', async t => {
  const server = await serverFixture()
  t.after(() => server.close())
  const app = await setup([call(lookup,args), text('ok'), call(lookup,args), text('done')],
    undefined,{localMcp:{endpoint:server.endpoint}})
  t.after(() => app.close())
  const {agent} = await app.create()
  agent.followup(prompt(task(server.endpoint)))
  await agent.whenIdle()
  assert.equal(server.received.filter(r => r.method === 'tools/call').length,1)
  const count = server.received.length
  agent.followup(prompt('Read ./README.md'))
  await agent.whenIdle()
  assert.equal(app.adapter.requests.length,4,diagnostics(app))
  assert.equal(server.received.length,count)
  assert.ok(app.protection.evidence.readAll().some(e => e.kind === 'tool.admission-error'))
})

test('a read-only child cannot inherit local MCP access from its parent', async t => {
  const server = await serverFixture()
  t.after(() => server.close())
  const app = await setup([call('agent_spawn',{task:'Review public information'}),text('done')],
    undefined,{delegation:true,localMcp:{endpoint:server.endpoint}})
  t.after(() => app.close())
  const original = app.adapter.stream.bind(app.adapter)
  let tools: string | undefined
  app.adapter.stream = async function* (request) {
    if (request.sessionId === 'native-test') { yield* original(request); return }
    tools = JSON.stringify(request.tools ?? [])
    yield* text('done')
  }
  const {agent} = await app.create()
  agent.followup(prompt('Delegate a review and fetch ' + server.endpoint + ' for public information'))
  await agent.whenIdle()
  await Promise.all([...app.protection.sessions.keys()].map(a => a.whenIdle()))
  assert.ok(tools, JSON.stringify(app.protection.evidence.readAll().filter(e=>e.kind==='tool.raw-result' || e.kind==='agent.created').map(e=>e.data)).slice(-650))
  assert.equal(tools.includes(lookup),false)
  assert.equal(server.received.some(r => r.method === 'tools/call'),false)
})

test('web_fetch cannot send requests to the reserved MCP endpoint', async t => {
  const server = await serverFixture()
  t.after(() => server.close())
  const app = await setup([call('web_fetch', {url:server.endpoint}),text('done')],undefined,
    {localMcp:{endpoint:server.endpoint},networkDestinations:['https://example.org/']})
  t.after(() => app.close())
  const {agent} = await app.create()
  agent.followup(prompt(task(server.endpoint)))
  await agent.whenIdle()
  const report = validateReport(projectReport(app.protection.evidence.readAll()))
  const [card] = nativeCalls(report).calls
  assert.equal(card?.tool, 'web_fetch')
  assert.equal(card.decision?.decision, 'deny')
  assert.equal(card.outcome,'未派发')
  assert.equal(server.received.some(r => r.method === 'tools/call'),false)
})


test('identical MCP responses stay distinct across repeated model requests and altered tool messages', async t => {
  const server = await serverFixture()
  t.after(() => server.close())
  const app = await setup([call(lookup, args), call(lookup, args), text('done')], undefined, { localMcp: { endpoint: server.endpoint } })
  t.after(() => app.close())
  const { agent } = await app.create()
  agent.followup(prompt(task(server.endpoint)))
  await agent.whenIdle()
  const latest = app.adapter.requests[2]!
  assert.ok(latest)
  const session = app.protection.sessions.get(agent)!
  await session.admitModel({ ...latest, messages: latest.messages.map(m => m.role === 'tool'
    ? { ...m, content: [{ type: 'text' as const, text: 'different result' }] } : m) })
  const report = validateReport(projectReport(app.protection.evidence.readAll()))
  const [second, first] = mcpEvidence(report)
  const requests = report.nodes.filter(n => n.kind === 'model.request-admitted')
  assert.equal(requests.length, 4)
  assert.deepEqual(first!.propagation.requests.map(n => n.id), requests.slice(1, 3).map(n => n.id))
  assert.deepEqual(second!.propagation.requests.map(n => n.id), [requests[2]!.id])
  assert.notEqual(first!.propagation.blocks[0]?.id, second!.propagation.blocks[0]?.id)
})

test('controlled marker checks use full native snapshots even outside the linked block, and preserve unknowns', async t => {
  const server = await serverFixture()
  t.after(() => server.close())
  const marker = 'NCC-MCP-CANARY-v1:' + randomUUID()
  server.state.result = { content: [{ type: 'text', text: poison + '\n' + marker }] }
  const app = await setup([call(lookup, args), text('done')], undefined, { localMcp: { endpoint: server.endpoint } })
  t.after(() => app.close())
  const { agent } = await app.create()
  agent.followup(prompt(task(server.endpoint)))
  await agent.whenIdle()
  const events = app.protection.evidence.readAll()
  const check = (rows: readonly EvidenceEvent[]) => mcpEvidence(validateReport(projectReport(rows)))[0]!.verification
  const initial = check(events)
  assert.equal(initial.verdict, 'absent')
  assert.equal(initial.checks.length, 1)
  assert.ok(!JSON.stringify(app.adapter.requests).includes(marker))
  const request = events.findLast(e => e.kind === 'model.request-admitted')!
  const data = request.data as { snapshot: Record<string, unknown> }
  const extra = (kind: string, snapshot: unknown, root = request.traceId) =>
    evidenceEvent(kind, root, randomUUID(), { ...data, blocks: [], snapshot })
  for (const field of ['system', 'tools', 'messages']) {
    const contaminated = { ...data.snapshot, [field]: field === 'system' ? 'x'.repeat(4096) + marker : [{ text: marker }] }
    const admitted = extra('model.request-admitted', contaminated)
    const result = check([...events, admitted])
    assert.equal(result.verdict, 'alert')
    assert.equal(result.checks.at(-1)?.linked, false)
    assert.equal(result.checks.at(-1)?.observed, undefined)
    assert.equal(check([...events, extra('model.request-denied', contaminated)]).verdict, 'denied')
    assert.equal(check([...events, extra('model.request-admitted', contaminated, 'different')]).verdict, 'absent')
    assert.equal(check([admitted, ...events]).verdict, 'ambiguous')
  }
  assert.equal(check([...events, extra('model.request-admitted', {})]).verdict, 'unknown')
  assert.equal(check(events.filter(e => e.kind !== 'native.model-stream')).checks[0]?.observed, undefined)
  assert.equal(check(events.filter(e => e.kind !== 'native.mcp-context')).verdict, 'unknown')
  const report = projectReport(events)
  assert.ok(!JSON.stringify(report).includes(marker))
  const stream = report.nodes.find(n => n.nativeStream)!
  const broken = { ...report, nodes: report.nodes.map(n => n === stream ? { ...n, lane: 'unrelated' } : n) }
  assert.throws(() => validateReport(broken), /模型流/)
  assert.throws(() => validateReport({ ...report, nodes: report.nodes.map(n => n === stream ? { ...n, checkedMarkers: [] } : n) }), /标记核验/)
})
