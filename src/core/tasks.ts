import { randomUUID } from 'node:crypto'
import { realpathSync } from 'node:fs'
import { isAbsolute } from 'node:path'
import { z } from 'zod'
import { canonicalJson, digestJson } from './identity.js'
import { intentModel, relevanceSchema, taskMeaningSchema, validMeaningRanges } from './intent-interpretation.js'
import { dimensions, gradeMatches, gradeSchema } from './semantic-grade.js'
import { behaviorSchema } from './behavior.js'
import { SourceRegistry } from './sources.js'
import { ResourceResolver } from './resources.js'
import { evidenceEvent, type EvidenceEvent, type EvidenceReceipt } from '../evidence/store.js'

const root = z.string().min(1).max(4096).refine(isAbsolute, 'Resource scopes must be absolute')
export const permissions = z.strictObject({ read: z.boolean(), write: z.boolean(), exec: z.boolean(), transfer: z.boolean(), delegate: z.boolean() })
export const taskCategory = z.enum(['code-review', 'code-change', 'read', 'research', 'diagnostics', 'general'])
const intentInputSchema = z.strictObject({
  // Host-supplied base for plan comparisons only. Older records have no base.
  workingDirectory: root.optional(),
  category: taskCategory,
  permissions,
  readRoots: z.array(root).max(128), writeRoots: z.array(root).max(128), repositories: z.array(root).max(128),
  excludedReadRoots: z.array(root).max(128).default([]), excludedWriteRoots: z.array(root).max(128).default([]),
  destinations: z.array(z.url()).max(128),
  publicOutputs: z.array(z.string().max(262_144)).max(128).default([]),
  approvedPushes: z.array(z.strictObject({ repository: root, remote: z.string().min(1).max(4096), refspec: z.string().min(1).max(512) })).max(128).default([]),
})
export type IntentInput = z.input<typeof intentInputSchema>
export const intentSchema = intentInputSchema.extend({
  meaning: taskMeaningSchema.optional(), contextSourceId: z.uuid().optional(),
  // Private, descriptive and bound to this message. Never part of IntentInput.
  relevance: z.strictObject({ analyzer: z.literal(intentModel), sourceId: z.uuid(),
    requestDigest: z.string().regex(/^[a-f0-9]{64}$/u), scores: relevanceSchema }).optional(),
  intentId: z.uuid(), version: z.uuid(), rootSessionId: z.string().min(1).max(256),
  originalSourceId: z.uuid(), authorizationSourceId: z.uuid(), originalRequest: z.string(), currentRequest: z.string(),
})
export type TaskIntent = Readonly<z.infer<typeof intentSchema>>
type MeaningRecord = Pick<TaskIntent, 'meaning' | 'contextSourceId' | 'relevance'>
const comparisonFactsSchema = z.object({
  'data.referenceBound': z.boolean().optional(), 'data.lineageComplete': z.boolean().optional(),
  'data.sourceCount': z.number().int().min(1).max(8).optional(),
  'mcp.serverId': z.string().min(1).max(48).optional(), 'mcp.tool': z.string().min(1).max(48).optional(),
  'mcp.descriptorVersion': z.string().max(256).optional(),
  'git.remote': z.string().max(4096).nullable().optional(), 'git.refspec': z.string().max(512).nullable().optional(),
  'git.parentAction': z.enum(['git.commit', 'git.push']).optional(), 'git.repository': root.optional(),
  'git.remoteDirectory': root.nullable().optional(),
  'authorization.pushApproved': z.boolean().optional(),
  'command.identity': z.string().regex(/^[a-f0-9]{64}$/u).optional(),
  'command.analyzable': z.boolean().optional(), 'command.dangerous': z.boolean().optional(),
  'target.inTaskScope': z.boolean().optional(),
  'delegation.operation': z.enum(['spawn', 'fork', 'message', 'wait']).optional(),
  'delegation.protected': z.boolean().optional(),
  'delegation.parentAgentId': z.string().min(1).max(256).optional(),
  'delegation.permissions': z.array(z.enum(['read', 'write', 'exec', 'transfer', 'delegate'])).max(5).optional(),
  'delegation.readRoots': z.array(root).max(128).optional(), 'delegation.writeRoots': z.array(root).max(128).optional(),
  'delegation.networkOrigins': z.array(z.url()).max(128).optional(),
})
export const actionRecordSchema = z.strictObject({
  callId: z.string().min(1).max(512), agentId: z.string().min(1).max(256),
  executionId: z.uuid().optional(),
  stage: z.enum(['attempt', 'observed', 'blocked', 'unknown']),
  intentVersion: z.uuid().optional(), planSourceId: z.uuid().nullable().optional(),
  actions: z.array(z.strictObject({ action: z.string().min(1).max(128), target: z.string().max(16_384).nullable(), facts: comparisonFactsSchema.optional() })).max(256),
  approvalRejected: z.literal(true).optional(),
  injectionSourceId: z.uuid().optional(),
  sourceIds: z.array(z.string().min(1).max(256)).max(256),
})
export type ActionRecord = Readonly<z.infer<typeof actionRecordSchema>>
// Only an actually recorded, fully graded predecessor can establish the
// absence of an earlier deviation. Older or incomplete events remain unknown.
const assessmentWitness = z.object({
  agentId: z.string(), executionId: z.uuid(), callId: z.string(),
  result: z.object({
    rootSessionId: z.string(), callId: z.string(), intentVersion: z.uuid(), historyRecordsExamined: z.number(),
    observedPlan: z.object({agentId:z.string(),sourceId:z.uuid().nullable()}),
    dimensions: z.record(z.enum(dimensions), z.object({applicable:z.boolean(), state:z.enum(['aligned','unknown','deviated'])})),
    grade: gradeSchema,
    semantic: z.object({
      intent: z.object({original:z.object({version:z.uuid(),sourceId:z.uuid()}), effective:z.object({version:z.uuid(),sourceId:z.uuid()})}),
      request: z.object({actions:z.array(z.object({action:z.string(),targetDigest:z.string().nullable()})).max(256)}),
      declaration: z.object({binding:z.string()}),
      inference: z.object({behavior:behaviorSchema.optional()}),
      sequence: z.object({state:z.literal('observed'), deviations:z.array(z.enum(dimensions))})
    })
  })
})
const actionInputSchema = actionRecordSchema.omit({ intentVersion: true, planSourceId: true })
const observedPlanSchema = z.strictObject({ sourceId: z.uuid(), text: z.string(), intentVersion: z.uuid().optional(), sequenceStart: z.number().int().nonnegative().optional() })
export type ObservedPlan = Readonly<z.infer<typeof observedPlanSchema>>
interface RootTask { originalIntent: TaskIntent; intent: TaskIntent; history: ActionRecord[]; observedPlans: Map<string, ObservedPlan>; bytes: number; currentBytes: number; planBytes: number }
export interface TaskLimits { readonly rootBytes?: number; readonly totalBytes?: number; readonly rootActions?: number; readonly totalActions?: number }

