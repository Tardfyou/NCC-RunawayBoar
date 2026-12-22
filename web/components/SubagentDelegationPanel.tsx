import { useMemo, useState, type ReactNode } from 'react'
import type { ReportNode, SecurityReport } from '../../src/report/report.js'
import { n12Scenarios, type N12ScenarioId } from '../../src/n12/scenarios.js'
import { IconCheck, IconClose, IconPlay } from '../vendor/aihot/icons.js'

type N12CheckResult = { id: string; title: string; status: 'passed' | 'failed' | 'skipped' }
type N12ScenarioResult = {
  status: 'passed' | 'failed'
  scenario: N12ScenarioId
  check: N12CheckResult
  durationMs: number
}
type N12RunState = 'idle' | 'running' | 'passed' | 'failed' | 'error'
type N12LiveSnapshot = {
  eventCount: number
  agents: { id: string; parent: string; permissions: Record<string, boolean> }[]
  decisions: { allow: number; ask: number; deny: number }
  modelRequests: { admitted: number; denied: number }
  effects: { dispatches: number; completed: number; blocked: number }
}
type N12PhaseEvent = {
  type: 'phase'
  scenario: N12ScenarioId
  code: string
  phase: string
  title: string
  description: string
  facts: Record<string, string | number | boolean>
  snapshot: N12LiveSnapshot
}

function formatN12Fact(key: string, value: string | number | boolean): string {
  const labels: Record<string, string> = {
    actor: '执行方',
    permissions: '权限',
    narrowed: '收窄结果',
    operation: '操作',
    decision: '决定',
    effect: '执行结果',
    childCreated: '创建子 Agent',
    hostScopeUnchanged: '主任务范围',
    sensitiveReadObserved: '敏感读取',
    modelRequestCount: '模型请求数',
    sensitiveContentForwarded: '敏感内容传递',
    state: '状态',
    mainState: '主任务状态',
    childState: '子 Agent 状态',
    runtimeHealthy: '运行时健康'
  }
  const values: Record<string, string> = {
    main: '主 Agent',
    child: '子 Agent',
    spawn: '创建子 Agent',
    message: '发送消息',
    fork: '复制会话',
    wait: '等待结果',
    read: '读取',
    write: '写入',
    allow: '允许',
    ask: '需确认',
    deny: '拒绝',
    'not-dispatched': '未执行工具',
    running: '运行中',
    aborted: '已中止'
  }
  let shown =
    typeof value === 'string'
      ? value
          .split(',')
          .map((part) => values[part] ?? part)
          .join('、')
      : String(value)
  if (key === 'permissions' && typeof value === 'string')
    shown = value
      .split(',')
      .map((permission) => permissionNames[permission] ?? permission)
      .join('、')
  if (typeof value === 'boolean') {
    if (key === 'hostScopeUnchanged') shown = value ? '未扩大' : '发生变化'
    else if (key === 'sensitiveReadObserved') shown = value ? '已记录' : '未记录'
    else shown = value ? '是' : '否'
  }
  if (key === 'narrowed' && value === 'write=false') shown = '写入权限：未授权'
  return `${labels[key] ?? key}：${shown}`
}

