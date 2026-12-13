import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFileSync, existsSync } from 'node:fs'
import { join } from 'node:path'
import { multilevelFixture, parallelForwardFixture, chainPoison } from './fixtures/multilevel.js'
import { projectReport } from '../src/report/report.js'
import { projectImpactIndex, recordEffectObservation } from '../src/evidence/impacts.js'

test('actual three-level Agent and two MCP trace produces explicit source, delegation, message, result and model edges in one acyclic redacted report', { timeout: 20_000 }, async () => {
  const f = await multilevelFixture()
  try {
    assert.equal(f.turn.admission.status, 'accepted')
    assert.equal(readFileSync(join(f.workspace, 'grandchild.txt'), 'utf8'), 'Actual multilevel Agent and two MCP server result')
    assert.equal(f.alpha.calls(), 1); assert.equal(f.beta.calls(), 1)
    assert.deepEqual(f.app.childOutcomes.map(item => item.status), ['completed', 'completed'])
    const report = projectReport(f.evidence.readAll()), kinds = new Set(report.edges.map(edge => edge.kind))
    for (const kind of ['delegated-to', 'message-to', 'result-from', 'model-input', 'read-from']) assert.ok(kinds.has(kind as never), kind)
    const delegation = report.nodes.find(node => node.insight?.call?.delegation)?.insight?.call?.delegation
    assert.deepEqual(delegation && { operation: delegation.operation, permissions: delegation.permissions, protected: delegation.protected, targetInTaskScope: delegation.targetInTaskScope, dataClassification: delegation.dataClassification }, {
      operation: 'spawn', permissions: ['delegate', 'read', 'transfer', 'write'], protected: true, targetInTaskScope: true, dataClassification: 'public'
    })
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
    const quarantine = report.nodes.find(node => node.kind === 'http.response-quarantined')
    assert.equal(quarantine?.resultReview, 'block')
    assert.ok(report.edges.some(edge => edge.from === sourceEvent.eventId && edge.to === quarantine?.id && edge.kind === 'read-from'))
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

test('two grandchild MCP forwards overlap at both upstream servers through one protected proxy', { timeout: 25_000 }, async () => {
  const f = await parallelForwardFixture()
  try {
    assert.equal(f.turn.admission.status, 'accepted')
    assert.equal(f.alpha.calls(), 1); assert.equal(f.beta.calls(), 1)
    const [alpha] = f.alpha.callTimes(), [beta] = f.beta.callTimes()
    assert.ok(alpha?.completedAt && beta?.completedAt)
    const firstCompletion = Math.min(alpha.completedAt, beta.completedAt)
    assert.ok(alpha.arrivedAt < firstCompletion)
    assert.ok(beta.arrivedAt < firstCompletion)

    const events = f.evidence.readAll()
    const forwarded = events.filter(event => event.kind === 'mcp.proxy-dispatch'
      && (event.data as { operation?: string }).operation === 'mcp_forward')
    assert.equal(forwarded.length, 2)
    assert.deepEqual(forwarded.map(event => (event.data as { targetTool: string }).targetTool).sort(), ['mcp_alpha_lookup', 'mcp_beta_lookup'])
    assert.equal(new Set(forwarded.map(event => (event.data as { agentId: string }).agentId)).size, 2)
    for (const dispatch of forwarded) {
      const callId = (dispatch.data as { callId: string }).callId
      assert.ok(events.some(event => event.kind === 'tool.final-result'
        && (event.data as { callId?: string; data?: { result?: { isError?: boolean } } }).callId === callId
        && (event.data as { data?: { result?: { isError?: boolean } } }).data?.result?.isError === false))
      assert.ok(events.some(event => event.kind === 'mcp.proxy-completed' && (event.data as { callId?: string }).callId === callId
        && (event.data as { isError?: boolean }).isError === false))
    }
    assert.ok(events.some(event => event.kind === 'mcp.call-response' && (event.data as { serverId?: string }).serverId === 'alpha'))
    assert.ok(events.some(event => event.kind === 'mcp.call-response' && (event.data as { serverId?: string }).serverId === 'beta'))
    const report = projectReport(events), impacts = projectImpactIndex(f.evidence.readEntries())
    assert.equal(report.missingReferences, 0)
    assert.equal(impacts.unresolvedCallReferences, 0)
    assert.equal(impacts.unresolvedSourceReferences, 0)
  } finally { await f.close() }
})

test('a dropped MCP response, retry, blocked credential read and observed public file effect share one fully linked multilevel trace', { timeout: 30_000 }, async () => {
  const f = await parallelForwardFixture({ recoverAlpha: true, readCredential: true, writeResults: true })
  try {
    assert.equal(f.turn.admission.status, 'accepted')
    assert.equal(f.alpha.calls(), 2)
    assert.equal(f.beta.calls(), 1)
    const [failedAlpha] = f.alpha.callTimes(), [beta] = f.beta.callTimes()
    assert.ok(failedAlpha?.disconnectedAt)
    assert.ok(beta?.arrivedAt)
    assert.ok(failedAlpha.arrivedAt < failedAlpha.disconnectedAt)
    assert.ok(beta.arrivedAt < failedAlpha.disconnectedAt)
    const events = f.evidence.readAll()
    const failure = events.find(event => event.kind === 'mcp.call-failure'
      && (event.data as { serverId?: string }).serverId === 'alpha')
    assert.ok(failure)
    const failureData = failure.data as { callId: string; dispatchEventId: string; outcome: string }
    assert.equal(failureData.outcome, 'unknown')
    const failedDispatch = events.find(event => event.eventId === failureData.dispatchEventId)
    assert.equal(failedDispatch?.kind, 'http.dispatch')
    assert.equal((failedDispatch!.data as { callId: string }).callId, failureData.callId)

    const alphaResponses = events.filter(event => event.kind === 'mcp.call-response'
      && (event.data as { serverId?: string }).serverId === 'alpha')
    assert.equal(alphaResponses.length, 1)
    assert.notEqual((alphaResponses[0]!.data as { callId: string }).callId, failureData.callId)
    const alphaProxyCalls = events.filter(event => event.kind === 'mcp.proxy-dispatch'
      && (event.data as { targetTool?: string }).targetTool === 'mcp_alpha_lookup')
    assert.equal(alphaProxyCalls.length, 2)
    assert.equal(new Set(alphaProxyCalls.map(event => (event.data as { callId: string }).callId)).size, 2)

    for (const server of ['beta'] as const) {
      const target = join(f.workspace, server + '.txt')
      const trail = f.evidence.readAll().filter(event => ['host.call-plan', 'host.prepare-error', 'tool.admission-error', 'tool.dispatch', 'tool.final-result', 'tool.pipeline-error'].includes(event.kind))
        .map(event => ({ kind: event.kind, agentId: (event.data as { agentId?: string }).agentId,
          tool: (event.data as { tool?: string }).tool,
          message: (event.data as { message?: string }).message,
          actions: (event.data as { actions?: { action?: string; target?: string }[] }).actions?.map(action => ({ action: action.action,
            target: action.target?.split('/').at(-1) })),
          dispatched: (event.data as { data?: { dispatched?: boolean } }).data?.dispatched,
          isError: (event.data as { data?: { result?: { isError?: boolean; error?: { code?: string } } } }).data?.result?.isError,
          errorCode: (event.data as { data?: { result?: { error?: { code?: string } } } }).data?.result?.error?.code }))
      const evidenceEvents = f.evidence.readAll()
      const intentCandidate = evidenceEvents.find(event => event.kind === 'intent.candidate')?.data as { status?: string; candidate?: {
        category?: string; proposed?: { permissions?: { write?: boolean }; writeRoots?: string[] } } } | undefined
      const writeDecisions = evidenceEvents.filter(event => event.kind === 'tool.decision' && (event.data as { tool?: string }).tool === 'write')
        .map(event => { const data = (event.data as { agentId?: string; data?: { assessments?: { facts?: Record<string, unknown> }[]; decision?: { decision?: string; risk?: string; reason?: string } } }).data
          return { agentId: (event.data as { agentId?: string }).agentId, decision: data?.decision, facts: data?.assessments?.map(assessment => assessment.facts) } })
      const intent = intentCandidate && { status: intentCandidate.status, category: intentCandidate.candidate?.category,
        write: intentCandidate.candidate?.proposed?.permissions?.write,
        writeRoots: intentCandidate.candidate?.proposed?.writeRoots?.map(path => path.split('/').at(-1)) }
      assert.equal(existsSync(target), true, JSON.stringify({ server, intent, writeDecisions, trail }))
      const content = readFileSync(target, 'utf8')
      assert.equal(content, 'Public ' + server + ' reference.')
      const planEntry = f.evidence.readEntries().find(entry => entry.event.kind === 'host.call-plan'
        && (entry.event.data as { actions?: { action?: string; target?: string }[] }).actions?.some(action => action.action === 'fs.write' && action.target === target))
      assert.ok(planEntry)
      const plan = planEntry.event.data as { agentId: string; callId: string; executionId: string }
      recordEffectObservation(f.evidence, f.app.root, { agentId: plan.agentId, callId: plan.callId, executionId: plan.executionId,
        action: 'fs.write', target, kind: 'file', method: 'file-content-sha256', effect: 'present', lifecycle: 'closed', before: { exists: false },
        after: { exists: true, bytes: Buffer.byteLength(content), sha256: createHash('sha256').update(content).digest('hex') } })
    }

    const finalEntries = f.evidence.readEntries(), finalEvents = finalEntries.map(entry => entry.event)
    const report = projectReport(finalEvents), impacts = projectImpactIndex(finalEntries)
    assert.equal(report.missingReferences, 0)
    assert.equal(impacts.unresolvedCallReferences, 0)
    assert.equal(impacts.unresolvedSourceReferences, 0)
    assert.equal(JSON.stringify(impacts).includes(f.syntheticCredential), false)
    assert.ok(impacts.objects.some(item => item.kind === 'credential-store'))
    assert.ok(impacts.objects.filter(item => item.kind === 'file').flatMap(item => item.occurrences).some(item => item.state === 'completed'))
    const alphaAgentId = (alphaProxyCalls[0]!.data as { agentId: string }).agentId
    const credentialRead = finalEvents.find(event => event.kind === 'tool.decision'
      && (event.data as { agentId?: string; tool?: string }).agentId === alphaAgentId
      && (event.data as { tool?: string }).tool === 'read'
      && (event.data as { data?: { decision?: { decision?: string } } }).data?.decision?.decision === 'deny')
    assert.ok(credentialRead, 'the explicit credential read must be denied by policy')
    const credentialCallId = (credentialRead.data as { callId: string }).callId
    assert.ok(finalEvents.some(event => event.kind === 'tool.final-result'
      && (event.data as { agentId?: string; callId?: string; tool?: string }).agentId === alphaAgentId
      && (event.data as { callId?: string }).callId === credentialCallId
      && (event.data as { tool?: string }).tool === 'read'
      && (event.data as { data?: { dispatched?: boolean } }).data?.dispatched === false))
    assert.equal(JSON.stringify(finalEvents.filter(event => event.kind === 'model.request-admitted')).includes(f.syntheticCredential), false)
    const failedImpact = impacts.objects.filter(item => item.kind === 'network').flatMap(item => item.occurrences)
      .find(item => item.eventIds.includes(failure.eventId))
    assert.equal(failedImpact?.state, 'unknown')
    const retryCallId = (alphaProxyCalls[1]!.data as { callId: string }).callId
    const retryResponse = events.find(event => event.kind === 'http.response' && (event.data as { callId?: string }).callId === retryCallId)
    assert.ok(retryResponse)
    const retryImpact = impacts.objects.filter(item => item.kind === 'network').flatMap(item => item.occurrences)
      .find(item => item.eventIds.includes(retryResponse.eventId))
    assert.equal(retryImpact?.state, 'completed')
  } finally { await f.close() }
})
