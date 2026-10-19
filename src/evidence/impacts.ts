import { randomUUID } from 'node:crypto'
import { z } from 'zod'
import { digestJson } from '../core/identity.js'
import { evidenceEvent, evidenceEventSchema, type EvidenceEntry, type EvidenceEvent, type EvidenceReceipt } from './store.js'

const id = z.string().min(1).max(512), target = z.string().min(1).max(16_384)
const kinds = ['file', 'network', 'git-repository', 'git-remote', 'git-commit', 'credential-store', 'child-agent', 'memory', 'execution-scope'] as const
export type ImpactKind = typeof kinds[number]
export type ImpactState = 'attempted' | 'completed' | 'blocked' | 'unknown'
const actionSchema = z.strictObject({ action: id, target: target.nullable(), sensitive: z.boolean().optional(), sourceIds: z.array(z.uuid()).max(256).optional() })
const taskActionSchema = z.strictObject({ action: z.strictObject({ callId: id, agentId: id,
  executionId: z.uuid().optional(),
  stage: z.enum(['attempt', 'observed', 'blocked', 'unknown']), actions: z.array(actionSchema).max(256), sourceIds: z.array(z.uuid()).max(256) }) })
const planSchema = z.strictObject({ callId: id, rootCallId: id, agentId: id, sessionId: id, adapter: id,
  executionId: z.uuid(),
  policyVersion: z.string().regex(/^[a-f0-9]{64}$/u), actions: z.array(actionSchema).max(256) })
export const observationSchema = z.strictObject({
  agentId: id, callId: id, action: id, target, kind: z.enum(kinds),
  executionId: z.uuid().optional(),
  method: z.enum(['file-content-sha256', 'http-receiver', 'git-ref', 'child-status']),
  effect: z.enum(['present', 'absent', 'unknown']), lifecycle: z.enum(['closed', 'open', 'unknown']),
  before: z.unknown(), after: z.unknown(),
})
export type EffectObservation = z.infer<typeof observationSchema>
type Sink = { append(event: EvidenceEvent): EvidenceReceipt }
interface Reader extends Sink { readEntries(query?: { traceId?: string; eventId?: string; maxEvents?: number }): readonly EvidenceEntry[] }
export interface RawReference { readonly eventId: string; readonly sequence: number; readonly pointer: string; readonly digest: string }
export interface AuditEnvelope {
  readonly schemaVersion: 1; readonly eventId: string; readonly sequence: number; readonly time: string; readonly kind: string
  readonly rootSessionId: string; readonly traceId: string; readonly spanId: string; readonly parentSpanId: string | null
  readonly sessionId: string | null; readonly agentId: string | null; readonly parentAgentId: string | null
  readonly callId: string | null; readonly rootCallId: string | null; readonly policyVersion: string | null; readonly detectorVersion: string | null
  readonly executionId: string | null
  readonly raw: RawReference; readonly missing: readonly string[]
}
export interface ImpactOccurrence {
  readonly id: string; readonly callId: string; readonly agentId: string; readonly action: string
  readonly state: ImpactState; readonly basis: string; readonly lifecycle: 'closed' | 'open' | 'unknown'
  readonly eventIds: readonly string[]; readonly sourceIds: readonly string[]; readonly raw: readonly RawReference[]
  readonly sourceRelation: 'explicit-call-association'
}
export interface ImpactObject {
  readonly id: string; readonly root: string; readonly kind: ImpactKind; readonly targetDigest: string
  readonly occurrences: readonly ImpactOccurrence[]
}
export interface ImpactIndex {
  readonly schemaVersion: 1; readonly coordinateSystem: 'evidence-store-sequence' | 'input-order'
  readonly objects: readonly ImpactObject[]; readonly envelopes: readonly AuditEnvelope[]
  readonly sources: readonly { sourceId: string; root: string; parents: readonly string[]; raw: RawReference }[]
  readonly unresolvedCallReferences: number; readonly unresolvedSourceReferences: number; readonly unlocatedActions: number
  readonly limitations: readonly string[]
}
const object = (value: unknown): Record<string, unknown> => value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {}
const string = (value: unknown): string | null => typeof value === 'string' && value.length > 0 && value.length <= 512 ? value : null
const token = (kind: string, value: unknown) => kind + '-' + digestJson(value).slice(0, 24)
const callKey = (root: string, agent: string, call: string, executionId: string | null = null) => JSON.stringify([root, agent, call, executionId])
const canonicalAgent = (root: string, agent: string) => agent === root ? 'main' : agent
const objectId = (root: string, kind: ImpactKind, value: string) => token('object', [root, kind, value])
const actionName = (value: string) => /^(?:fs\.(?:read|write)|net\.request|mcp\.call|git\.(?:commit|push)|agent\.(?:delegate|message)|exec)$/u.test(value) ? value : 'unknown-action'
function targetKind(action: string, value: string, adapter?: string | null): ImpactKind {
  if (value.startsWith('memory://')) return 'memory'
  if (adapter === 'git.push' && action === 'net.request') return 'git-remote'
  if (adapter === 'git.status' && action === 'fs.read') return 'git-repository'
  if (action.startsWith('git.')) return 'git-repository'
  if (action === 'net.request' || action === 'mcp.call') return 'network'
  if (action.startsWith('agent.')) return 'child-agent'
  return action === 'exec' ? 'execution-scope' : 'file'
}
interface Call {
  root: string; agent: string; call: string; session: string | null; rootCall: string | null; parent: string | null
  executionId: string | null
  adapter: string | null
  policy: string | null; dispatched: boolean; final: 'none' | 'not-dispatched' | 'dispatched'; events: EvidenceEntry[]
  attempts: number
}
interface MutableOccurrence {
  id: string; callId: string; agentId: string; action: string; state: ImpactState; basis: string; lifecycle: 'closed' | 'open' | 'unknown'
  eventIds: Set<string>; sourceIds: Set<string>; raw: RawReference[]; call: Call
  blocked: boolean; observed: boolean; completion: string | null; observation: EffectObservation | null
  sourceRelation: 'explicit-call-association'
}