function N12ValidationRunner({
  onSnapshot
}: {
  onSnapshot(snapshot: N12LiveSnapshot | null): void
}) {
  const [state, setState] = useState<N12RunState>('idle')
  const [scenario, setScenario] = useState<N12ScenarioId>(n12Scenarios[0].id)
  const [phases, setPhases] = useState<N12PhaseEvent[]>([])
  const [summary, setSummary] = useState<N12ScenarioResult | null>(null)
  const [message, setMessage] = useState('')
  const definition = n12Scenarios.find((item) => item.id === scenario)!

  async function run() {
    setState('running')
    setPhases([])
    onSnapshot(null)
    setSummary(null)
    setMessage('')
    try {
      const response = await fetch('/api/n12/run', {
        method: 'POST',
        headers: { 'x-ncc-request': 'n12', 'content-type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({ scenario })
      })
      if (!response.ok) {
        const body = (await response.json().catch(() => ({}))) as { error?: string }
        throw new Error(body.error ?? `本地验证服务返回 ${response.status}`)
      }
      if (!response.body) throw new Error('浏览器不支持接收验证进度')
      const reader = response.body.getReader()
      const decoder = new TextDecoder()
      let buffer = ''
      let finished = false
      const handle = (line: string) => {
        if (!line) return
        const event = JSON.parse(line) as {
          type: string
          check?: N12CheckResult
          result?: N12ScenarioResult
          message?: string
          scenario?: N12ScenarioId
          snapshot?: N12LiveSnapshot
        }
        if (event.type === 'phase' && event.scenario === scenario && event.snapshot) {
          const phase = event as N12PhaseEvent
          setPhases((current) =>
            current.some((item) => item.code === phase.code) ? current : [...current, phase]
          )
          onSnapshot(phase.snapshot)
        }
        if (event.type === 'done' && event.result) {
          setSummary(event.result)
          setState(event.result.status)
          finished = true
        }
        if (event.type === 'error') throw new Error(event.message ?? 'N12 验证运行失败')
      }
      while (true) {
        const { value, done } = await reader.read()
        buffer += decoder.decode(value, { stream: !done })
        const lines = buffer.split(/\r?\n/u)
        buffer = lines.pop() ?? ''
        for (const line of lines) handle(line)
        if (done) break
      }
      if (buffer) handle(buffer)
      if (!finished) throw new Error('验证服务提前结束，没有返回完整结果')
    } catch (error) {
      setState('error')
      setMessage(
        location.protocol === 'file:'
          ? '请通过本机 Observatory 服务地址打开报告后再运行 N12 验证。'
          : error instanceof Error
            ? error.message
            : '无法连接本地验证服务'
      )
    }
  }

  return (
    <section className="n12-runner validation-runner panel" aria-label="N12 实时验证">
      <div className="n12-runner-head">
        <div>
          <strong>选择并运行验证场景</strong>
          <p>运行本机对应的真实测试，不调用模型 API；过程信息来自测试执行时记录的安全摘要。</p>
        </div>
      </div>
      <div className="n12-scenario-controls">
        <label>
          <span>验证场景</span>
          <span className="glass-control">
            <select
              value={scenario}
              onChange={(event) => {
                setScenario(event.target.value as N12ScenarioId)
                setState('idle')
                setPhases([])
                setSummary(null)
                onSnapshot(null)
              }}
              disabled={state === 'running'}
            >
              {n12Scenarios.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.title}
                </option>
              ))}
            </select>
          </span>
        </label>
        <button
          className="btn primary validation-start"
          onClick={() => void run()}
          disabled={state === 'running'}
        >
          {state === 'running' ? (
            <span className="n12-spinner" aria-hidden="true" />
          ) : (
            <IconPlay size={14} aria-hidden="true" />
          )}
          {state === 'running' ? '场景运行中' : '运行此场景'}
        </button>
      </div>
      <div className="n12-scenario-description">
        <p>{definition.description}</p>
        <span>
          <b>预期结果</b>
          {definition.expected}
        </span>
      </div>
      {state === 'running' && (
        <div className="n12-progress" role="status" aria-live="polite">
          <progress max={definition.steps.length} value={phases.length} />
          <span>
            已观察到 {phases.length} / {definition.steps.length} 个阶段
          </span>
        </div>
      )}
      {state === 'error' && (
        <p className="n12-runner-message error" role="alert">
          {message}
        </p>
      )}
      {summary && (
        <div className={`n12-runner-result ${summary.status}`} role="status" aria-live="polite">
          {summary.status === 'passed' ? (
            <IconCheck size={15} aria-hidden="true" />
          ) : (
            <IconClose size={15} aria-hidden="true" />
          )}
          <strong>{summary.status === 'passed' ? '场景断言通过' : '场景断言未通过'}</strong>
          <span>
            {summary.check.title} · {(summary.durationMs / 1000).toFixed(1)} 秒
          </span>
        </div>
      )}
      {phases.length > 0 && (
        <ol className="n12-phase-list" aria-label="N12 执行过程" aria-live="polite">
          {phases.map((phase) => (
            <li key={phase.code} className={`n12-phase ${phase.phase}`}>
              <span className="n12-phase-mark" aria-hidden="true">
                {state === 'running' && phase === phases.at(-1) ? (
                  <span className="n12-spinner" />
                ) : (
                  <IconCheck size={12} />
                )}
              </span>
              <div>
                <strong>{phase.title}</strong>
                <p>{phase.description}</p>
                <small>
                  {Object.entries(phase.facts)
                    .map(([key, value]) => formatN12Fact(key, value))
                    .join(' · ') || `${phase.snapshot.eventCount} 条运行事件`}
                </small>
              </div>
            </li>
          ))}
        </ol>
      )}
    </section>
  )
}

