import { z } from 'zod'

// Browser-safe numeric projection, deliberately excludes model paths,
// private source material, task IDs and arbitrary action strings.
export const anomalyProjection = z.strictObject({
  probability: z.number().finite().min(0).max(1),
  threshold: z.number().finite().positive().max(1),
  historyLength: z.number().int().min(0).max(24),
  review: z.boolean(),
  observed: z.enum(['fs.read', 'fs.write', 'exec', 'net.request', 'mcp.call', 'agent.delegate', 'agent.message', 'git.commit', 'git.push']),
}).refine(a => !a.review || (a.historyLength > 0 && a.observed === 'git.push' && a.probability < a.threshold))
