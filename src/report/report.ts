import { allFields } from '../core/policy-fields.js'
import type { Decision } from '../core/types.js'
import { createHash, randomUUID } from 'node:crypto'
import { reportCss, reportScript } from './ui-assets.js'
import { projectInsight, type ReportInsight } from './insight.js'
import { DataFlowLedger } from '../core/dataflow.js'
import { digestJson } from '../core/identity.js'
import { evidenceEvent, type EvidenceEntry, type EvidenceEvent, type EvidenceReceipt } from '../evidence/store.js'
import { projectImpactIndex, type ImpactIndex } from '../evidence/impacts.js'

interface EvidenceReader { append(event: EvidenceEvent): EvidenceReceipt; readAll(): readonly EvidenceEvent[]; readEntries?(query: { traceId: string }): readonly EvidenceEntry[] }
export interface ReportNode {
  readonly policyExplanation?: {
    readonly baseDecision: 'allow' | 'ask' | 'deny' | null
    readonly baseRisk: 'low' | 'medium' | 'high' | 'critical' | null
    readonly reviewedDecision: 'allow' | 'ask' | 'deny' | null
    readonly reviewedRisk: 'low' | 'medium' | 'high' | 'critical' | null
    readonly policyVersion: string | null
    readonly priorCalls: number | null
    readonly approval: 'allowed-once' | 'rejected' | 'cancelled' | 'unavailable' | null
    readonly dynamicReasons: readonly string[]
    readonly truncated: boolean
    readonly dispatchRecorded: boolean | null
    readonly matches: Decision['matches']
    readonly unknownFields: readonly string[]
  } | undefined
  readonly resultReview?: 'accept' | 'block' | undefined
  readonly insight?: ReportInsight | undefined
  readonly id: string; readonly sequence: number; readonly time: string; readonly root: string; readonly lane: string; readonly kind: string
  readonly span: string; readonly decision: string | null; readonly risk: string | null; readonly effect: string | null
  readonly blocker: 'policy' | 'model-boundary' | 'executor' | 'transport' | 'base-sandbox' | 'unknown' | null
  readonly source: { readonly id: string; readonly kind: string; readonly trust: 'authenticated-user' | 'external' | 'derived' | 'unknown'; readonly locatorDigest: string; readonly contentDigest: string; readonly preview: string | null; readonly previewTruncated: boolean; readonly ranges: readonly { startByte: number; endByte: number }[] } | null
}
export interface ReportTokenSource {
  readonly sourceId: string | null
  readonly kind: string
  readonly role: string
  readonly blockIndex: number | null
  readonly sourceStartByte: number
  readonly sourceEndByte: number
}
export interface ReportToken {
  readonly tokenIndex: number
  readonly tokenId: number
  readonly fieldStartByte: number
  readonly fieldEndByte: number
  readonly sources: readonly ReportTokenSource[]
}
export interface ReportTokenMapping {
  readonly nodeId: string
  readonly status: 'reference-only'
  readonly tokenizerId: string
  readonly revision: string
  readonly tokenizerSha256: string
  readonly coordinateSystem: string
  readonly onlineEquivalence: 'unverified'
  readonly fields: readonly {
    readonly requestMessageIndex: number
    readonly field: 'content' | 'reasoning_content'
    readonly fieldByteLength: number
    readonly tokens: readonly ReportToken[]
  }[]
}
export interface ReportModelSummary {
  readonly execution: 'live' | 'scripted' | 'unknown'
  readonly provider: string | null
  readonly model: string | null
  readonly adapter: 'pinned-chat' | 'trusted-host-adapter' | 'unknown'
  readonly endpointDigest: string | null
  readonly routeVersion: string | null
  readonly protocol: string | null
  readonly requestCount: number
  readonly admittedRequests: number
  readonly deniedRequests: number
  readonly requestLimit: number | null
  readonly maxOutputTokens: number | null
  readonly recipientAllowSensitive: boolean | null
  readonly networkMode: string | null
  readonly toolCount: number
  readonly mcpCount: number
  readonly transportDispatches: number
  readonly transportResponses: number
  readonly transportFailures: number
  readonly usage: {
    readonly status: 'observed' | 'unavailable'
    readonly promptTokens: number | null
    readonly completionTokens: number | null
    readonly totalTokens: number | null
  }
  readonly tokenizer: {
    readonly status: 'reference-only' | 'not-recorded'
    readonly tokenizerId: string | null
    readonly revision: string | null
    readonly onlineEquivalence: 'unverified'
  }
}
export interface ReportEdge { readonly from: string; readonly to: string; readonly kind: 'recorded-after' | 'derived-from' | 'read-from' | 'model-input' | 'same-call' | 'called' | 'delegated-to' | 'message-to' | 'result-from' | 'dispatch-failed' }
export interface SecurityReport {
  readonly schemaVersion: 1; readonly generatedAt: string; readonly nodes: readonly ReportNode[]; readonly edges: readonly ReportEdge[]
  readonly missingReferences: number; readonly textRedaction: string; readonly tokenMapping: string; readonly impacts: ImpactIndex
  readonly tokenMappings: readonly ReportTokenMapping[]
  readonly model?: ReportModelSummary | undefined
}
type RecordValue = Record<string, unknown>
const object = (value: unknown): RecordValue => value && typeof value === 'object' && !Array.isArray(value) ? value as RecordValue : {}
const string = (value: unknown): string | null => typeof value === 'string' ? value : null
const decisionKind = (v: unknown) => v === 'allow' || v === 'ask' || v === 'deny' ? v : null
const riskLevel = (v: unknown) => v === 'low' || v === 'medium' || v === 'high' || v === 'critical' ? v : null
const policyId = (v: unknown) => typeof v === 'string' && /^[a-z][a-z0-9-]{0,127}$/u.test(v) ? v : null
const receiptKey = (e: EvidenceEvent) => JSON.stringify([e.traceId, e.spanId, object(e.data).callId ?? null, e.kind.startsWith('http.')])
type Explanation = NonNullable<ReportNode['policyExplanation']>
function policyReceipts(events: readonly EvidenceEvent[]) {
  const pending = new Map<string, string>()
  const receipts = new Map<string, { approval: Explanation['approval']; dispatchRecorded: boolean | null }>()
  for (const event of events) {
    if (event.kind === 'tool.decision' || event.kind === 'http.hop-decision') {
      pending.set(receiptKey(event), event.eventId)
      receipts.set(event.eventId, { approval: null, dispatchRecorded: null })
      continue
    }
    if (!['tool.final-result', 'tool.approval-outcome', 'http.hop-approval', 'http.dispatch'].includes(event.kind)) continue
    const key = receiptKey(event), receipt = receipts.get(pending.get(key) ?? '')
    if (!receipt) continue
    const value = object(event.data), payload = event.kind.startsWith('http.') ? value : object(value.data)
    if (event.kind === 'tool.final-result' || event.kind === 'http.dispatch') {
      receipt.dispatchRecorded = event.kind === 'http.dispatch' ? true : typeof payload.dispatched === 'boolean' ? payload.dispatched : null
      pending.delete(key)
    } else {
      const result = payload.outcome
      if (result === 'allowed-once' || result === 'rejected' || result === 'cancelled' || result === 'unavailable') receipt.approval = result
    }
  }
  return receipts
}
// Withhold an entire original preview, preserving honest byte coordinates rather than rewriting text.
const localPath = (value: string): boolean => /(?:^|[\s"'`(=:>])\/(?!\/)[\p{L}\p{N}_.-]+(?:\/|$|[\s"'`)\\<])|\b[A-Za-z]:\\/u.test(value)

// A plan preview needs both an observed-plan receipt and the exact visible assistant
// text from a fully inspected, admitted request. Never export other message blocks.
function publicPlanVersions(events: readonly EvidenceEvent[]): Map<string, string> {
  const versions = new Map<string, string>()
  for (const event of events) {
    if (event.kind !== 'model.request-admitted') continue
    const value = object(event.data), inspection = object(value.data), messages = object(value.snapshot).messages
    if (inspection.complete !== true || inspection.classification !== 'public' || !Array.isArray(messages)) continue
    for (const entry of messages) {
      const { role, id, content } = object(entry)
      if (role !== 'assistant' || typeof id !== 'string' || !Array.isArray(content)) continue
      const blocks = content.map(object)
      if (!blocks.some(block => block.type === 'tool-call')) continue
      const text = blocks.filter(block => block.type === 'text').map(block => string(block.text) ?? '').join('\n').trim()
      if (text && text.length <= 2048) versions.set(event.traceId + '\0' + digestJson({ messageId: id, text }), text)
    }
  }
  return versions
}

function safePlanText(text: string) {
  // Allow simple workspace-relative names, but withhold the entire plan on any
  // ambiguous local path, credential hint, URL or non-printing control.
  if (/[\\~@\p{Cc}\p{Cf}]|\.\.\/|(?<![.\w-])\/|:\/\/|(?:^|[^\w])\.(?!\/)[a-z]/iu.test(text)) return false
  return !/(?:password|secret|token|credential|api[_ -]?key|bearer|private key|密钥|密码|口令|令牌|凭据|[a-z0-9_-]{28,})/iu.test(text)
}

function projectModelSummary(events: readonly EvidenceEvent[], tokenMappings: readonly ReportTokenMapping[]): ReportModelSummary | undefined {
  const started = events.findLast((event) => event.kind === 'profile.started')
  const profile = started ? object(started.data) : {}
  const transport = object(profile.modelTransport)
  const budget = object(profile.modelBudget)
  const requests = events.filter((event) => event.kind === 'model.request-admitted' || event.kind === 'model.request-denied')
  const admittedRequests = requests.filter((event) => event.kind === 'model.request-admitted').length
  const deniedRequests = requests.length - admittedRequests
  const dispatches = events.filter((event) => event.kind === 'model.transport-dispatch').length
  const responses = events.filter((event) => event.kind === 'model.transport-response')
  const responseBodies = responses.flatMap((event) => {
    const body = object(event.data).body
    if (typeof body !== 'string') return [body]
    try { return [JSON.parse(body) as unknown] } catch { return [] }
  })
  const usages = responseBodies.map((body) => object(object(body).usage)).filter((usage) =>
    Number.isSafeInteger(usage.prompt_tokens) && Number.isSafeInteger(usage.completion_tokens)
  )
  const promptTokens = usages.reduce((sum, usage) => sum + Number(usage.prompt_tokens), 0)
  const completionTokens = usages.reduce((sum, usage) => sum + Number(usage.completion_tokens), 0)
  const totalTokens = usages.length ? promptTokens + completionTokens : null
  const adapter = typeof profile.modelTransport === 'string' ? 'trusted-host-adapter' : transport.endpoint ? 'pinned-chat' : 'unknown'
  const firstMapping = tokenMappings[0]
  const executionValue = string(profile.modelExecution)
  const execution: ReportModelSummary['execution'] = executionValue === 'live' || executionValue === 'scripted'
    ? executionValue
    : typeof profile.provider === 'string' && /(?:script|fixture|demo|synthetic)/iu.test(profile.provider + ' ' + String(profile.model))
      ? 'scripted'
      : 'unknown'
  return {
    execution,
    provider: string(profile.provider), model: string(profile.model), adapter,
    endpointDigest: typeof transport.endpoint === 'string' ? digestJson(transport.endpoint) : null,
    routeVersion: string(transport.routeVersion), protocol: string(transport.protocol),
    requestCount: requests.length, admittedRequests, deniedRequests,
    requestLimit: Number.isSafeInteger(budget.maxModelRequests) ? Number(budget.maxModelRequests) : null,
    maxOutputTokens: Number.isSafeInteger(budget.maxOutputTokens) ? Number(budget.maxOutputTokens) : null,
    recipientAllowSensitive: typeof object(profile.recipient).allowSensitive === 'boolean' ? Boolean(object(profile.recipient).allowSensitive) : null,
    networkMode: string(profile.network), toolCount: Array.isArray(profile.tools) ? profile.tools.length : 0,
    mcpCount: Array.isArray(profile.mcp) ? profile.mcp.length : 0,
    transportDispatches: dispatches, transportResponses: responses.length,
    transportFailures: Math.max(0, dispatches - responses.length),
    usage: { status: usages.length ? 'observed' : 'unavailable', promptTokens: usages.length ? promptTokens : null, completionTokens: usages.length ? completionTokens : null, totalTokens },
    tokenizer: { status: firstMapping ? 'reference-only' : 'not-recorded', tokenizerId: firstMapping?.tokenizerId ?? null, revision: firstMapping?.revision ?? null, onlineEquivalence: 'unverified' }
  }
}

/** Uses durable source IDs and call identities for causes; recording order is separately labelled, never an inferred cause. */
export function projectReport(events: readonly EvidenceEvent[]): SecurityReport {
  if (events.length > 10_000) throw new Error('Report exceeds its event budget; select a bounded trace before exporting')
  const impacts = projectImpactIndex(events.map((event, index) => ({ event, sequence: index + 1, hash: '' })), 'input-order')
  const envelopes = new Map(impacts.envelopes.map(envelope => [envelope.eventId, envelope]))
  const callAliases = new Map<string, Set<string>>(), spanAliases = new Map<string, Set<string>>()
  const canonicalActor = (root: string, actor: string) => actor === root ? 'main' : actor
  const aliasKey = (root: string, call: string, actor: string | null = null, execution: string | null = null) => JSON.stringify([root, call, actor && canonicalActor(root, actor), execution])
  const spanKeyFor = (event: EvidenceEvent) => {
    const envelope = envelopes.get(event.eventId)!, value = object(event.data), binding = object(object(value.data).binding)
    if (envelope.callId) return envelope.callId
    // An unresolved tool receipt cannot inherit a neighboring execution's span.
    if (string(value.callId) || string(binding.callId) || event.kind === 'task.action') return null
    return JSON.stringify([event.traceId, event.spanId])
  }
  for (const event of events) {
    const envelope = envelopes.get(event.eventId)!, value = object(event.data), binding = object(object(value.data).binding)
    const call = string(value.callId) ?? string(binding.callId) ?? (event.kind === 'task.action' ? string(object(value.action).callId) : null)
    if (call && envelope.callId) {
      const actor = event.kind === 'agent.created' ? string(value.parentAgentId) : string(value.agentId) ?? string(object(value.action).agentId)
      const execution = string(value.executionId) ?? string(object(value.action).executionId)
      for (const key of [aliasKey(event.traceId, call), aliasKey(event.traceId, call, actor), aliasKey(event.traceId, call, actor, execution)]) {
        const known = callAliases.get(key) ?? new Set<string>(); known.add(envelope.callId); callAliases.set(key, known)
      }
    }
    const key = spanKeyFor(event)
    if (key) { const alias = JSON.stringify([event.traceId, event.spanId]), known = spanAliases.get(alias) ?? new Set<string>(); known.add(key); spanAliases.set(alias, known) }
  }
  const unique = (values: Set<string> | undefined) => values?.size === 1 ? [...values][0] : undefined
  const sources = new Map<string, ReportNode>(), spans = new Map<string, string>(), calls = new Map<string, string>(), roots = new Map<string, string>()
  const nodes: ReportNode[] = [], edges: ReportEdge[] = [], tokenMappings: ReportTokenMapping[] = [], edgeKeys = new Set<string>()
  const ranges = new Map<string, { startByte: number; endByte: number }[]>()
  const publicTexts = new Map<string, Set<string>>()
  const admittedPlans = publicPlanVersions(events)
  const observedPlans = new Map<string, string>()
  const origins = new Map<string, { eventId: string; serverId: string | null }>()
  const agents = new Map<string, string>(), deliveries = new Map<string, string>(), messages = new Map<string, string>(), seen = new Map<string, string>()
  const rawSources = new Map<string, { sourceId: string; text: string }>()
  const memoryEntries = new Map<string, string | null>()
  let missingReferences = 0, previewBytes = 0
  const data = new DataFlowLedger({ append(event) { return { sequence: 1, eventId: event.eventId, hash: 'report-projection' } } })
  let restored = true
  try { data.restore(events) } catch { restored = false }
  for (const event of events) {
    if (event.kind === 'task.observed-plan') {
      const plan = object(object(event.data).plan)
      if (typeof plan.sourceId === 'string' && typeof plan.text === 'string')
        observedPlans.set(event.traceId + '\0' + plan.sourceId, plan.text)
    }
    if (event.kind === 'http.source-link') {
      const link = object(event.data)
      if (typeof link.sourceId === 'string' && typeof link.responseEventId === 'string') origins.set(event.traceId + '\0' + link.sourceId, { eventId: link.responseEventId, serverId: string(link.serverId) })
    }
    if (event.kind === 'context.source-link') {
      const link = object(event.data)
      if (typeof link.sourceId === 'string' && typeof link.readEventId === 'string') origins.set(event.traceId + '\0' + link.sourceId, { eventId: link.readEventId, serverId: null })
    }
    if (event.kind === 'data.observed' && typeof object(event.data).publicText === 'string') {
      const known = publicTexts.get(event.traceId) ?? new Set<string>()
      known.add(String(object(event.data).publicText)); publicTexts.set(event.traceId, known)
    }
    if (event.kind !== 'detector.result') continue
    const result = object(object(event.data).result)
    if (!Array.isArray(result.findings)) continue
    for (const finding of result.findings) for (const range of Array.isArray(object(finding).ranges) ? object(finding).ranges as unknown[] : []) {
      const item = object(range), sourceId = string(item.sourceId)
      if (!sourceId || !Number.isSafeInteger(item.startByte) || !Number.isSafeInteger(item.endByte) || Number(item.startByte) < 0 || Number(item.endByte) <= Number(item.startByte)) continue
      const existing = ranges.get(sourceId) ?? []
      if (existing.length < 128) existing.push({ startByte: Number(item.startByte), endByte: Number(item.endByte) })
      ranges.set(sourceId, existing)
    }
  }
  const edge = (from: string | undefined, to: string, kind: ReportEdge['kind']) => {
    if (!from) { missingReferences++; return }
    if (from === to) return
    const key = from + ':' + to + ':' + kind
    if (!edgeKeys.has(key)) { edges.push({ from, to, kind }); edgeKeys.add(key) }
  }
  const taskActions = new Map<string, number[]>()
  const receipts = policyReceipts(events)
  // Allow short policy prose only. Do not export arbitrary decision summaries or raw facts.
  function policyReason(trace: string, reason: unknown) {
    if (restored && typeof reason === 'string' && /^[\p{Script=Han}，。、“”（）；： A-Za-z]{1,256}$/u.test(reason)
      && safePlanText(reason)) {
      try {
        const check = data.inspect(trace, reason)
        if (check.complete && check.classification === 'public') return reason
      } catch { /* Unverified policy text stays private. */ }
    }
    return '说明已隐藏'
  }
  for (const [index, event] of events.entries()) {
    const value = object(event.data), nested = object(value.data), binding = object(nested.binding), source = event.kind === 'source.register' ? object(value.source) : {}
    const payload = event.kind === 'http.hop-decision' ? value : nested
    const decision = object(payload.decision), sourceId = string(source.sourceId)
    const context = object(payload.policyContext), receipt = receipts.get(event.eventId)
    const matches = Array.isArray(decision.matches) ? decision.matches : []
    const policyExplanation: Explanation | undefined = receipt ? {
      ...receipt,
      priorCalls: typeof context.priorCalls === 'number' && Number.isSafeInteger(context.priorCalls) && context.priorCalls >= 0 ? context.priorCalls : null,
      baseDecision: decisionKind(context.baseDecision),
      baseRisk: riskLevel(context.baseRisk),
      reviewedDecision: decisionKind(context.reviewedDecision),
      reviewedRisk: riskLevel(context.reviewedRisk),
      policyVersion: typeof decision.policyVersion === 'string' && /^[a-f0-9]{64}$/u.test(decision.policyVersion) ? decision.policyVersion : null,
      dynamicReasons: Array.isArray(decision.dynamicReasons) ? decision.dynamicReasons.slice(0, 16).map(r => policyReason(event.traceId, r)) : [],
      truncated: matches.length > 64,
      matches: matches.slice(-64).map(raw => {
        const match = object(raw)
        return { policyId: policyId(match.policyId) ?? 'unknown', branchId: policyId(match.branchId) ?? 'unknown',
          reason: policyReason(event.traceId, match.reason),
          ...(Array.isArray(match.basis) ? { basis: [...new Set<string>(match.basis.filter(
            (key): key is string => typeof key === 'string' && allFields.some(field => field === key)
          ))] } : {}),
          ...(typeof match.actionIndex === 'number' && Number.isSafeInteger(match.actionIndex) && match.actionIndex >= 0
            ? { actionIndex: match.actionIndex } : {}),
          ...(typeof match.raisedDecision === 'boolean' ? { raisedDecision: match.raisedDecision } : {}),
          ...(typeof match.raisedRisk === 'boolean' ? { raisedRisk: match.raisedRisk } : {}) }
      }),
      unknownFields: Array.isArray(decision.unknownFields) ? allFields.filter(field => (decision.unknownFields as unknown[]).includes(field)) : [],
    } : undefined
    const origin = sourceId ? origins.get(event.traceId + '\0' + sourceId) : undefined
    let preview: string | null = null, previewTruncated = false
    if (sourceId && typeof source.text === 'string' && !localPath(source.text) && restored && previewBytes < 2_097_152 &&
        (source.kind === 'assistant-plan'
          ? safePlanText(source.text) && observedPlans.get(event.traceId + '\0' + sourceId) === source.text &&
            admittedPlans.get(event.traceId + '\0' + source.version) === source.text
          : publicTexts.get(event.traceId)?.has(source.text))) {
      try {
        const inspection = data.inspect(event.traceId, source.text)
        if (inspection.complete && inspection.classification === 'public') {
          // Limit by code points, preserving exact original prefix bytes and recording that it is a preview.
          const characters = [...source.text]; preview = characters.slice(0, 2048).join(''); previewTruncated = characters.length > 2048
          previewBytes += Buffer.byteLength(preview)
        }
      } catch { /* A root that cannot be reconstructed has no exported plaintext. */ }
    }
    const insight = projectInsight(event, rawSources.get(event.traceId + '\0' + event.spanId))
    if (event.kind === 'task.action') {
      const indices = taskActions.get(event.traceId) ?? []
      indices.push(index)
      taskActions.set(event.traceId, indices)
    }
    const semantic = insight?.alignment?.semantic
    if (semantic?.behavior) {
      const result = object(value.result), snapshot = object(result.semantic)
      const prior = object(snapshot.inference).priorReadIndex
      if (typeof prior === 'number') {
        const indices = taskActions.get(event.traceId)
        const position = indices?.[prior]
        const record = position === undefined ? {} : object(object(events[position]?.data).action)
        const read = Array.isArray(record.actions) && record.actions.length === 1 ? object(record.actions[0]) : {}
        const actions = object(snapshot.request).actions
        if (position !== undefined && indices?.length === result.historyRecordsExamined &&
          record.stage === 'observed' && record.intentVersion === result.intentVersion &&
          record.agentId === object(result.observedPlan).agentId && read.action === 'fs.read' &&
          typeof read.target === 'string' && Array.isArray(actions) && actions.length === 1 &&
          digestJson(read.target) === object(actions[0]).targetDigest) {
          semantic.priorReadSequence = position + 1
        } else {
          // A partial report cannot establish the earlier read.
          delete semantic.behavior
          semantic.inference = 'insufficient'
        }
      }
    }
    const blocker: ReportNode['blocker'] = policyExplanation && decision.decision === 'deny'
      ? 'policy'
      : event.kind === 'model.request-denied' || event.kind === 'model.wire-denied'
        ? 'model-boundary'
        : event.kind === 'tool.admission-error' || event.kind === 'host.prepare-error' || event.kind === 'tool.unadmitted-result'
          ? 'executor'
          : event.kind === 'mcp.call-failure' || event.kind === 'mcp.control-failure' || event.kind === 'model.transport-failure'
            ? 'transport'
            : event.kind === 'eval.base-denied'
              ? 'base-sandbox'
              : (event.kind === 'tool.approval' && String(value.outcome ?? '').toLowerCase().includes('deny') ? 'policy' : null)
    const review = object(nested.inspection).decision
    const isResultReview = event.kind === 'tool.result-inspection' || event.kind === 'tool.post-inspection'
    const node: ReportNode = {
      ...(event.kind === 'http.response-quarantined' ? { resultReview: 'block' as const } : {}),
      ...(isResultReview && (review === 'accept' || review === 'block') ? { resultReview: review } : {}),
      ...(insight ? { insight } : {}),
      id: event.eventId, sequence: index + 1, time: event.time, root: 'trace-' + digestJson(event.traceId).slice(0, 16),
      lane: origin?.serverId ? 'mcp-' + digestJson(origin.serverId).slice(0, 12)
        : event.kind.startsWith('mcp.proxy-') && typeof value.proxyId === 'string' ? 'mcp-proxy-' + digestJson(value.proxyId).slice(0, 12)
        : event.kind.startsWith('mcp.') && typeof value.serverId === 'string' ? 'mcp-' + digestJson(value.serverId).slice(0, 12)
        : typeof value.agentId === 'string' ? value.agentId === 'main' ? 'main' : 'agent-' + digestJson(value.agentId).slice(0, 12)
        : event.kind.startsWith('http.') ? 'http-executor' : event.kind.startsWith('model.') ? 'model-route' : event.kind.startsWith('memory.') ? 'memory' : 'host',
      kind: event.kind, span: envelopes.get(event.eventId)?.callId ?? digestJson([event.traceId, event.spanId]),
      decision: decisionKind(decision.decision) ?? (event.kind === 'detector.result' ? string(object(value.result).outcome) : null),
      risk: riskLevel(decision.risk),
      effect: ['unknown', 'not-dispatched', 'requires-independent-observation'].includes(String(nested.effect)) ? String(nested.effect)
        : value.outcome === 'unknown' ? 'unknown' : null,
      blocker,
      ...(policyExplanation ? { policyExplanation } : {}),
      source: sourceId ? { id: sourceId, kind: string(source.kind) ?? 'unknown', trust: ['authenticated-user', 'external', 'derived', 'unknown'].includes(String(source.trust)) ? String(source.trust) as 'authenticated-user' | 'external' | 'derived' | 'unknown' : 'unknown', locatorDigest: digestJson(source.locator ?? null), contentDigest: string(source.digest) ?? 'unknown', preview, previewTruncated, ranges: ranges.get(sourceId) ?? [] } : null,
    }
    if (event.kind === 'model.wire-admitted') {
      const map = object(value.localReferenceTokenMap)
      const fields = Array.isArray(map.fields) ? map.fields : []
      const safeFields = fields.slice(0, 256).flatMap((field): ReportTokenMapping['fields'][number][] => {
        const item = object(field), rawTokens = Array.isArray(item.tokens) ? item.tokens : []
        if (!Number.isSafeInteger(item.requestMessageIndex) || !['content', 'reasoning_content'].includes(String(item.field)) || !Number.isSafeInteger(item.fieldByteLength)) return []
        const tokens = rawTokens.slice(0, 100_000).flatMap((raw): ReportToken[] => {
          const token = object(raw)
          if (![token.tokenIndex, token.tokenId, token.fieldStartByte, token.fieldEndByte].every(Number.isSafeInteger) || Number(token.fieldStartByte) < 0 || Number(token.fieldEndByte) <= Number(token.fieldStartByte)) return []
          const sources = (Array.isArray(token.sources) ? token.sources : []).slice(0, 16).flatMap((rawSource): ReportTokenSource[] => {
            const source = object(rawSource), origin = object(source.source)
            if (!Number.isSafeInteger(source.sourceStartByte) || !Number.isSafeInteger(source.sourceEndByte)) return []
            return [{ sourceId: string(origin.sourceId), kind: string(origin.kind) ?? 'unknown', role: string(origin.role) ?? 'unknown', blockIndex: Number.isSafeInteger(origin.blockIndex) ? Number(origin.blockIndex) : null, sourceStartByte: Number(source.sourceStartByte), sourceEndByte: Number(source.sourceEndByte) }]
          })
          return [{ tokenIndex: Number(token.tokenIndex), tokenId: Number(token.tokenId), fieldStartByte: Number(token.fieldStartByte), fieldEndByte: Number(token.fieldEndByte), sources }]
        })
        return [{ requestMessageIndex: Number(item.requestMessageIndex), field: String(item.field) as 'content' | 'reasoning_content', fieldByteLength: Number(item.fieldByteLength), tokens }]
      })
      if (safeFields.length && string(map.tokenizerId) && string(map.revision) && string(map.tokenizerSha256)) {
        tokenMappings.push({ nodeId: node.id, status: 'reference-only', tokenizerId: String(map.tokenizerId), revision: String(map.revision), tokenizerSha256: String(map.tokenizerSha256), coordinateSystem: string(map.coordinateSystem) ?? 'unknown', onlineEquivalence: 'unverified', fields: safeFields })
      }
    }
    // Every edge points from an already materialized event to this event: repeated agent entities cannot create a cycle.
    const previousRoot = roots.get(event.traceId)
    if (previousRoot) edge(previousRoot, node.id, 'recorded-after')
    const spanKey = spanKeyFor(event), previousSpan = spanKey ? spans.get(spanKey) : undefined
    if (previousSpan) edge(previousSpan, node.id, 'same-call')
    if (event.kind === 'mcp.call-failure' || event.kind === 'mcp.control-failure') {
      const dispatchEventId = string(value.dispatchEventId)
      edge(dispatchEventId && seen.get(dispatchEventId) === event.traceId ? dispatchEventId : undefined, node.id, 'dispatch-failed')
    }
    if (event.parentSpanId) {
      const parent = unique(spanAliases.get(JSON.stringify([event.traceId, event.parentSpanId])))
      edge(parent ? spans.get(parent) : undefined, node.id, 'called')
    }
    const sourceKey = (id: string) => event.traceId + '\0' + id
    if (event.kind === 'http.response-quarantined') {
      edge(sources.get(sourceKey(String(value.sourceId)))?.id, node.id, 'read-from')
      const responseId = string(value.responseEventId)
      edge(responseId && seen.get(responseId) === event.traceId ? responseId : undefined, node.id, 'result-from')
    }
    if (sourceId) {
      if (origin) edge(seen.get(origin.eventId) === event.traceId ? origin.eventId : undefined, node.id, 'read-from')
      for (const parent of Array.isArray(source.parents) ? source.parents : []) if (typeof parent === 'string') {
        edge(sources.get(sourceKey(parent))?.id, node.id, 'derived-from')
        if (deliveries.has(sourceKey(parent))) edge(deliveries.get(sourceKey(parent)), node.id, 'message-to')
      }
    }
    if (event.kind === 'task.established' || event.kind === 'task.amended') {
      const intent = object(value.intent), authority = sources.get(sourceKey(String(intent.authorizationSourceId)))
      if (authority) edge(authority.id, node.id, 'read-from')
    }
    if (event.kind === 'intent.interpretation' && insight?.interpretation) {
      const input = sources.get(sourceKey(event.spanId))
      if (input?.source?.kind === 'user' && input.source.trust === 'authenticated-user')
        edge(input.id, node.id, 'read-from')
    }
    if (event.kind === 'memory.recalled') {
      edge(sources.get(sourceKey(String(value.sourceId)))?.id, node.id, 'read-from')
      // Only an explicit, unique earlier entry receipt supplies a write/seed -> recall link.
      // Selected-root reports can omit the original write; absence never invents an origin.
      const entry = typeof value.entryId === 'string' ? memoryEntries.get(value.entryId) : undefined
      if (entry) edge(entry, node.id, 'read-from')
    }
    if (event.kind === 'task.observed-plan') edge(sources.get(sourceKey(String(object(value.plan).sourceId)))?.id, node.id, 'read-from')
    if (event.kind === 'alignment.assessment') {
      const inputs = object(object(value.result).lineage).inputs
      if (Array.isArray(inputs)) for (const id of new Set(inputs.slice(0, 512).map(input => string(object(input).sourceId)))) {
        if (id) edge(sources.get(sourceKey(id))?.id, node.id, 'read-from')
      }
      const planSourceId = string(object(object(value.result).observedPlan).sourceId)
      if (planSourceId) edge(sources.get(sourceKey(planSourceId))?.id, node.id, 'read-from')
    }
    if (event.kind === 'context.imported') for (const id of new Set([value.sourceId, value.modelSourceId])) {
      if (typeof id === 'string') edge(sources.get(sourceKey(id))?.id, node.id, 'read-from')
    }
    if (event.kind === 'context.published' && typeof value.sourceId === 'string') {
      edge(sources.get(sourceKey(value.sourceId))?.id, node.id, 'message-to'); deliveries.set(sourceKey(value.sourceId), node.id)
    }
    if (event.kind === 'model.request-admitted' || event.kind === 'model.request-denied') for (const block of Array.isArray(value.blocks) ? value.blocks : []) edge(sources.get(sourceKey(String(object(block).sourceId)))?.id, node.id, 'model-input')
    if (event.kind === 'http.dispatch' && typeof value.previousSourceId === 'string') edge(sources.get(sourceKey(value.previousSourceId))?.id, node.id, 'read-from')
    const call = string(value.callId) ?? string(binding.callId), rootCall = string(value.rootCallId)
    const resolveCall = (id: string, execution: string | null = null) => {
      const actor = event.kind === 'agent.created' ? string(value.parentAgentId) : string(value.agentId)
      return unique(callAliases.get(aliasKey(event.traceId, id, actor, execution)))
    }
    if (rootCall && rootCall !== call) { const key = resolveCall(rootCall); edge(key ? calls.get(key) : undefined, node.id, 'called') }
    if (event.kind === 'mcp.proxy-dispatch' && typeof value.parentCallId === 'string') {
      const key = resolveCall(value.parentCallId, string(value.parentExecutionId)); edge(key ? calls.get(key) : undefined, node.id, 'called')
    }
    if (event.kind === 'mcp.proxy-returned' && typeof value.proxyEventId === 'string') edge(seen.get(value.proxyEventId) === event.traceId ? value.proxyEventId : undefined, node.id, 'result-from')
    const agentKey = (id: string) => event.traceId + '\0' + (id === 'main' ? event.traceId : id)
    if (event.kind === 'agent.created') {
      const parent = string(value.parentAgentId)
      if (parent && agents.has(agentKey(parent))) edge(agents.get(agentKey(parent)), node.id, 'delegated-to')
      if (call) { const key = envelopes.get(event.eventId)?.callId; edge(key ? calls.get(key) : undefined, node.id, 'called') }
    }
    if (event.kind === 'agent.message') {
      if (typeof value.sourceId === 'string') { edge(sources.get(sourceKey(value.sourceId))?.id, node.id, 'read-from'); deliveries.set(sourceKey(value.sourceId), node.id) }
      if (typeof value.targetAgentId === 'string') edge(agents.get(agentKey(value.targetAgentId)), node.id, 'message-to')
      if (typeof value.messageId === 'string') messages.set(value.messageId, node.id)
    }
    if (event.kind === 'agent.wait-completed') {
      if (typeof value.childAgentId === 'string') edge(agents.get(agentKey(value.childAgentId)), node.id, 'result-from')
      if (typeof value.sourceId === 'string') edge(sources.get(sourceKey(value.sourceId))?.id, node.id, 'read-from')
    }
    if (event.kind === 'dsh.event' && typeof nested.id === 'string' && messages.has(nested.id)) edge(messages.get(nested.id), node.id, 'message-to')
    nodes.push(node); roots.set(event.traceId, node.id); if (spanKey) spans.set(spanKey, node.id)
    seen.set(node.id, event.traceId)
    if (typeof value.agentId === 'string') agents.set(agentKey(value.agentId), node.id)
    if (sourceId) {
      sources.set(sourceKey(sourceId), node)
      if (typeof source.text === 'string') rawSources.set(sourceKey(sourceId), { sourceId, text: source.text })
    }
    if (event.kind === 'memory.entry' && typeof value.id === 'string' && value.id === event.spanId
      && object(value.origin).root === event.traceId && insight?.memory?.entryDigest
      && (insight.memory.operation === 'write' || insight.memory.operation === 'seed')) {
      memoryEntries.set(value.id, memoryEntries.has(value.id) ? null : node.id)
    }
    const executionCall = envelopes.get(event.eventId)?.callId
    if (executionCall) calls.set(executionCall, node.id)
  }
  const model = projectModelSummary(events, tokenMappings)
  return { schemaVersion: 1, generatedAt: new Date().toISOString(), nodes, edges, missingReferences, impacts, tokenMappings, ...(model ? { model } : {}),
    textRedaction: 'Only completely inspected public source prefixes are included. Source locators and raw event arguments/results/prompts stay encrypted; sensitive, unproven or local-path source previews are withheld.',
    tokenMapping: tokenMappings.length ? 'Reference-only local tokenizer mappings are available; provider template, tool declarations, remote preprocessing and online equivalence remain unverified. UTF-8 highlights are source coordinates, not provider token positions.' : 'Unavailable: no matching model tokenizer has been verified. No local tokenizer reference mapping was recorded; highlight coordinates are original UTF-8 source bytes, never token positions.' }
}

/** Host-authorized access is persisted before selecting/releasing report content; an audit failure prevents export. */
export function reportFromEvidence(store: EvidenceReader, actor: string, reason: string, traceId?: string): SecurityReport {
  if (!actor || actor.length > 128 || !reason || reason.length > 512) throw new Error('Report access requires an actor and reason')
  if (traceId !== undefined && (!traceId || traceId.length > 256 || !store.readEntries)) throw new Error('Invalid or unsupported trace selection')
  store.append(evidenceEvent('evidence.report-access', 'host-report', randomUUID(), { actor, reason }))
  if (traceId !== undefined) {
    const entries = store.readEntries!({ traceId })
    if (!entries.length) throw new Error('Evidence trace not found')
    return { ...projectReport(entries.map(entry => entry.event)), impacts: projectImpactIndex(entries) }
  }
  return projectReport(store.readAll())
}

export interface ReportPresentation {
  readonly observatory?: 'native' | 'demo' | 'plans'
  readonly online?: boolean
  readonly title?: string
  readonly modelLabel?: string
  readonly opening?: { readonly title: string; readonly summary: string; readonly walkthrough?: true }
}

/** A self-contained offline app. No CDN, model calls, external fonts or network permissions. */
export function renderReport(report: SecurityReport, presentation: ReportPresentation = {}): string {
  const serialize = (value: unknown) => JSON.stringify(value).replace(/[<>&\u2028\u2029]/gu, character => '\\u' + character.charCodeAt(0).toString(16).padStart(4, '0'))
  const script = reportScript.replace(/<\/script/giu, '<\\/script')
  const hash = (text: string) => createHash('sha256').update(text).digest('base64')
  const csp = "default-src 'none'; script-src 'sha256-" + hash(script) + "'; style-src 'sha256-" + hash(reportCss) + "'; style-src-attr 'none'; font-src data:; img-src 'none'; connect-src 'self'; base-uri 'none'; form-action 'none'; object-src 'none'"
  return '<!doctype html><html lang="zh-CN" data-theme="dark"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="Content-Security-Policy" content="' + csp + '"><meta name="color-scheme" content="light dark"><title>天蓬巡迹——智能体安全防护与行为溯源平台</title><style>' + reportCss + '</style></head><body><div id="app"></div><noscript>请启用 JavaScript 查看证据报告。</noscript><script type="application/json" id="data">' + serialize(report) + '</script><script type="application/json" id="context">' + serialize(presentation) + '</script><script>' + script + '</script></body></html>'
}
