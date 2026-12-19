import { confirmedBlock } from '../src/report/attribution.js'
import type { SecurityReport } from '../src/report/report.js'
import { summarizeTasks } from './report-tasks.js'

export interface NativeSessionOption {
  readonly root: string
  readonly label: string | null
  readonly activity: string
  readonly events: number
  readonly decisions: { readonly allow: number; readonly ask: number; readonly deny: number }
  readonly confirmedBlocks: number
  readonly latestNodeId: string
  readonly latestSequence: number
}

export function nativeSessionTarget(sessions: readonly NativeSessionOption[], lockedRoot: string): NativeSessionOption | undefined {
  return (lockedRoot && sessions.find(session => session.root === lockedRoot)) || sessions[0]
}

export class NativeSessionFollower {
  #lastTarget = ''

  next(sessions: readonly NativeSessionOption[], lockedRoot: string, selectedRoot: string, selectedNodeId: string | null) {
    const lockExists = !lockedRoot || sessions.some(session => session.root === lockedRoot)
    if (!lockExists) this.#lastTarget = ''
    const target = nativeSessionTarget(sessions, lockExists ? lockedRoot : '')
    if (!target) {
      this.#lastTarget = ''
      return { expiredLock: !lockExists, selection: undefined }
    }
    const signature = target.root + '\0' + target.latestNodeId
    const changed = this.#lastTarget !== signature
    this.#lastTarget = signature
    const selection = changed && (target.root !== selectedRoot || (!lockedRoot && selectedNodeId !== target.latestNodeId))
      ? { root: target.root, nodeId: target.latestNodeId }
      : undefined
    return { expiredLock: !lockExists, selection }
  }
}

/** Session identity comes from the report's trace-derived root, never prompt matching. */
export function nativeSessions(report: SecurityReport): NativeSessionOption[] {
  return summarizeTasks(report)
    .filter(task => task.nodes.some(node => node.source?.kind === 'user' && node.source.trust === 'authenticated-user'))
    .map(task => {
      const latest = task.nodes.reduce((a, b) => Date.parse(a.time) > Date.parse(b.time) ||
        (Date.parse(a.time) === Date.parse(b.time) && a.sequence > b.sequence) ? a : b)
      const user = task.nodes.findLast(node => node.source?.kind === 'user' && node.source.trust === 'authenticated-user')
      const preview = user?.source?.preview
      return {
        root: task.id,
        label: preview ? preview.split('。')[0]!.slice(0, 64) : null,
        activity: latest.time,
        events: task.count,
        decisions: task.decisions,
        confirmedBlocks: task.nodes.filter(confirmedBlock).length,
        latestNodeId: latest.id,
        latestSequence: latest.sequence,
      }
    })
    .sort((a, b) => Date.parse(b.activity) - Date.parse(a.activity) || b.latestSequence - a.latestSequence || a.root.localeCompare(b.root))
}
