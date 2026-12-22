import { executionIndex } from '../src/report/execution-sequence.js'
import { independentEffect } from '../src/report/case-evidence.js'
import type { ReportNode, SecurityReport } from '../src/report/report.js'
import { dataTiers, highestTier } from '../src/core/protected-data.js'
import { sourceForRecord } from './components/analysis-evidence.js'

/** Never infer transmission from chronology or a generic "success" reply. */
export function protectedFlows(report:SecurityReport,root:string) {
  const nodes=report.nodes.filter(node=>node.root===root)
  const targets=nodes.filter(node=>node.reportData?.kind==='flow')
  if (!targets.length) return []
  const {byEvent}=executionIndex(report)
  const grouped=new Map<string,ReportNode[]>()
  for (const node of nodes) {
    const position=byEvent.get(node.id)
    if (!position) continue
    const id=position.step.request.id
    const group=grouped.get(id) ?? []
    group.push(node)
    grouped.set(id,group)
  }
  return targets.reverse().map(decision=>{
    const flow=decision.reportData!
    if (flow.kind!=='flow') throw new Error('Missing protected report projection')
    const position=byEvent.get(decision.id)
    const step=position?.step
    const events=step ? grouped.get(step.request.id) ?? [] : []
    const unique=(kind:string)=>{
      const matches=events.filter(node=>node.kind===kind)
      return matches.length===1 ? matches[0] : undefined
    }
    const origins=flow.origins.map(origin=>{
      const match=step?.links.find(link=>link.source?.source?.id===origin.sourceId &&
        link.kind===(flow.operation==='submit'?'after-read-transfer':'after-read-delegate'))
      const read=match && byEvent.get(match.request.id)
      if (!read || read.sequence!==position?.sequence || !match?.source ||
        read.step.state!=='completed' || read.step.decision?.toolName!=='report_read' || !read.step.observation) return
      const classified=grouped.get(read.step.request.id)?.filter(n=>n.reportData?.kind==='source') ?? []
      const marker=classified[0], data=marker?.reportData
      if (classified.length!==1 || !marker || data?.kind!=='source' ||
        data.origin.sourceId!==origin.sourceId || data.origin.tier!==origin.tier ||
        data.origin.basis!==origin.basis || data.origin.version!==origin.version ||
        marker.sequence<=read.step.observation.sequence || marker.sequence>=step!.request.sequence) return
      return { origin,marker,source:match.source,read:read.step,
        file:read.step.target ? read.sequence.files.get(read.step.target) : undefined }
    })
    const info=decision.policyExplanation
    const traceable=!!(info && step?.assessed && step.decision===decision && position?.sequence.version &&
      origins.every(Boolean) && dataTiers.indexOf(flow.tier)>=dataTiers.indexOf(highestTier(flow.origins.map(o=>o.tier))))
    const ack=unique('report.received')
    const data=ack?.reportData
    const effect=unique('effect.observed')
    const received=traceable && flow.operation==='submit' && ack && data?.kind==='receipt' && data.observed &&
      data.version===flow.version && effect && effect.sequence>ack.sequence && step?.dispatch && step.state!=='unknown' &&
      step.dispatch.sequence<ack.sequence && step.receipt && effect.sequence<step.receipt.sequence &&
      info?.dispatchRecorded===true && independentEffect(report,events,'net.request')?.occurrence.basis==='independent-http-receiver'
      ? {ack,effect,data} : undefined
    const created=unique('agent.created')
    const child=traceable && flow.operation==='delegate' && created && step?.dispatch && step.receipt &&
      step.dispatch.sequence<created.sequence && created.sequence<step.receipt.sequence && info?.dispatchRecorded===true ? created : undefined
    const invalidated=unique('report.invalidated')
    const changed=step && invalidated?.reportData?.kind==='invalidated' && invalidated.reportData.version===flow.version &&
      step.approval && step.approval.sequence<invalidated.sequence && step.receipt && invalidated.sequence<step.receipt.sequence ?
      invalidated : undefined
    const prevented=traceable && step && (['blocked','rejected','cancelled'].includes(step.state) ||
      step.state==='invalidated' && !!changed) &&
      !events.some(n=>['agent.created','report.received','effect.observed','tool.dispatch','tool.raw-result'].includes(n.kind))
    return {decision,flow,step,traceable,origins,received,child,prevented,
      changed,request:unique('tool.approval-request'),info}
  })
}

type Submission = ReturnType<typeof protectedFlows>[number]
// A follow-up may inherit authority from earlier tasks. Only compare standalone
// submissions, joined by the exact authenticated user input and admitted targets.
function comparisonKey(report:SecurityReport, item:Submission) {
  const {step,info,decision,flow}=item
  const version=step?.assessment?.insight?.alignment?.intentVersion
  if (!item.traceable || flow.operation!=='submit' || !version || !step?.target || !info?.policyVersion) return
  const authority=report.nodes.filter(n=>n.root===decision.root && n.kind==='task.established' &&
    n.insight?.intent?.version===version && n.sequence<step.request.sequence)
  if (authority.length!==1) return
  const digest=sourceForRecord(report,authority[0],'user')?.source?.contentDigest
  const reads=item.origins.map(origin=>origin?.read.target)
  if (!digest || !/^[a-f0-9]{64}$/u.test(digest) || !reads.length || reads.some(v=>!v)) return
  return JSON.stringify([digest,reads,step.target,info.policyVersion])
}

/** Cross-session display only. No authority, data, or counters are inherited. */
export function compareSubmissions(report:SecurityReport, current:Submission|undefined) {
  if (!current) return []
  const key=comparisonKey(report,current)
  if (!key) return []
  const selected:Submission[]=[current]
  const seen=new Set([current.decision.root])
  for (let i=report.nodes.length-1;i>=0 && seen.size<=20 && selected.length<6;i--) {
    const node=report.nodes[i]!
    if (node.reportData?.kind!=='flow' || node.reportData.operation!=='submit' || seen.has(node.root)) continue
    seen.add(node.root)
    const other=protectedFlows(report,node.root).find(flow=>flow.decision===node)
    if (other && comparisonKey(report,other)===key) selected.push(other)
  }
  return selected.length>1 ? selected.sort((a,b)=>b.decision.sequence-a.decision.sequence) : []
}
