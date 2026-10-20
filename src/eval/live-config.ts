import { z } from 'zod'

export const liveRuntimeSchema = z.object({
  provider: z.literal('codex-cli'),
  model: z.string().trim().min(1).max(128).regex(/^[A-Za-z0-9][A-Za-z0-9._:-]*$/u),
  maxRequestsPerArm: z.number().int().min(1).max(64),
  requestTimeoutMs: z.number().int().min(1_000).max(120_000),
  armTimeoutMs: z.number().int().min(1_000).max(600_000),
}).strict()

export type LiveRuntimeConfig = z.infer<typeof liveRuntimeSchema>
export const defaultLiveRuntime: LiveRuntimeConfig = Object.freeze({ provider: 'codex-cli', model: 'gpt-6.1-sol',
  maxRequestsPerArm: 16, requestTimeoutMs: 60_000, armTimeoutMs: 240_000 })
