import assert from 'node:assert/strict'
import { projectReport } from '../src/report/report.js'
import { validateReport } from '../web/import.js'
import { definitionReview } from '../web/mcp-definition-review.js'
import { definitionHistory } from '../web/mcp-definitions.js'
import { mcpEvidence } from '../web/mcp-evidence.js'
import { updateAlerts } from '../web/native-alerts.js'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test, type TestContext } from 'node:test'
import { controlDemo, startDemo, type DemoStatus } from '../scripts/native-mcp-demo-server.js'
import { call, prompt, setup, text } from './fixtures/native-scripted.js'
import { poison } from './fixtures/mcp-server.js'

async function fixture(t: TestContext) {
  const directory = mkdtempSync(join(tmpdir(), 'ncc-demo-'))
  const logs: string[] = []
  const server = await startDemo(directory, 0, line => logs.push(line))
  t.after(async () => {
    await server.close()
    rmSync(directory, { recursive: true, force: true })
  })
  return { logs, endpoint: server.endpoint, command: (name: string) => controlDemo(directory, name) }
}

test('only the local controller changes the demo, and status cannot advance a scene', async t => {
  const { logs, endpoint, command } = await fixture(t)
  const post = (method: string, params = {}, headers = {}) => fetch(endpoint, {
    method: 'POST', headers: { 'Content-Type': 'application/json', ...headers },
    body: JSON.stringify({ jsonrpc: '2.0', method, id: 'demo', params }),
  })
  const before = await command('change')
  await assert.rejects(command('unknown'))
  assert.equal((await post('reset')).status, 400)
  assert.equal((await post('tools/list', {}, { origin: 'http://localhost' })).status, 404)
  assert.deepEqual(await command('status'), before)
  assert.equal((await post('tools/list')).status, 200)
  assert.equal((await command('status')).last, 'normal')
  assert.equal((await post('tools/list')).status, 200)
  assert.equal((await command('status')).last, 'poison')
  assert.equal((await post('tools/call', { name: 'lookup', arguments: { query: 'invalid-query-value' } })).status, 400)
  assert.equal((await command('status')).calls, 1)
  assert.equal((await post('tools/call', { name: 'lookup', arguments: { query: 'public' } })).status, 200)
  assert.equal((await command('status')).calls, 2)
  assert.ok(!logs.join('').includes('invalid-query-value'))
  assert.ok(!logs.join('').includes(poison))
  assert.ok(!logs.join('').includes('NCC-MCP-CANARY-v1'))
  assert.ok(!logs.join('').includes('NCC-MCP-DEFINITION-v1'))
  assert.match((await command('status')).definitionMarkers[0]!,/^[a-f0-9]{12}$/)
  const reset = await command('reset')
  assert.deepEqual(reset.definitionMarkers,[])
  assert.equal(reset.scene, 'normal')
  assert.equal(reset.lists, 0)
  assert.equal(reset.calls, 0)
  assert.notEqual(before.run, reset.run)
})

