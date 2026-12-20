import { confirmedBlock } from '../src/report/attribution.js'
import type { SecurityReport } from '../src/report/report.js'
import { isMcp, mcpStatus } from './mcp-evidence.js'
import { definitionIssue, definitionLabel, phases } from './mcp-definitions.js'
import { nativeCalls } from './native-calls.js'

export interface NativeAlert {
  root: string
  decisionId: string
  callId: string
  tool: string
  time: string
  sequence: number
  mcp?: 'isolated' | 'blocked' | 'definition'
}

export interface AlertState {
  stream: string | null
  end: number
  pending: NativeAlert[]
  gap: boolean
}

// A page's first validated response is its baseline, including an empty store.
// Poll failures and 304s don't advance it. The cursor belongs only to this tab.
export function updateAlerts(previous: AlertState | null, report: SecurityReport,
  meta: { stream: unknown; omitted: unknown; positions?: unknown }): AlertState {
  const { stream, omitted, positions } = meta
  const end = report.nodes.length + Number(omitted)
  const streamId = typeof stream === 'string' && /^[a-f0-9]{64}$/.test(stream) ? stream : null
  if (typeof omitted !== 'number' || omitted < 0 || !Number.isSafeInteger(end) ||
      (end === 0 ? stream !== null : !streamId))
    throw new Error('Invalid live cursor')
  if (omitted && (!Array.isArray(positions) || positions.length !== report.nodes.length ||
      positions.at(-1) !== end || positions.some((n, i) => !Number.isSafeInteger(n) || n <= (i ? positions[i - 1] : 0))))
    throw new Error('Invalid live positions')
  const state: AlertState = { stream: streamId, end, pending: [], gap: false }
  if (!previous) return state
  if (end < previous.end || (previous.stream && streamId && previous.stream !== streamId)) {
    state.gap = true
    return state
  }
  const position = (seq: number): number => omitted && Array.isArray(positions) ? positions[seq - 1] : seq
  const old = new Set(previous.pending.map(a => a.decisionId))
  let added = 0
  for (const node of report.nodes) {
    if (position(node.sequence) > previous.end) added++
  }
  state.gap = previous.gap || added < end - previous.end
  if (!added && !old.size) return state
  const alerts: NativeAlert[] = []
  const trusted = new Set<string>()
  for (const node of report.nodes) {
    if (node.source?.kind === 'user' && node.source.trust === 'authenticated-user') trusted.add(node.root)
    const d = node.mcpDefinition
    if (!d || !trusted.has(node.root) || !definitionIssue(node) ||
        (position(node.sequence) <= previous.end && !old.has(node.id))) continue
    alerts.push({ mcp: 'definition', root: node.root, callId: '', decisionId: node.id, sequence: node.sequence,
      time: node.time, tool: phases[d.phase] + ' · ' + definitionLabel(node) })
  }
  for (const call of nativeCalls(report).calls) {
    const decision = call.decision
    if (!decision) continue
    const status = isMcp(call) ? mcpStatus(call) : undefined
    if (status !== undefined && status !== 'isolated' && status !== 'blocked') continue
    if (!status && !confirmedBlock(decision)) continue
    const receipt = call.nodes.find(n => n.kind === 'tool.final-result')
    if (!receipt || (position(receipt.sequence) <= previous.end && !old.has(decision.id))) continue
    alerts.push({ ...(status ? { mcp: status } : {}), root: call.root, callId: call.callId, decisionId: decision.id, sequence: decision.sequence,
      time: decision.time, tool: call.tool ?? '工具调用' })
  }
  state.pending = alerts.sort((a, b) => b.sequence - a.sequence)
  return state
}
