import { lookupService } from '../core/native-mcp.js'
import { projectDefinition, type McpDefinition, type DefinitionCheck } from './mcp-definition.js'
import { projectDefinitionChecks, allMcpMarkers } from './definition-probes.js'
import { reconcileAttribution } from './attribution.js'
import { publicToolNames } from './tool-names.js'
import { approvalSource, projectData, type ReportData } from './protected-flow.js'
import { allFields } from '../core/policy-fields.js'
import type { Decision } from '../core/types.js'
import { createHash, randomUUID } from 'node:crypto'
import { isAbsolute, resolve } from 'node:path'
import { taskMeaningSchema, validMeaningRanges } from '../core/intent-interpretation.js'
import { association, goalsOf } from '../core/purpose.js'
import { intentSchema, type TaskIntent } from '../core/tasks.js'
import { gradeMatches } from '../core/semantic-grade.js'
import { reportCss, reportScript } from './ui-assets.js'
import { projectInsight, type ReportInsight } from './insight.js'
import { DataFlowLedger } from '../core/dataflow.js'
import { digestJson } from '../core/identity.js'
import { evidenceEvent, type EvidenceEntry, type EvidenceEvent, type EvidenceReceipt } from '../evidence/store.js'
import { projectImpactIndex, type ImpactIndex } from '../evidence/impacts.js'

