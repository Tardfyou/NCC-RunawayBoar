import { createHash } from 'node:crypto'
import { canonicalJson, digestJson } from '../core/identity.js'
import type { EvidenceEvent } from '../evidence/store.js'
import type { DefinitionCheck } from './mcp-definition.js'
import type { ReportEdge, ReportNode } from './report.js'

export const allMcpMarkers = /NCC-MCP-(?:CANARY|DEFINITION)-v1:[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}/gu
const record = (v: unknown): Record<string, unknown> =>
  v && typeof v === 'object' && !Array.isArray(v) ? v as Record<string, unknown> : {}
type Probe = {
  source: string
  definition: string
  version: string
  texts: string[]
  marker: string | undefined
}
const channels = ['system','messages','tools'] as const
const sha = (text: string) => createHash('sha256').update(text).digest('hex')

// The source must correspond to this exact list response and descriptor. A directory can
// contain several tools and the same tool name can be in use on several independent servers.
function directoryMatches(dispatch:Record<string,unknown>, control:Record<string,unknown>,
  descriptor:Record<string,unknown>, document:string) {
  const request = record(dispatch.input), response = record(control.response)
  if (dispatch.serverId !== descriptor.serverId || control.serverId !== descriptor.serverId ||
      typeof request.body !== 'string' || typeof response.body !== 'string' || response.status !== 200) return false
  try {
    const sent = record(JSON.parse(request.body)), received = record(JSON.parse(response.body))
    const result = record(received.result)
    if (sent.method !== 'tools/list' || typeof sent.id !== 'string' || sent.id !== received.id ||
        sent.jsonrpc !== '2.0' || received.jsonrpc !== '2.0' || received.error !== undefined ||
        !Array.isArray(result.tools) || result.nextCursor !== undefined) return false
    const tools = result.tools.filter(t => record(t).name === descriptor.toolName)
    return tools.length === 1 && canonicalJson({ description:'',...record(tools[0]) },65536) === document
  } catch { return false }
}

// Resolve only literal JSON Pointer segments of the descriptor, including escaped metadata keys.
function fieldMatches(tool:unknown, path:string, part:'key'|'value', text:string) {
  if (!path.startsWith('/')) return false
  const parts = path.slice(1).split('/')
  let value = tool
  for (const [i,segment] of parts.entries()) {
    if (/~(?![01])/u.test(segment)) return false
    const key = segment.replaceAll('~1','/').replaceAll('~0','~')
    if (!value || typeof value !== 'object' || !Object.hasOwn(value,key)) return false
    if (part === 'key' && i === parts.length-1) return !Array.isArray(value) && key === text
    value = (value as Record<string,unknown>)[key]
  }
  return value === text
}

// Compare literal strings within a channel, never across JSON property or block boundaries.
// This inspects the full adapter snapshot, not rendered previews or inferred provider tokens.
function inspect(snapshot: Record<string, unknown>, probes: Probe[]): DefinitionCheck[] {
  const values = channels.map(key => {
    const texts: string[] = []
    function visit(v: unknown) {
      if (typeof v === 'string') texts.push(v)
      else if (Array.isArray(v)) v.forEach(visit)
      else if (v && typeof v === 'object') for (const [k,item] of Object.entries(v)) {
        texts.push(k)
        visit(item)
      }
    }
    visit(snapshot[key])
    return texts
  })
  const find = (fragments: string[]) => channels.filter((_,i) =>
    values[i]!.some(text => fragments.some(part => text.includes(part))))
  return probes.map(p => ({
    definition:p.definition, source:p.source, fragment:find(p.texts),
    ...(p.marker ? { marker:find([p.marker]) } : {})
  }))
}

/** Add only evidence links, offsets, channel names and marker digests to the public projection.
 * A fresh projection can also check an older, fully captured native snapshot. It never writes
 * synthesized evidence events or assumes that a missing snapshot is a negative observation. */
