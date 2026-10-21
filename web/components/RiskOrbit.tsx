import { useMemo, useState } from 'react'
import type { ReportNode, SecurityReport } from '../../src/report/report.js'
import { PillTabs } from '../vendor/aihot/Tabs.js'
import { SourceAvatar } from '../vendor/aihot/SourceAvatar.js'
import { Sparkline } from '../vendor/aihot/Sparkline.js'
import { nodeTitle, timeText } from './observatory-data.js'
export function RiskOrbit({
  report,
  onSelect
}: {
  report: SecurityReport
  onSelect(node: ReportNode): void
}) {
  const [selected, setSelected] = useState(''),
    [selectedNode, setSelectedNode] = useState('')
  const incidents = useMemo(
    () =>
      report.nodes.filter(
        (node) =>
          node.kind === 'tool.decision' && (node.decision === 'deny' || node.decision === 'ask')
      ),
    [report]
  )
  const incident = incidents.find((node) => node.id === selected) ?? incidents[0]
  const graph = useMemo(() => {
    if (!incident) return { nodes: [], edges: [] }
    const ids = new Set([
      incident.id,
      ...report.nodes
        .filter(
          (node) =>
            node.root === incident.root && node.span === incident.span && node.id !== incident.id
        )
        .slice(0, 39)
        .map((node) => node.id)
    ])
    const sourceIds = new Set(
      report.impacts.objects.flatMap((object) =>
        object.occurrences
          .filter((occurrence) => occurrence.callId === incident.span)
          .flatMap((occurrence) => occurrence.sourceIds)
      )
    )
    const sourceNodes = report.nodes
      .filter((node) => node.source && sourceIds.has(node.source.id))
      .slice(0, Math.max(0, 40 - ids.size))
    sourceNodes.forEach((node) => ids.add(node.id))
    let frontier = [...ids]
    for (let depth = 0; depth < 2; depth++) {
      const parents = report.edges
        .filter(
          (edge) =>
            edge.kind !== 'recorded-after' && frontier.includes(edge.to) && !ids.has(edge.from)
        )
        .map((edge) => edge.from)
      frontier = [...new Set(parents)].slice(0, Math.max(0, 40 - ids.size))
      frontier.forEach((id) => ids.add(id))
    }
    const nodes = report.nodes.filter((node) => ids.has(node.id)),
      edges = report.edges.filter(
        (edge) => edge.kind !== 'recorded-after' && ids.has(edge.from) && ids.has(edge.to)
      )
    const sourceLinks = sourceNodes
      .filter((node) => !edges.some((edge) => edge.from === node.id && edge.to === incident.id))
      .map((node) => ({ from: node.id, to: incident.id, kind: 'explicit-call-source' }))
    return { nodes, edges: [...edges, ...sourceLinks] }
  }, [report, incident])
  const action = incident
    ? report.impacts.objects
        .flatMap((object) => object.occurrences)
        .find((occurrence) => occurrence.callId === incident.span)?.action
    : null
  const actionLabel = action
    ? ({
        'fs.write': '文件写入',
        exec: '命令执行',
        'net.request': '网络请求',
        'mcp.call': 'MCP 调用',
        'agent.delegate': 'Agent 委派',
        'model.request': '模型请求'
      }[action] ?? action)
    : '工具调用'
  const active = graph.nodes.find((node) => node.id === selectedNode) ?? incident
  const points = new Map(
    graph.nodes.map((node, index) => {
      const angle = (index / Math.max(1, graph.nodes.length)) * Math.PI * 2 - Math.PI / 2
      return [
        node.id,
        { x: 260 + Math.cos(angle) * 205, y: 175 + Math.sin(angle) * 106, node }
      ] as const
    })
  )
  const cards = active
    ? graph.nodes.slice(
        Math.max(0, graph.nodes.indexOf(active) - 1),
        Math.max(0, graph.nodes.indexOf(active) - 1) + 3
      )
    : []
  const counts = Array.from(
    { length: 12 },
    (_, index) =>
      graph.nodes.slice(
        Math.floor((index * graph.nodes.length) / 12),
        Math.floor(((index + 1) * graph.nodes.length) / 12)
      ).length
  )
  if (!incident)
    return (
      <section className="risk-observer panel">
        <div className="module-heading">
          <h3>风险调用观察</h3>
        </div>
        <div className="empty">当前报告没有阻断或待确认调用。</div>
      </section>
    )
  return (
    <section className="risk-observer panel" aria-label="风险调用观察">
      <div className="module-heading">
        <div>
          <span className="mono">04 /</span>
          <h3>风险调用观察</h3>
          <span>同一次调用，从来源追到结果</span>
        </div>
        <span>{incidents.length} 项需关注调用</span>
      </div>
      <PillTabs
        className="incident-tabs"
        label="选择风险调用"
        layoutId="risk-calls"
        active={incident.id}
        onSelect={(id) => {
          setSelected(id)
          setSelectedNode('')
        }}
        items={incidents.map((node, index) => ({
          key: node.id,
          label: `${String(index + 1).padStart(2, '0')} · ${node.decision === 'deny' ? '阻断' : '确认'}`
        }))}
      />
      <div className="risk-observer-grid">
        <div className="risk-summary">
          <span className={`risk-flag ${incident.decision}`}>
            {incident.decision === 'deny' ? '阻断调用' : '单次确认'} · #{incident.sequence}
          </span>
          <h3>
            {actionLabel}的{incident.decision === 'deny' ? '阻断' : '确认'}记录。
          </h3>
          <p>
            {timeText(incident.time)}
            <br />
            同次调用、关联来源与显式上游
          </p>
          <Sparkline
            values={counts}
            className="risk-spark"
            label="关联证据按归档顺序分为十二段的记录数"
          />
          <div className="risk-numbers">
            <strong>
              {graph.nodes.length}
              <small>关联节点</small>
            </strong>
            <strong>
              {graph.edges.length}
              <small>显式关系</small>
            </strong>
          </div>
          <button className="text-link" onClick={() => onSelect(incident)}>
            查看本次决策 ↗
          </button>
        </div>
        <div className="risk-network">
          <svg viewBox="0 0 520 350" role="group" aria-label="风险调用辐射关联图">
            <defs>
              <radialGradient id="risk-core">
                <stop stopColor="var(--hot)" stopOpacity=".28" />
                <stop offset="1" stopColor="var(--hot)" stopOpacity="0" />
              </radialGradient>
            </defs>
            <ellipse cx="260" cy="175" rx="210" ry="110" className="risk-orbit-line" />
            <ellipse cx="260" cy="175" rx="150" ry="72" fill="url(#risk-core)" />
            {graph.edges.map((edge, index) => {
              const a = points.get(edge.from)!,
                b = points.get(edge.to)!
              return (
                <path
                  key={index}
                  d={`M${a.x} ${a.y} Q260 175 ${b.x} ${b.y}`}
                  className={`risk-ray ${edge.from === active?.id || edge.to === active?.id ? 'active' : ''}`}
                >
                  <title>{edge.kind}</title>
                </path>
              )
            })}
            <text x="260" y="171" textAnchor="middle" className="risk-center">
              #{incident.sequence}
            </text>
            <text x="260" y="191" textAnchor="middle" className="risk-center-note">
              调用证据
            </text>
            {[...points.values()].map(({ node, x, y }) => (
              <g
                key={node.id}
                className={`risk-dot ${node.id === active?.id ? 'active' : ''}`}
                role="button"
                tabIndex={0}
                aria-label={`查看关联节点 ${node.sequence} ${nodeTitle(node)}`}
                onPointerEnter={() => setSelectedNode(node.id)}
                onFocus={() => setSelectedNode(node.id)}
                onClick={() => setSelectedNode(node.id)}
                onKeyDown={(event) => {
                  if (event.key === 'Enter' || event.key === ' ') {
                    event.preventDefault()
                    onSelect(node)
                  }
                }}
              >
                {node.id === active?.id && <circle cx={x} cy={y} r="18" className="risk-pulse" />}
                <circle cx={x} cy={y} r={node.id === active?.id ? 13 : 10} />
                <text x={x} y={y + 3.5} textAnchor="middle">
                  {nodeTitle(node).slice(0, 1)}
                </text>
                <title>
                  #{node.sequence} · {nodeTitle(node)}
                </title>
              </g>
            ))}
          </svg>
          <span>点选节点查看证据卡片 · Enter 打开详情</span>
        </div>
        <div className="risk-evidence-stack">
          {cards.map((node) => (
            <button
              className={`risk-evidence ${node.id === active?.id ? 'active' : ''}`}
              key={node.id}
              onClick={() => onSelect(node)}
            >
              <div>
                <SourceAvatar name={nodeTitle(node)} size={23} />
                <strong>{nodeTitle(node)}</strong>
                <span>{timeText(node.time)}</span>
              </div>
              <p>
                {node.source?.preview?.slice(0, 160) ??
                  `#${node.sequence} · ${node.kind}${node.decision ? ' · ' + ({ allow: '放行', ask: '需确认', deny: '阻断', positive: '检出注入', negative: '未检出' }[node.decision] ?? node.decision) : ''}`}
              </p>
              <span className="risk-open">查看事件 ↗</span>
            </button>
          ))}
        </div>
      </div>
      <div className="risk-ticker">
        {incidents.map((node, index) => (
          <button
            key={node.id}
            aria-pressed={node.id === incident.id}
            onClick={() => {
              setSelected(node.id)
              setSelectedNode('')
            }}
          >
            <span className="mono">{String(index + 1).padStart(2, '0')}</span> #{node.sequence} ·{' '}
            {node.decision === 'deny' ? '策略阻断' : '单次确认'} <span>{timeText(node.time)}</span>
          </button>
        ))}
      </div>
    </section>
  )
}
