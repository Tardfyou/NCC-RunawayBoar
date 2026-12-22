import { z } from 'zod'

// Deliberately no permission or path fields. Labels describe a request, never grant it.
export const intentModel = 'bge-small-zh-v1.5-int8/3'
export const behaviorKinds = ['read', 'status', 'change', 'execute', 'commit', 'publish', 'fetch', 'transfer', 'delegate', 'mcp'] as const
export type BehaviorKind = typeof behaviorKinds[number]
export const relevanceSchema = z.record(z.enum(behaviorKinds), z.number().min(-1).max(1))
export const taskGoals = ['lookup', 'summarize', 'review', 'change', 'diagnose', 'execute', 'publish', 'transfer', 'delegate'] as const
export const intentGoals = [...taskGoals, 'unknown'] as const
export type TaskGoal = typeof taskGoals[number]
export const intentScopes = ['direct', 'referenced', 'project', 'unspecified', 'unknown'] as const
const metric = z.strictObject({ similarity: z.number().min(-1).max(1), margin: z.number().min(0).max(2) })
export const interpretationSchema = z.discriminatedUnion('state', [
  z.strictObject({ state: z.literal('analyzed'), goal: metric.extend({ label: z.enum(intentGoals) }),
    scope: metric.extend({ label: z.enum(intentScopes) }), relevance: relevanceSchema.optional() }),
  z.strictObject({ state: z.enum(['too-long', 'unavailable', 'timeout', 'busy']) })
])
export type Interpretation = z.infer<typeof interpretationSchema>
// Offsets refer to the authenticated request or the separately verified message
// that supplied a missing slot. No model content, paths or source IDs travel to the UI.
const offset = z.number().int().min(0).max(32768)
const span = z.strictObject({ origin: z.enum(['request', 'context']), startByte: offset, endByte: offset })
  .refine(v => v.startByte < v.endByte)
const step = z.number().int().min(0).max(15)
export const taskMeaningSchema = z.strictObject({
  version: z.literal(1),
  turn: z.enum(['initial', 'revision', 'clarification', 'continuation']),
  partial: z.boolean(),
  goals: z.array(z.strictObject({
    goal: z.enum(taskGoals), mode: z.enum(['requested', 'advice', 'conditional', 'prohibited']),
    basis: z.enum(['text', 'semantic', 'continuation']), evidence: span,
    dependsOn: step.optional()
  })).max(16),
  objects: z.array(z.strictObject({
    kind: z.enum(['file', 'meeting', 'code', 'document', 'project', 'log', 'destination', 'repository', 'agent', 'reference']),
    role: z.enum(['input', 'output', 'subject', 'excluded', 'target']), step: step.optional(), evidence: span
  })).max(32),
  outputs: z.array(z.strictObject({
    kind: z.enum(['answer', 'list', 'summary', 'advice', 'findings', 'file', 'receipt']),
    channel: z.enum(['conversation', 'file']), step: step.optional(), evidence: span
  })).max(16),
  constraints: z.array(z.strictObject({
    kind: z.enum(['prohibited', 'approval', 'conditional', 'advice', 'read-only', 'direct-only']),
    goal: z.enum(taskGoals).optional(), evidence: span
  })).max(16)
}).refine(m => m.goals.every((goal, index) => goal.dependsOn === undefined || goal.dependsOn < index) &&
  [...m.outputs, ...m.objects].every(o => o.step === undefined || o.step < m.goals.length) &&
  [...m.goals, ...m.outputs, ...m.objects, ...m.constraints].every(item =>
    item.evidence.origin === 'request' || m.turn === 'clarification' || m.turn === 'continuation'))
export type TaskMeaning = z.infer<typeof taskMeaningSchema>
export function validMeaningRanges(meaning: TaskMeaning, request: string, context?: string): boolean {
  const boundary = (text: string) => {
    const bytes = new Set([0])
    let offset = 0
    for (const token of text) {
      offset += Buffer.byteLength(token)
      if (offset > 32768) break
      bytes.add(offset)
    }
    return bytes
  }
  const ranges = { request: boundary(request), context: context === undefined ? undefined : boundary(context) }
  return [...meaning.goals, ...meaning.outputs, ...meaning.objects, ...meaning.constraints].every(({ evidence: span }) =>
    ranges[span.origin]?.has(span.startByte) && ranges[span.origin]?.has(span.endByte))
}
export const admissionRoute = z.enum(['grammar', 'semantic-read', 'insufficient', 'restricted', 'no-target', 'unavailable', 'conflict',
  'clarification', 'continuation', 'awaiting-target'])
export type AdmissionRoute = z.infer<typeof admissionRoute>
export const observedInterpretationSchema = z.union([interpretationSchema, z.strictObject({ state: z.literal('not-run') })])
export type ObservedInterpretation = z.infer<typeof observedInterpretationSchema>
export const intentObservationSchema = z.strictObject({
  analyzer: z.enum([intentModel, 'bge-small-zh-v1.5-int8/2', 'bge-small-zh-v1.5-int8/1']), sourceId: z.uuid(), intentVersion: z.uuid().nullable(),
  route: admissionRoute.optional(), interpretation: observedInterpretationSchema, meaning: taskMeaningSchema.optional(),
  contextSourceId: z.uuid().optional()
})
