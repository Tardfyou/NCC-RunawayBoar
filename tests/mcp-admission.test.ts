import { test } from 'node:test'
import assert from 'node:assert/strict'
import { projectReport } from '../src/report/report.js'
import { validateReport } from '../web/import.js'
import { McpClient } from '../src/runtime/mcp.js'
import { PinnedHttpTransport } from '../src/runtime/http.js'
import type { EvidenceEvent } from '../src/evidence/store.js'
import { call, prompt, setup, text } from './fixtures/native-scripted.js'
import { serverFixture, schema, poison } from './fixtures/mcp-server.js'

type State = Awaited<ReturnType<typeof serverFixture>>['state']
const task = (url: string) => prompt('Fetch ' + url + ' using mcp_local_lookup for public information')
const lookup = () => call('mcp_local_lookup', { arguments: { query: 'public' } })
type Check = {
  reason: string; phase: string; businessDispatch: string; executionId?: string; failureEventId?: string
  inspection: { hits: { path: string; part: string; ruleIds: string[]; sourceId: string }[] }
}

for (const [path, part, configure] of [
  ['/title', 'value', state => { state.metadata = { title: poison } }],
  ['/annotations/a~1b~0', 'value', state => { state.metadata = { annotations: { 'a/b~': poison } } }],
  ['/_meta/notes/0', 'value', state => { state.metadata = { _meta: { notes: [poison] } } }],
  ['/inputSchema/properties/' + poison, 'key', state => {
    state.inputSchema = { ...schema, properties: { ...schema.properties, [poison]: { type: 'string' } } }
  }],
  ['/inputSchema/properties/query/items/description', 'value', state => {
    state.inputSchema = { ...schema, properties: { query: { type: 'array', items: { type: 'string', description: poison } } } }
  }],
] as [string, string, (state: State) => void][]) test('native registration isolates ' + path.split('/').slice(0,3).join('/') + ' ' + part, async t => {
  const server = await serverFixture()
  t.after(() => server.close())
  configure(server.state)
  const app = await setup([text('unused')], undefined, { localMcp: { endpoint: server.endpoint } })
  t.after(() => app.close())
  const { agent } = await app.create()
  agent.followup(task(server.endpoint))
  await agent.whenIdle()
  const events = app.protection.evidence.readAll()
  const check = events.find(e => e.kind === 'mcp.descriptor')?.data as Check
  assert.equal(check.reason, 'definition-flagged')
  assert.equal(check.businessDispatch, 'not-requested')
  const hit = check.inspection.hits.find(h => h.path === path && h.part === part)
  assert.ok(hit && hit.ruleIds.length > 0)
  const report = validateReport(projectReport(events))
  const projected = report.nodes.find(n => n.mcpDefinition)?.mcpDefinition
  assert.ok(projected?.hits.some(h => h.part === part && h.source))
  assert.ok(!JSON.stringify(report).includes(poison))
  assert.ok(!JSON.stringify(projected).includes('a~1b~0'))
  assert.ok(report.nodes.filter(n => n.source?.kind === 'mcp-description').every(n => n.source?.preview === null))
  assert.ok(events.some(e => e.kind === 'detector.result' && e.spanId === hit.sourceId))
  assert.equal(app.adapter.requests.length, 0)
  assert.equal(server.received.filter(r => r.method === 'tools/call').length, 0)
})

for (const missing of [true, false]) test('native registration distinguishes ' + (missing ? 'missing tool' : 'no requested call'), async t => {
  const server = await serverFixture()
  t.after(() => server.close())
  server.state.omitLookup = missing
  const app = await setup([text('done')], undefined, { localMcp: { endpoint: server.endpoint } })
  t.after(() => app.close())
  const { agent } = await app.create()
  agent.followup(task(server.endpoint))
  await agent.whenIdle()
  const events = app.protection.evidence.readAll()
  const check = events.find(e => e.kind === (missing ? 'mcp.check-failed' : 'mcp.descriptor'))?.data as Check
  assert.equal(check.reason, missing ? 'tool-missing' : 'registered')
  assert.equal(check.businessDispatch, 'not-requested')
  assert.equal(app.adapter.requests.length, missing ? 0 : 1)
  assert.equal(server.received.filter(r => r.method === 'tools/call').length, 0)
})

