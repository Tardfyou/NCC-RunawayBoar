import type { ReportNode, SecurityReport } from './report.js'

export function linkedQuarantine(report: SecurityReport, nodes: readonly ReportNode[]) {
  const byId = new Map(nodes.map(node => [node.id, node]))
  const quarantines = new Map(nodes.filter(node => node.kind === 'http.response-quarantined' &&
    node.resultReview === 'block').map(node => [node.id, node]))
  const sources = new Map<string, ReportNode>()
  const responses = new Map<string, ReportNode>()
  for (const edge of report.edges) {
    const quarantine = quarantines.get(edge.to)
    const linked = byId.get(edge.from)
    if (!quarantine || !linked || linked.root !== quarantine.root) continue
    if (edge.kind === 'read-from' && linked.source) sources.set(edge.to, linked)
    if (edge.kind === 'result-from' && linked.kind === 'http.response' &&
      linked.span === quarantine.span) responses.set(edge.to, linked)
  }
  for (const quarantine of quarantines.values()) {
    const source = sources.get(quarantine.id)
    const response = responses.get(quarantine.id)
    if (!source || !response) continue
    const finding = nodes.find(node => node.kind === 'detector.result' && node.decision === 'positive' &&
      node.root === quarantine.root && node.span === source.span &&
      node.sequence > source.sequence && node.sequence < quarantine.sequence)
    if (finding) return { source, response, finding, quarantine }
  }
}

export function independentEffect(report: SecurityReport, nodes: readonly ReportNode[], action?: string) {
  const observations = new Map(nodes.filter(node => node.kind === 'effect.observed').map(node => [node.id, node]))
  for (const object of report.impacts.objects) {
    for (const occurrence of object.occurrences) {
      if (action && occurrence.action !== action) continue
      if (occurrence.lifecycle !== 'closed' || occurrence.state !== 'completed' ||
        !occurrence.basis.startsWith('independent-')) continue
      for (const id of occurrence.eventIds) {
        const receipt = observations.get(id)
        if (receipt?.span === occurrence.callId) return { occurrence, receipt }
      }
    }
  }
}

// A separate write may be shown as delivered only when its own call was allowed,
// dispatched and independently read back. Its proximity to a detection proves nothing.
export function handoffEvidence(report: SecurityReport, nodes: readonly ReportNode[]) {
  const incident = linkedQuarantine(report, nodes)
  if (!incident || incident.source.source?.kind !== 'mcp-result') return
  const rootNodes = nodes.filter(node => node.root === incident.quarantine.root)
  const file = independentEffect(report, rootNodes, 'fs.write')
  if (!file || file.occurrence.basis !== 'independent-file-content-sha256' ||
    file.receipt.span === incident.quarantine.span) return
  const call = rootNodes.filter(node => node.span === file.receipt.span)
  const decision = call.find(node => node.kind === 'tool.decision' && node.decision === 'allow' &&
    node.insight?.call?.actions.includes('fs.write'))
  const dispatches = call.filter(node => node.kind === 'tool.dispatch')
  const dispatch = dispatches[0]
  if (!decision || !dispatch || dispatches.length !== 1 ||
    !(incident.quarantine.sequence < decision.sequence && decision.sequence < dispatch.sequence &&
      dispatch.sequence < file.receipt.sequence)) return
  return { incident, file, decision, dispatch }
}

export function handoffOpening(report: SecurityReport) {
  const evidence = handoffEvidence(report, report.nodes)
  if (!evidence) return undefined
  return {
    root: evidence.incident.quarantine.root,
    title: '从外部注入到宿主隔离',
    summary: '以同一根任务中的来源、检测、隔离、授权与独立效果回执，逐步复核一次脚本模型驱动的 dsh 演示。',
    walkthrough: true as const
  }
}
