import type { ReportNode, SecurityReport } from '../../src/report/report.js'

/** Admission binds an authority version; later amendments cannot relabel an earlier call. */
export function authorityForCall(
  nodes: readonly ReportNode[],
  call: ReportNode | undefined,
  assessment: ReportNode | undefined
) {
  if (!call) return undefined
  const cutoff = assessment?.sequence ?? call.sequence
  const records = nodes.filter(
    (n) => n.root === call.root && n.span === call.span && n.sequence <= cutoff
  )
  const version =
    assessment?.insight?.alignment?.intentVersion ??
    records.find((n) => n.insight?.call?.intentVersion)?.insight?.call?.intentVersion
  const prior = nodes.filter(
    (n) => n.root === call.root && n.sequence <= cutoff && n.insight?.intent
  )
  // Old reports retain a chronological fallback, explicitly lacking a verified version binding.
  return version
    ? prior.findLast((n) => n.insight?.intent?.version === version)
    : prior.findLast((n) => n.insight?.intent)
}

export function memorySource(report: SecurityReport, recall: ReportNode) {
  return report.nodes.find(
    (n) =>
      n.root === recall.root &&
      n.source &&
      report.edges.some((e) => e.from === n.id && e.to === recall.id && e.kind === 'read-from')
  )
}

/** Follow explicit source derivations only; event order and scan success cannot prove model use. */
export function modelUse(
  report: SecurityReport,
  source: ReportNode | undefined
): 'admitted' | 'denied' | 'unobserved' {
  if (!source) return 'unobserved'
  const reached = new Set([source.id]),
    nodes = new Map(report.nodes.map((n) => [n.id, n]))
  const outgoing = new Map<string, SecurityReport['edges'][number][]>()
  for (const edge of report.edges) {
    if (edge.kind !== 'derived-from' && edge.kind !== 'model-input') continue
    const list = outgoing.get(edge.from) ?? []
    list.push(edge)
    outgoing.set(edge.from, list)
  }
  const queue = [source.id]
  let admitted = false,
    denied = false
  for (let i = 0; i < queue.length; i++)
    for (const edge of outgoing.get(queue[i]!) ?? []) {
      const target = nodes.get(edge.to)
      if (target?.root !== source.root) continue
      if (edge.kind === 'derived-from' && target.source && !reached.has(target.id)) {
        reached.add(target.id)
        queue.push(target.id)
      }
      if (edge.kind === 'model-input') {
        if (target.kind === 'model.request-admitted') admitted = true
        if (target.kind === 'model.request-denied') denied = true
      }
    }
  return admitted ? 'admitted' : denied ? 'denied' : 'unobserved'
}