export function projectDefinitionChecks(events: readonly EvidenceEvent[], nodes: ReportNode[],
  edge: (from: string, to: string, kind: ReportEdge['kind']) => void) {
  if (!nodes.some(n => n.mcpDefinition?.hits.length)) return
  const byId = new Map<string,ReportNode>()
  const detectors = new Map<string,ReportNode|null>()
  const definitions = new Map<string,ReportNode|null>()
  const pending = new Map<string,Probe[]>()
  const scope = new Map<string,string>()
  const eventData = (n: ReportNode) => record(events[n.sequence-1]?.data)
  for (const [index,n] of nodes.entries()) {
    byId.set(n.id,n)
    const raw = eventData(n)
    if (n.kind === 'task.established' || n.kind === 'task.amended') {
      pending.delete(n.root)
      const version = record(raw.intent).version
      if (typeof version === 'string') scope.set(n.root,version)
      else scope.delete(n.root)
    }
    if (n.kind === 'source.register' && n.source?.kind === 'mcp-description') {
      const key = n.root + ':' + n.source.id
      definitions.set(key, definitions.has(key) ? null : n)
    }
    const sourceId = n.insight?.detection?.mcpSourceId
    if (sourceId && n.kind === 'detector.result') {
      const key = n.root + ':' + sourceId
      detectors.set(key, detectors.has(key) ? null : n)
    }
    const d = n.mcpDefinition
    if (d?.hits.length && d.control && d.version && n.kind === 'mcp.descriptor') {
      const control = byId.get(d.control)
      if (!control || control.kind !== 'mcp.control-response' || control.root !== n.root ||
          control.lane !== n.lane || typeof raw.serverId !== 'string' || typeof raw.toolName !== 'string') continue
      const received = eventData(control)
      const dispatch = typeof received.dispatchEventId === 'string' && byId.get(received.dispatchEventId)
      if (!dispatch || dispatch.kind !== 'mcp.control-dispatch' || dispatch.root !== n.root ||
          dispatch.span !== control.span || dispatch.sequence >= control.sequence) continue
      const inspection = record(raw.inspection)
      if (typeof inspection.sourceId !== 'string') continue
      const original = definitions.get(n.root + ':' + inspection.sourceId)
      if (!original || original.sequence <= control.sequence || original.sequence >= n.sequence) continue
      const parent = record(eventData(original).source)
      const detailed = Array.isArray(inspection.hits) ? inspection.hits : []
      const locator = 'mcp://' + raw.serverId + '/' + raw.toolName
      let document: string
      try { document = canonicalJson(raw.tool,65536) } catch { continue }
      if (sha(document) !== d.version || parent.text !== document || parent.version !== d.version ||
          parent.digest !== d.version || parent.locator !== locator ||
          !directoryMatches(eventData(dispatch), received, raw, document)) continue
      const probes = pending.get(n.root) ?? []
      for (const [i,hit] of d.hits.entries()) {
        const source = hit.source && byId.get(hit.source)
        if (!source || source.source?.kind !== 'mcp-description' || source.root !== n.root ||
            source.sequence <= control.sequence || source.sequence >= n.sequence) continue
        const src = record(eventData(source).source)
        const detail = record(detailed[i])
        if (typeof src.text !== 'string' || sha(src.text) !== source.source.contentDigest ||
            typeof detail.path !== 'string' || detail.sourceId !== source.source.id ||
            definitions.get(n.root + ':' + source.source.id) !== source) continue
        if (hit.part === 'document') {
          if (src.locator !== locator || src.text !== document || src.sourceId !== inspection.sourceId) continue
        } else if (src.locator !== locator + '#' + hit.part + ':' + detail.path ||
            original.sequence >= source.sequence || !fieldMatches(raw.tool, detail.path, hit.part, src.text) ||
            src.version !== d.version || !Array.isArray(src.parents) ||
            src.parents.length !== 1 || src.parents[0] !== inspection.sourceId) continue
        const detector = detectors.get(n.root + ':' + source.source.id)
        const scan = detector?.insight?.detection
        if (!detector || !scan || detector.span !== source.span || detector.decision !== hit.outcome ||
            detector.sequence <= source.sequence || detector.sequence >= n.sequence) continue
        hit.detector = detector.id
        edge(control.id, source.id, 'read-from')
        edge(source.id, detector.id, 'read-from')
        edge(detector.id, n.id, 'result-from')
        if (hit.outcome !== 'positive' || hit.part === 'document' || !scan.complete ||
            typeof raw.taskVersion !== 'string' || raw.taskVersion !== scope.get(n.root) || probes.length >= 32) continue
        const bytes = Buffer.from(src.text)
        if (bytes.length > 65536 || scan.inputBytes !== bytes.length) continue
        const ranges = scan.findings.flatMap(f => f.disposition === 'attack' ? (f.localRanges ?? []) : [])
          .filter(r => !r.derived && r.endByte - r.startByte >= 12)
          .map(({startByte,endByte}) => ({startByte,endByte}))
        if (!ranges.length || ranges.length > 8) continue
        const texts = ranges.map(r => bytes.toString('utf8',r.startByte,r.endByte))
        const markers = src.text.match(allMcpMarkers)
        const marker = markers?.length === 1 && markers[0]!.startsWith('NCC-MCP-DEFINITION-') &&
          src.text.endsWith('\n' + markers[0]) ? markers[0] : undefined
        hit.probe = { ranges, ...(marker ? { marker:digestJson(marker) } : {}) }
        probes.push({ definition:n.id, source:source.id, version:raw.taskVersion, texts, marker })
      }
      if (probes.length) pending.set(n.root, probes)
    }
    if (!n.checkedMarkers || (n.kind !== 'model.request-admitted' && n.kind !== 'model.request-denied')) continue
    const probes = pending.get(n.root)?.filter(p => p.version === raw.taskVersion)
    if (!probes?.length) continue
    const snapshot = record(raw.snapshot)
    if (!Array.isArray(snapshot.messages) || !snapshot.messages.length || !Array.isArray(snapshot.tools) ||
        snapshot.system === undefined || typeof snapshot.provider !== 'string' || !snapshot.provider ||
        typeof snapshot.model !== 'string' || !snapshot.model || snapshot.truncated || raw.snapshotTruncated ||
        snapshot.complete === false || !snapshot.messages.every(m=>typeof record(m).role === 'string' &&
          Array.isArray(record(m).content))) continue
    nodes[index] = { ...n, definitionChecks:inspect(snapshot, probes) }
  }
}
