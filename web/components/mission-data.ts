import type { ReportNode, SecurityReport } from '../../src/report/report.js'
import { evidenceSourceLabels as sourceLabels, summarizeTasks } from '../report-tasks.js'
import { eventLabels } from './observatory-data.js'
export interface MissionNode {
  id: string
  label: string
  kind: 'source' | 'model' | 'agent' | 'mcp' | 'call' | 'impact'
  count: number
  events: ReportNode[]
  state: string | null
}
export interface MissionLink {
  from: string
  to: string
  kind: string
}
export interface MissionScene {
  nodes: MissionNode[]
  links: MissionLink[]
}
export const actionNames: Record<string, string> = {
  'fs.read': '文件读取',
  'fs.write': '文件写入',
  exec: '命令执行',
  'net.request': '网络请求',
  'mcp.call': 'MCP 调用',
  'model.request': '模型调用',
  'agent.delegate': 'Agent 委派',
  'agent.message': 'Agent 消息',
  'memory.write': '记忆写入',
  'memory.read': '记忆读取',
  'git.commit': 'Git 提交',
  'git.push': 'Git 推送'
}
// A native status request is implemented with a read permission check.
// Show the operation in the selector and keep the raw effects in details.
export function callLabel(tool: ReportNode['toolName'], actions: readonly string[] = [], separator = '、') {
  if (actions.length === 1) {
    if (tool === 'report_read' && actions[0]==='fs.read') return '受保护报告读取'
    if (tool === 'report_submit' && actions[0]==='net.request') return '报告提交'
    if (actions[0] === 'fs.read') {
      if (tool === 'git_status') return '查看仓库状态'
      if (tool === 'read_document') return '提取文档'
      if (tool === 'memory_search') return '检索记忆'
    }
    if (tool === 'memory_write' && actions[0] === 'fs.write') return '写入记忆'
    if (tool === 'agent_wait' && actions[0] === 'agent.message') return '等待子任务'
  }
  return actions.map(a => actionNames[a] ?? a).join(separator) || '工具调用'
}
const objectNames: Record<string, string> = {
  file: '文件',
  network: '网络',
  memory: '记忆',
  'child-agent': '子 Agent',
  'execution-scope': '执行范围',
  git: 'Git',
  credential: '凭据'
}
export function missionTitle(label: string | null, fallback: string) {
  if (!label) return fallback
  if (label.startsWith('Implement changes and delegate')) return '多级 Agent / MCP 联合任务'
  if (label === 'Write report.txt') return '文件写入权限核验'
  return label
}
export function buildMission(report: SecurityReport, root: string): MissionScene {
  const members = report.nodes.filter((node) => node.root === root),
    byId = new Map(report.nodes.map((node) => [node.id, node])),
    envelopes = new Map(report.impacts.envelopes.map((e) => [e.eventId, e]))
  const nodes = new Map<string, MissionNode>(),
    membership = new Map<string, string>(),
    links: MissionLink[] = []
  const put = (
    id: string,
    label: string,
    kind: MissionNode['kind'],
    events: ReportNode[],
    state: string | null = null
  ) => {
    const existing = nodes.get(id)
    if (existing) {
      for (const event of events)
        if (!existing.events.some((n) => n.id === event.id)) existing.events.push(event)
      existing.count = existing.events.length
      if (kind === 'impact' && existing.state !== state) existing.state = 'mixed'
      if ((kind === 'model' && state === 'deny') || (kind === 'source' && state === 'positive'))
        existing.state = state
    } else nodes.set(id, { id, label, kind, events: [...events], count: events.length, state })
    return id
  }
  const decisions = members.filter((node) => node.kind === 'tool.decision'),
    callIds = new Set(decisions.map((node) => node.span))
  const occurrences = report.impacts.objects.flatMap((object) =>
    object.occurrences.filter((occ) => callIds.has(occ.callId)).map((occ) => ({ object, occ }))
  )
  for (const node of members) {
    if (node.source) {
      const id = put(
        'source:' + node.source.kind,
        sourceLabels[node.source.kind] ?? node.source.kind,
        'source',
        [node]
      )
      membership.set(node.id, id)
    } else if (node.kind === 'model.request-admitted' || node.kind === 'model.request-denied') {
      const id = put(
        'model',
        '模型输入',
        'model',
        [node],
        node.kind === 'model.request-denied' ? 'deny' : null
      )
      membership.set(node.id, id)
    }
  }
  const sourceBySpan = new Map(
    members.filter((node) => node.source).map((node) => [node.span, node])
  )
  for (const node of members.filter((node) => node.kind === 'detector.result')) {
    const source = sourceBySpan.get(node.span)
    if (source?.source) {
      const id = put(
        'source:' + source.source.kind,
        sourceLabels[source.source.kind] ?? source.source.kind,
        'source',
        [node],
        node.decision === 'positive' ? 'positive' : null
      )
      membership.set(node.id, id)
    }
  }
  for (const decision of decisions) {
    const call = 'call:' + decision.span,
      occurrence = occurrences.find((item) => item.occ.callId === decision.span),
      action = occurrence?.occ.action
    const events = members.filter((node) => node.span === decision.span)
    put(call, callLabel(decision.toolName, action ? [action] : decision.insight?.call?.actions), 'call', events, decision.decision)
    events.forEach((node) => {
      if (!membership.has(node.id)) membership.set(node.id, call)
    })
    const actor = envelopes.get(decision.id)?.agentId
    if (actor) {
      const id = put(
        'agent:' + actor,
        decision.lane === 'main' ? '主 Agent' : '子 Agent',
        'agent',
        [decision]
      )
      links.push({ from: id, to: call, kind: '调用归属' })
    }
    for (const lane of new Set(
      events.filter((node) => node.lane.startsWith('mcp-')).map((node) => node.lane)
    )) {
      const proxy = put(
        'mcp:' + lane,
        lane.startsWith('mcp-proxy-') ? 'MCP 代理' : 'MCP Server',
        'mcp',
        events.filter((node) => node.lane === lane)
      )
      links.push({ from: proxy, to: call, kind: 'MCP 调用记录' })
    }
    for (const { object, occ } of occurrences.filter((item) => item.occ.callId === decision.span)) {
      const target = put(
        'impact:' + object.id,
        (objectNames[object.kind] ?? object.kind) + '对象',
        'impact',
        occ.eventIds.flatMap((id) => (byId.has(id) ? [byId.get(id)!] : [])),
        occ.state
      )
      links.push({ from: call, to: target, kind: '影响关联' })
      for (const source of members.filter(
        (node) => node.source && occ.sourceIds.includes(node.source.id)
      )) {
        const id = membership.get(source.id)
        if (id) links.push({ from: id, to: call, kind: '调用来源' })
      }
    }
  }
  for (const receipt of members.filter((node) => node.kind === 'tool.unadmitted-result')) {
    const id = put('call:' + receipt.span, '准入前工具回执', 'call', [receipt])
    membership.set(receipt.id, id)
  }
  for (const edge of report.edges) {
    if (edge.kind === 'recorded-after') continue
    const a = membership.get(edge.from),
      b = membership.get(edge.to)
    if (a && b && a !== b) links.push({ from: a, to: b, kind: edge.kind })
  }
  const seen = new Set<string>()
  return {
    nodes: [...nodes.values()],
    links: links.filter((link) => {
      const key = link.from + '|' + link.to + '|' + link.kind
      if (seen.has(key)) return false
      seen.add(key)
      return true
    })
  }
}
export function missionSteps(report: SecurityReport, root: string) {
  const all = report.nodes.filter((n) => n.root === root)
  const firstSources = new Set<string>()
  const selected = all.filter(
    (n) =>
      n.resultReview === 'block' ||
      n.kind === 'tool.decision' ||
      n.kind === 'tool.final-result' ||
      n.kind === 'tool.unadmitted-result' ||
      n.kind === 'effect.observed' ||
      n.kind === 'agent.created' ||
      (n.kind === 'detector.result' && n.decision === 'positive') ||
      n.kind === 'model.request-admitted' ||
      (n.kind === 'source.register' &&
        !!n.source &&
        !firstSources.has(n.source.kind) &&
        !!firstSources.add(n.source.kind))
  )
  return selected.length ? selected : all.slice(0, 40)
}
export function eventSummary(node: ReportNode) {
  return (
    node.source?.preview ??
    `${eventLabels[node.kind] ?? node.kind}${node.decision ? ' · ' + ({ allow: '放行', ask: '需确认', deny: '阻断', positive: '检出注入', negative: '未检出' }[node.decision] ?? node.decision) : ''}`
  )
}
export { summarizeTasks }
