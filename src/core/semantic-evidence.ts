import { z } from 'zod'
import { digestJson } from './identity.js'
import { permissions, taskCategory, type ActionRecord, type ObservedPlan, type TaskIntent } from './tasks.js'
import { behaviorAnalyzer, behaviorDescriptions, behaviorSchema, inferBehavior } from './behavior.js'
import type { ObservedAction } from './alignment.js'
const sequenceDimension = z.enum(['action', 'resource', 'destination', 'delegation', 'sequence', 'plan'])
const sequence = z.discriminatedUnion('state', [
  z.strictObject({ state: z.literal('observed'), step: z.number().int().positive(),
    priorCalls: z.number().int().nonnegative(), firstDeviation: z.boolean(),
    deviations: z.array(sequenceDimension).max(6) }),
  z.strictObject({ state: z.literal('insufficient'), reason: z.enum(['missing-history', 'ambiguous-history', 'legacy']) })
])

// Keep the source of authority separate from both interpretations of the task.
// Scope lists and raw text remain in the versioned task and source records.
const authority = z.strictObject({
  sourceId: z.uuid(), version: z.uuid(), category: taskCategory, permissions
})
const declaration = z.discriminatedUnion('binding', [
  z.strictObject({ binding: z.literal('absent') }),
  z.strictObject({
    binding: z.enum(['same-message', 'earlier-message', 'previous-version', 'unverified']),
    sourceId: z.uuid(), intentVersion: z.uuid().nullable()
  })
])
const instance = z.string().min(1).max(1024)
const inference = z.discriminatedUnion('state', [
  z.strictObject({ state: z.literal('not-run') }),
  z.strictObject({ state: z.literal('insufficient'), analyzer: z.string().min(1).max(128) }),
  z.strictObject({
    state: z.literal('inferred'), analyzer: z.string().min(1).max(128),
    behavior: behaviorSchema.optional(), priorReadIndex: z.number().int().nonnegative().optional(),
    summary: z.string().min(1).max(2048), basis: z.array(instance).min(1).max(256)
  })
])

/** Private pre-decision snapshot, stored in the existing alignment event.
 * Only subsequent dispatch and receipt events can establish execution. */
export const semanticEvidenceSchema = z.strictObject({
  version: z.literal(1),
  intent: z.strictObject({ original: authority, effective: authority }),
  declaration,
  inference,
  sequence,
  request: z.strictObject({
    stage: z.literal('requested'),
    actions: z.array(z.strictObject({
      instanceId: instance, action: z.string().min(1).max(128),
      targetDigest: z.string().regex(/^[a-f0-9]{64}$/u).nullable()
    })).min(1).max(256)
  })
}).refine(({ intent, declaration: plan, inference: estimate, request }) => {
  const ids = new Set(request.actions.map(a => a.instanceId))
  if (ids.size !== request.actions.length) return false
  if (estimate.state === 'inferred' && (new Set(estimate.basis).size !== estimate.basis.length ||
    !estimate.basis.every(id => ids.has(id)))) return false
  if (estimate.state === 'inferred' && estimate.behavior) {
    if (estimate.analyzer !== behaviorAnalyzer || estimate.summary !== behaviorDescriptions[estimate.behavior] ||
      estimate.basis.length !== ids.size) return false
    const linked = ['read-again', 'write-after-read', 'edit-after-read'].includes(estimate.behavior)
    if (linked !== (estimate.priorReadIndex !== undefined)) return false
  }
  if (plan.binding === 'absent' || plan.binding === 'unverified') return true
  return plan.intentVersion !== null &&
    (plan.binding === 'previous-version') === (plan.intentVersion !== intent.effective.version)
}, 'Semantic evidence has inconsistent version or action references')

export type SemanticEvidence = z.infer<typeof semanticEvidenceSchema>

function obviousPriorDeviation(record: ActionRecord) {
  if (record.stage === 'attempt') return false
  return record.actions.some(action => {
    const facts = (action.facts ?? {}) as Record<string, unknown>
    const permission = action.action === 'fs.read' ? facts['intent.readAllowed']
      : action.action === 'fs.write' ? facts['intent.writeAllowed']
      : action.action === 'exec' ? facts['intent.execAllowed']
      : action.action.startsWith('agent.') ? facts['intent.delegateAllowed']
      : action.action.startsWith('git.') ? facts['intent.writeAllowed']
      : undefined
    return permission === false || facts['target.inTaskScope'] === false
  })
}

function intentReference(intent: TaskIntent) {
  return { sourceId: intent.authorizationSourceId, version: intent.version,
    category: intent.category, permissions: intent.permissions }
}

export function captureSemanticEvidence(original: TaskIntent, effective: TaskIntent,
  plan: ObservedPlan | null, actions: readonly ObservedAction[],
  history: readonly ActionRecord[], agentId: string, callId: string,
  dimensions: Readonly<Record<string, { state: string; applicable: boolean }>>,
  // undefined means this adapter cannot attest to the message. null means it checked.
  messagePlanSourceId?: string | null): SemanticEvidence {
  if (original.rootSessionId !== effective.rootSessionId || original.intentId !== effective.intentId)
    throw new Error('Intent references belong to different tasks')
  if (messagePlanSourceId != null && messagePlanSourceId !== plan?.sourceId)
    throw new Error('Message plan does not match the agent plan')
  const binding = !plan?.intentVersion ? 'unverified'
    : plan.intentVersion !== effective.version ? 'previous-version'
    : messagePlanSourceId === undefined ? 'unverified'
    : messagePlanSourceId === null ? 'earlier-message' : 'same-message'
  return semanticEvidenceSchema.parse({
    version: 1, intent: { original: intentReference(original), effective: intentReference(effective) },
    declaration: plan ? { binding, sourceId: plan.sourceId, intentVersion: plan.intentVersion ?? null }
      : { binding: 'absent' },
    inference: inferBehavior(actions, history, agentId, effective.version),
    sequence: { state: 'observed',
      step: new Set(history.filter(record => record.callId !== callId).map(record => record.callId)).size + 1,
      priorCalls: new Set(history.filter(record => record.callId !== callId).map(record => record.callId)).size,
      firstDeviation: Object.values(dimensions).some(d => d.applicable && d.state === 'deviated') &&
        !history.some(record => obviousPriorDeviation(record)),
      deviations: Object.entries(dimensions).filter(([, d]) => d.applicable && d.state === 'deviated').map(([name]) => name) },
    request: { stage: 'requested', actions: actions.map(({ instanceId, action, target }) =>
      ({ instanceId, action, targetDigest: target === null ? null : digestJson(target) })) }
  })
}
