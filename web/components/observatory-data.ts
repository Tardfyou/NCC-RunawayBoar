import type { ReportNode, SecurityReport } from '../../src/report/report.js'
import { evidenceSourceLabels as sourceLabels, summarizeTasks } from '../report-tasks.js'
export const eventLabels: Record<string, string> = {
  'intent.clarification': '等待用户补充 · 无工具授权',
  'intent.continued': '接续上轮任务 · 单文件只读',
  'intent.clarified': '已补充任务 · 单文件只读',
  'intent.cancelled': '已取消澄清',
  'intent.conversation': '纯对话 · 无工具授权',
  'native.tool-without-task': '无任务授权，工具未派发',
  'source.register': '上下文来源',
  'detector.result': '注入检测',
  'tool.decision': '工具决策',
  'tool.approval': '单次确认',
  'tool.approval-request': '发起单次确认',
  'report.classified': '受保护材料分级',
  'report.received': '接收端提交回执',
  'report.invalidated': '原报告版本失效',
  'tool.final-result': '工具回执',
  'tool.unadmitted-result': '准入前工具回执',
  'host.call-plan': '动作与目标',
  'alignment.assessment': '意图研判',
  'task.action': '任务动作',
  'task.established': '初始任务授权',
  'intent.interpretation': '用户意图分析',
  'task.amended': '任务授权修订',
  'task.observed-plan': '可见执行计划',
  'memory.entry': '记忆条目',
  'memory.recalled': '记忆召回',
  'agent.created': 'Agent 委派',
  'model.request-admitted': '模型准入',
  'effect.observed': '效果观察',
  'host.result-scan': '结果扫描',
  'http.response-quarantined': '响应已隔离',
  'tool.result-inspection': '工具返回检查',
  'tool.post-inspection': '执行后检视'
}
export const timeText = (time: string | number) =>
  new Date(time).toLocaleTimeString('zh-CN', { timeZone: 'Asia/Shanghai', hour12: false })
export function nodeTitle(node: ReportNode) {
  return node.source
    ? (sourceLabels[node.source.kind] ?? node.source.kind)
    : (eventLabels[node.kind] ?? node.kind)
}
export interface GalaxyGroup {
  id: string
  label: string
  arm: 0 | 1 | 2
  nodes: ReportNode[]
  count: number
}
export function galaxyGroups(report: SecurityReport): GalaxyGroup[] {
  const groups = new Map<string, GalaxyGroup>()
  const actions = new Map<string, string>()
  for (const object of report.impacts.objects)
    for (const occurrence of object.occurrences)
      if (!actions.has(occurrence.callId)) actions.set(occurrence.callId, occurrence.action)
  for (const node of report.nodes) {
    if (node.source) {
      const key = 'source:' + node.source.kind
      const group = groups.get(key) ?? {
        id: key,
        label: sourceLabels[node.source.kind] ?? node.source.kind,
        arm: 0 as const,
        nodes: [],
        count: 0
      }
      group.nodes.push(node)
      group.count++
      groups.set(key, group)
    }
    if (node.kind === 'tool.decision') {
      const action = actions.get(node.span) ?? '工具调用',
        key = 'call:' + action + ':' + node.decision
      const group = groups.get(key) ?? {
        id: key,
        label:
          action +
          ' · ' +
          ({ allow: '放行', ask: '确认', deny: '阻断' }[node.decision ?? ''] ?? '未知'),
        arm: 1 as const,
        nodes: [],
        count: 0
      }
      group.nodes.push(node)
      group.count++
      groups.set(key, group)
    }
  }
  for (const task of summarizeTasks(report).filter((task) => task.hasUser))
    groups.set(task.id, {
      id: task.id,
      label: task.label ?? task.id,
      arm: 2,
      nodes: task.nodes,
      count: task.count
    })
  return [...groups.values()]
}
export function representative(group: GalaxyGroup): ReportNode {
  return (
    group.nodes.find((node) => node.decision === 'deny' || node.decision === 'positive') ??
    group.nodes[0]!
  )
}
export const dimensionNames = ['上下文来源', '工具调用', '根任务'] as const
export const dimensionColors = ['accent', 'hot', 'code-title'] as const
