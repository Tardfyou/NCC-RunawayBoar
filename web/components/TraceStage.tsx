import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { ReportNode } from '../../src/report/report.js'
import { cubicInOut } from '../vendor/d3-ease/cubic.js'
import { useCanvasScene } from '../vendor/aihot/useCanvasScene.js'
import { layoutTrace, traceColumns } from './trace-layout.js'
import type { MissionNode, MissionScene } from './mission-data.js'
const states: Record<string, string> = {
  deny: '强制阻断',
  ask: '单次确认',
  allow: '合规放行',
  positive: '检出注入',
  blocked: '已阻断',
  completed: '已完成',
  attempted: '已尝试',
  unknown: '效果未知',
  mixed: '多种状态'
}
export function TraceStage({
  scene,
  event,
  paused,
  onPick
}: {
  scene: MissionScene
  event: ReportNode | null
  paused: boolean
  onPick(node: MissionNode): void
}) {
  const labels = useRef<HTMLDivElement>(null)
  const canvas = useRef<HTMLCanvasElement>(null),
    viewport = useRef<HTMLDivElement>(null)
  const [zoom, setZoom] = useState(1),
    [width, setWidth] = useState(736),
    [related, setRelated] = useState(false)
  const activeIds = useMemo(
    () =>
      new Set(scene.nodes.filter((n) => n.events.some((e) => e.id === event?.id)).map((n) => n.id)),
    [scene, event]
  )
  const connected = useMemo(
    () =>
      new Set([
        ...activeIds,
        ...scene.links
          .filter((l) => activeIds.has(l.from) || activeIds.has(l.to))
          .flatMap((l) => [l.from, l.to])
      ]),
    [scene, activeIds]
  )
  const displayed = useMemo(
    () =>
      related && activeIds.size
        ? {
            nodes: scene.nodes.filter((n) => connected.has(n.id)),
            links: scene.links.filter((l) => connected.has(l.from) && connected.has(l.to))
          }
        : scene,
    [scene, related, connected, activeIds]
  )
  // Keep each node's coordinates stable when the active neighborhood changes.
  const layout = useMemo(() => layoutTrace(scene, width, 1), [scene, width])
  const visibleIds = useMemo(() => new Set(displayed.nodes.map((n) => n.id)), [displayed])
  const camera = useRef<{
    fromX: number
    fromY: number
    toX: number
    toY: number
    elapsed: number
  } | null>(null)
  const panGesture = useRef<{
    id: number
    x: number
    y: number
    left: number
    top: number
    moved: boolean
  } | null>(null)
  const skipClick = useRef(false)
  const zoomAnchor = useRef<{ x: number; y: number; px: number; py: number } | null>(null)
  const zoomRef = useRef(zoom)
  zoomRef.current = zoom
  const changeZoom = (value: number, point?: { x: number; y: number }) => {
    const el = viewport.current
    if (!el) return
    camera.current = null
    const rect = el.getBoundingClientRect(),
      px = point ? point.x - rect.left : el.clientWidth / 2,
      py = point ? point.y - rect.top : el.clientHeight / 2
    zoomAnchor.current = {
      x: (el.scrollLeft + px) / zoomRef.current,
      y: (el.scrollTop + py) / zoomRef.current,
      px,
      py
    }
    setZoom(Math.min(3, Math.max(0.25, Math.round(value * 100) / 100)))
  }
  useLayoutEffect(() => {
    const el = viewport.current,
      point = zoomAnchor.current
    if (el && point) {
      el.scrollTo({
        left: point.x * zoom - point.px,
        top: point.y * zoom - point.py,
        behavior: 'instant'
      })
      zoomAnchor.current = null
      redraw()
    }
  }, [zoom])
  useEffect(() => {
    const el = viewport.current
    if (!el) return
    const wheel = (event: WheelEvent) => {
      camera.current = null
      if (event.ctrlKey || event.metaKey) {
        event.preventDefault()
        changeZoom(zoomRef.current * Math.exp(-event.deltaY * 0.003), {
          x: event.clientX,
          y: event.clientY
        })
      }
    }
    el.addEventListener('wheel', wheel, { passive: false })
    return () => el.removeEventListener('wheel', wheel)
  }, [])
  const finishPan = () => {
    if (panGesture.current?.moved) skipClick.current = true
    panGesture.current = null
    if (viewport.current) viewport.current.dataset.dragging = 'false'
  }
  const located = useRef(false)
  const linkStrength = useRef(new Map<string, number>())
  const stopFollowing = () => {
    camera.current = null
  }

  const colorClass = (node: MissionNode) =>
    ['deny', 'blocked', 'positive'].includes(node.state ?? '')
      ? 'danger'
      : node.state === 'ask'
        ? 'warning'
        : node.kind === 'model' || node.kind === 'agent' || node.kind === 'mcp'
          ? 'violet'
          : node.state === 'completed'
            ? 'success'
            : 'cyan'
  const redraw = useCanvasScene(
    canvas,
    paused,
    ({ ctx, width: w, height: h, time, dt, moving, colors }) => {
      const el = viewport.current,
        flight = camera.current
      if (el && flight) {
        flight.elapsed += dt
        const progress = moving ? Math.min(1, flight.elapsed / 0.38) : 1
        const blend = cubicInOut(progress)
        el.scrollTo({
          left: flight.fromX + (flight.toX - flight.fromX) * blend,
          top: flight.fromY + (flight.toY - flight.fromY) * blend,
          behavior: 'instant'
        })
        if (progress === 1) camera.current = null
      }
      const left = viewport.current?.scrollLeft ?? 0,
        top = viewport.current?.scrollTop ?? 0
      if (labels.current) labels.current.style.transform = `translateX(${-left}px) scale(${zoom})`
      ctx.strokeStyle = colors.line!
      ctx.lineWidth = 0.5
      ctx.globalAlpha = 0.35
      for (let x = -(left % (32 * zoom)); x < w; x += 32 * zoom) {
        ctx.beginPath()
        ctx.moveTo(x, 0)
        ctx.lineTo(x, h)
        ctx.stroke()
      }
      for (let y = -(top % (32 * zoom)); y < h; y += 32 * zoom) {
        ctx.beginPath()
        ctx.moveTo(0, y)
        ctx.lineTo(w, y)
        ctx.stroke()
      }
      const byId = new Map(layout.nodes.map((n) => [n.node.id, n]))
      for (const [index, link] of displayed.links.entries()) {
        const a = byId.get(link.from),
          b = byId.get(link.to)
        if (!a || !b) continue
        const forward = b.x > a.x,
          ax = (a.x + (forward ? a.width : 0)) * zoom - left,
          ay = (a.y + a.height / 2) * zoom - top,
          bx = (b.x + (forward ? 0 : b.width)) * zoom - left,
          by = (b.y + b.height / 2) * zoom - top
        if (Math.max(ay, by) < -40 || Math.min(ay, by) > h + 40) continue
        const active = activeIds.has(link.from) || activeIds.has(link.to),
          bend = Math.max(18, Math.abs(bx - ax) * 0.45),
          direction = forward ? 1 : -1
        const key = `${link.from}\0${link.to}`
        const target = active ? 1 : 0
        const previous = linkStrength.current.get(key) ?? target
        const strength = moving
          ? previous + (target - previous) * (1 - Math.exp(-dt / 0.085))
          : target
        linkStrength.current.set(key, strength)
        const tone = [a, b].some((n) => colorClass(n.node) === 'danger')
          ? colors.hot!
          : [a, b].some((n) => colorClass(n.node) === 'warning')
            ? colors.amber!
            : colors.accent!
        ctx.globalAlpha = 0.18
        ctx.strokeStyle = colors.accent!
        ctx.lineWidth = 0.8
        ctx.beginPath()
        ctx.moveTo(ax, ay)
        ctx.bezierCurveTo(ax + bend * direction, ay, bx - bend * direction, by, bx, by)
        ctx.stroke()
        if (strength > 0.002) {
          ctx.globalAlpha = 0.8 * strength
          ctx.strokeStyle = tone
          ctx.lineWidth = 1.5
          ctx.stroke()
          const t = moving ? (time * 0.28 + index * 0.17) % 1 : 0.5,
            u = 1 - t
          const x =
              u * u * u * ax +
              3 * u * u * t * (ax + bend * direction) +
              3 * u * t * t * (bx - bend * direction) +
              t * t * t * bx,
            y = u * u * u * ay + 3 * u * u * t * ay + 3 * u * t * t * by + t * t * t * by
          ctx.globalAlpha = 0.9 * strength
          ctx.shadowColor = tone
          ctx.shadowBlur = 12
          ctx.fillStyle = tone
          ctx.beginPath()
          ctx.arc(x, y, 2.5, 0, Math.PI * 2)
          ctx.fill()
          ctx.shadowBlur = 0
        }
      }
      ctx.globalAlpha = 1
      if (canvas.current) {
        canvas.current.dataset.following = String(!!camera.current)
        canvas.current.dataset.camera = `${left},${top},${zoom}`
        canvas.current.dataset.nodes = String(displayed.nodes.length)
        canvas.current.dataset.links = String(displayed.links.length)
      }
    }
  )
  useEffect(() => {
    const element = viewport.current
    if (!element) return
    const observer = new ResizeObserver(() => setWidth(element.clientWidth))
    observer.observe(element)
    setWidth(element.clientWidth)
    return () => observer.disconnect()
  }, [])
  useEffect(redraw, [layout, activeIds, redraw])
  const locate = (animate = true) => {
    const point =
      layout.nodes.find((n) => n.node.kind === 'call' && activeIds.has(n.node.id)) ??
      layout.nodes.find((n) => activeIds.has(n.node.id))
    const el = viewport.current
    if (!el || !point) {
      stopFollowing()
      return
    }
    const toX = Math.max(
      0,
      Math.min(
        el.scrollWidth - el.clientWidth,
        (point.x + point.width / 2) * zoom - el.clientWidth / 2
      )
    )
    const toY = Math.max(
      0,
      Math.min(
        el.scrollHeight - el.clientHeight,
        (point.y + point.height / 2) * zoom - el.clientHeight / 2
      )
    )
    const smooth =
      animate &&
      located.current &&
      !paused &&
      !matchMedia('(prefers-reduced-motion: reduce)').matches
    camera.current = smooth
      ? {
          fromX: el.scrollLeft,
          fromY: el.scrollTop,
          toX,
          toY,
          elapsed: 0
        }
      : null
    if (!smooth) el.scrollTo({ left: toX, top: toY, behavior: 'instant' })
    located.current = true
    redraw()
  }
  useEffect(() => {
    locate(false)
  }, [layout])
  useEffect(() => {
    locate()
  }, [event?.id, related])
  useEffect(() => {
    const cancel = () => {
      if (document.hidden) stopFollowing()
    }
    document.addEventListener('visibilitychange', cancel)
    return () => document.removeEventListener('visibilitychange', cancel)
  }, [])
  return (
    <div className="trace-workspace">
      <div className="trace-toolbar" aria-label="拓扑操作">
        <button
          className="trace-filter"
          aria-pressed={related}
          onClick={() => setRelated(!related)}
        >
          {related ? '关联邻域' : '全部节点'} <span>{displayed.nodes.length}</span>
        </button>
        <div className="trace-zoom">
          <button
            className="icon-btn"
            aria-label="缩小拓扑"
            disabled={zoom <= 0.25}
            onClick={() => changeZoom(zoom - 0.15)}
          >
            −
          </button>
          <input
            type="range"
            aria-label="拓扑缩放"
            min="25"
            max="300"
            step="1"
            value={Math.round(zoom * 100)}
            onChange={(e) => changeZoom(Number(e.target.value) / 100)}
          />
          <output>{Math.round(zoom * 100)}%</output>
          <button
            className="icon-btn"
            aria-label="放大拓扑"
            disabled={zoom >= 3}
            onClick={() => changeZoom(zoom + 0.15)}
          >
            +
          </button>
          <button className="text-link" onClick={() => locate()}>
            定位焦点
          </button>
          <button
            className="text-link trace-fit"
            onClick={() => {
              const el = viewport.current
              if (el) changeZoom(Math.min(1, el.clientWidth / layout.width))
            }}
          >
            适宽
          </button>
          <button className="text-link trace-reset" onClick={() => changeZoom(1)}>
            100%
          </button>
        </div>
      </div>
      <div className="trace-columnbar" style={{ height: 32 * zoom }}>
        {' '}
        <div
          ref={labels}
          className="trace-layers"
          style={{ width: layout.width, transform: `scale(${zoom})` }}
        >
          {traceColumns.map((label, i) => (
            <span
              key={label}
              style={{ left: layout.margin + i * layout.column, width: layout.column - 38 }}
            >
              <b>0{i + 1}</b>
              {label}
            </span>
          ))}
        </div>
      </div>
      <div className="trace-map">
        <canvas ref={canvas} className="trace-stage-canvas" aria-hidden="true" />
        <div
          ref={viewport}
          className="trace-viewport"
          tabIndex={0}
          aria-label="调用拓扑，可拖动平移，Ctrl 加滚轮缩放，Home 返回起点，0 恢复比例"
          onScroll={redraw}
          onWheel={stopFollowing}
          onPointerDown={(e) => {
            stopFollowing()
            if (!e.isPrimary || e.button !== 0) return
            skipClick.current = false
            const capture = (e.target as HTMLElement).closest('button') ?? e.currentTarget
            capture.setPointerCapture(e.pointerId)
            panGesture.current = {
              id: e.pointerId,
              x: e.clientX,
              y: e.clientY,
              left: e.currentTarget.scrollLeft,
              top: e.currentTarget.scrollTop,
              moved: false
            }
          }}
          onPointerMove={(e) => {
            const pan = panGesture.current
            if (!pan || pan.id !== e.pointerId) return
            const dx = e.clientX - pan.x,
              dy = e.clientY - pan.y
            if (Math.hypot(dx, dy) < 5 && !pan.moved) return
            pan.moved = true
            e.currentTarget.dataset.dragging = 'true'
            e.currentTarget.scrollTo({
              left: pan.left - dx,
              top: pan.top - dy,
              behavior: 'instant'
            })
            redraw()
          }}
          onPointerUp={finishPan}
          onPointerCancel={finishPan}
          onLostPointerCapture={finishPan}
          onClickCapture={(e) => {
            if (skipClick.current) {
              e.preventDefault()
              e.stopPropagation()
              skipClick.current = false
            }
          }}
          onTouchStart={stopFollowing}
          onKeyDown={(e) => {
            stopFollowing()
            if (e.key === '+' || e.key === '=') {
              e.preventDefault()
              changeZoom(zoom + 0.15)
            }
            if (e.key === '-') {
              e.preventDefault()
              changeZoom(zoom - 0.15)
            }
            if (e.key === '0') {
              e.preventDefault()
              changeZoom(1)
            }
            if (e.key === 'Home') {
              e.preventDefault()
              e.currentTarget.scrollTo(0, 0)
              redraw()
            }
          }}
        >
          <div
            className="trace-world"
            style={{ width: layout.width * zoom, height: layout.height * zoom }}
          >
            <div
              className="trace-world-content"
              style={{ width: layout.width, height: layout.height, transform: `scale(${zoom})` }}
            >
              {layout.nodes
                .filter((p) => visibleIds.has(p.node.id))
                .map((p) => (
                  <button
                    key={p.node.id}
                    className={`trace-node ${colorClass(p.node)} ${activeIds.has(p.node.id) ? 'selected' : ''}`}
                    data-node-id={p.node.id}
                    data-node-kind={p.node.kind}
                    aria-pressed={activeIds.has(p.node.id)}
                    onClick={() => onPick(p.node)}
                    style={{ left: p.x, top: p.y, width: p.width, height: p.height }}
                    title={`${p.node.label} · ${p.node.count} 条记录`}
                  >
                    <span className="trace-node-top">
                      <i>
                        {p.node.kind === 'source'
                          ? '↳'
                          : p.node.kind === 'model'
                            ? 'M'
                            : p.node.kind === 'agent'
                              ? 'A'
                              : p.node.kind === 'call'
                                ? '⌘'
                                : '◇'}
                      </i>
                      <small>
                        {states[p.node.state ?? ''] ??
                          (p.node.kind === 'impact' ? '状态未提供' : '证据节点')}
                      </small>
                      <span className="trace-node-dot" />
                    </span>
                    <strong>{p.node.label}</strong>
                    <span className="trace-node-foot">
                      <span>{p.node.count} 条记录</span>
                      <span>↗</span>
                    </span>
                  </button>
                ))}
            </div>
          </div>
        </div>
      </div>
      <div className="trace-key">
        <span>
          <i />
          显式记录 / 调用关联
        </span>
        <span>拖动平移 · Ctrl + 滚轮缩放</span>
      </div>
    </div>
  )
}
