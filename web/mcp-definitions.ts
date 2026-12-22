import type { ReportNode, SecurityReport } from '../src/report/report.js'
import type { McpCall } from './mcp-evidence.js'

export const phases = { registration: '首次登记', refresh: '任务刷新', 'pre-call': '调用前复检',
  'post-approval': '批准后复检', initialize: '初始化' }
export function definitionLabel(node: ReportNode) {
  const d = node.mcpDefinition!
  switch (d.reason) {
    case 'definition-flagged': return '定义隔离'
    case 'definition-changed': return '版本变更'
    case 'tool-removed': return '工具移除'
    case 'registered': return '已登记'
    case 'unchanged': return d.dispatch === 'pending' ? '复检通过' : '版本一致'
    case 'observed-only': return '仅观察'
    default: return '检查未通过'
  }
}
export function definitionIssue(node: ReportNode) {
  return !!node.mcpDefinition && !['registered','unchanged','observed-only'].includes(node.mcpDefinition.reason)
}

function business(node: ReportNode, call: McpCall | undefined, superseded: boolean) {
  const d = node.mcpDefinition!
  if (d.dispatch === 'not-requested') return { label: '本次检查未请求业务调用' }
  if (!call || !d.bound) return { label: '派发待核实 · 缺少关联证据' }
  const sent = call.nodes.filter(n => ['tool.dispatch','tool.dispatched','http.dispatch','http.response','http.response-quarantined','mcp.call-response',
    'mcp.proxy-dispatch','mcp.proxy-completed',
    'mcp.call-failure','tool.raw-result'].includes(n.kind) || n.insight?.call?.dispatched === true)
  const stopped = call.nodes.find(n => n.effect === 'not-dispatched' || n.insight?.call?.dispatched === false)
  const denied = d.dispatch === 'not-dispatched'
  if ((sent.length && (denied || stopped)) || sent.some(n => n.sequence <= node.sequence) ||
      call.nodes.filter(n => n.kind === 'tool.final-result' || n.kind === 'tool.unadmitted-result').length > 1)
    return { label: '回执冲突，待核实' }
  if (superseded) return { label: '请查看后续复检' }
  if (denied) {
    const receipt = call.nodes.find(n => n.kind === 'host.prepare-error' || n.kind === 'tool.admission-error') ?? stopped
    return receipt && receipt.sequence > node.sequence
      ? { label: '未派发 · 定义准入拒绝', prevented: true, receipt }
      : { label: '准入拒绝 · 执行回执待核实' }
  }
  if (stopped) return { label: '未派发 · 后续检查拒绝', receipt: stopped }
  const receipt = sent.find(n => n.kind === 'mcp.call-response' || n.kind === 'http.response-quarantined')
  if (receipt) return { label: '已派发 · ' + (receipt.kind === 'mcp.call-response' ? '服务已响应' : '返回内容已隔离'), receipt }
  return { label: sent.length ? '有派发记录，结果待核实' : '派发待核实', receipt: sent[0] }
}

export function definitionHistory(report: SecurityReport, calls: McpCall[]) {
  const byId = new Map(report.nodes.map(n => [n.id,n]))
  const audit = new Map(report.impacts.envelopes.map(e => [e.eventId,e]))
  const key = (n: ReportNode) => {
    const e = audit.get(n.id)
    return e?.kind === n.kind && e.agentId && e.sessionId && e.callId && e.executionId
      ? JSON.stringify([n.root,e.agentId,e.sessionId,e.callId,e.executionId]) : undefined
  }
  const byCall = new Map(calls.map(c => [key(c.start),c]))
  const latest = new Map<string,ReportNode>()
  const records = report.nodes.filter(n => n.mcpDefinition).reverse().map(node => {
    const d = node.mcpDefinition!, id = key(node)
    const call = id && d.dispatch !== 'not-requested' ? byCall.get(id) : undefined
    const outcome = business(node, call, !!call && latest.has(call.start.id))
    if (call && !latest.has(call.start.id)) latest.set(call.start.id, node)
    return { node, d, call, outcome }
  })
  const byCallId = new Map(records.filter(r => r.call && latest.get(r.call.start.id) === r.node).map(r => [r.call!.start.id,r]))
  return { records, byId, byCallId }
}
export type History = ReturnType<typeof definitionHistory>
export type Entry = History['records'][number]
