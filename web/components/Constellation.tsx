import { memo, useMemo } from 'react'
import type { SecurityReport, ReportNode } from '../../src/report/report.js'

// Nodes are grouped by recorded source/lane, and links only aggregate explicit report edges.
// Small surrounding particles illustrate the layout; they never contribute to event counts.
export const Constellation = memo(function Constellation({
  report,
  selected,
  onSelect,
  paused
}: {
  report: SecurityReport
  selected: string | null
  onSelect(node: ReportNode): void
  paused: boolean
}) {
  const graph = useMemo(() => {
    const groups = new Map<string, ReportNode[]>()
    for (const node of report.nodes) {
      const key = node.source ? node.source.kind : node.lane
      const list = groups.get(key) ?? []
      list.push(node)
      groups.set(key, list)
    }
    const sorted = [...groups.entries()].sort((a, b) => b[1].length - a[1].length).slice(0, 12)
    const points = sorted.map(([name, nodes], i) => {
      const a = ((i - 1) / Math.max(1, sorted.length - 1)) * Math.PI * 2 - Math.PI / 2,
        r = i === 0 ? 0 : 108
      return { name, nodes, x: 190 + Math.cos(a) * r, y: 146 + Math.sin(a) * r, index: i }
    })
    const membership = new Map(points.flatMap((p) => p.nodes.map((n) => [n.id, p.index] as const)))
    const pairs = new Map<string, { a: number; b: number; count: number }>()
    for (const edge of report.edges) {
      if (edge.kind === 'recorded-after') continue
      const a = membership.get(edge.from),
        b = membership.get(edge.to)
      if (a === undefined || b === undefined || a === b) continue
      const key = [Math.min(a, b), Math.max(a, b)].join(':')
      const pair = pairs.get(key) ?? { a, b, count: 0 }
      pair.count++
      pairs.set(key, pair)
    }
    return { points, pairs: [...pairs.values()] }
  }, [report])
  const names: Record<string, string> = {
    user: '用户意图',
    editor: '编辑器',
    document: '外部文档',
    email: '邮件',
    web: '网页来源',
    memory: '长期记忆',
    'mcp-result': 'MCP 返回',
    'mcp-description': '工具描述',
    'model-route': '模型入口',
    host: '运行时守卫',
    main: '主 Agent',
    'http-executor': '网络执行器'
  }
  if (!graph.points.length) return <div className="empty">当前报告没有来源节点</div>
  return (
    <svg
      viewBox="0 0 380 300"
      className="constellation"
      role="img"
      aria-label="按来源与执行通道分组的事件关联图"
    >
      <circle cx="190" cy="146" r="128" className="orbit" />
      <circle cx="190" cy="146" r="85" className="orbit" />
      {graph.pairs.map((p) => {
        const a = graph.points[p.a]!,
          b = graph.points[p.b]!
        return (
          <g key={`${p.a}-${p.b}`}>
            <path d={`M${a.x} ${a.y} Q190 146 ${b.x} ${b.y}`} className="cluster-link">
              <title>{p.count} 条显式关联</title>
            </path>
            <path
              d={`M${a.x} ${a.y} Q190 146 ${b.x} ${b.y}`}
              className="cluster-flow"
              aria-hidden="true"
            />
          </g>
        )
      })}
      {graph.points.map((p) => {
        const active = p.nodes.some((n) => n.id === selected),
          node =
            p.nodes.find((n) => n.decision === 'deny' || n.decision === 'positive') ?? p.nodes[0]!
        return (
          <g
            key={p.name}
            className="graph-group"
            role="button"
            tabIndex={0}
            aria-label={`${names[p.name] ?? p.name}，${p.nodes.length} 个事件`}
            onClick={() => onSelect(node)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault()
                onSelect(node)
              }
            }}
          >
            <circle cx={p.x} cy={p.y} r="23" fill="transparent" />
            {Array.from({ length: Math.min(23, p.nodes.length) }, (_, i) => {
              const a = i * 2.39996,
                r = 9 + Math.sqrt(i) * 2.2,
                x = p.x + Math.cos(a) * r,
                y = p.y + Math.sin(a) * r
              return (
                <g key={i}>
                  <path d={`M${p.x} ${p.y}L${x} ${y}`} className="connection" />
                  <circle cx={x} cy={y} r={i % 3 === 0 ? 1.1 : 0.65} className="speck" />
                </g>
              )
            })}
            {(active || p.index === 0) && !paused && (
              <circle cx={p.x} cy={p.y} r="19" className="pulse" />
            )}
            <circle cx={p.x} cy={p.y} r={p.index === 0 ? 4 : 2.6} className="cluster" />
            <text
              x={p.x}
              y={p.y - 18}
              textAnchor="middle"
              className={p.index === 0 ? 'center-label' : 'label'}
            >
              {names[p.name] ?? p.name.slice(0, 19)}
            </text>
            <text x={p.x} y={p.y + 29} textAnchor="middle" className="label">
              {p.nodes.length}
            </text>
          </g>
        )
      })}
      <text x="190" y="295" textAnchor="middle" className="label">
        点击节点，查看关联事件
      </text>
    </svg>
  )
})