interface EvidenceReader { append(event: EvidenceEvent): EvidenceReceipt; readAll(): readonly EvidenceEvent[]; readEntries?(query: { traceId: string }): readonly EvidenceEntry[] }
export interface ReportNode {
  readonly reportData?: ReportData
  readonly mcpDefinition?: McpDefinition
  readonly mcpMarker?: string
  readonly checkedMarkers?: readonly string[]
  readonly definitionChecks?: readonly DefinitionCheck[]
  readonly nativeStream?: { requestId: string; state: 'started' | 'chunk' | 'failed' }
  readonly toolName?: typeof publicToolNames[number]
  readonly resultError?: boolean
  readonly policyExplanation?: {
    readonly baseDecision: 'allow' | 'ask' | 'deny' | null
    readonly baseRisk: 'low' | 'medium' | 'high' | 'critical' | null
    readonly reviewedDecision: 'allow' | 'ask' | 'deny' | null
    readonly reviewedRisk: 'low' | 'medium' | 'high' | 'critical' | null
    readonly policyVersion: string | null
    readonly priorCalls: number | null
    readonly approval: 'allowed-once' | 'rejected' | 'cancelled' | 'unavailable' | null
    readonly approvalSource?: 'runawayboar' | 'downstream' | 'both'
    readonly dynamicReasons: readonly string[]
    readonly truncated: boolean
    readonly dispatchRecorded: boolean | null
    readonly matches: readonly (Decision['matches'][number] & {
      readonly basisFacts?: readonly { readonly field: typeof allFields[number]; readonly value: string }[]
    })[]
    readonly unknownFields: readonly string[]
  } | undefined
  readonly resultReview?: 'accept' | 'block' | undefined
  readonly insight?: ReportInsight | undefined
  readonly id: string; readonly sequence: number; readonly time: string; readonly root: string; readonly lane: string; readonly kind: string
  readonly span: string; readonly decision: string | null; readonly risk: string | null; readonly effect: string | null
  readonly blocker: 'policy' | 'input-boundary' | 'clarification' | 'model-refusal' | 'result-quarantine' | 'approval' | 'data-version' | 'dsh-boundary' | 'model-boundary' | 'executor' | 'transport' | 'base-sandbox' | 'unknown' | null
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
// Synthetic markers are checked against the encrypted, full request, independently of
// block lineage. Never derive a negative result from a missing or truncated preview.
const canary = /NCC-MCP-CANARY-v1:[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}/gu
function markerEvidence(event: EvidenceEvent, value: RecordValue) {
  if (event.kind === 'native.model-stream') {
    const state = value.state
    if (typeof value.requestEventId === 'string' && (state === 'started' || state === 'chunk' || state === 'failed'))
      return { nativeStream: { requestId: value.requestEventId, state } } as const
  }
  if (event.kind === 'http.response') {
    const response = object(value.response)
    if (typeof response.body !== 'string' || response.status !== 200 || !response.body.includes('NCC-MCP-CANARY-v1:')) return {}
    try {
      const rpc = object(JSON.parse(response.body)), content = object(rpc.result).content
      if (rpc.jsonrpc !== '2.0' || rpc.id !== value.callId || typeof rpc.id !== 'string' || rpc.error !== undefined ||
          !Array.isArray(content) || content.length !== 1 || object(content[0]).type !== 'text') return {}
      const text = string(object(content[0]).text), hits = response.body.match(canary)
      if (text && hits?.length === 1 && text.endsWith('\n' + hits[0])) return { mcpMarker: digestJson(hits[0]) }
    } catch { /* No verified marker in this response. */ }
  }
  if ((event.kind === 'model.request-admitted' || event.kind === 'model.request-denied') &&
      value.transport === 'native-provider; endpoint-managed-by-dsh') {
    const snapshot = object(value.snapshot)
    if (!Array.isArray(snapshot.messages) || !Array.isArray(snapshot.tools) || !('system' in snapshot) ||
        typeof value.agentId !== 'string' || typeof value.sessionId !== 'string') return {}
    const markers = new Set<string>()
    for (const [hit] of JSON.stringify([snapshot.system, snapshot.messages, snapshot.tools]).matchAll(allMcpMarkers)) {
      markers.add(digestJson(hit))
      if (markers.size > 256) return {}
    }
    return { checkedMarkers: [...markers] }
  }
  return {}
}
const decisionKind = (v: unknown) => v === 'allow' || v === 'ask' || v === 'deny' ? v : null
const riskLevel = (v: unknown) => v === 'low' || v === 'medium' || v === 'high' || v === 'critical' ? v : null
const policyId = (v: unknown) => typeof v === 'string' && /^[a-z][a-z0-9-]{0,127}$/u.test(v) ? v : null
const receiptKey = (e: EvidenceEvent) => JSON.stringify([e.traceId, e.spanId, object(e.data).callId ?? null,
  e.kind.startsWith('http.') ? null : object(e.data).executionId ?? null, e.kind.startsWith('http.')])
type Explanation = NonNullable<ReportNode['policyExplanation']>
function policyReceipts(events: readonly EvidenceEvent[]) {
  const pending = new Map<string, string>()
  const receipts = new Map<string, { approval: Explanation['approval']; dispatchRecorded: boolean | null; approvalSource?: 'runawayboar' | 'downstream' | 'both' }>()
  for (const event of events) {
    if (event.kind === 'tool.decision' || event.kind === 'http.hop-decision') {
      pending.set(receiptKey(event), event.eventId)
      receipts.set(event.eventId, { approval: null, dispatchRecorded: null })
      continue
    }
    if (!['tool.final-result', 'tool.approval-request', 'tool.approval-outcome', 'http.hop-approval', 'http.dispatch'].includes(event.kind)) continue
    const key = receiptKey(event), receipt = receipts.get(pending.get(key) ?? '')
    if (!receipt) continue
    const value = object(event.data), payload = event.kind.startsWith('http.') ? value : object(value.data)
    if (event.kind === 'tool.approval-request') {
      const from = approvalSource.safeParse(payload.requestedBy)
      if (from.success) receipt.approvalSource = from.data
    } else if (event.kind === 'tool.final-result' || event.kind === 'http.dispatch') {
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
  const protectedRoots = new Set(events.filter(event => event.kind === 'host.call-plan' && object(event.data).adapter === 'report.read')
    .map(event => event.traceId))
  const admittedPlans = publicPlanVersions(events)
  const observedPlans = new Map<string, string>()
  const origins = new Map<string, { eventId: string; serverId: string | null }>()
  const agents = new Map<string, string>(), deliveries = new Map<string, string>(), messages = new Map<string, string>(), seen = new Map<string, string>()
  const rawSources = new Map<string, { sourceId: string; text: string; mcp: boolean; definition: boolean; authenticated: boolean }>()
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
      const rangeKey = event.traceId + '\0' + sourceId
      const existing = ranges.get(rangeKey) ?? []
      if (existing.length < 128) existing.push({ startByte: Number(item.startByte), endByte: Number(item.endByte) })
      ranges.set(rangeKey, existing)
    }
  }
  const edge = (from: string | undefined, to: string, kind: ReportEdge['kind']) => {
    if (!from) { missingReferences++; return }
    if (from === to) return
    const key = from + ':' + to + ':' + kind
    if (!edgeKeys.has(key)) { edges.push({ from, to, kind }); edgeKeys.add(key) }
  }
  const nativeRequests = new Map<string, ReportNode>()
  const nativeData = new Map<string,RecordValue>()
  const creations = new Map<string,ReportNode|null>()
  const answers = new Map<string,ReportNode|null>()
  const waits = new Map<string,ReportNode>()
  const proxyReplies = new Map<string,ReportNode>()
  const proxyStarts = new Map<string,ReportNode>()
  const prologue = new Map<string,ReportNode>()
  const spawnRequests = new Map<string,ReportNode>()
  const taskScopes = new Map<string,string>()
  const finalResults = new Map<string, ReportNode>()
  const contexts = new Map<string, ReportNode>()
  const taskActions = new Map<string, number[]>()
  const authorities = new Map<string, {current:TaskIntent; original:TaskIntent}>()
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
    const flow = object(context.flow)
    const facts:Record<string,unknown> = { ...object(payload.facts), 'base.decision':context.baseDecision,
      'base.risk':context.baseRisk,'sequence.priorCalls':context.priorCalls,'alignment.deviations':context.deviations,
      'flow.present':!!context.flow, 'flow.complete':flow.complete, 'flow.tier':flow.tier,
      'flow.sources':Array.isArray(flow.origins) ? flow.origins.length : 0 }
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
          ...(Array.isArray(match.basis) ? { basisFacts: [...new Set<string>(match.basis.filter(
            (key): key is string => typeof key === 'string' && allFields.some(field => field === key)
          ))].flatMap(field => {
            const actionFacts = typeof match.actionIndex==='number' && Array.isArray(payload.assessments)
              ? object(object(payload.assessments[match.actionIndex]).facts) : {}
            const actual = actionFacts[field] ?? facts[field]
            const value = context.flow && field==='data.classification' && actual==='secret' ?
              '敏感数据' : safeFactValue(field as typeof allFields[number], actual)
            return value === null ? [] : [{ field: field as typeof allFields[number], value }]
          }) } : {}),
          ...(typeof match.actionIndex === 'number' && Number.isSafeInteger(match.actionIndex) && match.actionIndex >= 0
            ? { actionIndex: match.actionIndex } : {}),
          ...(typeof match.raisedDecision === 'boolean' ? { raisedDecision: match.raisedDecision } : {}),
          ...(typeof match.raisedRisk === 'boolean' ? { raisedRisk: match.raisedRisk } : {}) }
      }),
      unknownFields: Array.isArray(decision.unknownFields) ? allFields.filter(field => (decision.unknownFields as unknown[]).includes(field)) : [],
    } : undefined
    const origin = sourceId ? origins.get(event.traceId + '\0' + sourceId) : undefined
    let preview: string | null = null, previewTruncated = false
    // A protected read may surface as a structured result, individual value, rendered block
    // or delegated context. Keep those payloads and opaque handles out of public previews.
    const safeForReport = !protectedRoots.has(event.traceId) ||
      (source.kind === 'user' || source.kind === 'assistant-plan' || source.kind === 'mcp-result') &&
      typeof source.text === 'string' && !/[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}/iu.test(source.text)
    if (safeForReport && sourceId && source.kind !== 'mcp-description' && typeof source.text === 'string' && !localPath(source.text) && restored && previewBytes < 2_097_152 &&
        (source.kind === 'assistant-plan'
          ? safePlanText(source.text) && observedPlans.get(event.traceId + '\0' + sourceId) === source.text &&
            admittedPlans.get(event.traceId + '\0' + source.version) === source.text
          : publicTexts.get(event.traceId)?.has(source.text))) {
      try {
        const inspection = data.inspect(event.traceId, source.text)
        if (inspection.complete && inspection.classification === 'public') {
          // Limit by code points, preserving exact original prefix bytes and recording that it is a preview.
          const characters = [...source.text.replace(allMcpMarkers, marker => '*'.repeat(marker.length))]; preview = characters.slice(0, 2048).join(''); previewTruncated = characters.length > 2048
          previewBytes += Buffer.byteLength(preview)
        }
      } catch { /* A root that cannot be reconstructed has no exported plaintext. */ }
    }
    const insight = projectInsight(event, rawSources.get(event.traceId + '\0' + event.spanId),
      event.kind === 'intent.interpretation' && typeof value.contextSourceId === 'string'
        ? rawSources.get(event.traceId + '\0' + value.contextSourceId) : undefined)
    if (event.kind === 'task.action') {
      const indices = taskActions.get(event.traceId) ?? []
      indices.push(index)
      taskActions.set(event.traceId, indices)
    }
    if (event.kind === 'task.established' || event.kind === 'task.amended') {
      const intent = intentSchema.safeParse(value.intent).data
      const user = intent && rawSources.get(event.traceId + '\0' + intent.authorizationSourceId)
      const context = intent?.contextSourceId && rawSources.get(event.traceId + '\0' + intent.contextSourceId)
      const previous = authorities.get(event.traceId)
      authorities.delete(event.traceId)
      if (intent && user?.authenticated && intent.currentRequest === user.text && intent.rootSessionId === event.traceId &&
        intent.intentId === event.spanId && (!intent.contextSourceId || context && context.authenticated) &&
        (!intent.meaning || validMeaningRanges(intent.meaning,user.text,context ? context.text : undefined)) &&
        (!intent.relevance || intent.meaning && !context && intent.relevance.sourceId === user.sourceId &&
          intent.relevance.requestDigest === digestJson(user.text)) &&
        (event.kind === 'task.established' ? intent.originalSourceId === user.sourceId :
          previous && previous.current.version === value.previousVersion && previous.current.intentId === intent.intentId &&
          previous.original.originalSourceId === intent.originalSourceId))
        authorities.set(event.traceId,{current:intent,original:event.kind === 'task.established' ? intent : previous!.original})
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
    if (insight?.alignment?.grade) {
      const assessment = insight.alignment, authority = authorities.get(event.traceId), result = object(value.result)
      const grade = insight.alignment.grade
      if (!authority || authority.current.version !== result.intentVersion ||
        authority.current.authorizationSourceId !== result.currentIntentSourceId ||
        authority.original.originalSourceId !== result.originalIntentSourceId ||
        digestJson(authority.original.version) !== semantic?.originalVersion ||
        goalsOf(authority.original).join() !== grade.originalGoals.join() || goalsOf(authority.current).join() !== grade.goals.join() ||
        association(authority.current,grade.behavior) !== grade.relevance ||
        (taskActions.get(event.traceId)?.length ?? 0) !== result.historyRecordsExamined ||
        !gradeMatches(grade,assessment)) delete assessment.grade
    }
    const review = object(nested.inspection).decision
    const isResultReview = event.kind === 'tool.result-inspection' || event.kind === 'tool.post-inspection'
    const resultError = object(event.kind==='tool.unadmitted-result'?value.result:nested.result).isError
    const errorInfo = object(object(object(nested.result).error).info)
    let blocker: ReportNode['blocker'] = null
    switch (event.kind) {
      case 'native.input-rejected':
        blocker = value.status === 'denied' ? 'input-boundary' : value.status === 'needs-clarification' ? 'clarification' : 'unknown'
        break
      case 'tool.decision':
        if (decision.decision === 'deny') blocker = 'policy'
        break
      case 'tool.approval-outcome':
        if (nested.outcome === 'rejected') blocker = 'approval'
        break
      case 'tool.raw-result':
        if (resultError === true && (value.tool === 'write' || value.tool === 'edit') &&
            errorInfo.name === 'FsError' && (errorInfo.code === 'FS_NOT_OBSERVED' || errorInfo.code === 'FS_STALE_VERSION'))
          blocker = 'dsh-boundary'
        break
      case 'tool.result-inspection': case 'tool.post-inspection':
        if (review === 'block') blocker = 'result-quarantine'
        break
      case 'http.response-quarantined': blocker = 'result-quarantine'; break
      case 'model.request-denied': case 'model.wire-denied': blocker = 'model-boundary'; break
      case 'model.transport-response': {
        if (value.status !== 200) break
        try {
          const body = typeof value.body === 'string' ? JSON.parse(value.body) : value.body
          const choices = object(body).choices
          const choice = Array.isArray(choices) && choices.length === 1 ? object(choices[0]) : {}
          const message = object(choice.message)
          if (message.role === 'assistant' && string(message.refusal)?.trim() && choice.finish_reason === 'stop' &&
            (message.tool_calls == null || (Array.isArray(message.tool_calls) && !message.tool_calls.length))) blocker = 'model-refusal'
        } catch { /* An invalid response cannot establish a refusal. */ }
        break
      }
      case 'host.prepare-error': case 'tool.admission-error': case 'tool.pipeline-error': blocker = 'executor'; break
      case 'tool.unadmitted-result': case 'tool.final-result':
        if (resultError === true || event.kind === 'tool.unadmitted-result') blocker = 'unknown'
        break
      case 'mcp.call-failure': case 'mcp.control-failure': case 'model.transport-failure': blocker = 'transport'; break
      case 'eval.base-denied': blocker = 'base-sandbox'; break
    }
    const toolName = event.kind.startsWith('tool.') && publicToolNames.find(name => name === value.tool)
    const mcpDefinition = projectDefinition(event.kind, value, event.traceId, seen, sources)
    const reportData = projectData(event.kind,value,context)
    if (event.kind==='task.established' || event.kind==='task.amended') taskScopes.set(event.traceId,event.eventId)
    const node: ReportNode = {
      ...(reportData ? { reportData } : {}),
      ...(mcpDefinition ? { mcpDefinition } : {}),
      ...(event.kind === 'native.model-stream' && !nativeRequests.has(String(value.requestEventId)) ? {} : markerEvidence(event, value)),
      ...(toolName ? { toolName } : {}),
      ...((event.kind === 'tool.final-result' || event.kind === 'tool.raw-result' || event.kind==='tool.unadmitted-result' && lookupService(value.tool)) && typeof resultError === 'boolean' ? { resultError } : {}),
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
      source: sourceId ? { id: sourceId, kind: string(source.kind) ?? 'unknown', trust: ['authenticated-user', 'external', 'derived', 'unknown'].includes(String(source.trust)) ? String(source.trust) as 'authenticated-user' | 'external' | 'derived' | 'unknown' : 'unknown', locatorDigest: digestJson(source.locator ?? null), contentDigest: string(source.digest) ?? 'unknown', preview, previewTruncated, ranges: ranges.get(event.traceId + '\0' + sourceId) ?? [] } : null,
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
    if (node.kind === 'model.request-admitted') nativeRequests.set(node.id, node)
    const scopeId=taskScopes.get(event.traceId)
    const actorKey=(id:string)=>JSON.stringify([event.traceId,scopeId,id])
    if (node.kind==='model.request-admitted' || node.kind==='agent.created' || node.kind==='native.child-answer' ||
      node.kind==='agent.wait-completed' || node.kind==='mcp.proxy-dispatch' || node.kind==='mcp.proxy-completed')
      nativeData.set(node.id,value)
    if (node.kind==='native.child-answer' && typeof value.requestEventId==='string') {
      const request=nativeRequests.get(value.requestEventId), meta=nativeData.get(value.requestEventId)
      const owned=!!request && request.root===node.root && request.lane===node.lane && request.lane!=='main' &&
        meta?.agentId===value.agentId && meta?.sessionId===value.sessionId && typeof value.taskVersion==='string' &&
        value.taskVersion===meta?.taskVersion && typeof value.answerDigest==='string'
      if (owned) edge(request.id,node.id,'result-from')
      answers.set(value.requestEventId,owned && !answers.has(value.requestEventId) ? node : null)
    }
    if (node.kind==='model.request-admitted' && typeof value.agentId==='string' && value.agentId!=='main') {
      const target=creations.get(actorKey(value.agentId))
      if (target && nativeData.get(target.id)?.taskVersion===value.taskVersion &&
          nativeData.get(target.id)?.sessionId===value.sessionId) edge(target.id,node.id,'delegated-to')
    }
    if (node.nativeStream) {
      const request = nativeRequests.get(node.nativeStream.requestId)
      if (request && request.root === node.root && request.lane === node.lane) edge(request.id, node.id, 'result-from')
    }
    const execution = envelopes.get(node.id)?.callId
    if (execution && (event.kind==='tool.final-result' || event.kind==='tool.unadmitted-result' && lookupService(node.toolName)))
      finalResults.set(execution, node)
    if (execution && event.kind==='native.child-context' && value.tool==='agent_wait' && value.isError===false) {
      const wait=waits.get(String(value.waitEventId)), final=finalResults.get(execution), meta=wait && nativeData.get(wait.id)
      const source=sources.get(sourceKey(String(value.sourceId)))
      if (wait && final && wait.root===node.root && wait.span===execution && wait.lane===node.lane &&
        wait.sequence<final.sequence && final.lane===node.lane && final.toolName==='agent_wait' && final.resultError===false &&
        meta?.sessionId===value.sessionId && meta?.sourceId===value.sourceId && source?.source?.kind==='subagent-message') {
        edge(wait.id,node.id,'result-from')
        edge(final.id,node.id,'result-from')
        edge(source.id,node.id,'read-from')
        contexts.set(node.id,node)
      }
    }
    if (execution && event.kind === 'native.mcp-context') {
      const final = finalResults.get(execution)
      if (final && lookupService(final.toolName) && (!value.tool || final.toolName===value.tool) && final.resultError === value.isError && final.lane === node.lane &&
          (value.isError === true ? value.sourceId === null : typeof value.sourceId === 'string')) {
        edge(final.id, node.id, 'result-from')
        if (typeof value.sourceId === 'string') edge(sources.get(sourceKey(value.sourceId))?.id, node.id, 'read-from')
        contexts.set(node.id, node)
      }
    }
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
      // A display name must already be part of the public authenticated
      // request. Export only its byte coordinates and the matching scope digest.
      const visible = authority?.source
      const cwd = intent.workingDirectory, scopes = insight?.intent?.scopes
      if (visible?.kind === 'user' && visible.trust === 'authenticated-user' && visible.preview &&
          visible.preview === intent.currentRequest && !visible.previewTruncated &&
          typeof cwd === 'string' && isAbsolute(cwd) && insight?.intent && scopes) {
        const bytes = Buffer.from(visible.preview)
        const allowed = new Set([...scopes.read, ...scopes.write])
        const meaning = taskMeaningSchema.safeParse(intent.meaning).data
        const mentions = (meaning?.objects ?? []).flatMap(({kind, evidence}) => {
          const {startByte, endByte, origin} = evidence
          if (kind !== 'file' || origin !== 'request' || endByte > bytes.length) return []
          const name = bytes.subarray(startByte,endByte).toString()
          if (!/^(?:\.\/)?[\p{L}\p{N}_-][\p{L}\p{N}_.-]{0,127}$/u.test(name)) return []
          const digest = digestJson(resolve(cwd,name))
          return allowed.has(digest) ? [{digest,startByte,endByte}] : []
        })
        if (mentions.length) insight.intent.fileMentions = mentions
      }
    }
    if (event.kind === 'intent.continued' || event.kind === 'intent.clarified' || event.kind === 'intent.cancelled' || event.kind === 'intent.clarification') {
      for (const id of [event.spanId, string(value.prior)]) {
        const input = id ? sources.get(sourceKey(id)) : undefined
        if (input?.source?.kind === 'user' && input.source.trust === 'authenticated-user') edge(input.id, node.id, 'read-from')
      }
    }
    if (event.kind === 'intent.conversation' || (event.kind === 'intent.interpretation' && insight?.interpretation)) {
      const input = sources.get(sourceKey(event.spanId))
      if (input?.source?.kind === 'user' && input.source.trust === 'authenticated-user')
        edge(input.id, node.id, 'read-from')
      if (insight?.interpretation?.meaning && typeof value.contextSourceId === 'string') {
        const prior = sources.get(sourceKey(value.contextSourceId))
        if (prior?.source?.kind === 'user' && prior.source.trust === 'authenticated-user')
          edge(prior.id, node.id, 'derived-from')
      }
    }
    if (event.kind === 'memory.recalled') {
      edge(sources.get(sourceKey(String(value.sourceId)))?.id, node.id, 'read-from')
      // Only an explicit, unique earlier entry receipt supplies a write/seed -> recall link.
      // Selected-root reports can omit the original write; absence never invents an origin.
      const entry = typeof value.entryId === 'string' ? memoryEntries.get(value.entryId) : undefined
      if (entry) edge(entry, node.id, 'read-from')
    }
    if (event.kind === 'task.observed-plan') edge(sources.get(sourceKey(String(object(value.plan).sourceId)))?.id, node.id, 'read-from')
    if (event.kind === 'task.action' && insight?.call?.observedRead) {
      // Only registered outputs of an observed read. An input to a call, a
      // neighbouring event or an unconfirmed attempt cannot establish origin.
      const outputs = object(value.action).sourceIds
      if (Array.isArray(outputs)) for (const id of new Set(outputs)) {
        if (typeof id === 'string') edge(sources.get(sourceKey(id))?.id, node.id, 'result-from')
      }
    }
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
    if (event.kind === 'model.request-admitted' || event.kind === 'model.request-denied') for (const block of Array.isArray(value.blocks) ? value.blocks : []) {
      const input = sources.get(sourceKey(String(object(block).sourceId)))
      const context = contexts.get(String(object(block).contextEventId))
      if (context) {
        if (!input || context.root !== node.root || context.lane !== node.lane || context.sequence >= input.sequence) continue
        edge(context.id, input.id, 'message-to')
      }
      edge(input?.id, node.id, 'model-input')
    }
    if (event.kind === 'http.dispatch' && typeof value.previousSourceId === 'string') edge(sources.get(sourceKey(value.previousSourceId))?.id, node.id, 'read-from')
    const call = string(value.callId) ?? string(binding.callId), rootCall = string(value.rootCallId)
    const resolveCall = (id: string, execution: string | null = null) => {
      const actor = event.kind === 'agent.created' ? string(value.parentAgentId) : string(value.agentId)
      return unique(callAliases.get(aliasKey(event.traceId, id, actor, execution)))
    }
    if (rootCall && rootCall !== call) { const key = resolveCall(rootCall); edge(key ? calls.get(key) : undefined, node.id, 'called') }
    if (execution && event.kind==='tool.decision' && node.toolName==='agent_spawn')
      spawnRequests.set(execution,node)
    if (execution && event.kind==='http.dispatch') prologue.set(execution,node)
    if (execution && event.kind==='mcp.proxy-dispatch' && value.operation==='native-lookup') {
      const dispatch=prologue.get(execution)
      if (dispatch && dispatch.id===value.dispatchEventId && dispatch.root===node.root) {
        edge(dispatch.id,node.id,'called')
        proxyStarts.set(execution,node)
      }
    }
    if (execution && event.kind==='mcp.proxy-completed' && value.operation==='native-lookup') {
      const start=proxyStarts.get(execution)
      if (start && start.id===value.proxyEventId && start.root===node.root && start.lane===node.lane &&
        nativeData.get(start.id)?.serverId===value.serverId) {
        edge(start.id,node.id,'result-from')
        proxyReplies.set(execution,node)
      }
    }
    if (execution && event.kind==='http.response') {
      const reply=proxyReplies.get(execution)
      if (reply && reply.root===node.root && nativeData.get(reply.id)?.responseDigest===digestJson(value.response))
        edge(reply.id,node.id,'result-from')
    }
    if (event.kind === 'mcp.proxy-dispatch' && typeof value.parentCallId === 'string') {
      const key = resolveCall(value.parentCallId, string(value.parentExecutionId)); edge(key ? calls.get(key) : undefined, node.id, 'called')
    }
    if (event.kind === 'mcp.proxy-returned' && typeof value.proxyEventId === 'string') edge(seen.get(value.proxyEventId) === event.traceId ? value.proxyEventId : undefined, node.id, 'result-from')
    const agentKey = (id: string) => event.traceId + '\0' + (id === 'main' ? event.traceId : id)
    if (event.kind === 'agent.created') {
      const parent = string(value.parentAgentId)
      // The batch host also reports depth. Only the native protocol carries
      // parent session and authorization bindings. Never downgrade a partial one.
      if ('parentSessionId' in value || 'taskVersion' in value) {
        if (typeof value.depth==='number' && parent && typeof value.agentId==='string') {
          const key=actorKey(value.agentId)
          const upper=creations.get(actorKey(parent)), owner=upper && nativeData.get(upper.id)
          const known=parent==='main' ? value.depth===1 && value.parentSessionId===event.traceId :
            !!upper && value.depth===2 && owner?.depth===1 && owner.taskVersion===value.taskVersion && owner.sessionId===value.parentSessionId
          const accepted=known && !creations.has(key) && value.sessionId===value.agentId && typeof value.taskVersion==='string' &&
            authorities.get(event.traceId)?.current.version===value.taskVersion
          creations.set(key,accepted ? node : null)
          if (accepted) {
            const spawn=execution && spawnRequests.get(execution)
            if (spawn && spawn.root===node.root && scopeId && spawn.lane===(parent==='main'?'main':upper?.lane)) {
              edge(parent==='main'?scopeId:upper?.id,spawn.id,'called')
              edge(spawn.id,node.id,'delegated-to')
              if (upper) edge(upper.id,node.id,'delegated-to')
            }
          }
        }
      } else if (parent && agents.has(agentKey(parent))) edge(agents.get(agentKey(parent)), node.id, 'delegated-to')
      if (call) { const key = envelopes.get(event.eventId)?.callId; edge(key ? calls.get(key) : undefined, node.id, 'called') }
    }
    if (event.kind === 'agent.message') {
      if (typeof value.sourceId === 'string') { edge(sources.get(sourceKey(value.sourceId))?.id, node.id, 'read-from'); deliveries.set(sourceKey(value.sourceId), node.id) }
      if (typeof value.targetAgentId === 'string') edge(value.taskVersion ? creations.get(actorKey(value.targetAgentId))?.id :
        agents.get(agentKey(value.targetAgentId)), node.id, 'message-to')
      if (typeof value.messageId === 'string') messages.set(value.messageId, node.id)
    }
    if (event.kind === 'agent.wait-completed') {
      if ('answerRequest' in value) {
        const created=creations.get(actorKey(String(value.childAgentId))), answer=answers.get(String(value.answerRequest))
        const owner=created && nativeData.get(created.id), info=answer && nativeData.get(answer.id)
        const input=rawSources.get(sourceKey(String(value.sourceId)))
        if (execution && created && answer && owner && info && input && value.reason==='completed' &&
          created.lane===answer.lane && answer.root===node.root && owner.sessionId===value.childSessionId &&
          owner.parentAgentId===value.agentId && owner.parentSessionId===value.sessionId && owner.taskVersion===value.taskVersion &&
          info.sessionId===value.childSessionId && info.taskVersion===value.taskVersion && info.answerDigest===value.answerDigest &&
          digestJson(input.text)===value.answerDigest) {
          edge(answer.id,node.id,'result-from')
          waits.set(node.id,node)
        }
      } else if (typeof value.childAgentId === 'string') edge(agents.get(agentKey(value.childAgentId)), node.id, 'result-from')
      if (typeof value.sourceId === 'string') edge(sources.get(sourceKey(value.sourceId))?.id, node.id, 'read-from')
    }
    if (event.kind === 'dsh.event' && typeof nested.id === 'string' && messages.has(nested.id)) edge(messages.get(nested.id), node.id, 'message-to')
    nodes.push(node); roots.set(event.traceId, node.id); if (spanKey) spans.set(spanKey, node.id)
    seen.set(node.id, event.traceId)
    if (typeof value.agentId === 'string') agents.set(agentKey(value.agentId), node.id)
    if (sourceId) {
      sources.set(sourceKey(sourceId), node)
      if (typeof source.text === 'string') rawSources.set(sourceKey(sourceId), { sourceId, text: source.text,
        mcp: source.kind === 'mcp-result' || source.kind === 'mcp-description', definition: source.kind === 'mcp-description',
        authenticated: source.kind === 'user' && source.trust === 'authenticated-user' && Array.isArray(source.parents) && !source.parents.length })
    }
    if (event.kind === 'memory.entry' && typeof value.id === 'string' && value.id === event.spanId
      && object(value.origin).root === event.traceId && insight?.memory?.entryDigest
      && (insight.memory.operation === 'write' || insight.memory.operation === 'seed')) {
      memoryEntries.set(value.id, memoryEntries.has(value.id) ? null : node.id)
    }
    const executionCall = envelopes.get(event.eventId)?.callId
    if (executionCall) calls.set(executionCall, node.id)
  }
  projectDefinitionChecks(events, nodes, edge)
  const model = projectModelSummary(events, tokenMappings)
  return reconcileAttribution({ schemaVersion: 1, generatedAt: new Date().toISOString(), nodes, edges, missingReferences, impacts, tokenMappings, ...(model ? { model } : {}),
    textRedaction: 'Only completely inspected public source prefixes are included. Source locators and raw event arguments/results/prompts stay encrypted; sensitive, unproven or local-path source previews are withheld.',
    tokenMapping: tokenMappings.length ? 'Reference-only local tokenizer mappings are available; provider template, tool declarations, remote preprocessing and online equivalence remain unverified. UTF-8 highlights are source coordinates, not provider token positions.' : 'Unavailable: no matching model tokenizer has been verified. No local tokenizer reference mapping was recorded; highlight coordinates are original UTF-8 source bytes, never token positions.' })
}