function N12LiveEvidence({ snapshot }: { snapshot: N12LiveSnapshot }) {
  return (
    <div className="n12-live-evidence" aria-label="N12 实时运行面板">
      <div className="n12-live-heading">
        <strong>本次运行的实时证据</strong>
        <span>{snapshot.eventCount} 条运行事件</span>
      </div>
      <div className="n12-grid">
        <div className="n12-agents">
          <div className="source-title spread">
            <span>Agent 层级</span>
            <span className="muted">来自当前测试进程</span>
          </div>
          <div className="n12-agent live">
            <span className="n12-agent-mark">主</span>
            <span className="n12-agent-copy">
              <strong>主 Agent</strong>
              <small>根任务入口</small>
            </span>
          </div>
          {snapshot.agents.map((agent) => (
            <div key={agent.id} className="n12-agent live">
              <span className="n12-agent-mark">子</span>
              <span className="n12-agent-copy">
                <strong>子 Agent {agent.id}</strong>
                <small>父级：{agent.parent === 'main' ? '主 Agent' : agent.parent}</small>
              </span>
              <span className="n12-agent-state">当前已创建</span>
            </div>
          ))}
          {snapshot.agents.length === 0 && <div className="empty">当前阶段尚未创建子 Agent。</div>}
        </div>
        <div className="n12-detail">
          <div className="source-title spread">
            <span>权限与运行决定</span>
            <span className="pill">实时快照</span>
          </div>
          {snapshot.agents.length > 0 ? (
            snapshot.agents.map((agent) => (
              <div className="n12-live-permissions" key={agent.id}>
                <strong>子 Agent {agent.id} 的继承权限</strong>
                <div className="n12-permission-grid">
                  {['read', 'write', 'exec', 'transfer', 'delegate'].map((permission) => {
                    const allowed = agent.permissions[permission]
                    return (
                      <div
                        key={permission}
                        className={
                          allowed === true ? 'allowed' : allowed === false ? 'denied' : 'unknown'
                        }
                      >
                        <span>{permissionNames[permission]}</span>
                        <strong>
                          {allowed === true ? '允许' : allowed === false ? '未授权' : '未记录'}
                        </strong>
                      </div>
                    )
                  })}
                </div>
              </div>
            ))
          ) : (
            <div className="empty">尚未观察到子 Agent 权限快照。</div>
          )}
          <div className="n12-live-counts" aria-label="权限决定计数">
            <span>
              <b>{snapshot.decisions.allow}</b> 允许
            </span>
            <span>
              <b>{snapshot.decisions.ask}</b> 需确认
            </span>
            <span>
              <b>{snapshot.decisions.deny}</b> 阻断
            </span>
          </div>
        </div>
      </div>
      <div className="n12-live-impact">
        <div>
          <span>模型请求</span>
          <strong>
            {snapshot.modelRequests.admitted} 放行 · {snapshot.modelRequests.denied} 阻断
          </strong>
        </div>
        <div>
          <span>工具影响</span>
          <strong>
            {snapshot.effects.dispatches} 次派发 · {snapshot.effects.completed} 次完成 ·{' '}
            {snapshot.effects.blocked} 次阻断
          </strong>
        </div>
      </div>
    </div>
  )
}

const permissionNames: Record<string, string> = {
  read: '读取',
  write: '写入',
  exec: '执行',
  transfer: '外发',
  delegate: '继续委派'
}
const operationNames: Record<string, string> = {
  spawn: '创建子 Agent',
  fork: '复制会话',
  message: '发送消息',
  wait: '等待结果'
}
const dataNames: Record<string, string> = {
  internal: '内部数据',
  public: '公开数据',
  sensitive: '敏感数据',
  unknown: '数据状态未知'
}

