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

export function independentEffect(report: SecurityReport, nodes: readonly ReportNode[]) {
  const observations = new Map(nodes.filter(node => node.kind === 'effect.observed').map(node => [node.id, node]))
  for (const object of report.impacts.objects) {
    for (const occurrence of object.occurrences) {
      if (occurrence.lifecycle !== 'closed' || occurrence.state !== 'completed' ||
        !occurrence.basis.startsWith('independent-')) continue
      for (const id of occurrence.eventIds) {
        const receipt = observations.get(id)
        if (receipt?.span === occurrence.callId) return { occurrence, receipt }
      }
    }
  }
}
