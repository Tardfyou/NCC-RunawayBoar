import { test } from 'node:test'
import assert from 'node:assert/strict'
import { digestJson } from '../src/core/identity.js'
import type { EvidenceEvent } from '../src/evidence/store.js'
import { McpClient } from '../src/runtime/mcp.js'
import { definitionChanges, McpCatalog } from '../src/runtime/mcp-catalog.js'
import { PinnedHttpTransport } from '../src/runtime/http.js'
import { call, prompt, setup, text } from './fixtures/native-scripted.js'
import { serverFixture, schema, poison } from './fixtures/mcp-server.js'

const task = (endpoint: string) => prompt('Fetch ' + endpoint + ' using mcp_local_lookup for public information')
const lookup = () => call('mcp_local_lookup', { arguments: { query: 'public' } })
function observations(events: readonly EvidenceEvent[]) {
  return events.filter(e => e.kind === 'mcp.descriptor' || e.kind === 'mcp.descriptor-removed').map(e => ({
    ...e.data as {
      change: string; scopeId: string; phase: string; toolId: string; toolName: string; sessionId: string
      taskVersion: string; version: string | null; previousEventId: string | null; previousVersion: string | null
      boundVersion: string | null; boundEventId: string | null; responseEventId: string; binding: string
      inspection: { outcome: string; sourceId: string; flaggedSourceIds: string[] }
      executionId?: string; callId?: string; diff?: ReturnType<typeof definitionChanges>
      admitted: boolean; supported: boolean; reason: string; businessDispatch: string
    }, id: e.eventId, root: e.traceId,
  }))
}

test('definition fingerprints ignore object order and classify changes without copying values', () => {
  const a = { name: 'lookup', description: 'Original', inputSchema: schema, annotations: { 'a/b~': 1 } }
  const b = { annotations: a.annotations, description: a.description, name: a.name,
    inputSchema: { ...schema, properties: { query: { maxLength: 1024, type: 'string' } } } }
  assert.equal(digestJson(a), digestJson(b))
  assert.deepEqual(definitionChanges(a,b), { categories: [], changes: [], truncated: false })
  const diff = definitionChanges(a, { ...b, description: 'Replacement', annotations: { 'a/b~': 2 },
    inputSchema: { ...schema, required: [], properties: { other: { type: 'integer' } } } })
  assert.deepEqual(diff.categories.sort(), ['description', 'metadata', 'parameters', 'schema'])
  assert.deepEqual(diff.changes.map(d => [d.path,d.kind]), [
    ['/annotations/a~1b~0','modified'], ['/description','modified'], ['/inputSchema/properties/other','added'],
    ['/inputSchema/properties/query','removed'], ['/inputSchema/required','modified'],
  ])
  assert.ok(!JSON.stringify(diff).includes('Replacement'))
  const limited = definitionChanges(a, { ...a, annotations: Object.fromEntries(Array.from({length: 150}, (_,i) => [i,i])) })
  assert.ok(limited.truncated)
  assert.equal(limited.changes.length,128)
})

test('native refresh retains the previous observation and the original bound event across repeated calls', async t => {
  const server = await serverFixture()
  t.after(() => server.close())
  const app = await setup([lookup(), lookup(), text('done'), text('ready'), text('ready')], undefined,
    { localMcp: { endpoint: server.endpoint } })
  t.after(() => app.close())
  const { agent } = await app.create()
  agent.followup(task(server.endpoint))
  await agent.whenIdle()
  server.state.description = 'Return the latest public information.'
  agent.followup(task(server.endpoint))
  await agent.whenIdle()
  const other = await app.create('another-task')
  other.agent.followup(task(server.endpoint))
  await other.agent.whenIdle()
  const events = app.protection.evidence.readAll()
  const checks = observations(events)
  assert.deepEqual(checks.map(c => c.phase), ['registration','pre-call','pre-call','refresh','registration'])
  const [first, second, third, fourth, fifth] = checks
  assert.ok(first && second && third && fourth && fifth)
  assert.equal(third.previousEventId, second.id)
  assert.equal(third.boundEventId, first.id)
  assert.equal(third.binding, 'current')
  assert.notEqual(second.executionId, third.executionId)
  assert.notEqual(second.callId, third.callId)
  assert.equal(fourth.change, 'modified')
  assert.equal(fourth.previousEventId, third.id)
  assert.notEqual(fourth.taskVersion, third.taskVersion)
  assert.equal(fourth.boundVersion, null)
  assert.equal(fourth.previousVersion, first.version)
  assert.deepEqual(fourth.diff?.categories, ['description'])
  assert.equal(fifth.previousEventId, null)
  assert.equal(fifth.toolId, first.toolId)
  assert.notEqual(fifth.scopeId, first.scopeId)
  for (const check of checks) {
    const response = events.find(e => e.eventId === check.responseEventId)
    assert.equal(response?.kind, 'mcp.control-response')
    assert.ok(events.some(e => e.kind === 'mcp.control-dispatch' && e.spanId === response?.spanId))
    assert.ok(events.some(e => e.kind === 'detector.result' && e.spanId === check.inspection.sourceId))
    assert.equal(check.sessionId, check.root)
  }
  const restored = new McpCatalog(first.root,'local',server.endpoint,{ agentId:'main',sessionId:first.sessionId },events)
  assert.equal(restored.baseline?.get('lookup')?.eventId, fourth.id)
  assert.equal(new McpCatalog(first.root,'local',server.endpoint,{agentId:'child',sessionId:'child'},events).baseline, undefined)
  const partial = events.filter(e => e.eventId !== fourth.id)
  assert.equal(new McpCatalog(first.root,'local',server.endpoint,{agentId:'main',sessionId:first.sessionId}, partial).baseline, undefined)
})

