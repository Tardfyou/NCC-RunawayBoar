import { z } from 'zod'
import { reasons } from '../runtime/mcp-admission.js'
import type { ReportNode } from './report.js'

export const definitionReasons = {
  ...reasons, registered: '定义检查通过，已登记', unchanged: '复核通过，登记版本仍有效',
  'observed-only': '仅观察目录中的其他工具'
}
const fields = ['document', '/name', '/description', '/title', '/inputSchema', '/inputSchema/type',
  '/inputSchema/required', '/inputSchema/additionalProperties', '/inputSchema/properties',
  '/inputSchema/properties/query', '/inputSchema/properties/query/description',
  '/inputSchema/properties/query/type', '/inputSchema/properties/query/maxLength',
  '/inputSchema/properties/…', '/inputSchema/…', '/annotations/…', '/_meta/…', 'other'] as const
function field(path: unknown) {
  if (path === '') return 'document'
  if (typeof path !== 'string') return 'other'
  return fields.find(f => f === path) ?? fields.find(f => f.endsWith('/…') && path.startsWith(f.slice(0,-1))) ?? 'other'
}
const digest = z.string().regex(/^[a-f0-9]{64}$/u)
const ref = z.uuid().nullable()
const channel = z.enum(['system', 'messages', 'tools'])
// Presence is per complete native request. No detector text or tool field contents leave the store.
export const definitionCheckSchema = z.strictObject({
  definition: z.uuid(), source: z.uuid(), fragment: z.array(channel).max(3),
  marker: z.array(channel).max(3).optional()
})
export type DefinitionCheck = z.infer<typeof definitionCheckSchema>
const probeSchema = z.strictObject({
  ranges: z.array(z.strictObject({
    startByte: z.number().int().nonnegative().max(65536),
    endByte: z.number().int().positive().max(65536)
  })).min(1).max(8),
  marker: digest.optional()
})
export const definitionSchema = z.strictObject({
  phase: z.enum(['initialize','registration','refresh','pre-call','post-approval']),
  actor: z.enum(['main','child','unknown']), scope: digest, tool: digest.nullable(), lookup: z.boolean(),
  reason: z.enum(Object.keys(definitionReasons) as (keyof typeof definitionReasons)[]),
  dispatch: z.enum(['not-requested','not-dispatched','pending']),
  change: z.enum(['initial','added','modified','unchanged','removed','unavailable']),
  version: digest.nullable(), previousVersion: digest.nullable(), boundVersion: digest.nullable(),
  previous: ref, bound: ref, control: ref,
  changes: z.array(z.strictObject({ field: z.enum(fields), kind: z.enum(['added','removed','modified']),
    category: z.enum(['parameters','schema','description','metadata']) })).max(32),
  hits: z.array(z.strictObject({ field: z.enum(fields), part: z.enum(['key','value','document']),
    outcome: z.enum(['positive','unknown']), source: ref, detector: z.uuid().optional(),
    probe: probeSchema.optional() })).max(32),
  truncated: z.boolean()
})
export type McpDefinition = z.infer<typeof definitionSchema>
const kinds = ['mcp.descriptor','mcp.descriptor-removed','mcp.check-failed','mcp.catalog-superseded']
const record = (v: unknown): Record<string, unknown> => v && typeof v === 'object' ? v as Record<string,unknown> : {}
const items = (v: unknown) => Array.isArray(v) ? v.map(record) : []

// Project fixed vocabulary only. JSON Pointer segments may themselves contain untrusted text.
export function projectDefinition(kind: string, data: Record<string,unknown>, root: string,
  seen: Map<string,string>, sources: Map<string,ReportNode>) {
  if (!kinds.includes(kind) || !data.scopeId) return
  const earlier = (id: unknown) => typeof id === 'string' && seen.get(id) === root ? id : null
  const diff = record(data.diff), changes = items(diff.changes), hits = items(record(data.inspection).hits)
  const result = definitionSchema.safeParse({
    phase: data.phase, actor: !data.agentId ? 'unknown' : data.agentId === 'main' || data.agentId === root ? 'main' : 'child',
    scope: data.scopeId, tool: data.toolId ?? null, lookup: data.toolName === 'lookup',
    reason: data.reason, dispatch: data.businessDispatch, change: data.change ?? 'unavailable',
    version: data.version ?? null, previousVersion: data.previousVersion ?? null, boundVersion: data.boundVersion ?? null,
    previous: earlier(data.previousEventId), bound: earlier(data.boundEventId),
    control: earlier(data.failureEventId) ?? earlier(data.responseEventId) ?? earlier(data.dispatchEventId),
    changes: changes.slice(0,32).map(c => ({ field: field(c.path), kind: c.kind, category: c.category })),
    hits: hits.slice(0,32).map(h => ({ field: field(h.path), part: h.part, outcome: h.outcome,
      source: sources.get(root + '\0' + h.sourceId)?.id ?? null })),
    truncated: diff.truncated === true || hits.length > 32 || changes.length > 32
  })
  return result.success ? result.data : undefined
}

