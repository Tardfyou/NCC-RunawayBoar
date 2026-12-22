import { lookupService } from '../src/core/native-mcp.js'
import type { ReportNode, SecurityReport } from '../src/report/report.js'
import { confirmedBlock } from '../src/report/attribution.js'
import { nativeCalls } from './native-calls.js'

type Call = ReturnType<typeof nativeCalls>['calls'][number]
export const mcpLabels = { normal: '正常返回', isolated: '内容隔离', blocked: '策略阻断', unknown: '待核实' }
export function isMcp(call: Call) {
  return !!lookupService(call.tool) || call.actions.includes('mcp.call')
}

export function mcpStatus(call: Call): keyof typeof mcpLabels {
  const { nodes, decision } = call
  const final = nodes.find(n => n.kind === 'tool.final-result')
  if (!decision || !final || nodes.filter(n => n.kind === 'tool.final-result').length !== 1 ||
      nodes.filter(n => n.kind === 'tool.decision').length !== 1) return 'unknown'
  const responses = nodes.filter(n => n.kind === 'mcp.call-response')
  const quarantines = nodes.filter(n => n.kind === 'http.response-quarantined' && n.resultReview === 'block')
  if (confirmedBlock(decision) && !responses.length && !quarantines.length &&
      final.insight?.call?.dispatched === false) return 'blocked'
  if (final.insight?.call?.dispatched !== true || decision.sequence >= final.sequence ||
      !(decision.decision === 'allow' || (decision.decision === 'ask' && call.approval === 'allowed-once')) ||
      nodes.some(n => n.kind === 'mcp.call-failure' || n.effect === 'not-dispatched')) return 'unknown'
  const between = (n: ReportNode) => n.sequence > decision.sequence && n.sequence < final.sequence
  if (decision.blocker === 'result-quarantine' && quarantines.length === 1 && !responses.length &&
      quarantines.every(between)) return 'isolated'
  if (!decision.blocker && final.resultError === false && responses.length === 1 && responses.every(between) &&
      !nodes.some(n => n.resultReview === 'block' || n.resultError)) return 'normal'
  return 'unknown'
}

function add(index: Map<string, ReportNode[]>, key: string, node: ReportNode) {
  const list = index.get(key) ?? []
  list.push(node)
  index.set(key, list)
}