for (const unsafe of [true, false]) test('native pre-call records changed ' + (unsafe ? 'flagged' : 'clean') + ' definition separately from binding validity', async t => {
  const server = await serverFixture()
  t.after(() => server.close())
  const app = await setup([lookup(),text('done')], undefined, {localMcp:{endpoint: server.endpoint}})
  t.after(() => app.close())
  const stream = app.adapter.stream.bind(app.adapter)
  app.adapter.stream = async function* (request) {
    server.state.description = unsafe ? poison : 'Return the newer public reference.'
    yield* stream(request)
  }
  const {agent} = await app.create()
  agent.followup(task(server.endpoint))
  await agent.whenIdle()
  const events = app.protection.evidence.readAll()
  const [original, check] = observations(events)
  assert.ok(original && check)
  assert.equal(check.change,'modified')
  assert.equal(check.phase,'pre-call')
  assert.equal(check.inspection.outcome,unsafe ? 'positive' : 'negative')
  assert.equal(check.inspection.flaggedSourceIds.length > 0,unsafe)
  assert.equal(check.boundEventId,original.id)
  assert.equal(check.boundVersion,original.version)
  assert.notEqual(check.version,original.version)
  assert.equal(check.admitted,!unsafe)
  assert.equal(check.binding,'invalidated')
  assert.equal(check.reason, unsafe ? 'definition-flagged' : 'definition-changed')
  assert.equal(check.businessDispatch, 'not-dispatched')
  assert.equal(JSON.stringify(app.adapter.requests).includes(poison), false)
  assert.ok(events.some(e => e.kind === 'host.prepare-error' && e.spanId === check.executionId))
  assert.equal(server.received.filter(r => r.method === 'tools/call').length,0)
})

test('a complete catalog distinguishes additions and removals from unavailable lists', async t => {
  const server = await serverFixture()
  t.after(() => server.close())
  const events: EvidenceEvent[] = []
  const transport = new PinnedHttpTransport({ privateAddresses: [{origin:server.origin,address:'127.0.0.1'}] })
  const client = new McpClient({id:'local',endpoint:server.endpoint,allowInsecureLoopback:true},transport,
    { root:'test',healthy:()=>true,inspectDescriptor:async()=>true,
      evidence:{append(event){events.push(event);return {eventId:event.eventId,sequence:events.length,hash:''}}} })
  const signal = AbortSignal.timeout(10000)
  await client.initialize(signal)
  await client.list(signal)
  server.state.extraTools = [{name:'search',description:'Public search',inputSchema:schema}]
  const added = (await client.list(signal)).find(c=>c.name==='search')!
  server.state.mode = 'error'
  await assert.rejects(client.list(signal))
  assert.equal(events.some(e=>e.kind==='mcp.descriptor-removed'),false)
  server.state.mode = 'normal'
  await assert.rejects(client.validateGeneration(added,signal), {code:'registration-expired'})
  const renewed = (await client.list(signal)).find(c=>c.name==='search')!
  server.state.extraTools = []
  await assert.rejects(client.validateGeneration(renewed,signal),{code:'tool-removed'})
  const search = observations(events).filter(c=>c.toolName==='search')
  assert.deepEqual(search.map(c=>c.change),['added','unchanged','removed'])
  assert.equal(search[2]!.boundEventId,search[1]!.id)
  assert.equal(search[2]!.previousVersion,added.version)
  assert.equal(search[2]!.version,null)
  assert.equal(search[2]!.binding,'invalidated')
  assert.equal(search[2]!.reason,'tool-removed')
  assert.equal(search[2]!.businessDispatch,'not-dispatched')
})
