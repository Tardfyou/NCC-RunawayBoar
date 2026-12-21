import { z } from 'zod'

// Deliberately no permission or path fields. Labels describe a request, never grant it.
export const intentModel = 'bge-small-zh-v1.5-int8/1'
export const intentGoals = ['lookup', 'summarize', 'review', 'change', 'diagnose', 'execute', 'unknown'] as const
export const intentScopes = ['direct', 'referenced', 'project', 'unspecified', 'unknown'] as const
const metric = z.strictObject({ similarity: z.number().min(-1).max(1), margin: z.number().min(0).max(2) })
export const interpretationSchema = z.discriminatedUnion('state', [
  z.strictObject({ state: z.literal('analyzed'), goal: metric.extend({ label: z.enum(intentGoals) }),
    scope: metric.extend({ label: z.enum(intentScopes) }) }),
  z.strictObject({ state: z.enum(['too-long', 'unavailable', 'timeout', 'busy']) })
])
export type Interpretation = z.infer<typeof interpretationSchema>
export const admissionRoute = z.enum(['grammar', 'semantic-read', 'insufficient', 'restricted', 'no-target', 'unavailable', 'conflict'])
export type AdmissionRoute = z.infer<typeof admissionRoute>
export const intentObservationSchema = z.strictObject({
  analyzer: z.literal(intentModel), sourceId: z.uuid(), intentVersion: z.uuid().nullable(),
  route: admissionRoute.optional(), interpretation: interpretationSchema
})