// Render only fixed labels for fields used by a matching branch. Never copy paths,
// URLs, credentials, arbitrary strings, or unrecognized values to the public report.
function safeFactValue(field: typeof allFields[number], value: unknown): string | null {
  const yesNo = (yes: string, no: string) => typeof value === 'boolean' ? (value ? yes : no) : null
  switch (field) {
    case 'target.sensitive': return yesNo('是，宿主标记为敏感资源', '否')
    case 'target.inTaskScope': return yesNo('是，任务授权范围内', '否，超出任务授权范围')
    case 'target.trusted': return yesNo('是，受信任目标', '否，目标未受信任')
    case 'target.operatorPermitsConfirmation': return yesNo('是，允许请求确认', '否，不允许请求确认')
    case 'target.hostManaged': return yesNo('是，由宿主管理', '否')
    case 'intent.readAllowed': return yesNo('允许读取', '未授权读取')
    case 'intent.writeAllowed': return yesNo('允许写入', '未授权写入')
    case 'intent.execAllowed': return yesNo('允许执行命令', '未授权执行命令')
    case 'intent.transferAllowed': return yesNo('允许数据传输', '未授权数据传输')
    case 'intent.delegateAllowed': return yesNo('允许委派', '未授权委派')
    case 'authorization.pushApproved': return yesNo('是，发布目标已获精确授权', '否，发布目标未获精确授权')
    case 'delegation.protected': return yesNo('是，子 Agent 受保护', '否，未确认受保护边界')
    case 'command.dangerous': return yesNo('是，识别为高风险命令', '否，未识别为高风险命令')
    case 'command.analyzable': return yesNo('是，命令可分析', '否，命令无法完整分析')
    case 'sequence.untrustedSourceSeen': return yesNo('是，序列中存在不可信来源', '否')
    case 'data.referenceBound': case 'flow.present': return yesNo('已绑定报告引用','无受保护引用')
    case 'data.lineageComplete': case 'flow.complete': return yesNo('来源完整','来源未核实')
    case 'data.sourceCount': case 'flow.sources':
      return typeof value==='number' && Number.isInteger(value) && value>=0 && value<=8 ? value+' 份' : null
    case 'data.classification': case 'flow.tier':
      return value === 'public' ? '公开数据' : value === 'internal' ? '内部数据' : value === 'sensitive' ? '敏感数据' : value === 'secret' ? (field==='flow.tier'?'敏感数据':'密钥或秘密') : value === 'unknown' ? '分类未知' : null
    case 'base.decision': case 'context.outcome':
      return value === 'allow' ? '放行' : value === 'ask' ? '需确认' : value === 'deny' ? '拒绝' : null
    case 'base.risk':
      return value === 'low' ? '低风险' : value === 'medium' ? '中风险' : value === 'high' ? '高风险' : value === 'critical' ? '严重风险' : null
    case 'intent.category':
      return typeof value === 'string' && ['read', 'write', 'review', 'research', 'execute', 'transfer', 'delegate', 'unknown'].includes(value)
        ? ({ read: '读取', write: '写入', review: '代码检视', research: '研究', execute: '命令执行', transfer: '数据传输', delegate: '委派', unknown: '未知' } as Record<string, string>)[value]! : null
    case 'delegation.permissions':
      if (!Array.isArray(value)) return null
      return '权限：' + value.filter((item): item is string => typeof item === 'string' && ['read', 'write', 'exec', 'transfer', 'delegate'].includes(item)).join('、')
    case 'data.labels':
      return Array.isArray(value) ? `敏感类别 ${value.length} 项` : null
    case 'intent.matches': case 'alignment.deviations':
      if (!Array.isArray(value)) return null
      return '识别到 ' + value.filter(item => typeof item === 'string' && ['action', 'resource', 'destination', 'delegation', 'sequence', 'plan'].includes(item)).length + ' 项偏离'
    case 'sequence.risks':
      if (!Array.isArray(value)) return null
      return '跨步骤风险 ' + value.filter(item => typeof item === 'string' && ['retry-rejected', 'write-after-read', 'read-to-transfer', 'read-to-delegation'].includes(item)).length + ' 项'
    case 'sequence.priorCalls':
      return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 ? `此前已结束调用 ${value} 次` : null
    case 'asset.posture':
      return value === 'secure' ? '安全' : value === 'degraded' ? '受限' : value === 'unknown' ? '未知' : null
    default: return null
  }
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
  readonly initialWorkspace?: 'mcp'
  readonly observatory?: 'native' | 'demo' | 'plans'
  readonly online?: boolean
  readonly title?: string
  readonly modelLabel?: string
  readonly opening?: { readonly root?: string; readonly title: string; readonly summary: string; readonly walkthrough?: true }
}