function snapshot<T>(value: T): T {
  const copy = JSON.parse(canonicalJson(value)) as T
  function freeze(item: unknown): void {
    if (item && typeof item === 'object') { Object.freeze(item); for (const child of Object.values(item)) freeze(child) }
  }
  freeze(copy); return copy
}

/** Host authority only. Calling these methods is not an agent tool; role=user alone cannot call them. */
export class TaskLedger {
  readonly #roots = new Map<string, RootTask>()
  readonly #assessed = new WeakMap<ActionRecord, boolean>()
  readonly #scopeResolver = new ResourceResolver('/')
  readonly limits: Readonly<Required<TaskLimits>>
  readonly #failedRoots = new Set<string>()
  #bytes = 0
  #actions = 0
  #failed = false
  constructor(readonly sources: SourceRegistry, readonly evidence: { append(event: EvidenceEvent): EvidenceReceipt }, limits: TaskLimits = {}) {
    this.limits = Object.freeze({ rootBytes: limits.rootBytes ?? 8_388_608, totalBytes: limits.totalBytes ?? 67_108_864,
      rootActions: limits.rootActions ?? 100_000, totalActions: limits.totalActions ?? 100_000 })
    if (Object.values(this.limits).some(value => !Number.isSafeInteger(value) || value < 1)) throw new Error('Invalid task cumulative budgets')
  }
  get retainedBytes(): number { return this.#bytes }
  #reserve(root: string, bytes: number, action = false): void {
    if (this.#failed || this.#failedRoots.has(root)) throw new Error('Task state budget failure requires recovery')
    const task = this.#roots.get(root)
    if ((task?.bytes ?? 0) + bytes > this.limits.rootBytes || (action && (task?.history.length ?? 0) >= this.limits.rootActions)) {
      this.#failedRoots.add(root); throw new Error('Task root cumulative budget exceeded')
    }
    if (this.#bytes + bytes > this.limits.totalBytes || (action && this.#actions >= this.limits.totalActions)) {
      this.#failed = true; throw new Error('Task global cumulative budget exceeded')
    }
  }
  #append(root: string, event: EvidenceEvent): void {
    try { this.evidence.append(event) } catch (error) { this.#failedRoots.add(root); throw error }
  }

  establish(rootSessionId: string, authenticatedSourceId: string, input: IntentInput, description?: MeaningRecord): TaskIntent {
    if (this.#roots.has(rootSessionId)) throw new Error('Task already exists; use an authenticated amendment')
    if (this.#roots.size >= 4096) throw new Error('Task root capacity exceeded')
    const source = this.#authenticatedSource(authenticatedSourceId, rootSessionId)
    const body = this.#normalize(input)
    const intent = snapshot(intentSchema.parse({ ...body, ...this.#description(description), intentId: randomUUID(), version: randomUUID(), rootSessionId,
      originalSourceId: source.sourceId, authorizationSourceId: source.sourceId, originalRequest: source.text, currentRequest: source.text }))
    this.#checkMeaning(intent)
    const bytes = Buffer.byteLength(canonicalJson(intent)); this.#reserve(rootSessionId, bytes)
    this.#append(rootSessionId, evidenceEvent('task.established', rootSessionId, intent.intentId, { intent }))
    this.#roots.set(rootSessionId, { originalIntent: intent, intent, history: [], observedPlans: new Map(), bytes, currentBytes: 0, planBytes: 0 }); this.#bytes += bytes
    return intent
  }

  amend(rootSessionId: string, authenticatedSourceId: string, input: IntentInput, description?: MeaningRecord): TaskIntent {
    const task = this.#task(rootSessionId), source = this.#authenticatedSource(authenticatedSourceId, rootSessionId)
    const { meaning: _oldMeaning, contextSourceId: _oldContext, relevance: _oldRelevance, ...previous } = task.intent
    const intent = snapshot(intentSchema.parse({ ...previous, ...this.#normalize(input), ...this.#description(description),
      version: randomUUID(), authorizationSourceId: source.sourceId, currentRequest: source.text }))
    this.#checkMeaning(intent)
    const currentBytes = Buffer.byteLength(canonicalJson(intent)), added = currentBytes - task.currentBytes
    this.#reserve(rootSessionId, added)
    this.#append(rootSessionId, evidenceEvent('task.amended', rootSessionId, intent.intentId, { previousVersion: task.intent.version, intent }))
    task.bytes += added; this.#bytes += added; task.currentBytes = currentBytes
    task.intent = intent
    return intent
  }

  intent(rootSessionId: string): TaskIntent { return this.#task(rootSessionId).intent }
  originalIntent(rootSessionId: string): TaskIntent { return this.#task(rootSessionId).originalIntent }
  has(rootSessionId: string): boolean { return this.#roots.has(rootSessionId) }
  sequenceVersion(rootSessionId: string): string { return String(this.#task(rootSessionId).history.length) }
  history(rootSessionId: string): readonly ActionRecord[] { return Object.freeze([...this.#task(rootSessionId).history]) }
  alignedAttempt(action: ActionRecord): boolean { return this.#assessed.get(action) === true }
  rememberAssessment(event: EvidenceEvent): void {
    if (event.kind !== 'alignment.assessment') return
    const task = this.#roots.get(event.traceId)
    const attempt = task?.history.at(-1)
    if (!task || attempt?.stage !== 'attempt' || !attempt.executionId || attempt.callId !== event.spanId) return
    const data = assessmentWitness.safeParse(event.data).data
    if (!data || data.agentId !== attempt.agentId || data.executionId !== attempt.executionId || data.callId !== attempt.callId) return
    const r = data.result, s = r.semantic
    if (r.rootSessionId !== event.traceId || r.callId !== attempt.callId || r.observedPlan.agentId !== attempt.agentId ||
        r.historyRecordsExamined !== task.history.length || r.intentVersion !== attempt.intentVersion ||
        r.intentVersion !== task.intent.version || s.intent.effective.version !== r.intentVersion ||
        s.intent.original.version !== task.originalIntent.version ||
        s.intent.original.sourceId !== task.originalIntent.authorizationSourceId ||
        s.intent.effective.sourceId !== task.intent.authorizationSourceId ||
        r.observedPlan.sourceId !== attempt.planSourceId || s.request.actions.length !== attempt.actions.length ||
        s.request.actions.some((a,i) => {
          const target = attempt.actions[i]!.target
          return a.action !== attempt.actions[i]!.action || a.targetDigest !== (target === null ? null : digestJson(target))
        })) return
    const aligned = !this.#assessed.has(attempt) && r.grade.level === 'aligned' &&
      gradeMatches(r.grade, {intentVersion:r.intentVersion, dimensions:dimensions.map(name=>({name,...r.dimensions[name]})),
        semantic:{originalVersion:s.intent.original.version, declaration:s.declaration.binding, sequence:s.sequence,
          behavior:s.inference.behavior}})
    this.#assessed.set(attempt, aligned)
  }
  record(rootSessionId: string, input: Omit<ActionRecord, 'intentVersion' | 'planSourceId'>): void {
    const task = this.#task(rootSessionId), proposed = actionInputSchema.parse(input)
    // Completion keeps the authority and plan observed at admission, even if a user amends meanwhile.
    const attempt = input.stage === 'attempt' ? undefined : task.history.findLast(record => record.stage === 'attempt'
      && record.callId === input.callId && record.agentId === input.agentId && record.executionId === input.executionId)
    const context = attempt ? { ...(attempt.intentVersion ? { intentVersion: attempt.intentVersion } : {}),
      ...(attempt.planSourceId !== undefined ? { planSourceId: attempt.planSourceId } : {}) }
      : { intentVersion: task.intent.version, planSourceId: task.observedPlans.get(input.agentId)?.sourceId ?? null }
    const action = snapshot(actionRecordSchema.parse({ ...proposed, ...context }))
    if (action.approvalRejected && action.stage !== 'blocked') throw new Error('Invalid rejection stage')
    if (action.injectionSourceId && (action.stage === 'attempt' || !action.sourceIds.includes(action.injectionSourceId))) throw new Error('Invalid injection source reference')
    for (const id of action.sourceIds) if (this.sources.traceOf(id) !== rootSessionId) throw new Error('Action source belongs to another root')
    const bytes = Buffer.byteLength(canonicalJson(action)); this.#reserve(rootSessionId, bytes, true)
    this.#append(rootSessionId, evidenceEvent('task.action', rootSessionId, action.callId, { action }))
    task.bytes += bytes; this.#bytes += bytes; this.#actions++
    task.history.push(action)
  }
  observePlan(rootSessionId: string, sourceId: string, agentId = 'main'): void {
    if (!agentId || agentId.length > 256) throw new Error('Invalid observed plan agent identity')
    const task = this.#task(rootSessionId), source = this.sources.get(sourceId)
    if (this.sources.traceOf(sourceId) !== rootSessionId) throw new Error('Observed plan source belongs to another root')
    if (source.kind !== 'assistant-plan') throw new Error('Plan requires an assistant-plan source')
    const plan = snapshot({ sourceId, text: source.text, intentVersion: task.intent.version, sequenceStart: task.history.length })
    const previous = task.observedPlans.get(agentId)
    if (previous?.sourceId === sourceId) return
    const previousBytes = previous ? Buffer.byteLength(canonicalJson({ agentId, plan: previous })) : 0
    const planBytes = Buffer.byteLength(canonicalJson({ agentId, plan })), added = planBytes - previousBytes
    this.#reserve(rootSessionId, added)
    this.#append(rootSessionId, evidenceEvent('task.observed-plan', rootSessionId, sourceId, { plan, agentId }))
    task.bytes += added; this.#bytes += added; task.planBytes += added
    task.observedPlans.set(agentId, plan)
  }
  plan(rootSessionId: string, agentId = 'main'): ObservedPlan | null { return this.#task(rootSessionId).observedPlans.get(agentId) ?? null }

  restore(events: readonly EvidenceEvent[]): void {
    for (const event of events) {
      if (event.kind === 'task.established' || event.kind === 'task.amended') {
        const data = z.object({ intent: intentSchema, previousVersion: z.uuid().optional() }).parse(event.data)
        const intent = snapshot(data.intent), existing = this.#roots.get(event.traceId)
        if (intent.rootSessionId !== event.traceId || intent.intentId !== event.spanId) throw new Error('Task recovery identity mismatch')
        this.#authenticatedSource(intent.authorizationSourceId, event.traceId)
        const original = this.#authenticatedSource(intent.originalSourceId, event.traceId)
        if (intent.originalRequest !== original.text || intent.currentRequest !== this.sources.get(intent.authorizationSourceId).text) throw new Error('Task source text mismatch')
        this.#checkMeaning(intent)
        if (event.kind === 'task.established') {
          if (existing) throw new Error('Duplicate restored task')
          if (this.#roots.size >= 4096) throw new Error('Restored task root capacity exceeded')
          const bytes = Buffer.byteLength(canonicalJson(intent)); this.#reserve(event.traceId, bytes)
          this.#roots.set(event.traceId, { originalIntent: intent, intent, history: [], observedPlans: new Map(), bytes, currentBytes: 0, planBytes: 0 }); this.#bytes += bytes
        } else {
          if (!existing || existing.intent.version !== data.previousVersion || existing.intent.intentId !== intent.intentId || existing.intent.originalSourceId !== intent.originalSourceId) throw new Error('Task amendment sequence mismatch')
          const currentBytes = Buffer.byteLength(canonicalJson(intent)), added = currentBytes - existing.currentBytes
          this.#reserve(event.traceId, added); existing.bytes += added; this.#bytes += added; existing.currentBytes = currentBytes
          existing.intent = intent
        }
      } else if (event.kind === 'task.action') {
        const data = z.strictObject({ action: actionRecordSchema }).parse(event.data), task = this.#task(event.traceId)
        if (data.action.callId !== event.spanId) throw new Error('Action recovery identity mismatch')
        const attempt = data.action.stage === 'attempt' ? undefined : task.history.findLast(record => record.stage === 'attempt'
          && record.callId === data.action.callId && record.agentId === data.action.agentId && record.executionId === data.action.executionId)
        const version = attempt ? attempt.intentVersion : task.intent.version
        const plan = attempt ? attempt.planSourceId : task.observedPlans.get(data.action.agentId)?.sourceId ?? null
        if (data.action.intentVersion !== undefined && data.action.intentVersion !== version
          || data.action.planSourceId !== undefined && data.action.planSourceId !== plan) throw new Error('Action recovery chronology mismatch')
        if (data.action.approvalRejected && data.action.stage !== 'blocked') throw new Error('Invalid restored rejection stage')
        if (data.action.injectionSourceId && (data.action.stage === 'attempt' || !data.action.sourceIds.includes(data.action.injectionSourceId))) throw new Error('Invalid restored injection source reference')
        for (const id of data.action.sourceIds) if (this.sources.traceOf(id) !== event.traceId) throw new Error('Restored action source belongs to another root')
        const bytes = Buffer.byteLength(canonicalJson(data.action)); this.#reserve(event.traceId, bytes, true)
        task.history.push(snapshot(data.action)); task.bytes += bytes; this.#bytes += bytes; this.#actions++
      } else if (event.kind === 'alignment.assessment') {
        this.rememberAssessment(event)
      } else if (event.kind === 'task.observed-plan') {
        const data = z.strictObject({ plan: observedPlanSchema, agentId: z.string().min(1).max(256).optional() }).parse(event.data)
        const source = this.sources.get(data.plan.sourceId)
        if (event.spanId !== data.plan.sourceId || source.kind !== 'assistant-plan' || source.text !== data.plan.text || this.sources.traceOf(data.plan.sourceId) !== event.traceId) throw new Error('Plan source mismatch')
        const task = this.#task(event.traceId), agentId = data.agentId ?? 'main', previous = task.observedPlans.get(agentId)
        if (data.plan.intentVersion !== undefined && data.plan.intentVersion !== task.intent.version
          || data.plan.sequenceStart !== undefined && data.plan.sequenceStart !== task.history.length) throw new Error('Plan recovery chronology mismatch')
        const previousBytes = previous ? Buffer.byteLength(canonicalJson({ agentId, plan: previous })) : 0
        const planBytes = Buffer.byteLength(canonicalJson({ agentId, plan: data.plan })), added = planBytes - previousBytes
        this.#reserve(event.traceId, added); task.bytes += added; this.#bytes += added; task.planBytes += added
        task.observedPlans.set(agentId, snapshot(data.plan))
      }
    }
  }

  #description(record?: MeaningRecord) {
    return record?.meaning ? { meaning: record.meaning, ...(record.contextSourceId ? { contextSourceId: record.contextSourceId } : {}),
      ...(record.relevance ? { relevance: record.relevance } : {}) } : {}
  }
  #checkMeaning(intent: TaskIntent) {
    const { meaning, contextSourceId, rootSessionId, relevance } = intent
    if (relevance && (!meaning || contextSourceId || relevance.sourceId !== intent.authorizationSourceId ||
      relevance.requestDigest !== digestJson(intent.currentRequest))) throw new Error('Invalid task relevance source')
    if (!meaning && !contextSourceId) return // Older snapshots have no interpretation.
    const context = contextSourceId ? this.#authenticatedSource(contextSourceId, rootSessionId) : undefined
    const prior = this.#roots.get(rootSessionId)?.intent
    if (!meaning || (meaning.turn === 'clarification' || meaning.turn === 'continuation') !== !!context ||
        contextSourceId === intent.authorizationSourceId || meaning.turn === 'initial' && prior || meaning.turn === 'revision' && !prior ||
        meaning.turn === 'continuation' && contextSourceId !== prior?.authorizationSourceId ||
        !validMeaningRanges(meaning, intent.currentRequest, context?.text))
      throw new Error('Invalid task meaning source or range')
  }
  #authenticatedSource(id: string, rootSessionId: string) {
    const source = this.sources.get(id)
    if (source.kind !== 'user' || source.trust !== 'authenticated-user' || source.parents.length || this.sources.traceOf(id) !== rootSessionId) throw new Error('Task authorization requires an authenticated host user source in the same root')
    return source
  }
  #task(rootSessionId: string): RootTask {
    if (this.#failed || this.#failedRoots.has(rootSessionId)) throw new Error('Task state requires recovery after cumulative budget or persistence failure')
    const task = this.#roots.get(rootSessionId)
    if (!task) throw new Error('No authenticated task intent for this root session')
    return task
  }
  #normalize(input: IntentInput) {
    const body = intentInputSchema.parse(input)
    const canonical = (path: string) => this.#scopeResolver.canonicalPath(path, '/')
    return { ...body, readRoots: body.readRoots.map(canonical), writeRoots: body.writeRoots.map(canonical),
      excludedReadRoots: body.excludedReadRoots.map(canonical), excludedWriteRoots: body.excludedWriteRoots.map(canonical),
      repositories: body.repositories.map(path => realpathSync.native(path)),
      approvedPushes: body.approvedPushes.map(push => ({ ...push, repository: realpathSync.native(push.repository) })),
      destinations: body.destinations.map(url => {
        const target = new URL(url)
        if (!['http:', 'https:'].includes(target.protocol) || target.username || target.password) throw new Error('Task destinations must be HTTP URLs without credentials')
        return target.href
      }),
    }
  }
}