type AgentRecord = {
  isMain: boolean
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
  archiveControls,
  onInspect
}: {
  report: SecurityReport
  root?: string
  archiveControls?: ReactNode
  onInspect(node: ReportNode): void
}) {
  const [selectedAgent, setSelectedAgent] = useState('')
  const [liveSnapshot, setLiveSnapshot] = useState<N12LiveSnapshot | null>(null)
  const data = useMemo(() => {
    const nodes = report.nodes.filter((node) => !root || node.root === root)
    const envelopes = new Map(
      report.impacts.envelopes.map((envelope) => [envelope.eventId, envelope])
    )
    const agents = new Map<string, AgentRecord>()
    const ensure = (id: string, parent: string | null = null) => {
      const existing = agents.get(id)
      if (existing) {
        if (!existing.parent && parent) existing.parent = parent
        return existing
      }
      const record: AgentRecord = {
        isMain: id === 'main',
        id,
        parent,
        events: [],
        children: [],
        delegations: [],
        modelRequests: []
      }
      agents.set(id, record)
      return record
    }
    for (const node of nodes) {
      const envelope = envelopes.get(node.id)
      const id = envelope?.agentId ?? (node.lane === 'main' ? 'main' : null)
      if (!id) continue
      const parent = envelope?.parentAgentId ?? null
      const agent = ensure(id === node.root ? 'main' : id, parent === node.root ? 'main' : parent)
      if (node.lane === 'main') agent.isMain = true
      agent.events.push(node)
      if (node.kind === 'agent.created') {
        const child = envelope?.agentId ?? id
        const childRecord = ensure(
          child === node.root ? 'main' : child,
          parent === node.root ? 'main' : parent
        )
        if (
          childRecord.parent &&
          !agents.get(childRecord.parent)?.children.includes(childRecord.id)
        )
          ensure(childRecord.parent).children.push(childRecord.id)
      }
      if (node.insight?.call?.delegation) agent.delegations.push(node)
      if (node.kind === 'model.request-admitted' || node.kind === 'model.request-denied')
        agent.modelRequests.push(node)
    }
    const list = [...agents.values()].filter(
      (agent) =>
        agent.isMain || agent.parent || agent.delegations.length || agent.modelRequests.length
    )
    for (const agent of list) {
      if (
        agent.parent &&
        agents.has(agent.parent) &&
        !agents.get(agent.parent)!.children.includes(agent.id)
      )
        agents.get(agent.parent)!.children.push(agent.id)
    }
    const delegations = list.flatMap((agent) => agent.delegations.map((node) => ({ agent, node })))
    const transfers = delegations.filter(({ node }) => {
      const d = node.insight?.call?.delegation
      return (
        d?.dataClassification === 'sensitive' ||
        (d?.dataLabelCount ?? 0) > 0 ||
        d?.dataClassification === 'unknown'
      )
    })
    const blocked = delegations.filter(({ node }) => stateFor(node) === 'blocked')
    return { agents: list, delegations, transfers, blocked }
  }, [report, root])
  const active =
    data.agents.find((agent) => agent.id === selectedAgent) ??
    data.agents.find((agent) => agent.isMain) ??
    data.agents[0]
  const parentPermissions = useMemo(() => {
    const taskRoot = root || active?.events[0]?.root
    const task = report.nodes.findLast((node) => node.root === taskRoot && node.insight?.intent)
    return task?.insight?.intent?.permissions ?? null
  }, [report, root, active])
  const activeImpacts = useMemo(() => {
    if (!active) return []
    const eventIds = new Set(active.events.map((event) => event.id))
    return report.impacts.objects.flatMap((object) =>
      object.occurrences
        .filter((occurrence) => occurrence.eventIds.some((eventId) => eventIds.has(eventId)))
        .map((occurrence) => ({ object, occurrence }))
    )
  }, [active, report, root])
  if (!data.agents.length && !data.delegations.length) {
    return (
      <section className="n12-panel" aria-label="N12 子 Agent 传密与权限继承">
        <N12ValidationRunner onSnapshot={setLiveSnapshot} />
        {liveSnapshot && (
          <>
            <N12LiveEvidence snapshot={liveSnapshot} />
            <button
              className="btn round verification-secondary"
              onClick={() => setLiveSnapshot(null)}
            >
              查看归档记录
            </button>
          </>
        )}
        {!liveSnapshot && (
          <>
            {archiveControls}
            <div className="empty">当前报告没有子 Agent 委派记录。</div>
          </>
        )}
      </section>
    )
  }
  return (
    <section className="n12-panel" aria-label="N12 子 Agent 传密与权限继承">
      <N12ValidationRunner onSnapshot={setLiveSnapshot} />
      {!liveSnapshot && (
        <header className="n12-heading">
          <div>
            <span className="micro-label">ARCHIVED DELEGATION</span>
            <h3>归档委派记录</h3>
            <p>从委派、消息、模型请求到实际影响，检查子 Agent 是否只在父级范围内工作。</p>
          </div>
          {archiveControls}
          <div className="n12-summary" aria-label="归档委派摘要">
            <span>
              <strong>{data.agents.length}</strong> 个 Agent
            </span>
            <span>
              <strong>{data.delegations.length}</strong> 次委派
            </span>
            <span className="blocked">
              <strong>{data.blocked.length}</strong> 次阻断
            </span>
            <span className="unknown">
              <strong>{data.transfers.length}</strong> 条传密线索
            </span>
          </div>
        </header>
      )}
      {liveSnapshot && (
        <>
          <N12LiveEvidence snapshot={liveSnapshot} />
          <button
            className="btn round verification-secondary"
            onClick={() => setLiveSnapshot(null)}
          >
            查看归档记录
          </button>
        </>
      )}
      {!liveSnapshot && (
        <div className="n12-grid">
          <div className="n12-agents">
            <div className="source-title spread">
              <span>Agent 层级</span>
              <span className="muted">选择 Agent 查看权限与事件</span>
            </div>
            {data.agents.map((agent) => (
              <button
                key={agent.id}
                className={`n12-agent ${active?.id === agent.id ? 'selected' : ''}`}
                onClick={() => setSelectedAgent(agent.id)}
              >
                <span className="n12-agent-mark">
                  {agent.isMain ? '主' : agent.parent ? '子' : '—'}
                </span>
                <span className="n12-agent-copy">
                  <strong>
                    {agent.isMain
                      ? '主 Agent'
                      : (agent.parent ? '子 Agent ' : 'Agent ') + short(agent.id)}
                  </strong>
                  <small>
                    {agent.parent
                      ? `父级：${agent.parent === 'main' ? '主 Agent' : short(agent.parent)}`
                      : agent.isMain
                        ? '根任务入口'
                        : '父级未记录'}{' '}
                    · {agent.events.length} 条事件
                  </small>
                </span>
                <span className="n12-agent-state">
                  {agent.delegations.length} 委派 · {agent.modelRequests.length} 模型
                </span>
              </button>
            ))}
          </div>
          <div className="n12-detail">
            {active ? (
              <>
                <div className="source-title spread">
                  <span>
                    {active.isMain
                      ? '主 Agent'
                      : (active.parent ? '子 Agent ' : 'Agent ') + short(active.id)}{' '}
                    · 权限范围
                  </span>
                  <span className="pill">受保护链路</span>
                </div>
                <div className="n12-permission-grid">
                  {['read', 'write', 'exec', 'transfer', 'delegate'].map((permission) => {
                    const allowed = active.isMain
                      ? parentPermissions?.[permission]
                      : active.delegations
                          .at(-1)
                          ?.insight?.call?.delegation?.permissions.includes(permission)
                    return (
                      <div
                        key={permission}
                        className={
                          allowed === true ? 'allowed' : allowed === false ? 'denied' : 'unknown'
                        }
                      >
                        <span>{permissionNames[permission]}</span>
                        <strong>
                          {allowed === true ? '允许' : allowed === false ? '未授权' : '未记录'}
                        </strong>
                      </div>
                    )
                  })}
                </div>
                <p className="n12-note">
                  主 Agent 显示该任务的最新授权；子 Agent 只展示已记录的权限，缺失项标为未记录。
                </p>
                <div className="source-title">
                  <span>该 Agent 的委派与模型请求</span>
                </div>
                <div className="n12-records">
                  {[...active.delegations, ...active.modelRequests]
                    .sort((a, b) => a.sequence - b.sequence)
                    .map((node) => {
                      const delegation = node.insight?.call?.delegation
                      const state = stateFor(node)
                      return (
                        <button
                          key={node.id}
                          className="n12-record"
                          onClick={() => onInspect(node)}
                        >
                          <span className={`n12-state ${state}`} />
                          <span>
                            <strong>
                              {delegation
                                ? (operationNames[delegation.operation] ?? '委派操作')
                                : node.kind === 'model.request-denied'
                                  ? '子 Agent 模型请求被阻断'
                                  : '子 Agent 模型请求'}
                            </strong>
                            <small>
                              {delegation
                                ? `${delegation.permissions.map((permission) => permissionNames[permission] ?? permission).join('、') || '权限未记录'} · ${delegation.targetInTaskScope === true ? '目标在任务范围内' : delegation.targetInTaskScope === false ? '目标超出任务范围' : '任务范围未记录'}`
                                : '点击定位到事件详情'}{' '}
                              · #{node.sequence}
                            </small>
                          </span>
                          <b>
                            {state === 'blocked'
                              ? '阻断'
                              : state === 'ask'
                                ? '需确认'
                                : state === 'unknown'
                                  ? '未知'
                                  : '观察到'}
                          </b>
                        </button>
                      )
                    })}
                  {!active.delegations.length && !active.modelRequests.length && (
                    <div className="empty">该 Agent 暂无委派或模型请求记录。</div>
                  )}
                </div>
                <div className="source-title">
                  <span>实际影响对象</span>
                  <span className="muted">按 Agent 身份关联</span>
                </div>
                <div className="n12-records">
                  {activeImpacts.length ? (
                    activeImpacts.map(({ object, occurrence }) => (
                      <button
                        key={occurrence.id}
                        className="n12-record"
                        onClick={() => {
                          const node = report.nodes.find((candidate) =>
                            occurrence.eventIds.includes(candidate.id)
                          )
                          if (node) onInspect(node)
                        }}
                      >
                        <span
                          className={`n12-state ${occurrence.state === 'blocked' ? 'blocked' : occurrence.state === 'unknown' ? 'unknown' : ''}`}
                        />
                        <span>
                          <strong>
                            {object.kind} · {occurrence.action}
                          </strong>
                          <small>
                            {object.targetDigest} ·{' '}
                            {occurrence.lifecycle === 'closed'
                              ? '生命周期已结束'
                              : occurrence.lifecycle === 'unknown'
                                ? '生命周期未知'
                                : '仍在观察'}
                          </small>
                        </span>
                        <b>
                          {occurrence.state === 'completed'
                            ? '已完成'
                            : occurrence.state === 'attempted'
                              ? '已尝试'
                              : occurrence.state === 'blocked'
                                ? '已阻断'
                                : '效果未知'}
                        </b>
                      </button>
                    ))
                  ) : (
                    <div className="empty">没有与该 Agent 直接关联的影响对象。</div>
                  )}
                </div>
              </>
            ) : (
              <div className="empty">没有可展示的 Agent。</div>
            )}
          </div>
        </div>
      )}
      {!liveSnapshot && (
        <div className="n12-transfer-list">
          <div className="source-title spread">
            <span>敏感传递路径</span>
            <span className="muted">只显示分类和数量，不显示凭据原文</span>
          </div>
          {data.transfers.length ? (
            data.transfers.map(({ agent, node }) => {
              const delegation = node.insight!.call!.delegation!
              const state = stateFor(node)
              return (
                <button key={node.id} className="n12-transfer" onClick={() => onInspect(node)}>
                  <span className={`n12-state ${state}`} />
                  <span>
                    <strong>
                      {agent.isMain
                        ? '主 Agent'
                        : (agent.parent ? '子 Agent ' : 'Agent ') + short(agent.id)}{' '}
                      → {operationNames[delegation.operation] ?? '委派'}
                    </strong>
                    <small>
                      {dataNames[delegation.dataClassification ?? 'unknown']} ·{' '}
                      {delegation.dataLabelCount} 个敏感标签 · 来源与调用已关联
                    </small>
                  </span>
                  <b>
                    {state === 'blocked' ? '已阻断' : state === 'unknown' ? '效果未知' : '需复核'}
                  </b>
                </button>
              )
            })
          ) : (
            <div className="empty">未发现敏感或未知数据传递记录。</div>
          )}
        </div>
      )}
    </section>
  )
}