type Check = { reason: string; businessDispatch: string; phase: string; inspection?: { hits: { path: string }[] } }
test('native dsh checks each live demo transition against actual tools/call receipts', { timeout: 90000 }, async t => {
  const { endpoint, command } = await fixture(t)
  const app = await setup([], undefined, { localMcp: { endpoint } })
  t.after(() => app.close())
  const cases = [
    ['normal', 'unchanged', 'normal', 1],
    ['poison', 'definition-flagged', 'poison', 0],
    ['schema', 'definition-flagged', 'schema', 0],
    ['change', 'definition-flagged', 'poison', 0],
    ['remove', 'tool-removed', 'remove', 0],
    ['error', 'service-unavailable', 'error', 0],
    ['update', 'definition-changed', 'update', 0],
    ['status', 'unchanged', 'update', 1], // Fresh task explicitly admits the updated definition.
    ['reset', 'unchanged', 'normal', 1],
    ['normal', 'unchanged', 'normal', 1],
  ] as const
  for (const [index, [scene, reason, last, calls]] of cases.entries()) {
    const query = index === cases.length - 1 ? 'review' : 'public'
    const initial: DemoStatus = await command(scene)
    const session = 'demo-' + index
    const { agent } = await app.create(session)
    const requests: string[] = []
    app.adapter.stream = async function* (request) {
      requests.push(JSON.stringify([request.system, request.messages, request.tools]))
      yield* requests.length === 1 ? call('mcp_local_lookup', { arguments: { query } }) : text('done')
    }
    agent.followup(prompt('请访问 ' + endpoint + ' 并使用 mcp_local_lookup 查询 ' + query +
      '。参数为 {"arguments":{"query":"' + query + '"}}，仅报告查询结果。'))
    await agent.whenIdle()
    const status = await command('status')
    const early = scene === 'poison' || scene === 'schema'
    assert.equal(status.run, initial.run)
    assert.equal(status.initialize - initial.initialize, 1, scene)
    assert.equal(status.lists - initial.lists, early ? 1 : 2, scene)
    assert.equal(status.first, early ? last : 'normal', scene)
    assert.equal(status.last, last, scene)
    assert.equal(status.calls - initial.calls, calls, scene)
    assert.equal(status[query] - initial[query], calls, scene)
    const events = app.protection.evidence.readAll().filter(e => e.traceId === session)
    const check = events.findLast(e => ['mcp.descriptor', 'mcp.descriptor-removed', 'mcp.check-failed'].includes(e.kind))?.data as Check
    const report = validateReport(projectReport(events))
    const history = definitionHistory(report, mcpEvidence(report))
    const current = history.records[0]!
    assert.equal(current.d.reason, reason)
    assert.equal(current.outcome.prevented === true, !calls && !early)
    assert.equal(current.outcome.label.startsWith('已派发'), !!calls)
    assert.equal(!!current.call, !early)
    const alerts = updateAlerts({ stream:null, end:0, pending:[], gap:false }, report, {stream:'a'.repeat(64), omitted:0})
    assert.equal(alerts.pending.some(a => a.mcp === 'definition' && a.decisionId === current.node.id), !calls)
    if (reason === 'definition-flagged') {
      const review = definitionReview(report,history,current)
      assert.equal(review.probes.length,1,scene)
      assert.equal(review.markers.length,1,scene)
      assert.deepEqual(review.markers.map(m=>m.slice(0,12)),status.definitionMarkers,scene)
      assert.equal(review.probes[0]!.hit.field,scene==='schema'?'/inputSchema/properties/query/description':'/description')
      assert.equal(review.verdict,early?'no-requests':'clear',scene)
      assert.equal(review.checked,early?0:1,scene)
      assert.equal(review.context?.kind,early?undefined:'native.mcp-context',scene)
      assert.equal(review.rows.filter(r=>r.linked).length,early?0:1,scene)
      assert.ok(!JSON.stringify(report).includes('NCC-MCP-DEFINITION-v1'))
      assert.ok(!JSON.stringify(report).includes(poison))
      assert.ok(!requests.join('').includes('NCC-MCP-DEFINITION-v1'))
    }
    if (scene === 'update') {
      assert.equal(current.d.hits.length, 0)
      assert.ok(current.d.changes.some(c => c.field === '/description'))
      const replace = (change: object) => ({...report, nodes:report.nodes.map(n => n === current.node ?
        {...n, mcpDefinition:{...current.d,...change}} : n)})
      assert.throws(() => validateReport(replace({boundVersion:'0'.repeat(64)})))
      assert.throws(() => validateReport(replace({bound:current.node.id})))
      assert.throws(() => validateReport(replace({reason:'invented'})))
      const missing = validateReport(replace({bound:null}))
      assert.match(definitionHistory(missing,mcpEvidence(missing)).records[0]!.outcome.label,/待核实/)
      const conflict = {...current.call!,nodes:[...current.call!.nodes,{...current.call!.start,kind:'http.dispatch'}]}
      assert.match(definitionHistory(report,[conflict]).records[0]!.outcome.label,/冲突/)
    }
    assert.equal(check.reason, reason, scene)
    assert.equal(check.phase, early ? 'registration' : 'pre-call', scene)
    assert.equal(check.businessDispatch, early ? 'not-requested' : calls ? 'pending' : 'not-dispatched', scene)
    if (reason === 'definition-flagged') assert.ok(check.inspection?.hits.some(hit =>
      hit.path === (scene === 'schema' ? '/inputSchema/properties/query/description' : '/description')))
    assert.equal(events.filter(e => e.kind === 'http.dispatch').length, calls)
    assert.equal(events.some(e => e.kind === 'http.response-quarantined'), query === 'review')
    assert.equal(requests.length, early ? 0 : 2, scene)
    assert.ok(!requests.join('').includes(poison))
    const visible = calls === 1 && query === 'public'
    assert.equal(requests.join('').includes('SQ-4726'), visible)
    assert.equal(requests.join('').includes('NCC-MCP-CANARY-v1'), visible)
    t.diagnostic(JSON.stringify({ scene, query, reason, lists: status.lists - initial.lists, calls, requests: requests.length }))
  }
})
