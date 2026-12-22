import type { ReportNode as Node, SecurityReport } from '../src/report/report.js'
import type { Entry, History } from './mcp-definitions.js'
import { mcpWindow, type TreeBranch } from './mcp-tree.js'

type Verdict = 'alert'|'denied'|'ambiguous'|'incomplete'|'no-requests'|'unavailable'|'clear'|'fragment-only'
export const definitionVerdicts: Record<Verdict,string> = {
  alert:'准入请求检出定义标记或命中片段',
  denied:'拒绝请求中检出相同内容',
  ambiguous:'定义标记重复，归属待核实',
  incomplete:'核验证据不足',
  'no-requests':'未观察到后续模型请求',
  unavailable:'无可核验的定义片段',
  clear:'已检查请求未检出定义标记或命中片段',
  'fragment-only':'已检查请求未检出原始命中片段'
}
const modelRequest = (n:Node) => n.kind==='model.request-admitted' || n.kind==='model.request-denied'
const single = <T>(a:T[]) => a.length===1 ? a[0] : undefined

export function definitionReview(report:SecurityReport,history:History,entry:Entry,branch?:TreeBranch) {
  const {node,d,call,outcome}=entry
  const {inScope,scope}=mcpWindow(report,node.root,node)
  const nodes=report.nodes.filter(inScope)
  const get=(id?:string|null)=>id?history.byId.get(id):undefined
  const flagged=d.reason==='definition-flagged'
  const requested=d.dispatch!=='not-requested'
  const confirmed=!!outcome.prevented
  const control=get(d.control)
  const hits=d.hits.map(hit=>{
    const source=get(hit.source)
    const matching=source && source.root===node.root && source.source?.kind==='mcp-description' &&
      (!control || control.sequence<source.sequence) ? nodes.filter(n=>n.kind==='detector.result' &&
        n.span===source.span && n.sequence>source.sequence && n.sequence<node.sequence &&
        n.decision===hit.outcome && (!n.insight?.detection?.mcpSourceId ||
          n.insight.detection.mcpSourceId===source.source?.id)) : []
    const detector=hit.detector ? matching.find(n=>n.id===hit.detector) : single(matching)
    const scans=detector?.insight?.detection
    const findings=scans?.findings.filter(f=>f.disposition==='attack') ?? []
    return {hit,source,detector,scans,findings}
  }).sort((a,b)=>Number(a.hit.part==='document')-Number(b.hit.part==='document'))
  const probes=hits.filter(h=>h.hit.part!=='document' && h.hit.outcome==='positive')
  const evidenceEdges=new Set(report.edges.filter(e=>e.kind==='read-from' || e.kind==='result-from')
    .map(e=>e.from+':'+e.kind+':'+e.to))
  const complete=!!scope && !!control && inScope(control) && !d.truncated && probes.length>0 &&
    probes.every(({hit,source,detector})=>source && detector && hit.probe &&
      evidenceEdges.has(control.id+':read-from:'+source.id) &&
      evidenceEdges.has(source.id+':read-from:'+detector.id) &&
      evidenceEdges.has(detector.id+':result-from:'+node.id)) &&
    hits.every(h=>h.hit.outcome==='positive' && h.scans?.complete)
  const markers=probes.flatMap(p=>p.hit.probe?.marker?[p.hit.probe.marker]:[])
  const ambiguous=markers.some(marker=>
    history.records.filter(r=>r.node.root===node.root).flatMap(r=>r.d.hits).filter(h=>h.probe?.marker===marker).length!==1 ||
    report.nodes.some(r=>r.root===node.root && r.sequence<node.sequence && r.checkedMarkers?.includes(marker)))
  const rejection=confirmed?call?.rejection:undefined
  const context=rejection?.context && inScope(rejection.context) ? rejection.context : undefined
  const hops=branch?.stage==='stopped' && branch.inputContext && branch.inputContext===context ? branch.hops : []
  const requests=nodes.filter(n=>modelRequest(n) && n.sequence>node.sequence)
  const rows=requests.map(request=>{
    const checks=(request.definitionChecks??[]).filter(c=>c.definition===node.id)
    const fragments=[...new Set(checks.flatMap(c=>c.fragment))]
    const matched=[...new Set(checks.flatMap(c=>c.marker??[]))]
    const present=!!(fragments.length || matched.length || markers.some(m=>request.checkedMarkers?.includes(m)))
    const checked=complete && probes.every(p=>checks.some(c=>c.source===p.hit.source))
    const linked=!!context && !!rejection?.requests.includes(request)
    const delivery=hops.find(h=>h.parent===request)
    const relation=linked?'引用独立错误消息':delivery?request.lane==='main'?'主 Agent 收到答复':'子 Agent 收到答复':'同轮其他请求'
    return {request,fragments,matched,present,checked,linked,relation}
  })
  const checked=rows.filter(r=>r.checked).length
  const verdict:Verdict=rows.some(r=>r.present && r.request.kind==='model.request-admitted')?'alert':
    rows.some(r=>r.present)?'denied':ambiguous?'ambiguous':!rows.length?'no-requests':
    !probes.some(p=>p.hit.probe)?'unavailable':
    !complete || rows.length!==checked || (requested && (!confirmed || !rows.some(r=>r.linked)))?'incomplete':
    markers.length===probes.length?'clear':'fragment-only'
  return {node,d,call,scope,control,prior:get(d.bound),flagged,requested,confirmed,outcome,
    hits,probes,markers,context,hops,rejection,rows,checked,verdict}
}
export type DefinitionReview=ReturnType<typeof definitionReview>
