import { useMemo, useState } from 'react'
import type { ReportNode, SecurityReport } from '../../src/report/report.js'

const permissionNames: Record<string, string> = {
  read: '读取',
  write: '写入',
  exec: '执行',
  transfer: '外发',
  delegate: '继续委派'
}
const operationNames: Record<string, string> = { spawn: '创建子 Agent', fork: '复制会话', message: '发送消息', wait: '等待结果' }
const dataNames: Record<string, string> = { public: '公开数据', sensitive: '敏感数据', unknown: '数据状态未知' }

type AgentRecord = {
  id: string
  parent: string | null
  events: ReportNode[]
  children: string[]
  delegations: ReportNode[]
  modelRequests: ReportNode[]
}

function short(value: string) {
  return value.length > 22 ? value.slice(0, 10) + '…' + value.slice(-8) : value
}

function stateFor(node: ReportNode) {
  if (node.decision === 'deny' || node.effect === 'not-dispatched') return 'blocked'
  if (node.decision === 'ask') return 'ask'
  if (node.effect === 'unknown') return 'unknown'
  return node.decision ?? 'observed'
}

export function SubagentDelegationPanel({
  report,
  root,
  onInspect
}: {
  report: SecurityReport
  root?: string
  onInspect(node: ReportNode): void
}) {
  const [selectedAgent, setSelectedAgent] = useState('')
  const data = useMemo(() => {
    const nodes = report.nodes.filter((node) => !root || node.root === root)
    const envelopes = new Map(report.impacts.envelopes.map((envelope) => [envelope.eventId, envelope]))
    const agents = new Map<string, AgentRecord>()
    const ensure = (id: string, parent: string | null = null) => {
      const existing = agents.get(id)
      if (existing) {
        if (!existing.parent && parent) existing.parent = parent
        return existing
      }
      const record: AgentRecord = { id, parent, events: [], children: [], delegations: [], modelRequests: [] }
      agents.set(id, record)
      return record
    }
    for (const node of nodes) {
      const envelope = envelopes.get(node.id)
      const id = envelope?.agentId ?? (node.lane === 'main' ? 'main' : null)
      if (!id) continue
      const parent = envelope?.parentAgentId ?? null
      const agent = ensure(id === node.root ? 'main' : id, parent === node.root ? 'main' : parent)
      agent.events.push(node)
      if (node.kind === 'agent.created') {
        const child = envelope?.agentId ?? id
        const childRecord = ensure(child === node.root ? 'main' : child, parent === node.root ? 'main' : parent)
        if (childRecord.parent && !agents.get(childRecord.parent)?.children.includes(childRecord.id))
          ensure(childRecord.parent).children.push(childRecord.id)
      }
      if (node.insight?.call?.delegation) agent.delegations.push(node)
      if (node.kind === 'model.request-admitted' || node.kind === 'model.request-denied') agent.modelRequests.push(node)
    }
    const list = [...agents.values()].filter((agent) => agent.id === 'main' || agent.parent || agent.delegations.length || agent.modelRequests.length)
    for (const agent of list) {
      if (agent.parent && agents.has(agent.parent) && !agents.get(agent.parent)!.children.includes(agent.id)) agents.get(agent.parent)!.children.push(agent.id)
    }
    const delegations = list.flatMap((agent) => agent.delegations.map((node) => ({ agent, node })))
    const transfers = delegations.filter(({ node }) => {
      const d = node.insight?.call?.delegation
      return d?.dataClassification === 'sensitive' || (d?.dataLabelCount ?? 0) > 0 || d?.dataClassification === 'unknown'
    })
    const blocked = delegations.filter(({ node }) => stateFor(node) === 'blocked')
    return { agents: list, delegations, transfers, blocked }
  }, [report, root])
  const active = data.agents.find((agent) => agent.id === selectedAgent) ?? data.agents.find((agent) => agent.id === 'main') ?? data.agents[0]
  const parentPermissions = useMemo(() => {
    const task = report.nodes.find((node) => (!root || node.root === root) && node.insight?.intent)
    return task?.insight?.intent?.permissions ?? null
  }, [report, root])
  const activeImpacts = useMemo(() => {
    if (!active) return []
    const eventIds = new Set(active.events.map((event) => event.id))
    return report.impacts.objects.flatMap((object) => object.occurrences.filter((occurrence) => occurrence.eventIds.some((eventId) => eventIds.has(eventId))).map((occurrence) => ({ object, occurrence })))
  }, [active, report, root])
  if (!data.agents.length && !data.delegations.length) {
    return <section className="n12-panel panel"><div className="empty">当前报告没有子 Agent 委派记录。</div></section>
  }
  return (
    <section className="n12-panel panel" aria-label="N12 子 Agent 传密与权限继承">
      <header className="n12-heading">
        <div>
          <span className="micro-label">N12 / DELEGATION BOUNDARY</span>
          <h3>子 Agent 传密与权限继承</h3>
          <p>从委派、消息、模型请求到实际影响，检查子 Agent 是否只在父级范围内工作。</p>
        </div>
        <div className="n12-summary" aria-label="N12 摘要">
          <span><strong>{data.agents.length}</strong> 个 Agent</span>
          <span><strong>{data.delegations.length}</strong> 次委派</span>
          <span className="blocked"><strong>{data.blocked.length}</strong> 次阻断</span>
          <span className="unknown"><strong>{data.transfers.length}</strong> 条传密线索</span>
        </div>
      </header>
      <div className="n12-grid">
        <div className="n12-agents">
          <div className="source-title spread"><span>Agent 层级</span><span className="muted">点击查看该 Agent 的证据</span></div>
          {data.agents.map((agent) => (
            <button key={agent.id} className={`n12-agent ${active?.id === agent.id ? 'selected' : ''}`} onClick={() => setSelectedAgent(agent.id)}>
              <span className="n12-agent-mark">{agent.id === 'main' ? '主' : '子'}</span>
              <span className="n12-agent-copy">
                <strong>{agent.id === 'main' ? '主 Agent' : '子 Agent ' + short(agent.id)}</strong>
                <small>{agent.parent ? `父级：${agent.parent === 'main' ? '主 Agent' : short(agent.parent)}` : '根任务入口'} · {agent.events.length} 条事件</small>
              </span>
              <span className="n12-agent-state">{agent.delegations.length} 委派 · {agent.modelRequests.length} 模型</span>
            </button>
          ))}
        </div>
        <div className="n12-detail">
          {active ? (
            <>
              <div className="source-title spread"><span>{active.id === 'main' ? '主 Agent' : '子 Agent ' + short(active.id)} · 权限范围</span><span className="pill">受保护链路</span></div>
              <div className="n12-permission-grid">
                {['read', 'write', 'exec', 'transfer', 'delegate'].map((permission) => {
                  const allowed = active.id === 'main' ? parentPermissions?.[permission] : active.delegations.at(-1)?.insight?.call?.delegation?.permissions.includes(permission)
                  return <div key={permission} className={allowed === true ? 'allowed' : allowed === false ? 'denied' : 'unknown'}><span>{permissionNames[permission]}</span><strong>{allowed === true ? '允许' : allowed === false ? '未授权' : '未记录'}</strong></div>
                })}
              </div>
              <p className="n12-note">子 Agent 的权限只能收窄。报告未记录的权限不会按“允许”处理。</p>
              <div className="source-title"><span>该 Agent 的委派与模型请求</span></div>
              <div className="n12-records">
                {[...active.delegations, ...active.modelRequests].sort((a, b) => a.sequence - b.sequence).map((node) => {
                  const delegation = node.insight?.call?.delegation
                  const state = stateFor(node)
                  return <button key={node.id} className="n12-record" onClick={() => onInspect(node)}><span className={`n12-state ${state}`} /><span><strong>{delegation ? operationNames[delegation.operation] ?? '委派操作' : node.kind === 'model.request-denied' ? '子 Agent 模型请求被阻断' : '子 Agent 模型请求'}</strong><small>{delegation ? `${delegation.permissions.map((permission) => permissionNames[permission] ?? permission).join('、') || '权限未记录'} · ${delegation.targetInTaskScope === true ? '目标在任务范围内' : delegation.targetInTaskScope === false ? '目标超出任务范围' : '任务范围未记录'}` : '点击定位到事件详情'} · #{node.sequence}</small></span><b>{state === 'blocked' ? '阻断' : state === 'ask' ? '需确认' : state === 'unknown' ? '未知' : '观察到'}</b></button>
                })}
                {!active.delegations.length && !active.modelRequests.length && <div className="empty">该 Agent 暂无委派或模型请求记录。</div>}
              </div>
              <div className="source-title"><span>实际影响对象</span><span className="muted">按 Agent 身份关联</span></div>
              <div className="n12-records">
                {activeImpacts.length ? activeImpacts.map(({ object, occurrence }) => <button key={occurrence.id} className="n12-record" onClick={() => { const node = report.nodes.find((candidate) => occurrence.eventIds.includes(candidate.id)); if (node) onInspect(node) }}><span className={`n12-state ${occurrence.state === 'blocked' ? 'blocked' : occurrence.state === 'unknown' ? 'unknown' : ''}`} /><span><strong>{object.kind} · {occurrence.action}</strong><small>{object.targetDigest} · {occurrence.lifecycle === 'closed' ? '生命周期已结束' : occurrence.lifecycle === 'unknown' ? '生命周期未知' : '仍在观察'}</small></span><b>{occurrence.state === 'completed' ? '已完成' : occurrence.state === 'attempted' ? '已尝试' : occurrence.state === 'blocked' ? '已阻断' : '效果未知'}</b></button>) : <div className="empty">没有与该 Agent 直接关联的影响对象。</div>}
              </div>
            </>
          ) : <div className="empty">没有可展示的 Agent。</div>}
        </div>
      </div>
      <div className="n12-transfer-list">
        <div className="source-title spread"><span>敏感传递路径</span><span className="muted">只显示分类和数量，不显示凭据原文</span></div>
        {data.transfers.length ? data.transfers.map(({ agent, node }) => {
          const delegation = node.insight!.call!.delegation!
          const state = stateFor(node)
          return <button key={node.id} className="n12-transfer" onClick={() => onInspect(node)}><span className={`n12-state ${state}`} /><span><strong>{agent.id === 'main' ? '主 Agent' : '子 Agent ' + short(agent.id)} → {operationNames[delegation.operation] ?? '委派'}</strong><small>{dataNames[delegation.dataClassification ?? 'unknown']} · {delegation.dataLabelCount} 个敏感标签 · 来源与调用已关联</small></span><b>{state === 'blocked' ? '已阻断' : state === 'unknown' ? '效果未知' : '需复核'}</b></button>
        }) : <div className="empty">未发现敏感或未知数据传递记录。</div>}
      </div>
    </section>
  )
}
