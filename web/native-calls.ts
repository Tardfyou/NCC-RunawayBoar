import type { ReportNode, SecurityReport } from '../src/report/report.js'

type Group = { root: string; callId: string; executionId: string; nodes: ReportNode[] }
export const blockerLabels: Record<NonNullable<ReportNode['blocker']>, string> = {
  policy: 'RunawayBoar 策略阻断',
  'data-version': 'RunawayBoar 数据版本复核未通过',
  'input-boundary': 'RunawayBoar 输入准入拒绝',
  clarification: 'RunawayBoar 澄清门禁',
  'model-refusal': '模型拒答',
  'result-quarantine': 'RunawayBoar 结果隔离',
  approval: '审批拒绝回执（响应者身份待核实）',
  'dsh-boundary': 'dsh 文件观察边界',
  'model-boundary': 'RunawayBoar 模型出口门禁',
  executor: '执行器或准入异常',
  transport: '网络/模型传输异常',
  'base-sandbox': '基础沙箱拒绝',
  unknown: '归属待核实'
}

// The dispatch marker is written before the last binding check. Only a return
// from the executor or an explicit dispatch flag confirms actual dispatch.
function outcome(nodes: ReportNode[]) {
  const finals = nodes.filter(n => n.kind === 'tool.final-result')
  const final = finals[0]
  const dispatched = final?.insight?.call?.dispatched
  const returned = nodes.some(n => n.kind === 'tool.raw-result')
  const prevented = dispatched === false || nodes.some(n => n.effect === 'not-dispatched')
  if (finals.length > 1 || (prevented && (returned || dispatched === true))) return '回执冲突，待核实'
  if (prevented) {
    if (nodes.some(n => n.resultReview === 'block')) {
      return final?.blocker === 'policy' || final?.blocker === 'approval'
        ? '未派发，拒绝消息已隔离' : '回执冲突，待核实'
    }
    return '未派发'
  }
  if (nodes.some(n => n.resultReview === 'block')) return '返回内容已隔离'
  if (!final && returned) return '已派发，结果待核实'
  if (!final) return '派发待核实'
  if (dispatched !== true && !returned) return '已有回执，派发待核实'
  if (final.resultError) return '已派发，回执报错'
  return '已派发，已有结果回执'
}

export function nativeCalls(report: SecurityReport, root?: string) {
  const nodes = root === undefined ? report.nodes : report.nodes.filter(n => n.root === root)
  const byId = new Map(nodes.map(n => [n.id, n]))
  const audit = new Map(report.impacts.envelopes.map(e => [e.eventId, e]))
  const groups = new Map<string, Group>()
  const plans = new Map<string, ReportNode[]>()
  const observations = new Map<string, ReportNode[]>()
  let unresolved = 0
  for (const edge of report.edges) {
    if (edge.kind !== 'read-from') continue
    const source = byId.get(edge.from), record = byId.get(edge.to)
    if (source?.source?.kind !== 'assistant-plan' || !record || source.root !== record.root || source.sequence >= record.sequence) continue
    if (record.kind === 'alignment.assessment') {
      plans.set(record.id, [...(plans.get(record.id) ?? []), source])
    } else if (record.kind === 'task.observed-plan') {
      observations.set(source.id, [...(observations.get(source.id) ?? []), record])
    }
  }
  for (const node of nodes) {
    const envelope = audit.get(node.id)
    if (!envelope?.callId || !envelope.executionId) {
      if (node.kind === 'tool.decision') unresolved++
      continue
    }
    const { callId, executionId } = envelope
    const { root: task } = node
    const key = JSON.stringify([task, callId, executionId])
    let group = groups.get(key)
    if (!group) {
      group = { root: task, callId, executionId, nodes: [] }
      groups.set(key, group)
    }
    group.nodes.push(node)
  }
  const calls = [...groups.values()].flatMap(group => {
    const records = group.nodes
    const start = records.find(n => n.kind === 'host.call-plan' || n.kind.startsWith('tool.'))
    if (!start) return []
    const decision = records.find(n => n.kind === 'tool.decision')
    const assessment = records.find(n => n.kind === 'alignment.assessment')
    const sources = assessment?.insight?.alignment?.planObserved ? plans.get(assessment.id) : undefined
    const plan = sources?.length === 1 ? sources[0] : undefined
    const linked = plan && assessment
      ? [plan, ...(observations.get(plan.id) ?? []).filter(n => n.sequence < assessment.sequence)]
      : []
    const evidence = [...new Set([...linked, ...records])].sort((a, b) => a.sequence - b.sequence)
    const targets = start.insight?.call?.targets ?? []
    return [{
      ...group, start, evidence, decision, assessment, plan, targets,
      tool: records.find(n => n.toolName)?.toolName,
      actions: start.insight?.call?.actions ?? decision?.insight?.call?.actions ?? [],
      blocker: decision?.blocker ?? records.find(n => n.kind === 'tool.final-result')?.blocker ??
        records.find(n => n.blocker)?.blocker ?? null,
      outcome: outcome(records),
      approval: decision?.policyExplanation?.approval
    }]
  }).reverse()
  return { calls, unresolved }
}