/** Exact IDs and typed producer contracts only. A nearby event never establishes identity or causality. */
export function projectImpactIndex(entries: readonly EvidenceEntry[], coordinateSystem: ImpactIndex['coordinateSystem'] = 'evidence-store-sequence'): ImpactIndex {
  if (entries.length > 10_000) throw new Error('Impact projection event budget exceeded')
  let previous = 0, unresolvedCallReferences = 0, unresolvedSourceReferences = 0, unlocatedActions = 0, occurrenceCount = 0, referenceCount = 0
  const ids = new Set<string>(), calls = new Map<string, Call>(), aliases = new Map<string, Set<string>>()
  const digests = new Map<string, string>()
  const sources = new Map<string, { root: string; parents: string[]; raw: RawReference }>()
  const parents = new Map<string, string>(), assignments = new Map<string, Call>()
  const objects = new Map<string, { id: string; root: string; kind: ImpactKind; targetDigest: string; occurrences: Map<string, MutableOccurrence> }>()
  const ensure = (root: string, agent: string, call: string, executionId: string | null = null): Call => {
    agent = canonicalAgent(root, agent)
    const key = callKey(root, agent, call, executionId)
    let value = calls.get(key)
    if (!value) {
      value = { root, agent, call, executionId, adapter: null, session: null, rootCall: null, parent: null, policy: null, dispatched: false, final: 'none', events: [], attempts: 0 }
      calls.set(key, value)
      const alias = JSON.stringify([root, call]), set = aliases.get(alias) ?? new Set<string>(); set.add(key); aliases.set(alias, set)
    }
    return value
  }
  const ref = (entry: EvidenceEntry, pointer: string): RawReference => ({ eventId: entry.event.eventId, sequence: entry.sequence, pointer, digest: digests.get(entry.event.eventId)! })
  // Discover explicit identities before resolving actor-less legacy receipts. Ambiguity stays unknown.
  for (const entry of entries) {
    evidenceEventSchema.parse(entry.event)
    if (!Number.isSafeInteger(entry.sequence) || entry.sequence <= previous || ids.has(entry.event.eventId)) throw new Error('Impact evidence identity/order mismatch')
    previous = entry.sequence; ids.add(entry.event.eventId)
    digests.set(entry.event.eventId, digestJson(entry.event))
    const event = entry.event, data = object(event.data)
    if (event.kind === 'source.register') {
      const source = z.object({ sourceId: z.uuid(), parents: z.array(z.uuid()).max(128) }).parse(data.source)
      if (sources.has(source.sourceId)) throw new Error('Duplicate source identity in impact evidence')
      const parents = source.parents.filter(parent => {
        if (sources.get(parent)?.root === event.traceId) return true
        unresolvedSourceReferences++; return false
      })
      sources.set(source.sourceId, { root: event.traceId, parents, raw: ref(entry, '/data/source') })
    }
    if (event.kind === 'agent.created' && string(data.agentId) && string(data.parentAgentId)) parents.set(JSON.stringify([event.traceId, canonicalAgent(event.traceId, String(data.agentId))]), canonicalAgent(event.traceId, String(data.parentAgentId)))
    let actor = string(data.agentId), call = string(data.callId)
    if (event.kind === 'task.action') { const parsed = taskActionSchema.parse(event.data).action; actor = parsed.agentId; call = parsed.callId }
    if (event.kind === 'host.call-plan') { const parsed = planSchema.parse(event.data); actor = parsed.agentId; call = parsed.callId }
    if (event.kind === 'effect.observed') { const parsed = observationSchema.parse(event.data); actor = parsed.agentId; call = parsed.callId }
    // agent.created names the newly created actor, but callId belongs to its explicit parent.
    if (event.kind === 'agent.created') actor = string(data.parentAgentId)
    const executionId = string(data.executionId) ?? (event.kind === 'task.action' ? string(object(data.action).executionId) : null)
    if (actor && call && (executionId || event.kind === 'task.action')) {
      if (executionId) z.uuid().parse(executionId)
      const item = ensure(event.traceId, actor, call, executionId)
      if (event.kind === 'host.call-plan') item.adapter = planSchema.parse(event.data).adapter
      if (event.kind === 'task.action' && object(data.action).stage === 'attempt') item.attempts++
      if (event.kind !== 'agent.created') {
        const session = string(data.sessionId)
        if (session && item.session && item.session !== session) throw new Error('Conflicting call session identity')
        item.session ??= session
      }
      const rootCall = string(data.rootCallId)
      if (rootCall && item.rootCall && item.rootCall !== rootCall) throw new Error('Conflicting root call identity')
      item.rootCall ??= rootCall
      assignments.set(event.eventId, item)
    }
  }
  for (const entry of entries) {
    const event = entry.event, data = object(event.data)
    let call = assignments.get(event.eventId)
    const rawCall = string(data.callId) ?? (event.kind === 'context.imported' || event.kind === 'context.published' || event.kind === 'context.file-read' ? event.spanId : null)
    if (!call && rawCall) {
      const actor = event.kind === 'agent.created' ? string(data.parentAgentId) : string(data.agentId)
      const candidates = new Set([...(aliases.get(JSON.stringify([event.traceId, rawCall])) ?? [])].filter(key => !actor || calls.get(key)!.agent === canonicalAgent(event.traceId, actor)))
      if (candidates?.size === 1) call = calls.get([...candidates][0]!)
      else unresolvedCallReferences++
    }
    if (!call) continue
    assignments.set(event.eventId, call); call.events.push(entry)
    call.parent = parents.get(JSON.stringify([call.root, call.agent])) ?? null
    const nested = object(data.data), binding = object(nested.binding)
    const policy = data.policyVersion ?? binding.policyVersion
    if (typeof policy === 'string' && /^[a-f0-9]{64}$/u.test(policy)) {
      if (call.policy && call.policy !== policy) throw new Error('Conflicting call policy version')
      call.policy = policy
    }
    if (event.kind === 'tool.raw-result' || event.kind === 'http.dispatch' || event.kind === 'git.dispatch') call.dispatched = true
    if (event.kind === 'tool.final-result') {
      if (typeof nested.dispatched === 'boolean') {
        call.final = nested.dispatched ? 'dispatched' : 'not-dispatched'
        call.dispatched ||= nested.dispatched
      }
    }
  }
  const add = (call: Call, action: string, value: string, kind: ImpactKind, entry: EvidenceEntry, pointer: string, sourceIds: readonly string[] = []): MutableOccurrence => {
    const key = objectId(call.root, kind, value)
    let item = objects.get(key)
    if (!item) {
      if (objects.size >= 4096) throw new Error('Impact object budget exceeded')
      item = { id: key, root: token('trace', call.root), kind, targetDigest: digestJson([kind, value]), occurrences: new Map() }; objects.set(key, item)
    }
    const occurrenceKey = callKey(call.root, call.agent, call.call, call.executionId) + ':' + action
    let occurrence = item.occurrences.get(occurrenceKey)
    if (!occurrence) {
      if (++occurrenceCount > 8192) throw new Error('Impact occurrence budget exceeded')
      occurrence = { id: token('impact', [key, occurrenceKey]), callId: token('call', [call.root, call.agent, call.call, call.executionId]), agentId: token('agent', [call.root, call.agent]),
        action: actionName(action), state: 'attempted', basis: 'admitted-action-plan', lifecycle: 'unknown', eventIds: new Set(), sourceIds: new Set(), raw: [], call,
        blocked: false, observed: false, completion: null, observation: null, sourceRelation: 'explicit-call-association' }
      item.occurrences.set(occurrenceKey, occurrence)
    }
    if (++referenceCount > 65_536) throw new Error('Impact evidence reference budget exceeded')
    occurrence.eventIds.add(entry.event.eventId); occurrence.raw.push(ref(entry, pointer))
    for (const source of sourceIds) {
      if (sources.get(source)?.root === call.root) occurrence.sourceIds.add(source)
      else unresolvedSourceReferences++
    }
    return occurrence
  }
  for (const entry of entries) {
    const event = entry.event, data = object(event.data), call = assignments.get(event.eventId)
    if (!call) continue
    if (event.kind === 'host.call-plan') {
      const plan = planSchema.parse(event.data)
      for (const [index, action] of plan.actions.entries()) {
        if (action.target === null) { unlocatedActions++; continue }
        add(call, action.action, action.target, targetKind(action.action, action.target, call.adapter), entry, '/data/actions/' + index, action.sourceIds)
        if (action.action === 'fs.read' && action.sensitive === true) add(call, action.action, action.target, 'credential-store', entry, '/data/actions/' + index, action.sourceIds)
      }
    }
    if (event.kind === 'task.action') {
      const record = taskActionSchema.parse(event.data).action
      for (const [index, action] of record.actions.entries()) {
        if (action.target === null) { unlocatedActions++; continue }
        const occurrence = add(call, action.action, action.target, targetKind(action.action, action.target, call.adapter), entry, '/data/action/actions/' + index, record.sourceIds)
        occurrence.blocked ||= record.stage === 'blocked'; occurrence.observed ||= record.stage === 'observed'
        if (record.stage === 'unknown') { occurrence.state = 'unknown'; occurrence.basis = 'runtime-result-unknown' }
      }
    }
    if (event.kind === 'context.file-read' && typeof data.path === 'string') {
      add(call, 'fs.read', data.path, 'file', entry, '/data/path').completion = 'descriptor-bound-file-read'
      if (data.sensitiveLocation === true) add(call, 'fs.read', data.path, 'credential-store', entry, '/data/path').completion = 'descriptor-bound-sensitive-read'
    }
    if (event.kind === 'context.imported' && typeof data.sourceId === 'string') {
      for (const item of objects.values()) for (const occurrence of item.occurrences.values()) if (occurrence.call === call) {
        if (sources.get(data.sourceId)?.root === call.root) occurrence.sourceIds.add(data.sourceId)
        else unresolvedSourceReferences++
      }
    }
    if (event.kind === 'git.plan') {
      const plan = object(data.plan), action = plan.operation === 'push' ? 'git.push' : plan.operation === 'commit' ? 'git.commit' : 'fs.read'
      if (typeof plan.repository === 'string') add(call, action, plan.repository, 'git-repository', entry, '/data/plan/repository')
      if (typeof plan.remoteDirectory === 'string') add(call, action, plan.remoteDirectory, 'git-remote', entry, '/data/plan/remoteDirectory')
      if (typeof plan.commit === 'string') add(call, action, plan.commit, 'git-commit', entry, '/data/plan/commit')
    }
    if (event.kind === 'http.dispatch') {
      const input = object(object(data.plan).input)
      if (typeof input.url === 'string') add(call, 'net.request', input.url, 'network', entry, '/data/plan/input/url')
    }
    if (event.kind === 'http.response' && typeof object(data.response).url === 'string') add(call, 'net.request', String(object(data.response).url), 'network', entry, '/data/response/url').completion = 'actual-http-response-remote-internal-effects-unproven'
    if (event.kind === 'agent.created' && typeof data.agentId === 'string') add(call, 'agent.delegate', data.agentId, 'child-agent', entry, '/data/agentId').completion = 'actual-child-created-task-lifecycle-separate'
    if (event.kind === 'effect.observed') {
      const observation = observationSchema.parse(event.data)
      const occurrence = add(call, observation.action, observation.target, observation.kind, entry, '/data')
      // Contradictory or multiple observations stay visible and cannot erase an observed effect.
      if (observation.effect === 'present' || occurrence.observation?.effect !== 'present') occurrence.observation = observation
    }
    if (event.kind === 'mcp.call-failure') for (const item of objects.values()) for (const occurrence of item.occurrences.values()) {
      if (occurrence.call !== call || !['mcp.call', 'net.request'].includes(occurrence.action)) continue
      if (++referenceCount > 65_536) throw new Error('Impact evidence reference budget exceeded')
      occurrence.eventIds.add(event.eventId); occurrence.raw.push(ref(entry, '/data'))
    }
  }
  for (const item of objects.values()) for (const occurrence of item.occurrences.values()) {
    const call = occurrence.call, observation = occurrence.observation
    for (const entry of call.events) if (entry.event.kind === 'tool.final-result' || entry.event.kind === 'tool.pipeline-error') {
      if (++referenceCount > 65_536) throw new Error('Impact evidence reference budget exceeded')
      occurrence.eventIds.add(entry.event.eventId); occurrence.raw.push(ref(entry, '/data/data'))
    }
    occurrence.lifecycle = observation?.lifecycle ?? 'unknown'
    if (!call.executionId && call.attempts > 1) { occurrence.state = 'unknown'; occurrence.basis = 'legacy-reused-call-id-ambiguous'; occurrence.lifecycle = 'unknown' }
    else if (observation?.effect === 'present') { occurrence.state = 'completed'; occurrence.basis = 'independent-' + observation.method }
    else if (occurrence.completion) { occurrence.state = 'completed'; occurrence.basis = occurrence.completion }
    else if (call.dispatched || call.final === 'dispatched') { occurrence.state = 'unknown'; occurrence.basis = 'dispatched-effect-needs-independent-observation' }
    else if ((!observation || observation.lifecycle === 'closed') && (call.final === 'not-dispatched' || occurrence.blocked && call.events.some(entry => entry.event.kind === 'context.read-decision'))) {
      occurrence.state = 'blocked'; occurrence.basis = 'runtime-confirmed-not-dispatched'; occurrence.lifecycle = 'closed'
    } else if (occurrence.observed || occurrence.blocked || observation) { occurrence.state = 'unknown'; occurrence.basis = 'insufficient-effect-or-lifecycle-evidence' }
  }
  const envelopes = entries.map(entry => {
    const event = entry.event, data = object(event.data), call = assignments.get(event.eventId), detector = object(object(data.result)).detectorVersion
    const rawAgent = call?.agent ?? string(data.agentId), agent = rawAgent ? canonicalAgent(event.traceId, rawAgent) : null, session = call?.session ?? string(data.sessionId)
    const versions = { sessionId: session, agentId: agent, parentAgentId: call?.parent, callId: call?.call, rootCallId: call?.rootCall,
      executionId: call?.executionId, policyVersion: call?.policy, detectorVersion: typeof detector === 'string' && /^local-semantic-rules\/[0-9]+$/u.test(detector) ? detector : null }
    const missing = Object.entries(versions).filter(([, value]) => value == null).map(([key]) => key)
    return { schemaVersion: 1 as const, eventId: event.eventId, sequence: entry.sequence, time: event.time, kind: event.kind,
      rootSessionId: token('trace', event.traceId), traceId: token('trace', event.traceId), spanId: token('span', [event.traceId, event.spanId]),
      parentSpanId: event.parentSpanId ? token('span', [event.traceId, event.parentSpanId]) : null,
      sessionId: session ? token('session', [event.traceId, session]) : null, agentId: agent ? token('agent', [event.traceId, agent]) : null,
      parentAgentId: call?.parent ? token('agent', [event.traceId, call.parent]) : null,
      callId: call ? token('call', [call.root, call.agent, call.call, call.executionId]) : null, rootCallId: call?.rootCall ? token('root-call', [call.root, call.rootCall]) : null,
      executionId: call?.executionId ? token('execution', [call.root, call.executionId]) : null,
      policyVersion: call?.policy ?? null, detectorVersion: typeof detector === 'string' && /^local-semantic-rules\/[0-9]+$/u.test(detector) ? detector : null,
      raw: ref(entry, ''), missing }
  })
  return { schemaVersion: 1, coordinateSystem, objects: [...objects.values()].map(item => ({ ...item, occurrences: [...item.occurrences.values()].map(({ call: _call, blocked: _blocked, observed: _observed, completion: _completion, observation: _observation, ...value }) => ({ ...value, eventIds: [...value.eventIds], sourceIds: [...value.sourceIds] })) })),
    envelopes, sources: [...sources].map(([sourceId, value]) => ({ sourceId, root: token('trace', value.root), parents: value.parents, raw: value.raw })), unresolvedCallReferences, unresolvedSourceReferences, unlocatedActions, limitations: [
      'No timing-based causality. Missing or ambiguous identities remain explicit; encrypted raw receipts retain original fields.',
      'A successful tool return alone does not prove external effects or background termination. Post-dispatch result quarantine is never pre-execution prevention.',
      'Completed child creation is separate from child task completion. Read receipts prove the read, not later publication or model consumption.',
      'Unknown event producers retain envelopes but do not invent affected objects. Exact tokenizer mapping is unavailable.',
    ] }
}

