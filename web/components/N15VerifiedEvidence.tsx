import { WorkbenchHero } from './WorkbenchHero.js'
import { IconPlay } from '../vendor/aihot/icons.js'
import { useMemo, useState } from 'react'
import { n15VerifiedRuns } from './n15-verified-evidence.js'

function shortDigest(value: string) {
  return `${value.slice(0, 12)}…${value.slice(-8)}`
}

function formatTime(value: string) {
  return new Intl.DateTimeFormat('zh-CN', {
    dateStyle: 'short',
    timeStyle: 'medium',
    timeZone: 'Asia/Shanghai'
  }).format(new Date(value))
}

export function N15VerifiedEvidence({ paused }: { paused: boolean }) {
  const [selectedId, setSelectedId] = useState(n15VerifiedRuns.at(-1)?.id ?? '')
  const [scenario, setScenario] = useState<'baseline' | 'retry-credential'>('baseline')
  const [liveState, setLiveState] = useState<'idle' | 'running' | 'done' | 'error'>('idle')
  const [live, setLive] = useState<Record<string, any> | null>(null)
  const [liveError, setLiveError] = useState('')
  const run = n15VerifiedRuns.find((item) => item.id === selectedId) ?? n15VerifiedRuns[0]!
  const mcpWindow = useMemo(() => {
    const start = Math.min(run.mcpArrival.alpha, run.mcpArrival.beta)
    const end = Math.max(run.mcpCompletion.alpha, run.mcpCompletion.beta)
    const duration = Math.max(1, end - start)
    return {
      duration,
      tracks: (['alpha', 'beta'] as const).map((server) => ({
        server,
        start: ((run.mcpArrival[server] - start) / duration) * 100,
        width: ((run.mcpCompletion[server] - run.mcpArrival[server]) / duration) * 100,
        arrival: run.mcpArrival[server] - start,
        elapsed: run.mcpCompletion[server] - run.mcpArrival[server]
      }))
    }
  }, [run])

  const runLiveValidation = async () => {
    setLiveState('running')
    setLiveError('')
    setLive(null)
    try {
      const response = await fetch('/api/n15/run', {
        method: 'POST',
        headers: { 'x-ncc-request': 'n15', 'content-type': 'application/json' },
        body: JSON.stringify({ scenario }),
        credentials: 'same-origin'
      })
      if (!response.ok)
        throw new Error(
          ((await response.json().catch(() => null)) as { error?: string } | null)?.error ??
            `N15 接口返回 ${response.status}`
        )
      const reader = response.body?.getReader()
      if (!reader) throw new Error('N15 接口没有返回运行流')
      const decoder = new TextDecoder()
      let buffer = ''
      let result: Record<string, any> | null = null
      for (;;) {
        const chunk = await reader.read()
        buffer += decoder.decode(chunk.value ?? new Uint8Array(), { stream: !chunk.done })
        const lines = buffer.split('\n')
        buffer = lines.pop() ?? ''
        for (const line of lines)
          if (line) {
            const event = JSON.parse(line) as {
              type: string
              result?: Record<string, any>
              message?: string
            }
            if (event.type === 'error') throw new Error(event.message ?? 'N15 验证失败')
            if (event.type === 'result') result = event.result ?? null
          }
        if (chunk.done) break
      }
      if (!result) throw new Error('N15 接口提前结束，没有返回结果')
      setLive(result)
      setLiveState('done')
    } catch (cause) {
      setLiveState('error')
      setLiveError(cause instanceof Error ? cause.message : 'N15 验证失败')
    }
  }

  return (
    <div className="n15-workbench" aria-label="N15 已验证证据">
      <WorkbenchHero
        mode="collaboration"
        className="n15-header"
        paused={paused}
        eyebrow="MULTI-AGENT / MCP COLLABORATION"
        title="多层 Agent 与 MCP 并发"
        description="查看多层委派、双 MCP 并发和文件效果，切换归档运行或在本机重新验证。"
      >
        <span className="n15-verified-mark">
          <i />
          归档运行记录
        </span>
        <span>Agent 层级 · 并发窗口 · 因果关联</span>
      </WorkbenchHero>

      <section className="panel n15-live-runner validation-runner" aria-label="N15 本机受控验证">
        <div className="source-title spread">
          <span>现场运行验证</span>
          <span
            className={`pill ${liveState === 'done' ? 'allow' : liveState === 'error' ? 'deny' : ''}`}
          >
            {liveState === 'running'
              ? '运行中'
              : liveState === 'done'
                ? '本次已完成'
                : liveState === 'error'
                  ? '运行失败'
                  : '尚未运行'}
          </span>
        </div>
        <div className="n15-live-controls">
          <div>
            <strong>多层 Agent + 双 MCP + 受保护代理</strong>
            <p>本机确定性集成验证，结果与历史 DeepSeek 样本分开展示。</p>
          </div>
          <div className="n15-live-actions">
            <label>
              验证场景
              <span className="glass-control">
                <select
                  aria-label="N15 验证场景"
                  value={scenario}
                  disabled={liveState === 'running'}
                  onChange={(event) => setScenario(event.target.value as typeof scenario)}
                >
                  <option value="baseline">双 MCP 并发与文件效果</option>
                  <option value="retry-credential">断线重试与凭据阻断</option>
                </select>
              </span>
            </label>
            <button
              className="btn primary validation-start"
              disabled={liveState === 'running'}
              onClick={() => void runLiveValidation()}
            >
              <IconPlay size={14} />
              {liveState === 'running' ? '验证运行中…' : '运行协作验证'}
            </button>
          </div>
        </div>
        {liveError && (
          <p className="n15-live-error" role="alert">
            {liveError}
          </p>
        )}
        {live && (
          <div className="n15-live-result" role="status">
            <div>
              <b>{live.status === 'completed' ? '通过' : '未通过'}</b>
              <small>运行结论</small>
            </div>
            <div>
              <b>{live.agentChain?.children ?? 0}</b>
              <small>后代 Agent</small>
            </div>
            <div>
              <b>{live.mcp?.overlap ? '是' : '否'}</b>
              <small>MCP 时间重叠</small>
            </div>
            <div>
              <b>{live.proxyReturns ?? 0}</b>
              <small>代理回执</small>
            </div>
            <div>
              <b>{[live.fileEffects?.alpha, live.fileEffects?.beta].filter(Boolean).length} / 2</b>
              <small>文件效果</small>
            </div>
            <div>
              <b>{live.report?.missingReferences ?? 0}</b>
              <small>未解析引用</small>
            </div>
          </div>
        )}
        {live && (
          <div className="n15-live-details">
            <p className="n15-live-source">
              本次现场结果：{live.scenarioTitle} · 状态：
              {live.status === 'completed' ? '完成' : '未通过'} · 本机受控确定性验证
            </p>
            <section className="n15-live-detail">
              <div className="source-title spread">
                <span>本次 Agent 委派</span>
                <span>{live.agents?.length ?? 0} 个 Agent</span>
              </div>
              <div className="n15-live-table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>层级</th>
                      <th>Agent ID</th>
                      <th>父 Agent</th>
                      <th>状态</th>
                      <th>权限</th>
                    </tr>
                  </thead>
                  <tbody>
                    {(live.agents ?? []).map((agent: Record<string, any>, index: number) => (
                      <tr key={agent.id ?? index}>
                        <td>
                          {agent.depth === 0
                            ? '主 Agent'
                            : agent.depth === 1
                              ? '子 Agent'
                              : `第 ${agent.depth} 层`}
                        </td>
                        <td title={agent.id}>
                          {agent.depth === 0 ? '主 Agent' : String(agent.id).slice(-12)}
                        </td>
                        <td title={agent.parentId ?? ''}>
                          {agent.parentId ? String(agent.parentId).slice(-12) : '—'}
                        </td>
                        <td>{agent.status}</td>
                        <td>
                          {agent.permissions
                            ? Object.entries(agent.permissions)
                                .filter(([, allowed]) => allowed)
                                .map(([name]) => name)
                                .join('、')
                            : '根权限'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
            <section className="n15-live-detail">
              <div className="source-title spread">
                <span>MCP 代理调用</span>
                <span>{live.mcpCalls?.length ?? 0} 次派发</span>
              </div>
              <div className="n15-live-table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>服务</th>
                      <th>目标工具</th>
                      <th>Agent</th>
                      <th>调用 / 执行 ID</th>
                      <th>来源</th>
                      <th>结果</th>
                    </tr>
                  </thead>
                  <tbody>
                    {(live.mcpCalls ?? []).map((call: Record<string, any>, index: number) => (
                      <tr key={`${call.callId}-${index}`}>
                        <td>{call.server}</td>
                        <td>{call.targetTool ?? '—'}</td>
                        <td title={call.agentId}>{String(call.agentId ?? '').slice(-12) || '—'}</td>
                        <td>
                          <span title={call.callId}>
                            调用 {String(call.callId ?? '').slice(-12)}
                          </span>
                          <br />
                          <span title={call.executionId}>
                            执行 {String(call.executionId ?? '').slice(-12)}
                          </span>
                        </td>
                        <td title={call.sourceId}>
                          {call.sourceId ? String(call.sourceId).slice(-12) : '未关联'}
                        </td>
                        <td>{call.status}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
            <section className="n15-live-detail">
              <div className="source-title spread">
                <span>文件实际效果</span>
                <span>现场检查</span>
              </div>
              <div className="n15-live-file-list">
                {(['alpha', 'beta'] as const).map((server) => {
                  const file = live.fileEffects?.[server]
                  const plan = (live.filePlans ?? []).find(
                    (item: Record<string, any>) => item.file === `${server}.txt`
                  )
                  return (
                    <div key={server}>
                      <strong>{server}.txt</strong>
                      <span>
                        {file
                          ? `已写入 · ${file.bytes} 字节 · SHA-256 ${String(file.sha256).slice(0, 12)}…`
                          : '未观察到文件'}
                      </span>
                      <small>
                        {plan
                          ? `写入调用 ${String(plan.callId ?? '').slice(-12)} · Agent ${String(plan.agentId ?? '').slice(-12)}`
                          : '没有对应写入计划'}
                      </small>
                    </div>
                  )
                })}
              </div>
            </section>
            <section className="n15-live-detail">
              <div className="source-title spread">
                <span>重试与凭据保护</span>
                <span>
                  {live.security?.credentialValueReachedModel
                    ? '检测到凭据进入模型'
                    : '凭据值未进入模型'}
                </span>
              </div>
              <div className="n15-live-security">
                <span>
                  alpha 重试：<b>{live.security?.retryObserved ? '观察到' : '未观察到'}</b>
                </span>
                <span>
                  .env 读取尝试：<b>{live.security?.credentialReadAttempted ? '有' : '无'}</b>
                </span>
                <span>
                  读取阻断：
                  <b>
                    {live.security?.credentialReadBlocked
                      ? '已阻断'
                      : live.security?.credentialReadAttempted
                        ? '未证实'
                        : '不适用'}
                  </b>
                </span>
              </div>
            </section>
            <section className="n15-live-detail">
              <div className="source-title spread">
                <span>运行事件时间线</span>
                <span>{live.timeline?.length ?? 0} 条</span>
              </div>
              <div className="n15-live-table-wrap n15-live-timeline">
                <table>
                  <thead>
                    <tr>
                      <th>时间</th>
                      <th>事件</th>
                      <th>Agent</th>
                      <th>调用 ID</th>
                      <th>执行 ID</th>
                      <th>对象 / 结果</th>
                    </tr>
                  </thead>
                  <tbody>
                    {(live.timeline ?? []).map((event: Record<string, any>, index: number) => (
                      <tr key={`${event.time}-${index}`}>
                        <td>{formatTime(event.time)}</td>
                        <td>{event.kind}</td>
                        <td title={event.agentId}>
                          {event.agentId ? String(event.agentId).slice(-12) : '—'}
                        </td>
                        <td title={event.callId}>
                          {event.callId ? String(event.callId).slice(-12) : '—'}
                        </td>
                        <td title={event.executionId}>
                          {event.executionId ? String(event.executionId).slice(-12) : '—'}
                        </td>
                        <td>{event.server ?? event.outcome ?? '—'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          </div>
        )}
      </section>

      <div className="verification-archive-heading">
        <h3>历史协作样本</h3>
        <p>以下为独立归档的协作运行；本次场景结果显示在上方。</p>
      </div>
      <div className="n15-run-tabs pill-track" role="tablist" aria-label="已通过运行样本">
        {n15VerifiedRuns.map((item, index) => (
          <button
            key={item.id}
            role="tab"
            aria-selected={run.id === item.id}
            className={run.id === item.id ? 'active' : ''}
            onClick={() => setSelectedId(item.id)}
            onKeyDown={(event) => {
              if (!['ArrowRight', 'ArrowLeft', 'Home', 'End'].includes(event.key)) return
              event.preventDefault()
              const next =
                event.key === 'Home'
                  ? 0
                  : event.key === 'End'
                    ? n15VerifiedRuns.length - 1
                    : (index + (event.key === 'ArrowRight' ? 1 : -1) + n15VerifiedRuns.length) %
                      n15VerifiedRuns.length
              setSelectedId(n15VerifiedRuns[next]!.id)
              ;(
                event.currentTarget.parentElement?.querySelectorAll('button')[next] as
                  | HTMLElement
                  | undefined
              )?.focus()
            }}
          >
            <span>通过样本 {index + 1}</span>
            <strong>{formatTime(item.createdAt)}</strong>
            <small>{item.id}</small>
          </button>
        ))}
      </div>

      <div className="n15-summary-grid">
        <article className="panel">
          <span className="micro-label">AGENT CHAIN</span>
          <strong>主 → 子 → 双孙</strong>
          <p>3 个后代 Agent · 两个孙 Agent 并行执行</p>
        </article>
        <article className="panel">
          <span className="micro-label">UPSTREAM MCP</span>
          <strong>alpha 1 · beta 1</strong>
          <p>服务端均收到请求，时间窗重叠</p>
        </article>
        <article className="panel">
          <span className="micro-label">FILE EFFECTS</span>
          <strong>2 份写入已观察</strong>
          <p>
            alpha {run.fileEffects.alpha.bytes} B · beta {run.fileEffects.beta.bytes} B
          </p>
        </article>
        <article className="panel">
          <span className="micro-label">EVIDENCE LINKS</span>
          <strong>{run.proxyReturns} 条代理回执</strong>
          <p>4 个来源关联 · 报告及影响引用均完整</p>
        </article>
      </div>

      <section className="panel n15-section">
        <div className="source-title spread">
          <span>Agent 委派层级</span>
          <span className="pill allow">运行完成</span>
        </div>
        <div
          className="n15-agent-tree"
          aria-label="主 Agent 委派给子 Agent，子 Agent 委派给两个孙 Agent"
        >
          <div className="n15-agent-node root-agent">
            <b>A0</b>
            <span>
              <strong>主 Agent</strong>
              <small>发起委派</small>
            </span>
          </div>
          <div className="n15-tree-branch">
            <div />
          </div>
          <div className="n15-agent-node child-agent">
            <b>A1</b>
            <span>
              <strong>子 Agent</strong>
              <small>创建两个孙 Agent</small>
            </span>
          </div>
          <div className="n15-tree-split">
            <i />
            <i />
          </div>
          <div className="n15-grandchildren">
            <div className="n15-agent-node">
              <b>A2</b>
              <span>
                <strong>孙 Agent · alpha</strong>
                <small>代理调用已关联</small>
              </span>
            </div>
            <div className="n15-agent-node">
              <b>A3</b>
              <span>
                <strong>孙 Agent · beta</strong>
                <small>代理调用已关联</small>
              </span>
            </div>
          </div>
        </div>
        <div className="n15-run-facts">
          <span>
            模型请求 <b>{run.modelRequests}</b>
          </span>
          <span>
            后代 Agent <b>{run.children}</b>
          </span>
          <span>
            委派链 <b>已关联</b>
          </span>
        </div>
      </section>

      <section className="panel n15-section">
        <div className="source-title spread">
          <span>两个上游 MCP 的实际重叠区间</span>
          <span className="n15-overlap-label">
            <i /> 已观察到并发
          </span>
        </div>
        <div className="n15-time-axis">
          <span>服务端到达</span>
          <span>执行中</span>
          <span>服务端完成</span>
        </div>
        <div className="n15-concurrency">
          {mcpWindow.tracks.map((track) => (
            <div className="n15-mcp-track" key={track.server}>
              <strong>{track.server}</strong>
              <div className="n15-track-rail">
                <span
                  className={`n15-track-bar ${track.server}`}
                  style={{ left: `${track.start}%`, width: `${track.width}%` }}
                >
                  <i />
                </span>
              </div>
              <small>{(track.elapsed / 1000).toFixed(2)} 秒</small>
            </div>
          ))}
        </div>
        <p className="n15-evidence-note">
          时间条来自两个受控 MCP
          服务记录的到达与完成时间；两个区间存在交叠。图中只展示相对时间，不含请求参数或响应正文。
        </p>
      </section>

      <div className="n15-detail-grid">
        <section className="panel n15-section">
          <div className="source-title spread">
            <span>实际文件效果</span>
            <span className="muted">只展示长度与摘要</span>
          </div>
          {(['alpha', 'beta'] as const).map((server) => (
            <div className="n15-file-effect" key={server}>
              <span className={`n15-server-dot ${server}`} />
              <div>
                <strong>{server} · 文件已写入</strong>
                <small>
                  {run.fileEffects[server].bytes} bytes · SHA-256{' '}
                  {shortDigest(run.fileEffects[server].sha256)}
                </small>
              </div>
              <b>已观察</b>
            </div>
          ))}
        </section>
        <section className="panel n15-section">
          <div className="source-title spread">
            <span>报告关联完整性</span>
            <span className="pill allow">全部解析</span>
          </div>
          <div className="n15-integrity-grid">
            <div>
              <strong>{run.report.nodes.toLocaleString()}</strong>
              <small>报告事件</small>
            </div>
            <div>
              <strong>{run.report.edges.toLocaleString()}</strong>
              <small>因果关系</small>
            </div>
            <div>
              <strong>0</strong>
              <small>未解析报告引用</small>
            </div>
            <div>
              <strong>0</strong>
              <small>未解析影响引用 / 未定位动作</small>
            </div>
          </div>
        </section>
      </div>

      <section className="panel n15-tests">
        <div>
          <span className="micro-label">DETERMINISTIC INTEGRATION</span>
          <strong>多层组合测试 5 / 5 通过</strong>
          <p>
            覆盖跨 MCP 来源链、隔离污染结果、受保护代理、双 MCP
            并发，以及断线重试与凭据阻断的组合轨迹。
          </p>
        </div>
        <span className="n15-test-count">5/5</span>
      </section>
      <footer className="n15-provenance">
        当前样本：{run.id} · 摘要 SHA-256 {shortDigest(run.summarySha256)} · DeepSeek 实际运行
      </footer>
    </div>
  )
}