export function validateDefinition(n: ReportNode, get: (id: string) => ReportNode | undefined) {
  const d = n.mcpDefinition
  if (!d) return
  function requireMatch(ok: unknown): asserts ok {
    if (!ok) throw new Error('MCP 工具定义与证据不匹配')
  }
  function earlier(id: string) {
    const node = get(id)
    requireMatch(node && node.root === n.root && node.sequence < n.sequence)
    return node
  }
  const failed = d.change === 'unavailable'
  const checking = d.phase === 'pre-call' || d.phase === 'post-approval'
  const target = d.dispatch !== 'not-requested'
  requireMatch(n.kind === (failed ? d.reason === 'superseded' ? 'mcp.catalog-superseded' : 'mcp.check-failed'
    : d.change === 'removed' ? 'mcp.descriptor-removed' : 'mcp.descriptor'))
  requireMatch(!target || (checking && d.boundVersion))
  requireMatch(!failed || (!d.version && !d.tool && !d.previousVersion && !d.hits.length &&
    Object.hasOwn(reasons,d.reason)))
  requireMatch((d.reason === 'tool-removed') === (d.change === 'removed'))
  if (!failed) {
    requireMatch(d.phase !== 'initialize' && ['registered','unchanged','observed-only','definition-flagged',
      'definition-changed','inspection-incomplete','unsupported-schema','tool-removed'].includes(d.reason))
    requireMatch((d.change === 'initial') === (d.phase === 'registration'))
  }
  if (d.change === 'initial' || d.change === 'added') requireMatch(!d.previousVersion)
  if (d.reason === 'unchanged') requireMatch(checking && !!d.version)
  if (d.reason === 'definition-flagged') requireMatch(!!d.version)
  if (d.hits.length) requireMatch(['definition-flagged','inspection-incomplete'].includes(d.reason))
  requireMatch(target || !d.boundVersion)
  requireMatch(failed || (d.tool && (d.change === 'removed' ? !d.version && d.reason === 'tool-removed' : d.version)))
  requireMatch((d.dispatch === 'pending') === (target && d.reason === 'unchanged'))
  if (d.dispatch === 'pending') requireMatch(d.version === d.boundVersion)
  if (d.reason === 'definition-changed' && target) requireMatch(d.version && d.version !== d.boundVersion)
  if (d.reason === 'registered') requireMatch(!checking && d.version)
  if (d.reason === 'observed-only') requireMatch(checking && !target)
  if (d.change === 'modified' || d.change === 'unchanged')
    requireMatch(d.previousVersion && (d.previousVersion === d.version) === (d.change === 'unchanged'))
  if (d.changes.length) requireMatch(d.change === 'modified')
  if (d.hits.some(h => h.outcome === 'positive')) requireMatch(d.reason === 'definition-flagged')
  for (const key of ['previous','bound'] as const) {
    const id = d[key]
    if (!id) continue
    const node = earlier(id), other = node.mcpDefinition
    requireMatch(node.kind === 'mcp.descriptor' && node.lane === n.lane && other && other.scope === d.scope &&
      // A shared batch catalog can be registered by the parent and checked by a child.
      other.lookup === d.lookup && (failed || other.tool === d.tool) &&
      other.version === (key === 'previous' ? d.previousVersion : d.boundVersion) &&
      (key !== 'bound' || other.reason === 'registered'))
  }
  if (d.control) {
    const node = earlier(d.control)
    requireMatch(node.lane === n.lane && (node.kind === 'mcp.control-response' ||
      failed && ['mcp.control-failure','mcp.control-dispatch'].includes(node.kind)))
  }
  const sourceIds = new Set<string>()
  for (const h of d.hits) {
    if (!h.source) { requireMatch(!h.detector && !h.probe); continue }
    const source = earlier(h.source)
    requireMatch(source.source?.kind === 'mcp-description')
    if (!h.detector) { requireMatch(!h.probe); continue }
    const detector = earlier(h.detector), scan = detector.insight?.detection
    requireMatch(!sourceIds.has(h.source) && source.sequence < detector.sequence &&
      detector.kind === 'detector.result' && detector.decision === h.outcome &&
      source.span === detector.span && scan?.mcpSourceId === source.source.id &&
      (!d.control || earlier(d.control).sequence < source.sequence))
    sourceIds.add(h.source)
    if (!h.probe) continue
    requireMatch(h.outcome === 'positive' && h.part !== 'document' && !!d.control && scan?.complete)
    for (const r of h.probe.ranges) {
      requireMatch(r.endByte - r.startByte >= 12 && scan.findings.some(f => f.disposition === 'attack' &&
        f.localRanges?.some(v => !v.derived && v.startByte === r.startByte && v.endByte === r.endByte)))
    }
  }
}