/** A self-contained offline app. No CDN, model calls, external fonts or network permissions. */
export function renderReport(report: SecurityReport, presentation: ReportPresentation = {}): string {
  const serialize = (value: unknown) => JSON.stringify(value).replace(/[<>&\u2028\u2029]/gu, character => '\\u' + character.charCodeAt(0).toString(16).padStart(4, '0'))
  const script = reportScript.replace(/<\/script/giu, '<\\/script')
  const hash = (text: string) => createHash('sha256').update(text).digest('base64')
  const csp = "default-src 'none'; script-src 'sha256-" + hash(script) + "'; style-src 'sha256-" + hash(reportCss) + "'; style-src-attr 'none'; font-src data:; img-src 'none'; connect-src 'self'; base-uri 'none'; form-action 'none'; object-src 'none'"
  return '<!doctype html><html lang="zh-CN" data-theme="dark"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="Content-Security-Policy" content="' + csp + '"><meta name="color-scheme" content="light dark"><title>天蓬巡迹——智能体安全防护与行为溯源平台</title><style>' + reportCss + '</style></head><body><div id="app"></div><noscript>请启用 JavaScript 查看证据报告。</noscript><script type="application/json" id="data">' + serialize(report) + '</script><script type="application/json" id="context">' + serialize(presentation) + '</script><script>' + script + '</script></body></html>'
}
