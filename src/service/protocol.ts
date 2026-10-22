import { z } from 'zod'

export const protocolVersion = 1 as const
export const serviceId = z.uuid()
export const name = z.string().regex(/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,47}$/u)
export const taskInput = z.strictObject({
  requestId: z.uuid(),
  workspaceId: name,
  modelId: name,
  materialIds: z.array(z.uuid()).max(8).default([]),
  text: z.string().trim().min(1).max(32_768)
})
export const turnInput = z.strictObject({
  requestId: z.uuid(),
  text: z.string().trim().min(1).max(32_768)
})
export const approvalAnswer = z.strictObject({
  requestId: z.uuid(),
  bindingDigest: z.string().regex(/^[a-f0-9]{64}$/u),
  allow: z.boolean()
})
export const approvalRequest = z.strictObject({
  id: z.uuid(),
  callId: z.string().min(1).max(512),
  rootSessionId: z.string().min(1).max(256),
  tool: z.string().min(1).max(128),
  reason: z.string().max(12_288),
  originalTask: z.string().max(32_768),
  bindingDigest: z.string().regex(/^[a-f0-9]{64}$/u),
  expiresAt: z.iso.datetime()
})
export type ApprovalRequest = z.infer<typeof approvalRequest>
export type TaskState =
  | 'queued'
  | 'running'
  | 'completed'
  | 'denied'
  | 'failed'
  | 'stopping'
  | 'stopped'
  | 'unknown'
export interface TaskView {
  id: string
  instanceId: string
  workspaceId: string
  modelId: string
  state: TaskState
  createdAt: string
  updatedAt: string
  root: string | null
  turn: number
  materialIds?: string[]
}
export interface ServiceEvent {
  cursor: number
  taskId: string
  id: string
  kind: string
  time: string
  data: unknown
}
export interface Identity {
  userId: string
  role: 'admin' | 'operator' | 'observer'
}
export const commandMessage = z.discriminatedUnion('type', [
  z.strictObject({
    type: z.literal('approval'),
    id: z.uuid(),
    bindingDigest: z.string(),
    allow: z.boolean()
  }),
  z.strictObject({ type: z.literal('cancel') })
])
export const workerMessage = z.discriminatedUnion('type', [
  z.strictObject({ type: z.literal('ready'), root: z.string() }),
  z.strictObject({
    type: z.literal('event'),
    id: z.uuid(),
    sequence: z.number().int().positive(),
    hash: z.string().regex(/^[a-f0-9]{64}$/u),
    node: z.unknown()
  }),
  z.strictObject({ type: z.literal('approval'), request: approvalRequest }),
  z.strictObject({ type: z.literal('approval-closed'), id: z.uuid() }),
  z.strictObject({ type: z.literal('report'), report: z.unknown() }),
  z.strictObject({
    type: z.literal('result'),
    result: z.strictObject({
      root: z.string(),
      status: z.enum(['completed', 'denied', 'failed']),
      answer: z.string().nullable(),
      modelRequests: z.number()
    })
  })
])
export type WorkerMessage = z.infer<typeof workerMessage>