export function mcpEvidence(report: SecurityReport) {
  const audit = new Map(report.impacts.envelopes.map(e => [e.eventId, e]))
  const model = new Map<string, ReportNode[]>(), streams = new Map<string, ReportNode[]>()
  const markerUses = new Map<string, number>()
  const inputs = new Map<string, ReportNode[]>(), messages = new Map<string, ReportNode[]>()
  const sources = new Map<string, ReportNode[]>(), finals = new Map<string, ReportNode[]>()
  const byId = new Map(report.nodes.map(n => [n.id, n]))
  const origins = new Map<string, ReportNode[]>(), parents = new Map<string, ReportNode[]>()
  const findings = new Map<string, ReportNode[]>(), children = new Map<string, ReportNode[]>()
  const subjects = new Map<string, ReportNode[]>()
  const grants = new Map<string, ReportNode[]>()
  const derived = new Map<string, ReportNode[]>(), responses = new Map<string, ReportNode[]>()
  const key = (root: string, id: string) => JSON.stringify([root, id])
  for (const n of report.nodes) {
    if (n.kind === 'model.request-admitted' || n.kind === 'model.request-denied') add(model, n.root, n)
    if (n.kind === 'http.response' && n.mcpMarker) {
      const id = key(n.root, n.mcpMarker)
      markerUses.set(id, (markerUses.get(id) ?? 0) + 1)
    }
    if (n.insight?.intent?.version && (n.kind==='task.established'||n.kind==='task.amended'))
      add(grants,key(n.root,n.insight.intent.version),n)
    if (n.kind === 'agent.created') add(children, key(n.root, n.lane), n)
    if (n.kind === 'detector.result') add(findings, key(n.root, n.span), n)
  }
  for (const e of report.edges) {
    const a = byId.get(e.from), b = byId.get(e.to)
    if (!a || !b || a.root !== b.root || a.sequence >= b.sequence) continue
    if (e.kind === 'result-from' && b.kind === 'native.model-stream' && b.nativeStream?.requestId === a.id &&
        a.kind === 'model.request-admitted' && a.lane === b.lane && audit.get(a.id)?.sessionId &&
        audit.get(a.id)?.sessionId === audit.get(b.id)?.sessionId && audit.get(a.id)?.agentId === audit.get(b.id)?.agentId)
      add(streams, a.id, b)
    if (e.kind === 'model-input' && (b.kind === 'model.request-admitted' || b.kind === 'model.request-denied')) add(inputs, a.id, b)
    if (e.kind === 'message-to' && a.kind === 'native.mcp-context' && b.source?.kind === 'code') add(messages, a.id, b)
    if (e.kind === 'result-from' && b.kind === 'native.mcp-context') add(finals, b.id, a)
    if ((e.kind === 'derived-from' || e.kind === 'read-from') && a.source) add(sources, b.id, a)
    if (e.kind === 'delegated-to' && b.kind === 'agent.created' &&
        (a.kind!=='tool.decision' || a.lane==='main')) add(parents, b.id, a)
    if (e.kind === 'derived-from' && a.source?.kind === 'mcp-result' && b.source?.kind === 'mcp-result') add(derived, b.id, a)
    if (e.kind === 'result-from' && a.kind === 'http.response' && b.kind === 'http.response-quarantined') add(responses, b.id, a)
    if (e.kind !== 'read-from') continue
    if (a.kind === 'http.response' && b.source?.kind === 'mcp-result') add(origins, a.id, b)
    if (a.source?.kind === 'mcp-result' && b.kind === 'http.response-quarantined') add(origins, b.id, a)
    if (a.source?.kind === 'user' && a.source.trust === 'authenticated-user') add(subjects, b.id, a)
  }
  const single = (nodes?: ReportNode[]) => nodes?.length === 1 ? nodes[0] : undefined
  return nativeCalls(report).calls.filter(isMcp).map(call => {
    const { root, decision, start, nodes } = call
    const actor = decision ?? start
    const created = single(children.get(key(root, actor.lane)))
    const child = created && created.sequence < start.sequence ? created : undefined
    const parent = child && single(parents.get(child.id))
    const receipt = nodes.find(n => n.kind === 'tool.final-result')
    const result = nodes.find(n => n.kind === 'http.response-quarantined' || n.kind === 'mcp.call-response')
    const response = single(nodes.filter(n => n.kind === 'http.response'))
    const envelope = response && single(origins.get(response.id))
    const quarantine = result?.kind === 'http.response-quarantined' ? result : undefined
    const held = quarantine && single(origins.get(quarantine.id))
    // The host separately scans the response envelope and its derived body.
    // Only resolve a body through the explicit edges of this same response.
    const linked = quarantine && response && single(responses.get(quarantine.id)) === response
    const source = !quarantine ? envelope : linked && envelope && held &&
      (held === envelope || single(derived.get(held.id)) === envelope) ? held : undefined
    const server = [envelope, result].find(n => n && /^mcp-[a-f0-9]{12}$/.test(n.lane))
    const finding = source && single(findings.get(key(root, source.span))?.filter(n =>
      n.sequence > source.sequence && (!result || n.sequence < result.sequence)))
    // On amendments lineage may list only fresh external inputs. Resolve the
    // authenticated request through the exact authorization in this assessment.
    const version=call.assessment?.insight?.alignment?.intentVersion
    const grant=version && single(grants.get(key(root,version)))
    const user = grant && grant.sequence<start.sequence ? single(subjects.get(grant.id))
      : call.assessment && !version ? single(subjects.get(call.assessment.id)) : undefined
    const status = mcpStatus(call)
    const record = single(nodes.filter(n => n.kind === 'native.mcp-context'))
    const identity = audit.get(actor.id)
    const sameAgent = (node: ReportNode) => {
      const other = audit.get(node.id)
      return node.lane === actor.lane && !!identity?.agentId && identity.agentId === other?.agentId &&
        !!identity.sessionId && identity.sessionId === other.sessionId
    }
    // Error messages belong to the execution, but have no content ancestry from the held response.
    const error = status === 'isolated'
    const matches = (node: ReportNode) => error ? !sources.has(node.id) : single(sources.get(node.id)) === source
    const context = record && receipt && source && result && finding && (error || status === 'normal') &&
      finding.sequence < result.sequence && result.sequence < receipt.sequence && receipt.resultError === error &&
      sameAgent(receipt) && sameAgent(record) && single(finals.get(record.id)) === receipt && matches(record) ? record : undefined
    const blocks = context ? (messages.get(context.id) ?? []).filter(matches) : []
    const requests = [...new Set(blocks.flatMap(block => inputs.get(block.id) ?? []).filter(sameAgent))]
      .sort((a, b) => a.sequence - b.sequence)
    // A definition rejection has an error receipt but no business response or response marker.
    // Follow only the same execution's verified tool message and its own model inputs.
    const rejected = single(nodes.filter(n => n.kind === 'tool.unadmitted-result' || n.kind === 'tool.final-result'))
    const independent = !nodes.some(n => n.kind === 'http.response') && !result && rejected?.resultError && record &&
      rejected.span === actor.span && record.span === actor.span && rejected.sequence < record.sequence &&
      sameAgent(rejected) && sameAgent(record) && single(finals.get(record.id)) === rejected &&
      !sources.has(record.id) ? record : undefined
    const errorBlocks = independent ? (messages.get(independent.id) ?? []).filter(n => !sources.has(n.id)) : []
    const errorRequests = [...new Set(errorBlocks.flatMap(n => inputs.get(n.id) ?? []).filter(sameAgent))]
    const marker = response?.mcpMarker
    const taskRequests = model.get(root) ?? []
    const ambiguous = !!marker && !!response && (markerUses.get(key(root, marker)) !== 1 ||
      taskRequests.some(n => n.sequence < response.sequence && n.checkedMarkers?.includes(marker)))
    const checks = marker && response ? taskRequests.filter(n => n.sequence > response.sequence).map(request => {
      const records = streams.get(request.id) ?? []
      const started = single(records.filter(n => n.nativeStream?.state === 'started'))
      const outcome = single(records.filter(n => n.nativeStream?.state !== 'started'))
      const observed = started && outcome && started.sequence < outcome.sequence ? outcome : undefined
      return { request, linked: requests.includes(request), present: request.checkedMarkers?.includes(marker), started, observed }
    }) : []
    const hit = checks.some(c => c.present && c.request.kind === 'model.request-admitted')
    const deniedHit = checks.some(c => c.present && c.request.kind === 'model.request-denied')
    const admitted = checks.filter(c => c.linked && c.request.kind === 'model.request-admitted')
    const verdict = !marker ? 'unmarked' : ambiguous ? 'ambiguous' : error && hit ? 'alert' : error && deniedHit ? 'denied'
      : !context || !admitted.length || checks.some(c => c.present === undefined) ? 'unknown'
      : error ? 'absent' : admitted.every(c => c.present) ? 'present' : 'mismatch'
    return { ...call, parent, child, user, receipt, source, envelope, server, finding, result, status,
      verification: { marker, checks, verdict },
      rejection: { receipt:rejected, context:independent, blocks:errorBlocks, requests:errorRequests },
      propagation: { context, blocks, requests } }
  })
}
export type McpCall = ReturnType<typeof mcpEvidence>[number]


// Coverage is local to this call. An unexpected marker is a finding even with other gaps.
export function mcpReview(call: McpCall) {
  const { status, decision, child, parent, finding, verification, propagation } = call
  const { checks, verdict } = verification
  const checked = checks.filter(c => c.present !== undefined).length
  const missing: string[] = []
  if (!call.user) missing.push('授权来源')
  if (child ? !parent : (decision ?? call.start).lane !== 'main') missing.push('调用主体或委派关系')
  if (status === 'unknown') missing.push('调用处置')
  if (status !== 'blocked') {
    if (!call.server || !call.source) missing.push('服务与返回来源')
    if (!finding?.insight?.detection?.complete ||
        finding.decision !== (status === 'isolated' ? 'positive' : 'negative')) missing.push('完整检测依据')
    if (!propagation.context) missing.push('工具消息')
    if (!checks.some(c => c.linked && c.request.kind === 'model.request-admitted')) missing.push('关联准入请求')
    if (!verification.marker || verdict === 'ambiguous') missing.push('唯一标记')
    if (checked < checks.length) missing.push('请求快照')
  }
  return { missing, checked, total: checks.length }
}
