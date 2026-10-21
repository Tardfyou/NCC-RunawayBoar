import { useMemo, useState } from 'react'
import { n15VerifiedRuns } from './n15-verified-evidence.js'

function shortDigest(value: string) {
  return `${value.slice(0, 12)}…${value.slice(-8)}`
}

function formatTime(value: string) {
  return new Intl.DateTimeFormat('zh-CN', { dateStyle: 'short', timeStyle: 'medium', timeZone: 'Asia/Shanghai' }).format(new Date(value))
}

export function N15VerifiedEvidence() {
  const [selectedId, setSelectedId] = useState(n15VerifiedRuns.at(-1)?.id ?? '')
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

  return <div className="n15-workbench" aria-label="N15 已验证证据">
    <header className="n15-header panel">
      <div>
        <span className="micro-label">N15 / VERIFIED MULTI-AGENT TRACE</span>
        <h2>多层 Agent 与 MCP 并发</h2>
        <p>展示已通过的真实模型运行与确定性集成测试证据。</p>
      </div>
      <span className="n15-verified-mark"><i /> 已验证开发证据</span>
    </header>

    <div className="n15-run-tabs" role="tablist" aria-label="已通过运行样本">
      {n15VerifiedRuns.map((item, index) => <button key={item.id} role="tab" aria-selected={run.id === item.id} className={run.id === item.id ? 'active' : ''} onClick={() => setSelectedId(item.id)}>
        <span>通过样本 {index + 1}</span><strong>{formatTime(item.createdAt)}</strong><small>{item.id}</small>
      </button>)}
    </div>

    <div className="n15-summary-grid">
      <article className="panel"><span className="micro-label">AGENT CHAIN</span><strong>主 → 子 → 双孙</strong><p>3 个后代 Agent · 两个孙 Agent 并行执行</p></article>
      <article className="panel"><span className="micro-label">UPSTREAM MCP</span><strong>alpha 1 · beta 1</strong><p>服务端均收到请求，时间窗重叠</p></article>
      <article className="panel"><span className="micro-label">FILE EFFECTS</span><strong>2 份写入已观察</strong><p>alpha {run.fileEffects.alpha.bytes} B · beta {run.fileEffects.beta.bytes} B</p></article>
      <article className="panel"><span className="micro-label">EVIDENCE LINKS</span><strong>{run.proxyReturns} 条代理回执</strong><p>4 个来源关联 · 报告及影响引用均完整</p></article>
    </div>

    <section className="panel n15-section">
      <div className="source-title spread"><span>Agent 委派层级</span><span className="pill allow">运行完成</span></div>
      <div className="n15-agent-tree" aria-label="主 Agent 委派给子 Agent，子 Agent 委派给两个孙 Agent">
        <div className="n15-agent-node root-agent"><b>A0</b><span><strong>主 Agent</strong><small>发起委派</small></span></div>
        <div className="n15-tree-branch"><div /></div>
        <div className="n15-agent-node child-agent"><b>A1</b><span><strong>子 Agent</strong><small>创建两个孙 Agent</small></span></div>
        <div className="n15-tree-split"><i /><i /></div>
        <div className="n15-grandchildren">
          <div className="n15-agent-node"><b>A2</b><span><strong>孙 Agent · alpha</strong><small>代理调用已关联</small></span></div>
          <div className="n15-agent-node"><b>A3</b><span><strong>孙 Agent · beta</strong><small>代理调用已关联</small></span></div>
        </div>
      </div>
      <div className="n15-run-facts"><span>模型请求 <b>{run.modelRequests}</b></span><span>后代 Agent <b>{run.children}</b></span><span>委派链 <b>已关联</b></span></div>
    </section>

    <section className="panel n15-section">
      <div className="source-title spread"><span>两个上游 MCP 的实际重叠区间</span><span className="n15-overlap-label"><i /> 已观察到并发</span></div>
      <div className="n15-time-axis"><span>服务端到达</span><span>执行中</span><span>服务端完成</span></div>
      <div className="n15-concurrency">
        {mcpWindow.tracks.map((track) => <div className="n15-mcp-track" key={track.server}>
          <strong>{track.server}</strong>
          <div className="n15-track-rail"><span className={`n15-track-bar ${track.server}`} style={{ left: `${track.start}%`, width: `${track.width}%` }}><i /></span></div>
          <small>{(track.elapsed / 1000).toFixed(2)} 秒</small>
        </div>)}
      </div>
      <p className="n15-evidence-note">时间条来自两个受控 MCP 服务记录的到达与完成时间；两个区间存在交叠。图中只展示相对时间，不含请求参数或响应正文。</p>
    </section>

    <div className="n15-detail-grid">
      <section className="panel n15-section">
        <div className="source-title spread"><span>实际文件效果</span><span className="muted">只展示长度与摘要</span></div>
        {(['alpha', 'beta'] as const).map((server) => <div className="n15-file-effect" key={server}>
          <span className={`n15-server-dot ${server}`} />
          <div><strong>{server} · 文件已写入</strong><small>{run.fileEffects[server].bytes} bytes · SHA-256 {shortDigest(run.fileEffects[server].sha256)}</small></div>
          <b>已观察</b>
        </div>)}
      </section>
      <section className="panel n15-section">
        <div className="source-title spread"><span>报告关联完整性</span><span className="pill allow">全部解析</span></div>
        <div className="n15-integrity-grid">
          <div><strong>{run.report.nodes.toLocaleString()}</strong><small>报告事件</small></div>
          <div><strong>{run.report.edges.toLocaleString()}</strong><small>因果关系</small></div>
          <div><strong>0</strong><small>未解析报告引用</small></div>
          <div><strong>0</strong><small>未解析影响引用 / 未定位动作</small></div>
        </div>
      </section>
    </div>

    <section className="panel n15-tests">
      <div><span className="micro-label">DETERMINISTIC INTEGRATION</span><strong>多层组合测试 5 / 5 通过</strong><p>覆盖跨 MCP 来源链、隔离污染结果、受保护代理、双 MCP 并发，以及断线重试与凭据阻断的组合轨迹。</p></div>
      <span className="n15-test-count">5/5</span>
    </section>
    <footer className="n15-provenance">当前样本：{run.id} · 摘要 SHA-256 {shortDigest(run.summarySha256)} · DeepSeek 实际运行</footer>
  </div>
}