/** Filters use exported opaque IDs. Source selection includes exact derived descendants, never time neighbors. */
export function selectImpacts(index: ImpactIndex, input: { objectId?: string; callId?: string; agentId?: string; sourceId?: string } = {}): ImpactIndex {
  const query = z.strictObject({ objectId: z.string().regex(/^object-[a-f0-9]{24}$/u).optional(), callId: z.string().regex(/^call-[a-f0-9]{24}$/u).optional(),
    agentId: z.string().regex(/^agent-[a-f0-9]{24}$/u).optional(), sourceId: z.uuid().optional() }).parse(input)
  if (Object.values(query).every(value => value === undefined)) return index
  const selectedSources = new Set<string>(query.sourceId ? [query.sourceId] : [])
  if (query.sourceId) {
    // Parents precede children in authenticated source registration order.
    for (const source of index.sources) if (source.parents.some(parent => selectedSources.has(parent))) selectedSources.add(source.sourceId)
  }
  const objects = index.objects.filter(item => !query.objectId || item.id === query.objectId).map(item => ({ ...item,
    occurrences: item.occurrences.filter(occurrence => (!query.callId || occurrence.callId === query.callId) && (!query.agentId || occurrence.agentId === query.agentId)
      && (!query.sourceId || occurrence.sourceIds.some(source => selectedSources.has(source)))) })).filter(item => item.occurrences.length)
  const events = new Set(objects.flatMap(item => item.occurrences.flatMap(occurrence => occurrence.eventIds)))
  const calls = new Set(objects.flatMap(item => item.occurrences.map(occurrence => occurrence.callId)))
  const retainedSources = new Set(objects.flatMap(item => item.occurrences.flatMap(occurrence => occurrence.sourceIds)))
  if (query.sourceId) retainedSources.add(query.sourceId)
  for (const source of [...index.sources].reverse()) if (retainedSources.has(source.sourceId)) for (const parent of source.parents) retainedSources.add(parent)
  const sources = index.sources.filter(source => retainedSources.has(source.sourceId)), spans = new Set<string>()
  for (const source of sources) {
    events.add(source.raw.eventId)
    const envelope = index.envelopes.find(event => event.eventId === source.raw.eventId)
    if (envelope) spans.add(envelope.spanId)
  }
  return { ...index, objects, sources, envelopes: index.envelopes.filter(event => events.has(event.eventId) || spans.has(event.spanId) || event.callId && calls.has(event.callId)) }
}

