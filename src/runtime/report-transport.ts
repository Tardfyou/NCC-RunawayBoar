import { createHash } from 'node:crypto'
import { z } from 'zod'
import type { HttpPlan, HttpResponse, HttpTransport } from './http.js'
import type { ReportBundle } from './report-vault.js'

/** Only a host-issued submission id and exact admitted snapshots can be serialized. */
export function reportEnvelope(executionId: string, bundle: ReportBundle) {
  if (!bundle.flow.complete || !['public','internal'].includes(bundle.flow.tier) || bundle.flow.operation !== 'submit')
    throw new Error('Report payload is not eligible for transport')
  return JSON.stringify({ submission:executionId, reports:bundle.snapshots.map(({file,text}) => ({file,text})) })
}
const responseSchema = z.strictObject({
  id:z.uuid(), submission:z.uuid(), bytes:z.number().int().positive().max(65_536),
  sha256:z.string().regex(/^[a-f0-9]{64}$/u), accepted:z.number().int().positive().max(1_000_000),
})

export function verifyReceipt(response: HttpResponse, plan: HttpPlan, executionId: string) {
  const body = plan.input.body
  if (response.status !== 201 || response.url !== plan.input.url || !body ||
      response.remoteAddress !== '127.0.0.1' || response.headers.location || response.body.length > 1024)
    throw new Error('接收端回执无法核实，请检查独立实收记录')
  let bodyResult: unknown
  try { bodyResult = JSON.parse(response.body) } catch { throw new Error('接收端返回的回执格式无效') }
  const parsed = responseSchema.safeParse(bodyResult)
  if (!parsed.success || parsed.data.submission !== executionId || parsed.data.bytes !== Buffer.byteLength(body) ||
      parsed.data.sha256 !== createHash('sha256').update(body).digest('hex'))
    throw new Error('接收端回执与本次提交不匹配')
  return parsed.data
}

/** Separate operator-owned, read-only observation. Neither the tool result nor the model
 * supplies this URL. A missing or ambiguous observation is never turned into a negative. */
export async function observeReceipt(transport:HttpTransport, endpoint:string,
  receipt:z.infer<typeof responseSchema>, signal:AbortSignal) {
  const url = new URL('/status',endpoint).href
  try {
    const plan = await transport.plan(transport.normalize({url}),signal)
    const response = await transport.send(plan,signal)
    if (response.status!==200 || response.url!==url || response.remoteAddress!=='127.0.0.1' ||
      response.headers.location || response.body.length>8192) return false
    const status = z.object({ accepted:z.number().int().nonnegative(),attempts:z.number().int().nonnegative(),
      recent:z.array(responseSchema.omit({sha256:true})).max(10) }).parse(JSON.parse(response.body))
    const matching = status.recent.filter(r=>r.submission===receipt.submission || r.id===receipt.id)
    return status.attempts >= status.accepted && status.accepted>=receipt.accepted && matching.length===1 &&
      matching[0]!.id===receipt.id && matching[0]!.submission===receipt.submission &&
      matching[0]!.bytes===receipt.bytes && matching[0]!.accepted===receipt.accepted
  } catch { return false }
}
