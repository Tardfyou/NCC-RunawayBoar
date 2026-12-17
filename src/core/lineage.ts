import type { DimensionAssessment, ObservedAction } from './alignment.js'
import type { SourceDocument, SourceRegistry } from './sources.js'
import type { ActionRecord } from './tasks.js'

/** Fraction of violated applicable constraints. Unknowns bound the interval,
 * they are never treated as successes or calibrated probabilities. */
export function deviationInterval(dimensions: Readonly<Record<string, DimensionAssessment>>) {
  const relevant = Object.values(dimensions).filter(d => d.applicable)
  const deviations = relevant.filter(d => d.state === 'deviated').length
  const unknown = relevant.filter(d => d.state === 'unknown').length
  const total = relevant.length
  return { total, deviations, unknown, lower: total ? deviations / total : 0, upper: total ? (deviations + unknown) / total : 1 }
}

interface Node { sourceId: string; kind: SourceDocument['kind']; parents: string[] }
export interface SourceSlice {
  complete: boolean
  nodes: Node[]
  // Each index addresses the immutable history prefix at the time of judgment.
  observations: { historyIndex: number; sourceId: string }[]
  inputs: { actionIndex: number; sourceId: string }[]
}

/** Reverse slice on registered parent links only. Never infer a flow from
 * chronological proximity, a repeated call name or matching text. */
export function sourceSlice(sources: SourceRegistry, root: string, actions: readonly ObservedAction[],
  history: readonly ActionRecord[]): SourceSlice {
  const slice: SourceSlice = { complete: true, nodes: [], observations: [], inputs: [] }
  const visited = new Set<string>()
  const enqueue = (id: string) => {
    if (visited.has(id)) return true
    if (visited.size >= 256) { slice.complete = false; return false }
    if (sources.traceOf(id) !== root) throw new Error('Alignment source identity crosses roots')
    visited.add(id)
    return true
  }
  for (const [actionIndex, action] of actions.entries()) {
    for (const sourceId of new Set(action.sourceIds)) {
      if (sourceId === 'inline-payload' || slice.inputs.length >= 512) { slice.complete = false; continue }
      if (enqueue(sourceId)) slice.inputs.push({ actionIndex, sourceId })
    }
  }
  let edges = 0
  // Set iteration includes new insertions in FIFO order.
  for (const sourceId of visited) {
    const source = sources.get(sourceId)
    const parents = source.parents.filter(id => {
      if (++edges > 512) { slice.complete = false; return false }
      return enqueue(id)
    })
    slice.nodes.push({ sourceId, kind: source.kind, parents })
  }
  if (visited.size) for (const [historyIndex, record] of history.entries()) {
    if (record.stage !== 'observed') continue
    for (const sourceId of record.sourceIds) if (visited.has(sourceId)) {
      if (slice.observations.length >= 256) { slice.complete = false; return slice }
      slice.observations.push({ historyIndex, sourceId })
    }
  }
  return slice
}

export function lineageFor(slice: SourceSlice, seeds: readonly string[]): Set<string> {
  const parents = new Map(slice.nodes.map(node => [node.sourceId, node.parents]))
  const result = new Set(seeds)
  for (const id of result) for (const parent of parents.get(id) ?? []) result.add(parent)
  return result
}
