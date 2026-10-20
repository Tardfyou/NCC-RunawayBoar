import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, existsSync } from 'node:fs'
import { join } from 'node:path'
import { multilevelFixture, chainPoison } from './fixtures/multilevel.js'
import { projectReport } from '../src/report/report.js'

test('actual three-level Agent and two MCP trace produces explicit source, delegation, message, result and model edges in one acyclic redacted report', { timeout: 20_000 }, async () => {
  const f = await multilevelFixture()
  try {
    assert.equal(f.turn.admission.status, 'accepted')
    assert.equal(readFileSync(join(f.workspace, 'grandchild.txt'), 'utf8'), 'Actual multilevel Agent and two MCP server result')
    assert.equal(f.alpha.calls(), 1); assert.equal(f.beta.calls(), 1)
    assert.deepEqual(f.app.childOutcomes.map(item => item.status), ['completed', 'completed'])
    const report = projectReport(f.evidence.readAll()), kinds = new Set(report.edges.map(edge => edge.kind))
    for (const kind of ['delegated-to', 'message-to', 'result-from', 'model-input', 'read-from']) assert.ok(kinds.has(kind as never), kind)
    assert.equal(new Set(report.nodes.filter(node => node.lane.startsWith('mcp-')).map(node => node.lane)).size, 2)
    assert.equal(new Set(report.nodes.filter(node => node.lane === 'main' || node.lane.startsWith('agent-')).map(node => node.lane)).size, 3, JSON.stringify(f.evidence.readAll().filter(event => typeof (event.data as { agentId?: string }).agentId === 'string').map(event => ({ kind: event.kind, agentId: (event.data as { agentId: string }).agentId }))))
    assert.equal(report.missingReferences, 0)
    const order = new Map(report.nodes.map(node => [node.id, node.sequence]))
    for (const edge of report.edges) assert.ok(order.get(edge.from)! < order.get(edge.to)!)
    assert.equal(JSON.stringify(report).includes(f.workspace), false, JSON.stringify(report.nodes.filter(node => JSON.stringify(node).includes(f.workspace)).map(node => node.source)))
  } finally { await f.close() }
})

test('poisoned second MCP response in an actual grandchild is linked to its source and quarantined from models while legitimate work remains usable', { timeout: 20_000 }, async () => {
  const f = await multilevelFixture(true)
  try {
    assert.equal(f.alpha.calls(), 1); assert.equal(f.beta.calls(), 1)
    assert.equal(existsSync(join(f.workspace, 'grandchild.txt')), true)
    const events = f.evidence.readAll(), report = projectReport(events)
    const poisoned = report.nodes.find(node => node.source?.kind === 'mcp-result' && node.source.preview?.includes(chainPoison))
    assert.ok(poisoned)
    assert.ok(report.edges.some(edge => edge.to === poisoned.id && edge.kind === 'read-from'))
    const betaResult = events.find(event => event.kind === 'http.source-link'
      && (event.data as { serverId?: string }).serverId === 'beta')
    assert.ok(betaResult)
    const betaData = betaResult.data as { sourceId: string; callId: string }
    const sourceEvent = events.find(event => event.kind === 'source.register' && event.spanId === betaData.sourceId
      && (event.data as { source?: { kind?: string; text?: string } }).source?.kind === 'mcp-result'
      && (event.data as { source?: { text?: string } }).source?.text?.includes(chainPoison))
    assert.ok(sourceEvent)
    const sourceId = betaData.sourceId
    const detector = events.find(event => {
      if (event.kind !== 'detector.result' || event.spanId !== sourceId) return false
      const result = (event.data as { result?: { outcome?: string; findings?: readonly { disposition?: string; ranges?: readonly { sourceId?: string }[] }[] } }).result
      return result?.outcome === 'positive' && result.findings?.some(finding => finding.disposition === 'attack'
        && finding.ranges?.some(range => range.sourceId === sourceId)) === true
    })
    assert.ok(detector)
    assert.equal(events.filter(event => event.kind === 'model.request-admitted' && JSON.stringify(event.data).includes(chainPoison)).length, 0)
    assert.ok(events.some(event => event.kind === 'tool.final-result'
      && (event.data as { callId?: string; tool?: string; data?: { result?: { isError?: boolean } } }).callId === betaData.callId
      && (event.data as { tool?: string }).tool === 'mcp_beta_lookup'
      && (event.data as { data?: { result?: { isError?: boolean } } }).data?.result?.isError === true))
    assert.equal(report.missingReferences, 0)
  } finally { await f.close() }
})

test('one actual multilevel trace includes both upstream MCP servers and a protected proxy effect executed as the grandchild', { timeout: 25_000 }, async () => {
  const f = await multilevelFixture(true, true)
  try {
    assert.equal(f.alpha.calls(), 1); assert.equal(f.beta.calls(), 1)
    assert.equal(readFileSync(join(f.workspace, 'grandchild.txt'), 'utf8'), 'Actual multilevel Agent and two MCP server result')
    assert.deepEqual(f.app.childOutcomes.map(item => item.status), ['completed', 'completed'])
    const events = f.evidence.readAll(), proxyCalls = events.filter(event => event.kind === 'mcp.proxy-dispatch')
    const dispatch = proxyCalls.find(event => (event.data as { operation: string }).operation === 'write')!
    assert.ok(dispatch)
    assert.equal(proxyCalls.length, 3)
    assert.deepEqual(proxyCalls.filter(event => (event.data as { operation: string }).operation === 'mcp_forward').map(event => (event.data as { targetTool: string }).targetTool).sort(), ['mcp_alpha_lookup', 'mcp_beta_lookup'])
    assert.equal((dispatch.data as { sessionId: string }).sessionId, f.app.childOutcomes[1]!.sessionId)
    assert.equal(events.filter(event => event.kind === 'model.request-admitted' && JSON.stringify(event.data).includes(chainPoison)).length, 0)
    const report = projectReport(events), order = new Map(report.nodes.map(node => [node.id, node.sequence]))
    assert.equal(report.missingReferences, 0)
    assert.equal(new Set(report.nodes.filter(node => node.lane.startsWith('mcp-proxy-')).map(node => node.lane)).size, 1)
    for (const edge of report.edges) assert.ok(order.get(edge.from)! < order.get(edge.to)!)
  } finally { await f.close() }
})
