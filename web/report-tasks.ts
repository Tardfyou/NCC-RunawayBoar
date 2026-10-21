import type { ReportNode, SecurityReport } from '../src/report/report.js'

export const sourceLabels: Record<string, string> = {
  user: '用户输入',
  editor: '编辑器',
  email: '邮件',
  document: '文档',
  memory: '记忆',
  web: '网页',
  code: '代码',
  ticket: '工单',
  issue: 'Issue',
  knowledge: '知识库',
  vector: '向量召回',
  'pdf-metadata': 'PDF 元信息',
  'subagent-message': '子 Agent 消息',
  'mcp-result': 'MCP 返回',
  'mcp-description': '工具描述'
}
// Plans are evidence produced during execution, outside the fifteen ingress categories.
export const evidenceSourceLabels: Record<string, string> = { ...sourceLabels, 'assistant-plan': '执行计划' }
export interface TaskSummary {
  id: string
  label: string | null
  group: string
  hasUser: boolean
  count: number
  nodes: ReportNode[]
  sources: Set<string>
  decisions: { allow: number; ask: number; deny: number }
  detections: number
}
export function summarizeTasks(report: SecurityReport): TaskSummary[] {
  const groups = new Map<string, TaskSummary>()
  for (const node of report.nodes) {
    const task = groups.get(node.root) ?? {
      id: node.root,
      label: null,
      group: '其他任务',
      hasUser: false,
      count: 0,
      nodes: [],
      sources: new Set<string>(),
      decisions: { allow: 0, ask: 0, deny: 0 },
      detections: 0
    }
    task.nodes.push(node)
    task.count++
    if (node.source) {
      task.sources.add(node.source.kind)
      if (node.source.kind === 'user') {
        task.hasUser = true
        if (!task.label && node.source.preview) {
          task.label = node.source.preview.split('。')[0]!.slice(0, 64)
          const split = task.label.indexOf(' · ')
          if (split > 0 && split < 24) task.group = task.label.slice(0, split)
        }
      }
    }
    if (
      node.kind === 'tool.decision' &&
      (node.decision === 'allow' || node.decision === 'ask' || node.decision === 'deny')
    )
      task.decisions[node.decision]++
    if (node.kind === 'detector.result' && node.decision === 'positive') task.detections++
    groups.set(node.root, task)
  }
  return [...groups.values()]
}
