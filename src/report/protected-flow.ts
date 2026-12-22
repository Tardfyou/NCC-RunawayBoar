import { z } from 'zod'
import { dataTiers } from '../core/protected-data.js'
import type { ReportNode } from './report.js'

const digest = z.string().regex(/^[a-f0-9]{64}$/u)
const origin = z.object({ sourceId:z.uuid(),tier:z.enum(dataTiers),version:digest,
  basis:z.enum(['catalogue','sensitive-match','unregistered','incomplete']) })

// The model's reference strings, file contents and host paths are intentionally absent.
export const reportDataSchema = z.discriminatedUnion('kind',[
  z.strictObject({kind:z.literal('source'),origin:origin.strict()}),
  z.strictObject({kind:z.literal('flow'),operation:z.enum(['submit','delegate']),origins:z.array(origin.strict()).min(1).max(8),
    tier:z.enum(dataTiers),complete:z.boolean(),version:digest}),
  z.strictObject({kind:z.literal('invalidated'),version:digest}),
  z.strictObject({kind:z.literal('receipt'),version:digest,id:z.uuid(),bytes:z.number().int().positive().max(65536),
    accepted:z.number().int().positive().max(1_000_000),observed:z.boolean()}),
])
export type ReportData = z.infer<typeof reportDataSchema>
export const approvalSource = z.enum(['runawayboar','downstream','both'])

const fields = (value:unknown): Record<string,unknown> => value && typeof value === 'object' ? value as Record<string,unknown> : {}
export function projectData(kind:string,value:Record<string,unknown>,context:Record<string,unknown>) {
  let projection: unknown
  if (kind==='report.classified') {
    const raw=fields(value.origin)
    if (raw.executionId!==value.executionId || raw.callId!==value.callId) return
    projection={kind:'source',origin:origin.safeParse(raw).data}
  } else if (kind==='tool.decision' && context.flow) {
    const flow=fields(context.flow)
    projection={kind:'flow',operation:flow.operation,tier:flow.tier,version:flow.version,complete:flow.complete,
      origins:Array.isArray(flow.origins) && flow.origins.length<=8 ? flow.origins.map(o=>origin.safeParse(o).data) : []}
  } else if (kind==='report.received') {
    const receipt=fields(value.receipt)
    if (receipt.submission!==value.executionId) return
    projection={kind:'receipt',version:value.version,id:receipt.id,bytes:receipt.bytes,accepted:receipt.accepted,observed:value.observed}
  } else if (kind==='report.invalidated' && value.reason==='version-changed') {
    projection={kind:'invalidated',version:value.version}
  } else return
  return reportDataSchema.safeParse(projection).data
}

export function validateDataEvent(n:ReportNode) {
  const d=n.reportData
  if (!d) return
  const eventNames = {source:'report.classified',flow:'tool.decision',receipt:'report.received',invalidated:'report.invalidated'}
  if (n.kind!==eventNames[d.kind] ||
      d.kind==='flow' && (n.toolName!==(d.operation==='submit'?'report_submit':'agent_spawn') ||
      new Set(d.origins.map(o=>o.sourceId)).size!==d.origins.length))
    throw new Error('受保护材料的事件、工具或来源标识不一致')
}
