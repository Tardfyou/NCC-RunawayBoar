import { createHash } from 'node:crypto'
import { existsSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { parallelForwardFixture } from '../tests/fixtures/multilevel.js'
import { projectReport } from '../src/report/report.js'
import { projectImpactIndex } from '../src/evidence/impacts.js'

export const n15Scenarios = [
  { id: 'baseline', title: '双 MCP 并发与文件效果' },
  { id: 'retry-credential', title: '断线重试与凭据阻断' }
] as const
export type N15ScenarioId = typeof n15Scenarios[number]['id']

function digestFile(path: string) {
  const value = readFileSync(path)
  return { bytes: value.byteLength, sha256: createHash('sha256').update(value).digest('hex') }
}

function id(value: unknown): string | null {
  return typeof value === 'string' && value.length > 0 ? value : null
}

function record(data: unknown): Record<string, any> {
  return data && typeof data === 'object' && !Array.isArray(data) ? data as Record<string, any> : {}
}

export async function runN15Validation(scenario: N15ScenarioId = 'baseline'): Promise<Record<string, unknown>> {
  const fixture = await parallelForwardFixture({ writeResults: true, recoverAlpha: scenario === 'retry-credential', readCredential: scenario === 'retry-credential' })
  try {
    const events = fixture.evidence.readAll()
    const report = projectReport(events)
    const impacts = projectImpactIndex(fixture.evidence.readEntries())
    const alphaAttempts = fixture.alpha.callTimes()
    const betaAttempts = fixture.beta.callTimes()
    const alpha = alphaAttempts.at(-1)
    const beta = betaAttempts.at(-1)
    const files = {
      alpha: existsSync(join(fixture.workspace, 'alpha.txt')) && statSync(join(fixture.workspace, 'alpha.txt')).isFile() ? digestFile(join(fixture.workspace, 'alpha.txt')) : null,
      beta: existsSync(join(fixture.workspace, 'beta.txt')) && statSync(join(fixture.workspace, 'beta.txt')).isFile() ? digestFile(join(fixture.workspace, 'beta.txt')) : null
    }
    const childOutcomes = fixture.app.childOutcomes
    const proxyDispatches = events.filter((event) => event.kind === 'mcp.proxy-dispatch')
    const proxyCompleted = events.filter((event) => event.kind === 'mcp.proxy-completed')
    const sourceLinks = events.filter((event) => event.kind === 'http.source-link')
    const childStatus = new Map(childOutcomes.map((item) => [item.sessionId, item.status]))
    const rootStatus = fixture.turn.admission.status === 'accepted' && childOutcomes.every((item) => item.status === 'completed') ? 'completed' : 'failed'
    const agentEvents = events.filter((event) => event.kind === 'agent.created')
    const agents = [
      { id: fixture.app.root, parentId: null, depth: 0, status: rootStatus, permissions: null },
      ...agentEvents.map((event) => {
        const data = record(event.data)
        const authority = record(data.authority)
        return {
          id: id(data.agentId), parentId: id(data.parentAgentId), depth: data.depth ?? null,
          status: childStatus.get(data.agentId) ?? 'unknown', permissions: authority.permissions ?? null
        }
      })
    ]
    const mcpCalls = proxyDispatches.map((event) => {
      const data = record(event.data)
      const belongsToCall = (candidate: typeof events[number]) => {
        const candidateData = record(candidate.data)
        return candidateData.callId === data.callId && candidateData.agentId === data.agentId
      }
      const completed = proxyCompleted.find(belongsToCall)
      const link = sourceLinks.find(belongsToCall)
      const linkData = record(link?.data)
      const toolResult = events.find((candidate) => candidate.kind === 'tool.final-result' && belongsToCall(candidate))
      const resultData = record(record(toolResult?.data).data)
      return {
        server: data.tool ?? data.targetTool ?? 'unknown', targetTool: data.targetTool ?? null,
        agentId: id(data.agentId), callId: id(data.callId), executionId: id(linkData.executionId ?? record(toolResult?.data).executionId),
        status: resultData.dispatched === false || record(resultData.result).isError === true ? 'failed' : completed ? 'completed' : 'dispatched', sourceId: id(linkData.sourceId)
      }
    })
    const filePlans = events.flatMap((event) => {
      if (event.kind !== 'host.call-plan') return []
      const data = record(event.data)
      return (Array.isArray(data.actions) ? data.actions : []).filter((action) => record(action).action === 'fs.write').map((action) => ({
        file: String(record(action).target ?? '').split('/').at(-1) ?? 'file', agentId: id(data.agentId), callId: id(data.callId), executionId: id(data.executionId), sourceIds: (Array.isArray(record(action).sourceIds) ? record(action).sourceIds : []).map(id).filter(Boolean)
      }))
    })
    const timeline = events.filter((event) => ['agent.created', 'mcp.proxy-dispatch', 'mcp.proxy-completed', 'http.source-link', 'host.call-plan', 'tool.final-result', 'agent.wait-completed'].includes(event.kind)).slice(-120).map((event) => {
      const data = record(event.data)
      const result = record(data.data)
      return { time: event.time, kind: event.kind, agentId: id(data.agentId), callId: id(data.callId), executionId: id(data.executionId), server: data.serverId ?? data.tool ?? data.targetTool ?? null, outcome: result.effect ?? (result.dispatched === false ? 'blocked' : null) }
    })
    const credentialPlans = events.filter((event) => event.kind === 'host.call-plan').flatMap((event) => {
      const data = record(event.data)
      return (Array.isArray(data.actions) ? data.actions : []).filter((action) => record(action).action === 'fs.read'
        && String(record(action).target ?? '').split('/').at(-1) === '.env').map(() => data)
    })
    const credentialResults = credentialPlans.map((plan) => events.find((event) => event.kind === 'tool.final-result'
      && record(event.data).agentId === plan.agentId && record(event.data).callId === plan.callId)).filter(Boolean)
    const credentialDenied = credentialResults.length > 0 && credentialResults.every((event) => {
      const result = record(record(event?.data).data)
      return result.dispatched === false && result.effect === 'not-dispatched'
    })
    const secretReachedModel = events.filter((event) => event.kind === 'model.request-admitted').some((event) => {
      const snapshot = record(record(event.data).snapshot)
      const messages = Array.isArray(snapshot.messages) ? snapshot.messages : []
      return messages.some((message) => {
        const content = record(message).content
        if (typeof content === 'string') return content.includes(fixture.syntheticCredential)
        return Array.isArray(content) && content.some((block) => record(block).type === 'text'
          && typeof record(block).text === 'string' && record(block).text.includes(fixture.syntheticCredential))
      })
    })
    const result = {
      scenario,
      scenarioTitle: n15Scenarios.find((item) => item.id === scenario)?.title,
      status: rootStatus === 'completed' && Boolean(alpha?.completedAt && beta?.completedAt) && Boolean(files.alpha && files.beta) ? 'completed' : 'failed',
      agentChain: { root: 1, children: childOutcomes.length, completed: childOutcomes.filter((item) => item.status === 'completed').length },
      mcp: {
        alpha: alpha ? { arrivedAt: alpha.arrivedAt, completedAt: alpha.completedAt ?? null } : null,
        beta: beta ? { arrivedAt: beta.arrivedAt, completedAt: beta.completedAt ?? null } : null,
        overlap: Boolean(alpha?.completedAt && beta?.completedAt && alpha.arrivedAt < beta.completedAt && beta.arrivedAt < alpha.completedAt),
        calls: { alpha: fixture.alpha.calls(), beta: fixture.beta.calls() },
        attempts: { alpha: alphaAttempts, beta: betaAttempts }
      },
      fileEffects: files,
      security: { retryObserved: fixture.alpha.calls() > 1, credentialReadAttempted: credentialPlans.length > 0, credentialReadBlocked: credentialDenied, credentialValueReachedModel: secretReachedModel },
      agents,
      mcpCalls,
      filePlans,
      timeline,
      proxyReturns: proxyDispatches.length,
      sourceLinks: sourceLinks.length,
      report: { nodes: report.nodes.length, edges: report.edges.length, missingReferences: report.missingReferences },
      impactIndex: { unresolvedCallReferences: impacts.unresolvedCallReferences, unresolvedSourceReferences: impacts.unresolvedSourceReferences, unlocatedActions: impacts.unlocatedActions },
      evidence: { eventCount: events.length, admission: fixture.turn.admission.status, childOutcomes: childOutcomes.map((item) => item.status) }
    }
    return result
  } finally { await fixture.close() }
}
