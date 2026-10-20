import { memo, useMemo, useRef, useState } from 'react'
import type { ReportNode, SecurityReport } from '../../src/report/report.js'
import { IconMinus, IconPlus } from '../vendor/aihot/icons.js'

export const Dag = memo(function Dag({
  report,
  items,
  selected,
  onSelect
}: {
  report: SecurityReport
  items: readonly ReportNode[]
  selected: string | null
  onSelect(n: ReportNode): void
}) {
  const [order, setOrder] = useState(false),
    [zoom, setZoom] = useState(1),
    [layout, setLayout] = useState<'dag' | 'sequence'>('dag')
  const view = useRef<HTMLDivElement>(null)
  const diagram = useMemo(() => {
    const visible = new Set(items.map((n) => n.id)),
      lanes = [...new Set(items.map((n) => n.lane))],
      positions = new Map<string, { x: number; y: number }>()
    const edges = report.edges.filter(
      (e) => visible.has(e.from) && visible.has(e.to) && (order || e.kind !== 'recorded-after')
    )
    const depths = new Map<string, number>(),
      parentsByNode = new Map<string, string[]>()
    for (const edge of edges)
      if (edge.kind !== 'recorded-after') {
        const parents = parentsByNode.get(edge.to) ?? []
        parents.push(edge.from)
        parentsByNode.set(edge.to, parents)
      }
    // projectReport guarantees forward edges. Imported reports are validated before reaching this view.
    for (const n of items) {
      const parents = parentsByNode.get(n.id) ?? []
      let depth = 0
      for (const parent of parents) depth = Math.max(depth, (depths.get(parent) ?? 0) + 1)
      depths.set(n.id, depth)
    }
    const rows = new Map<number, number>()
    items.forEach((n, i) => {
      const depth = depths.get(n.id) ?? 0,
        row = rows.get(depth) ?? 0
      rows.set(depth, row + 1)
      positions.set(
        n.id,
        layout === 'sequence'
          ? { x: 105 + lanes.indexOf(n.lane) * 210, y: 55 + i * 35 }
          : { x: 75 + depth * 190, y: 65 + row * 58 }
      )
    })
    const width = Math.max(760, ...[...positions.values()].map((p) => p.x + 220)),
      height = Math.max(340, ...[...positions.values()].map((p) => p.y + 60))
    return { edges, positions, width, height, lanes }
  }, [report, items, order, layout])
  const reset = () => {
    setZoom(1)
    view.current?.scrollTo({ top: 0, left: 0 })
  }
  return (
    <div className="panel">
      <div className="graph-toolbar">
        <small>实线：显式来源 / 调用关系　·　虚线：记录顺序</small>
        <div className="tabs" aria-label="图形布局">
          <button
            aria-pressed={layout === 'dag'}
            onClick={() => {
              setLayout('dag')
              reset()
            }}
          >
            因果 DAG
          </button>
          <button
            aria-pressed={layout === 'sequence'}
            onClick={() => {
              setLayout('sequence')
              reset()
            }}
          >
            时序链路
          </button>
        </div>
        <button className="btn" aria-pressed={order} onClick={() => setOrder(!order)}>
          {order ? '隐藏' : '显示'}记录顺序
        </button>
        <button
          className="icon-btn"
          aria-label="缩小图形"
          onClick={() => setZoom((v) => Math.max(0.5, v - 0.25))}
        >
          <IconMinus size={13} />
        </button>
        <button
          className="icon-btn"
          aria-label="放大图形"
          onClick={() => setZoom((v) => Math.min(2, v + 0.25))}
        >
          <IconPlus size={13} />
        </button>
        <button className="btn" onClick={reset}>
          复位
        </button>
      </div>
      <div id="graph" className="dag" ref={view}>
        {!items.length ? (
          <div className="empty">没有符合条件的节点</div>
        ) : (
          <svg
            width={diagram.width * zoom}
            height={diagram.height * zoom}
            viewBox={`0 0 ${diagram.width} ${diagram.height}`}
            role="img"
            aria-label={`${items.length} 个事件的${layout === 'dag' ? '因果图' : '时序图'}`}
          >
            <defs>
              <marker
                id="arrow"
                viewBox="0 0 6 6"
                refX="6"
                refY="3"
                markerWidth="5"
                markerHeight="5"
                orient="auto-start-reverse"
              >
                <path d="M0 0L6 3L0 6" fill="var(--hot)" />
              </marker>
            </defs>
            {layout === 'sequence' &&
              diagram.lanes.map((lane, i) => (
                <text key={lane} x={105 + i * 210} y="20" className="lane-label">
                  {lane}
                </text>
              ))}
            {diagram.edges.map((e, i) => {
              const a = diagram.positions.get(e.from)!,
                b = diagram.positions.get(e.to)!,
                middle = (a.x + b.x) / 2
              return (
                <path
                  key={i}
                  d={`M${a.x + 7} ${a.y} C${middle} ${a.y} ${middle} ${b.y} ${b.x - 7} ${b.y}`}
                  markerEnd={e.kind === 'recorded-after' ? undefined : 'url(#arrow)'}
                  className={`dag-edge ${e.kind === 'recorded-after' ? 'order' : 'causal'}`}
                >
                  <title>{e.kind}</title>
                </path>
              )
            })}
            {items.map((n) => {
              const p = diagram.positions.get(n.id)!
              return (
                <g
                  key={n.id}
                  role="button"
                  tabIndex={0}
                  className="graph-node"
                  aria-label={`事件 ${n.sequence} ${n.kind}`}
                  onClick={() => onSelect(n)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault()
                      onSelect(n)
                    }
                  }}
                >
                  <circle
                    cx={p.x}
                    cy={p.y}
                    r="6"
                    className={`node-circle ${n.decision ?? ''} ${n.id === selected ? 'selected' : ''}`}
                  />
                  <text x={p.x + 11} y={p.y - 9}>
                    {n.sequence} · {n.kind.length > 24 ? n.kind.slice(0, 23) + '…' : n.kind}
                  </text>
                  <title>{n.kind + ' · ' + n.lane + ' · ' + n.id}</title>
                </g>
              )
            })}
          </svg>
        )}
      </div>
    </div>
  )
})