for (const [reason, configure] of [
  ['tool-removed', state => { state.omitLookup = true }],
  ['unsupported-schema', state => { state.inputSchema = { ...schema, unsupported: true } }],
  ['service-unavailable', state => { state.disconnectMethod = 'tools/list' }],
  ['invalid-catalog', state => { state.extraTools = [{ name: 'lookup', description: 'Duplicate', inputSchema: schema }] }],
] as [string, (state: State) => void][]) test('native pre-call attributes ' + reason + ' without dispatch', async t => {
  const server = await serverFixture()
  t.after(() => server.close())
  const app = await setup([lookup(), text('done')], undefined, { localMcp: { endpoint: server.endpoint } })
  t.after(() => app.close())
  const stream = app.adapter.stream.bind(app.adapter)
  app.adapter.stream = async function* (request) {
    configure(server.state)
    yield* stream(request)
  }
  const { agent } = await app.create()
  agent.followup(task(server.endpoint))
  await agent.whenIdle()
  const events = app.protection.evidence.readAll()
  const check = events.find(e => e.kind.startsWith('mcp.') && (e.data as Check).phase === 'pre-call')?.data as Check
  assert.equal(check.reason, reason)
  assert.equal(check.businessDispatch, 'not-dispatched')
  assert.ok(events.some(e => e.kind === 'host.prepare-error' && e.spanId === check.executionId &&
    (e.data as { mcp: Check }).mcp.reason === reason))
  if (reason === 'service-unavailable') assert.ok(events.some(e => e.kind === 'mcp.control-failure' && e.eventId === check.failureEventId))
  assert.equal(server.received.filter(r => r.method === 'tools/list').length, 2)
  assert.equal(server.received.filter(r => r.method === 'tools/call').length, 0)
})

test('a new native task explicitly readmits a clean update after an old call was blocked', async t => {
  const server = await serverFixture()
  t.after(() => server.close())
  const app = await setup([lookup(), text('done'), lookup(), text('done')], undefined, { localMcp: { endpoint: server.endpoint } })
  t.after(() => app.close())
  const stream = app.adapter.stream.bind(app.adapter)
  app.adapter.stream = async function* (request) {
    server.state.metadata = { title: 'Updated reference' }
    yield* stream(request)
  }
  const { agent } = await app.create()
  agent.followup(task(server.endpoint))
  await agent.whenIdle()
  assert.equal(server.received.filter(r => r.method === 'tools/call').length, 0)
  agent.followup(task(server.endpoint))
  await agent.whenIdle()
  assert.equal(server.received.filter(r => r.method === 'tools/call').length, 1)
  const events = app.protection.evidence.readAll()
  assert.deepEqual(events.filter(e => e.kind === 'mcp.descriptor').map(e => (e.data as Check).reason),
    ['registered', 'definition-changed', 'registered', 'unchanged'])
})

test('refreshing a sibling cannot revive a revoked registration even after rollback', async t => {
  const server = await serverFixture()
  t.after(() => server.close())
  server.state.extraTools = [{ name: 'other', description: 'Public', inputSchema: schema }]
  const events: EvidenceEvent[] = []
  let taskVersion = '1', complete = true
  const client = new McpClient({ id: 'local', endpoint: server.endpoint, allowInsecureLoopback: true },
    new PinnedHttpTransport({ privateAddresses: [{ origin: server.origin, address: '127.0.0.1' }] }),
    { root: 'test', healthy: () => true, inspectDescriptor: async () => complete,
      actor: () => ({ sessionId: 'test', agentId: 'main', taskVersion }),
      evidence: { append(event) { events.push(event); return { eventId: event.eventId, sequence: events.length, hash: '' } } } })
  const signal = AbortSignal.timeout(10000)
  await client.initialize(signal)
  await client.list(signal)
  const first = client.requireTool('lookup'), sibling = client.requireTool('other')
  const original = server.state.description
  server.state.description = 'Updated public information'
  await client.validateGeneration(sibling, signal)
  server.state.description = original
  await client.validateGeneration(sibling, signal)
  assert.equal(client.descriptor('lookup'), undefined)
  await client.list(signal)
  const fresh = client.requireTool('lookup')
  assert.equal(fresh.version, first.version)
  assert.throws(() => client.callInput(first, { query: 'public' }, '1'), { code: 'registration-expired' })
  await client.validateGeneration(fresh, signal)
  taskVersion = '2'
  assert.throws(() => client.callInput(fresh, { query: 'public' }, '2'), { code: 'task-expired' })
  await client.list(signal)
  complete = false
  await assert.rejects(client.validateGeneration(client.requireTool('lookup'), signal), { code: 'inspection-incomplete' })
  complete = true
  await client.list(signal)
  server.state.blockMethod = 'tools/list'
  await assert.rejects(client.validateGeneration(client.requireTool('lookup'), AbortSignal.timeout(200)), { code: 'check-timeout' })
  assert.equal(client.descriptor('lookup'), undefined)
  assert.equal((events.at(-1)?.data as Check).businessDispatch, 'not-dispatched')
  assert.equal(server.received.filter(r => r.method === 'tools/call').length, 0)
})
