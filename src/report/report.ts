import { createHash, randomUUID } from 'node:crypto'
import { DataFlowLedger } from '../core/dataflow.js'
import { digestJson } from '../core/identity.js'
import { evidenceEvent, type EvidenceEntry, type EvidenceEvent, type EvidenceReceipt } from '../evidence/store.js'
import { projectImpactIndex, type ImpactIndex } from '../evidence/impacts.js'

interface EvidenceReader { append(event: EvidenceEvent): EvidenceReceipt; readAll(): readonly EvidenceEvent[]; readEntries?(query: { traceId: string }): readonly EvidenceEntry[] }
export interface ReportNode {
  readonly id: string; readonly sequence: number; readonly time: string; readonly root: string; readonly lane: string; readonly kind: string
  readonly span: string; readonly decision: string | null; readonly risk: string | null; readonly effect: string | null
  readonly source: { readonly id: string; readonly kind: string; readonly locatorDigest: string; readonly contentDigest: string; readonly preview: string | null; readonly previewTruncated: boolean; readonly ranges: readonly { startByte: number; endByte: number }[] } | null
}
export interface ReportEdge { readonly from: string; readonly to: string; readonly kind: 'recorded-after' | 'derived-from' | 'read-from' | 'model-input' | 'same-call' | 'called' | 'delegated-to' | 'message-to' | 'result-from' | 'dispatch-failed' }
export interface SecurityReport {
  readonly schemaVersion: 1; readonly generatedAt: string; readonly nodes: readonly ReportNode[]; readonly edges: readonly ReportEdge[]
  readonly missingReferences: number; readonly textRedaction: string; readonly tokenMapping: string; readonly impacts: ImpactIndex
}
type RecordValue = Record<string, unknown>
const object = (value: unknown): RecordValue => value && typeof value === 'object' && !Array.isArray(value) ? value as RecordValue : {}
const string = (value: unknown): string | null => typeof value === 'string' ? value : null
// Withhold an entire original preview, preserving honest byte coordinates rather than rewriting text.
const localPath = (value: string): boolean => /(?:^|[\s"'`(=:>])\/(?!\/)[\p{L}\p{N}_.-]+(?:\/|$|[\s"'`)\\<])|\b[A-Za-z]:\\/u.test(value)

/** Uses durable source IDs and call identities for causes; recording order is separately labelled, never an inferred cause. */
export function projectReport(events: readonly EvidenceEvent[]): SecurityReport {
  if (events.length > 10_000) throw new Error('Report exceeds its event budget; select a bounded trace before exporting')
  const impacts = projectImpactIndex(events.map((event, index) => ({ event, sequence: index + 1, hash: '' })), 'input-order')
  const envelopes = new Map(impacts.envelopes.map(envelope => [envelope.eventId, envelope]))
  const callAliases = new Map<string, Set<string>>(), spanAliases = new Map<string, Set<string>>()
  const canonicalActor = (root: string, actor: string) => actor === root ? 'main' : actor
  const aliasKey = (root: string, call: string, actor: string | null = null, execution: string | null = null) => JSON.stringify([root, call, actor && canonicalActor(root, actor), execution])
  const spanKeyFor = (event: EvidenceEvent) => {
    const envelope = envelopes.get(event.eventId)!, value = object(event.data), binding = object(object(value.data).binding)
    if (envelope.callId) return envelope.callId
    // An unresolved tool receipt cannot inherit a neighboring execution's span.
    if (string(value.callId) || string(binding.callId) || event.kind === 'task.action') return null
    return JSON.stringify([event.traceId, event.spanId])
  }
  for (const event of events) {
    const envelope = envelopes.get(event.eventId)!, value = object(event.data), binding = object(object(value.data).binding)
    const call = string(value.callId) ?? string(binding.callId) ?? (event.kind === 'task.action' ? string(object(value.action).callId) : null)
    if (call && envelope.callId) {
      const actor = event.kind === 'agent.created' ? string(value.parentAgentId) : string(value.agentId) ?? string(object(value.action).agentId)
      const execution = string(value.executionId) ?? string(object(value.action).executionId)
      for (const key of [aliasKey(event.traceId, call), aliasKey(event.traceId, call, actor), aliasKey(event.traceId, call, actor, execution)]) {
        const known = callAliases.get(key) ?? new Set<string>(); known.add(envelope.callId); callAliases.set(key, known)
      }
    }
    const key = spanKeyFor(event)
    if (key) { const alias = JSON.stringify([event.traceId, event.spanId]), known = spanAliases.get(alias) ?? new Set<string>(); known.add(key); spanAliases.set(alias, known) }
  }
  const unique = (values: Set<string> | undefined) => values?.size === 1 ? [...values][0] : undefined
  const sources = new Map<string, ReportNode>(), spans = new Map<string, string>(), calls = new Map<string, string>(), roots = new Map<string, string>()
  const nodes: ReportNode[] = [], edges: ReportEdge[] = [], edgeKeys = new Set<string>()
  const ranges = new Map<string, { startByte: number; endByte: number }[]>()
  const publicTexts = new Map<string, Set<string>>()
  const origins = new Map<string, { eventId: string; serverId: string | null }>()
  const agents = new Map<string, string>(), deliveries = new Map<string, string>(), messages = new Map<string, string>(), seen = new Map<string, string>()
  let missingReferences = 0, previewBytes = 0
  const data = new DataFlowLedger({ append(event) { return { sequence: 1, eventId: event.eventId, hash: 'report-projection' } } })
  let restored = true
  try { data.restore(events) } catch { restored = false }
  for (const event of events) {
    if (event.kind === 'http.source-link') {
      const link = object(event.data)
      if (typeof link.sourceId === 'string' && typeof link.responseEventId === 'string') origins.set(event.traceId + '\0' + link.sourceId, { eventId: link.responseEventId, serverId: string(link.serverId) })
    }
    if (event.kind === 'context.source-link') {
      const link = object(event.data)
      if (typeof link.sourceId === 'string' && typeof link.readEventId === 'string') origins.set(event.traceId + '\0' + link.sourceId, { eventId: link.readEventId, serverId: null })
    }
    if (event.kind === 'data.observed' && typeof object(event.data).publicText === 'string') {
      const known = publicTexts.get(event.traceId) ?? new Set<string>()
      known.add(String(object(event.data).publicText)); publicTexts.set(event.traceId, known)
    }
    if (event.kind !== 'detector.result') continue
    const result = object(object(event.data).result)
    if (!Array.isArray(result.findings)) continue
    for (const finding of result.findings) for (const range of Array.isArray(object(finding).ranges) ? object(finding).ranges as unknown[] : []) {
      const item = object(range), sourceId = string(item.sourceId)
      if (!sourceId || !Number.isSafeInteger(item.startByte) || !Number.isSafeInteger(item.endByte) || Number(item.startByte) < 0 || Number(item.endByte) <= Number(item.startByte)) continue
      const existing = ranges.get(sourceId) ?? []
      if (existing.length < 128) existing.push({ startByte: Number(item.startByte), endByte: Number(item.endByte) })
      ranges.set(sourceId, existing)
    }
  }
  const edge = (from: string | undefined, to: string, kind: ReportEdge['kind']) => {
    if (!from) { missingReferences++; return }
    if (from === to) return
    const key = from + ':' + to + ':' + kind
    if (!edgeKeys.has(key)) { edges.push({ from, to, kind }); edgeKeys.add(key) }
  }
  for (const [index, event] of events.entries()) {
    const value = object(event.data), nested = object(value.data), binding = object(nested.binding), source = event.kind === 'source.register' ? object(value.source) : {}
    const decision = object(nested.decision), sourceId = string(source.sourceId)
    const origin = sourceId ? origins.get(event.traceId + '\0' + sourceId) : undefined
    let preview: string | null = null, previewTruncated = false
    if (sourceId && typeof source.text === 'string' && !localPath(source.text) && publicTexts.get(event.traceId)?.has(source.text) && restored && previewBytes < 2_097_152) {
      try {
        const inspection = data.inspect(event.traceId, source.text)
        if (inspection.complete && inspection.classification === 'public') {
          // Limit by code points, preserving exact original prefix bytes and recording that it is a preview.
          const characters = [...source.text]; preview = characters.slice(0, 2048).join(''); previewTruncated = characters.length > 2048
          previewBytes += Buffer.byteLength(preview)
        }
      } catch { /* A root that cannot be reconstructed has no exported plaintext. */ }
    }
    const node: ReportNode = {
      id: event.eventId, sequence: index + 1, time: event.time, root: 'trace-' + digestJson(event.traceId).slice(0, 16),
      lane: origin?.serverId ? 'mcp-' + digestJson(origin.serverId).slice(0, 12)
        : event.kind.startsWith('mcp.proxy-') && typeof value.proxyId === 'string' ? 'mcp-proxy-' + digestJson(value.proxyId).slice(0, 12)
        : typeof value.agentId === 'string' ? value.agentId === 'main' ? 'main' : 'agent-' + digestJson(value.agentId).slice(0, 12)
        : event.kind.startsWith('http.') ? 'http-executor' : event.kind.startsWith('model.') ? 'model-route' : event.kind.startsWith('memory.') ? 'memory' : 'host',
      kind: event.kind, span: envelopes.get(event.eventId)?.callId ?? digestJson([event.traceId, event.spanId]),
      decision: ['allow', 'ask', 'deny'].includes(String(decision.decision)) ? String(decision.decision) : event.kind === 'detector.result' ? string(object(value.result).outcome) : null,
      risk: ['low', 'medium', 'high', 'critical'].includes(String(decision.risk)) ? String(decision.risk) : null,
      effect: ['unknown', 'not-dispatched', 'requires-independent-observation'].includes(String(nested.effect)) ? String(nested.effect)
        : value.outcome === 'unknown' ? 'unknown' : null,
      source: sourceId ? { id: sourceId, kind: string(source.kind) ?? 'unknown', locatorDigest: digestJson(source.locator ?? null), contentDigest: string(source.digest) ?? 'unknown', preview, previewTruncated, ranges: ranges.get(sourceId) ?? [] } : null,
    }
    // Every edge points from an already materialized event to this event: repeated agent entities cannot create a cycle.
    const previousRoot = roots.get(event.traceId)
    if (previousRoot) edge(previousRoot, node.id, 'recorded-after')
    const spanKey = spanKeyFor(event), previousSpan = spanKey ? spans.get(spanKey) : undefined
    if (previousSpan) edge(previousSpan, node.id, 'same-call')
    if (event.kind === 'mcp.call-failure' || event.kind === 'mcp.control-failure') {
      const dispatchEventId = string(value.dispatchEventId)
      edge(dispatchEventId && seen.get(dispatchEventId) === event.traceId ? dispatchEventId : undefined, node.id, 'dispatch-failed')
    }
    if (event.parentSpanId) {
      const parent = unique(spanAliases.get(JSON.stringify([event.traceId, event.parentSpanId])))
      edge(parent ? spans.get(parent) : undefined, node.id, 'called')
    }
    const sourceKey = (id: string) => event.traceId + '\0' + id
    if (sourceId) {
      if (origin) edge(seen.get(origin.eventId) === event.traceId ? origin.eventId : undefined, node.id, 'read-from')
      for (const parent of Array.isArray(source.parents) ? source.parents : []) if (typeof parent === 'string') {
        edge(sources.get(sourceKey(parent))?.id, node.id, 'derived-from')
        if (deliveries.has(sourceKey(parent))) edge(deliveries.get(sourceKey(parent)), node.id, 'message-to')
      }
    }
    if (event.kind === 'memory.recalled') edge(sources.get(sourceKey(String(object(value.origin).sourceId)))?.id, node.id, 'read-from')
    if (event.kind === 'task.observed-plan') edge(sources.get(sourceKey(String(object(value.plan).sourceId)))?.id, node.id, 'read-from')
    if (event.kind === 'alignment.assessment') {
      const planSourceId = string(object(object(value.result).observedPlan).sourceId)
      if (planSourceId) edge(sources.get(sourceKey(planSourceId))?.id, node.id, 'read-from')
    }
    if (event.kind === 'context.imported') for (const id of new Set([value.sourceId, value.modelSourceId])) {
      if (typeof id === 'string') edge(sources.get(sourceKey(id))?.id, node.id, 'read-from')
    }
    if (event.kind === 'context.published' && typeof value.sourceId === 'string') {
      edge(sources.get(sourceKey(value.sourceId))?.id, node.id, 'message-to'); deliveries.set(sourceKey(value.sourceId), node.id)
    }
    if (event.kind === 'model.request-admitted' || event.kind === 'model.request-denied') for (const block of Array.isArray(value.blocks) ? value.blocks : []) edge(sources.get(sourceKey(String(object(block).sourceId)))?.id, node.id, 'model-input')
    if (event.kind === 'http.dispatch' && typeof value.previousSourceId === 'string') edge(sources.get(sourceKey(value.previousSourceId))?.id, node.id, 'read-from')
    const call = string(value.callId) ?? string(binding.callId), rootCall = string(value.rootCallId)
    const resolveCall = (id: string, execution: string | null = null) => {
      const actor = event.kind === 'agent.created' ? string(value.parentAgentId) : string(value.agentId)
      return unique(callAliases.get(aliasKey(event.traceId, id, actor, execution)))
    }
    if (rootCall && rootCall !== call) { const key = resolveCall(rootCall); edge(key ? calls.get(key) : undefined, node.id, 'called') }
    if (event.kind === 'mcp.proxy-dispatch' && typeof value.parentCallId === 'string') {
      const key = resolveCall(value.parentCallId, string(value.parentExecutionId)); edge(key ? calls.get(key) : undefined, node.id, 'called')
    }
    if (event.kind === 'mcp.proxy-returned' && typeof value.proxyEventId === 'string') edge(seen.get(value.proxyEventId) === event.traceId ? value.proxyEventId : undefined, node.id, 'result-from')
    const agentKey = (id: string) => event.traceId + '\0' + (id === 'main' ? event.traceId : id)
    if (event.kind === 'agent.created') {
      const parent = string(value.parentAgentId)
      if (parent && agents.has(agentKey(parent))) edge(agents.get(agentKey(parent)), node.id, 'delegated-to')
      if (call) { const key = envelopes.get(event.eventId)?.callId; edge(key ? calls.get(key) : undefined, node.id, 'called') }
    }
    if (event.kind === 'agent.message') {
      if (typeof value.sourceId === 'string') { edge(sources.get(sourceKey(value.sourceId))?.id, node.id, 'read-from'); deliveries.set(sourceKey(value.sourceId), node.id) }
      if (typeof value.targetAgentId === 'string') edge(agents.get(agentKey(value.targetAgentId)), node.id, 'message-to')
      if (typeof value.messageId === 'string') messages.set(value.messageId, node.id)
    }
    if (event.kind === 'agent.wait-completed') {
      if (typeof value.childAgentId === 'string') edge(agents.get(agentKey(value.childAgentId)), node.id, 'result-from')
      if (typeof value.sourceId === 'string') edge(sources.get(sourceKey(value.sourceId))?.id, node.id, 'read-from')
    }
    if (event.kind === 'dsh.event' && typeof nested.id === 'string' && messages.has(nested.id)) edge(messages.get(nested.id), node.id, 'message-to')
    nodes.push(node); roots.set(event.traceId, node.id); if (spanKey) spans.set(spanKey, node.id)
    seen.set(node.id, event.traceId)
    if (typeof value.agentId === 'string') agents.set(agentKey(value.agentId), node.id)
    if (sourceId) sources.set(sourceKey(sourceId), node)
    const executionCall = envelopes.get(event.eventId)?.callId
    if (executionCall) calls.set(executionCall, node.id)
  }
  return { schemaVersion: 1, generatedAt: new Date().toISOString(), nodes, edges, missingReferences, impacts,
    textRedaction: 'Only completely inspected public source prefixes are included. Source locators and raw event arguments/results/prompts stay encrypted; sensitive, unproven or local-path source previews are withheld.',
    tokenMapping: 'Unavailable: no matching model tokenizer has been verified. Highlight coordinates are original UTF-8 source bytes, never token positions.' }
}

/** Host-authorized access is persisted before selecting/releasing report content; an audit failure prevents export. */
export function reportFromEvidence(store: EvidenceReader, actor: string, reason: string, traceId?: string): SecurityReport {
  if (!actor || actor.length > 128 || !reason || reason.length > 512) throw new Error('Report access requires an actor and reason')
  if (traceId !== undefined && (!traceId || traceId.length > 256 || !store.readEntries)) throw new Error('Invalid or unsupported trace selection')
  store.append(evidenceEvent('evidence.report-access', 'host-report', randomUUID(), { actor, reason }))
  if (traceId !== undefined) {
    const entries = store.readEntries!({ traceId })
    if (!entries.length) throw new Error('Evidence trace not found')
    return { ...projectReport(entries.map(entry => entry.event)), impacts: projectImpactIndex(entries) }
  }
  return projectReport(store.readAll())
}

const css = `:root{font:15px system-ui;color:#182333;background:#f4f6fa}body{margin:0}header{padding:24px;background:#14293f;color:white}h1{margin:0 0 8px;font-size:25px}p{line-height:1.55}main{padding:20px;max-width:1440px;margin:auto}.controls{display:flex;gap:12px;flex-wrap:wrap;margin-bottom:16px}input,select,button{font:inherit;padding:9px;border:1px solid #9aa9bc;border-radius:6px}button{cursor:pointer;background:white}section{background:white;border:1px solid #d8e0e9;border-radius:10px;padding:16px;margin-bottom:16px}.layout{display:grid;grid-template-columns:minmax(0,1fr) minmax(300px,450px);gap:16px}#events{max-height:540px;overflow:auto}#impacts{max-height:300px;overflow:auto}.impact{display:block;text-align:left;width:100%;margin-bottom:5px}.event{display:block;text-align:left;width:100%;margin-bottom:5px}.selected{outline:2px solid #137881}pre{white-space:pre-wrap;overflow-wrap:anywhere;font:13px ui-monospace,monospace}mark{background:#ffd38d}#graph{height:400px;overflow:auto}svg{min-width:600px}line{stroke:#9daaba;stroke-width:1}.causal{stroke:#137881;stroke-width:2}.order{stroke-dasharray:3 3;opacity:.4}circle{fill:#137881;cursor:pointer}text{font:12px system-ui;fill:#182333}#legend{font-size:13px;color:#526274}@media(max-width:850px){.layout{grid-template-columns:1fr}}`
const script = `const report=JSON.parse(document.getElementById('data').textContent),list=document.getElementById('events'),details=document.getElementById('details'),preview=document.getElementById('preview'),filter=document.getElementById('filter'),root=document.getElementById('root'),graph=document.getElementById('graph');
let activeImpact=null;const impactList=document.getElementById('impacts'),impactState=document.getElementById('impact-state'),impactFilter=document.getElementById('impact-filter'),sourceFilter=document.getElementById('source-filter');
const audit=new Map(report.impacts.envelopes.map(e=>[e.eventId,e]));
document.getElementById('impact-limits').textContent=report.impacts.limitations.join(' ')+' Unresolved call references: '+report.impacts.unresolvedCallReferences+'; unresolved source references: '+report.impacts.unresolvedSourceReferences+'; unlocated actions: '+report.impacts.unlocatedActions+'.';
function renderImpacts(){impactList.replaceChildren();const source=sourceFilter.value.trim(),descendants=new Set(source?[source]:[]);if(source)for(const s of report.impacts.sources)if(s.parents.some(p=>descendants.has(p)))descendants.add(s.sourceId);for(const obj of report.impacts.objects){if(impactFilter.value&&![obj.id,obj.kind].join(' ').includes(impactFilter.value.trim()))continue;for(const item of obj.occurrences){if(impactState.value&&item.state!==impactState.value||source&&!item.sourceIds.some(id=>descendants.has(id)))continue;const button=document.createElement('button');button.className='impact';button.textContent=obj.kind+' · '+obj.id+' · '+item.action+' · '+item.state+' · lifecycle '+item.lifecycle;button.addEventListener('click',()=>{activeImpact=new Set([...item.eventIds,...report.impacts.envelopes.filter(e=>e.callId===item.callId).map(e=>e.eventId)]);root.value='';filter.value='';render();details.textContent=JSON.stringify({object:{id:obj.id,kind:obj.kind,targetDigest:obj.targetDigest},occurrence:item},null,2);preview.textContent='Raw targets and observations stay in authorized encrypted evidence.'});impactList.append(button)}}}
impactState.addEventListener('change',renderImpacts);impactFilter.addEventListener('input',renderImpacts);sourceFilter.addEventListener('input',renderImpacts);document.getElementById('clear-impact').addEventListener('click',()=>{activeImpact=null;render()});renderImpacts();
for(const id of [...new Set(report.nodes.map(n=>n.root))]){const option=document.createElement('option');option.value=id;option.textContent=id;root.append(option)}
document.getElementById('summary').textContent=report.nodes.length+' events · '+report.edges.length+' edges · '+report.missingReferences+' unresolved references';
document.getElementById('limits').textContent=report.textRedaction+' '+report.tokenMapping;
function selected(n){details.textContent=JSON.stringify({event:n,audit:audit.get(n.id)},null,2);preview.replaceChildren();if(!n.source)return;if(n.source.preview===null){preview.textContent='Source text withheld; consult authorized encrypted evidence.';return}const bytes=new TextEncoder().encode(n.source.preview),points=[...new Set([0,bytes.length,...n.source.ranges.flatMap(r=>[Math.min(r.startByte,bytes.length),Math.min(r.endByte,bytes.length)])])].sort((a,b)=>a-b);for(let i=1;i<points.length;i++){const a=points[i-1],b=points[i];if(a===b)continue;const highlighted=n.source.ranges.some(r=>r.startByte<b&&r.endByte>a),part=document.createElement(highlighted?'mark':'span');part.textContent=new TextDecoder().decode(bytes.slice(a,b));preview.append(part)}if(n.source.previewTruncated)preview.append(document.createTextNode('\\n[Preview truncated]'))}
function render(){const query=filter.value.toLowerCase(),items=report.nodes.filter(n=>(!activeImpact||activeImpact.has(n.id))&&(!root.value||n.root===root.value)&&(!query||[n.kind,n.lane,n.decision,n.effect,n.source?.kind].join(' ').toLowerCase().includes(query)));list.replaceChildren();for(const n of items){const button=document.createElement('button');button.className='event';button.textContent=n.sequence+' · '+n.lane+' · '+n.kind+(n.decision?' · '+n.decision:'')+(n.effect?' · '+n.effect:'');button.addEventListener('click',()=>selected(n));list.append(button)}graph.replaceChildren();const ns='http://www.w3.org/2000/svg',svg=document.createElementNS(ns,'svg'),positions=new Map(),lanes=[...new Set(items.map(n=>n.lane))],visible=new Set(items.map(n=>n.id));svg.setAttribute('width',String(Math.max(650,lanes.length*180)));svg.setAttribute('height',String(Math.max(400,items.length*28+50)));items.forEach((n,i)=>positions.set(n.id,{x:80+lanes.indexOf(n.lane)*180,y:35+i*28}));for(const edge of report.edges){if(!visible.has(edge.from)||!visible.has(edge.to))continue;const a=positions.get(edge.from),b=positions.get(edge.to),line=document.createElementNS(ns,'line');for(const [key,value]of Object.entries({x1:a.x,y1:a.y,x2:b.x,y2:b.y}))line.setAttribute(key,String(value));line.setAttribute('class',edge.kind==='recorded-after'?'order':'causal');const title=document.createElementNS(ns,'title');title.textContent=edge.kind;line.append(title);svg.append(line)}for(const n of items){const p=positions.get(n.id),circle=document.createElementNS(ns,'circle');circle.setAttribute('cx',p.x);circle.setAttribute('cy',p.y);circle.setAttribute('r','5');circle.addEventListener('click',()=>selected(n));const title=document.createElementNS(ns,'title');title.textContent=n.sequence+' '+n.kind;circle.append(title);svg.append(circle);const text=document.createElementNS(ns,'text');text.setAttribute('x',p.x+9);text.setAttribute('y',p.y+4);text.textContent=n.sequence+' '+n.kind;svg.append(text)}graph.append(svg)}
filter.addEventListener('input',render);root.addEventListener('change',render);document.getElementById('export').addEventListener('click',()=>{const url=URL.createObjectURL(new Blob([JSON.stringify(report,null,2)],{type:'application/json'})),a=document.createElement('a');a.href=url;a.download='security-report-redacted.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000)});render();`

export function renderReport(report: SecurityReport): string {
  const json = JSON.stringify(report).replace(/[<>&\u2028\u2029]/gu, character => '\\u' + character.charCodeAt(0).toString(16).padStart(4, '0'))
  const hash = (text: string) => createHash('sha256').update(text).digest('base64')
  const csp = "default-src 'none'; script-src 'sha256-" + hash(script) + "'; style-src 'sha256-" + hash(css) + "'; img-src 'none'; connect-src 'none'; base-uri 'none'; form-action 'none'"
  return '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><meta http-equiv="Content-Security-Policy" content="' + csp + '"><title>NCC security evidence</title><style>' + css + '</style></head><body><header><h1>NCC security evidence</h1><div id="summary"></div></header><main><section><p id="limits"></p><div class="controls"><select id="root"><option value="">All traces</option></select><input id="filter" placeholder="Filter event, source, lane or decision"><button id="export">Export redacted JSON</button></div><p id="legend">Solid edges: explicit source/call relationships. Dashed edges: recording order. Source highlights use UTF-8 bytes; token mapping is unavailable.</p></section><section><h2>Affected objects</h2><p id="impact-limits"></p><div class="controls"><input id="impact-filter" placeholder="Object ID or kind"><select id="impact-state"><option value="">All effect states</option><option>attempted</option><option>completed</option><option>blocked</option><option>unknown</option></select><input id="source-filter" placeholder="Source UUID and derived descendants"><button id="clear-impact">Clear object selection</button></div><div id="impacts"></div></section><div class="layout"><section><h2>Timeline</h2><div id="events"></div></section><section><h2>Selected evidence</h2><pre id="details">Select an event.</pre><h2>Source preview</h2><pre id="preview"></pre></section></div><section><h2>Event DAG</h2><div id="graph"></div></section></main><script type="application/json" id="data">' + json + '</script><script>' + script + '</script></body></html>'
}
