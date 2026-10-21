import { Fragment, memo, useEffect, useMemo, useRef, useState } from 'react'
import type { ReportNode, SecurityReport } from '../../src/report/report.js'
import { IconExternal, IconMinus, IconPlus } from '../vendor/aihot/icons.js'
import { PillTabs } from '../vendor/aihot/Tabs.js'
import { Sheet } from '../vendor/aihot/Sheet.js'

export const Dag = memo(function Dag({
  report,
  active = true,
  items,
  selected,
  onSelect
}: {
  report: SecurityReport
  active?: boolean
  items: readonly ReportNode[]
  selected: string | null
  onSelect(n: ReportNode): void
}) {
  const [order, setOrder] = useState(false),
    [zoom, setZoom] = useState(1),
    [expanded, setExpanded] = useState(false),
    [scope, setScope] = useState<'all' | 'neighbors'>('all'),
    [layout, setLayout] = useState<'dag' | 'sequence'>('dag')
  const view = useRef<HTMLDivElement>(null)
  const expandedView = useRef<HTMLDivElement>(null)
  const neighborhood = useMemo(() => {
    const upstream = new Set<string>(),
      downstream = new Set<string>()
    for (const edge of report.edges) {
      if (edge.kind === 'recorded-after') continue
      if (edge.to === selected) upstream.add(edge.from)
      if (edge.from === selected) downstream.add(edge.to)
    }
    const visible = new Set(items.map((n) => n.id))
    const outside = [...upstream, ...downstream].filter((id) => !visible.has(id)).length
    return { upstream, downstream, outside }
  }, [report, selected, items])
  const focused = scope === 'neighbors' && !!selected
  const graphItems = useMemo(
    () =>
      !active
        ? []
        : focused
          ? items.filter(
              (n) =>
                n.id === selected ||
                neighborhood.upstream.has(n.id) ||
                neighborhood.downstream.has(n.id)
            )
          : items,
    [items, selected, focused, neighborhood, active]
  )
  const selectedNode = items.find((n) => n.id === selected)
  const diagram = useMemo(() => {
    const visible = new Set(graphItems.map((n) => n.id)),
      lanes = [...new Set(graphItems.map((n) => n.lane))],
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
    for (const n of graphItems) {
      const parents = parentsByNode.get(n.id) ?? []
      let depth = 0
      for (const parent of parents) depth = Math.max(depth, (depths.get(parent) ?? 0) + 1)
      depths.set(n.id, depth)
    }
    const rows = new Map<number, number>()
    graphItems.forEach((n, i) => {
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
  }, [report, graphItems, order, layout])
  const reset = () => {
    setZoom(1)
    const element = expanded ? expandedView.current : view.current
    element?.scrollTo({ top: 0, left: 0 })
  }
  const locate = () => {
    const point = selected ? diagram.positions.get(selected) : null
    const element = expanded ? expandedView.current : view.current
    if (point && element)
      element.scrollTo({
        left: Math.max(0, point.x * zoom - element.clientWidth / 2),
        top: Math.max(
          0,
          point.y * zoom + (layout === 'sequence' ? 28 : 0) - element.clientHeight / 2
        )
      })
  }
  useEffect(locate, [selected, expanded, diagram, active])
  const select = (node: ReportNode) => {
    setExpanded(false)
    onSelect(node)
  }
  const chart = (
    <div className="panel">
      <div className="graph-toolbar">
        <small>实线：显式来源 / 调用关系　·　虚线：记录顺序</small>
        <PillTabs
          className="tabs"
          label="图形布局"
          layoutId="graph-layout"
          active={layout}
          onSelect={(key) => {
            setLayout(key as 'dag' | 'sequence')
            reset()
          }}
          items={[
            { key: 'dag', label: '因果 DAG' },
            { key: 'sequence', label: '时序链路' }
          ]}
        />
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
        <button className="btn" disabled={!selected} onClick={locate}>
          定位选中节点
        </button>
      </div>
      <div className="graph-context" aria-live="polite">
        <div className="graph-scope" role="group" aria-label="调用链范围">
          <button className="btn" aria-pressed={!focused} onClick={() => setScope('all')}>
            全部事件
          </button>
          <button
            className="btn"
            aria-pressed={focused}
            disabled={!selectedNode}
            onClick={() => setScope('neighbors')}
          >
            关联邻域
          </button>
        </div>
        <div className="graph-context-label">
          <strong>
            {focused && selectedNode
              ? `#${selectedNode.sequence} · ${selectedNode.kind}`
              : '当前筛选范围内的调用关系'}
          </strong>
          <span>
            {focused
              ? `直接上游 ${neighborhood.upstream.size} · 直接下游 ${neighborhood.downstream.size}${neighborhood.outside ? ` · ${neighborhood.outside} 个关联事件在筛选范围外` : ''}`
              : '选择事件，查看相邻的上游和下游记录'}
          </span>
        </div>
        <span className="graph-count mono">
          {graphItems.length.toLocaleString()} / {items.length.toLocaleString()}
        </span>
      </div>
      <div
        id="graph"
        className={`dag ${focused && layout === 'dag' ? 'neighborhood' : ''}`}
        ref={expanded ? expandedView : view}
      >
        {graphItems.length > 0 && layout === 'sequence' && (
          <div className="lane-strip" style={{ width: diagram.width * zoom }} aria-label="执行通道">
            {diagram.lanes.map((lane, i) => (
              <span key={lane} style={{ left: (105 + i * 210) * zoom }} title={lane}>
                {lane}
              </span>
            ))}
          </div>
        )}
        {!graphItems.length ? (
          <div className="empty">没有符合条件的节点</div>
        ) : (
          <svg
            width={diagram.width * zoom}
            height={diagram.height * zoom}
            viewBox={`0 0 ${diagram.width} ${diagram.height}`}
            role="img"
            aria-label={`${graphItems.length} 个事件的${layout === 'dag' ? '因果图' : '时序图'}`}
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
                <path d="M0 0L6 3L0 6" fill="var(--accent)" />
              </marker>
            </defs>
            {diagram.edges.map((e, i) => {
              const a = diagram.positions.get(e.from)!,
                b = diagram.positions.get(e.to)!,
                middle = (a.x + b.x) / 2
              const path = `M${a.x + 7} ${a.y} C${middle} ${a.y} ${middle} ${b.y} ${b.x - 7} ${b.y}`
              const active = e.from === selected || e.to === selected
              return (
                <Fragment key={i}>
                  <path
                    d={path}
                    markerEnd={e.kind === 'recorded-after' ? undefined : 'url(#arrow)'}
                    className={`dag-edge ${e.kind === 'recorded-after' ? 'order' : 'causal'} ${active ? 'active-edge' : ''}`}
                  >
                    <title>{e.kind}</title>
                  </path>
                  {active && e.kind !== 'recorded-after' && (
                    <path d={path} className="dag-flow" aria-hidden="true" />
                  )}
                </Fragment>
              )
            })}
            {graphItems.map((n) => {
              const p = diagram.positions.get(n.id)!
              return (
                <g
                  key={n.id}
                  role="button"
                  tabIndex={0}
                  aria-pressed={n.id === selected}
                  className={`graph-node ${focused ? (n.id === selected ? 'focus-anchor' : neighborhood.upstream.has(n.id) ? 'focus-upstream' : 'focus-downstream') : ''}`}
                  aria-label={`事件 ${n.sequence} ${n.kind}`}
                  onClick={() => select(n)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault()
                      select(n)
                    }
                  }}
                >
                  <circle cx={p.x} cy={p.y} r="16" className="node-hover" aria-hidden="true" />
                  {n.id === selected && (
                    <g
                      transform={`translate(${p.x} ${p.y})`}
                      aria-hidden="true"
                      className="node-beacon"
                    >
                      {[0, 1, 2].map((index) => (
                        <circle
                          key={index}
                          r="12"
                          className="node-wave"
                          style={{ animationDelay: `${-index * 1.2}s` }}
                        />
                      ))}
                      <circle r="13" className="selected-ring" />
                    </g>
                  )}
                  <circle
                    cx={p.x}
                    cy={p.y}
                    r="6"
                    className={`node-circle ${n.decision ?? ''} ${n.id === selected ? 'selected' : ''}`}
                  />
                  {focused && (
                    <text className="node-relation" x={p.x + 11} y={p.y + 14}>
                      {n.id === selected
                        ? '当前事件'
                        : neighborhood.upstream.has(n.id)
                          ? '直接上游'
                          : '直接下游'}
                    </text>
                  )}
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
  return (
    <div className="graph-workbench">
      <div className="graph-focusbar">
        <span>
          {items.length.toLocaleString()} 个事件 · {diagram.edges.length.toLocaleString()}{' '}
          条可见关联
        </span>
        <button className="btn" id="graph-focus-trigger" onClick={() => setExpanded(true)}>
          <IconExternal size={13} />
          放大查看调用链
        </button>
      </div>
      {expanded ? <div className="graph-placeholder">调用链已在放大视图中打开</div> : chart}
      <Sheet
        open={expanded}
        onClose={() => setExpanded(false)}
        title="调用链 · 放大视图"
        centered
        wide
      >
        {expanded ? chart : null}
      </Sheet>
    </div>
  )
})