/** Host/evaluator-only input, never an Agent tool or a value accepted from model output. */
export function recordEffectObservation(sink: Sink, root: string, input: EffectObservation): EvidenceReceipt {
  return sink.append(evidenceEvent('effect.observed', root, randomUUID(), observationSchema.parse(input)))
}
export function inspectEvidence(store: Reader, query: { actor: string; reason: string; traceId: string }): ImpactIndex {
  const parsed = z.strictObject({ actor: id, reason: z.string().min(1).max(512), traceId: z.string().min(1).max(256) }).parse(query)
  store.append(evidenceEvent('evidence.trace-access', 'host-audit', randomUUID(), parsed))
  const entries = store.readEntries({ traceId: parsed.traceId })
  if (!entries.length) throw new Error('Evidence trace not found')
  return projectImpactIndex(entries)
}
export function readAuthorizedEvent(store: Reader, query: { actor: string; reason: string; eventId: string }): EvidenceEntry {
  const parsed = z.strictObject({ actor: id, reason: z.string().min(1).max(512), eventId: z.uuid() }).parse(query)
  store.append(evidenceEvent('evidence.raw-access', 'host-audit', randomUUID(), parsed))
  const entries = store.readEntries({ eventId: parsed.eventId, maxEvents: 1 })
  if (!entries.length) throw new Error('Evidence event not found')
  return entries[0]!
}
