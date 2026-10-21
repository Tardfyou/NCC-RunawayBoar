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
  const canvas = useRef<HTMLCanvasElement>(null),
    viewport = useRef<HTMLDivElement>(null),
    world = useRef<HTMLDivElement>(null),
    labels = useRef<HTMLDivElement>(null)
  const [zoom, setZoom] = useState(1),
    [related, setRelated] = useState(false)
  const layout = useMemo(() => layoutTrace(scene, 960, 1), [scene])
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
  const visibleIds = useMemo(() => new Set(displayed.nodes.map((n) => n.id)), [displayed])
  const view = useRef({ x: 0, y: 0, zoom: 1 }),
    size = useRef({ width: 0, height: 0 }),
    initialized = useRef(false),
    manual = useRef(false)
  const camera = useRef<{
    fromX: number
    fromY: number
    toX: number
    toY: number
    elapsed: number
  } | null>(null)
  const linkStrength = useRef(new Map<string, number>())
  const pointers = useRef(new Map<number, { x: number; y: number }>())
  const panGesture = useRef<{
    id: number
    x: number
    y: number
    left: number
    top: number
    moved: boolean
  } | null>(null)
  const pinch = useRef<{ distance: number; zoom: number; worldX: number; worldY: number } | null>(
    null
  )
  const skipClick = useRef(false)
  const stopFollowing = () => {
    camera.current = null
  }
  const paintTransform = () => {
    const v = view.current
    if (world.current)
      world.current.style.transform = `translate3d(${v.x}px,${v.y}px,0) scale(${v.zoom})`
    if (labels.current)
      Array.from(labels.current.children).forEach((element, i) => {
        const el = element as HTMLElement
        el.style.left = `${v.x + (layout.margin + i * layout.column) * v.zoom}px`
        el.style.width = `${(layout.column - 38) * v.zoom}px`
      })
  }
  const zoomAt = (value: number, point?: { x: number; y: number }) => {
    const el = viewport.current
    if (!el) return
    stopFollowing()
    manual.current = true
    const rect = el.getBoundingClientRect(),
      px = point ? point.x - rect.left : el.clientWidth / 2,
      py = point ? point.y - rect.top : el.clientHeight / 2
    const next = Math.min(4, Math.max(0.1, Math.round(value * 1000) / 1000)),
      ratio = next / view.current.zoom
    view.current = {
      x: px - (px - view.current.x) * ratio,
      y: py - (py - view.current.y) * ratio,
      zoom: next
    }
    setZoom(next)
    paintTransform()
    redraw()
  }
  const center = (scale?: number) => {
    const el = viewport.current
    if (!el?.clientWidth || !el.clientHeight) return
    stopFollowing()
    manual.current = scale !== undefined
    const items = layout.nodes.filter((p) => visibleIds.has(p.node.id)),
      x0 = items.length ? Math.min(...items.map((p) => p.x)) : 0,
      y0 = items.length ? Math.min(...items.map((p) => p.y)) : 0,
      x1 = items.length ? Math.max(...items.map((p) => p.x + p.width)) : layout.width,
      y1 = items.length ? Math.max(...items.map((p) => p.y + p.height)) : layout.height
    const next =
      scale ??
      Math.max(
        0.1,
        Math.min(1, (el.clientWidth - 64) / (x1 - x0), (el.clientHeight - 64) / (y1 - y0))
      )
    view.current = {
      x: el.clientWidth / 2 - ((x0 + x1) / 2) * next,
      y: el.clientHeight / 2 - ((y0 + y1) / 2) * next,
      zoom: next
    }
    initialized.current = true
    setZoom(next)
    paintTransform()
    redraw()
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
      const flight = camera.current
      if (flight) {
        flight.elapsed += dt
        const progress = moving ? Math.min(1, flight.elapsed / 0.38) : 1,
          blend = cubicInOut(progress)
        view.current.x = flight.fromX + (flight.toX - flight.fromX) * blend
        view.current.y = flight.fromY + (flight.toY - flight.fromY) * blend
        if (progress === 1) camera.current = null
      }
      paintTransform()
      const zoom = view.current.zoom,
        left = -view.current.x,
        top = -view.current.y,
        grid = 48 * zoom
      ctx.strokeStyle = colors.line!
      ctx.lineWidth = 0.5
      ctx.globalAlpha = 0.5
      for (let x = -(left % grid) - grid; x < w; x += grid) {
        ctx.beginPath()
        ctx.moveTo(x, 0)
        ctx.lineTo(x, h)
        ctx.stroke()
      }
      for (let y = -(top % grid) - grid; y < h; y += grid) {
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
        canvas.current.dataset.camera = `${view.current.x},${view.current.y},${zoom}`
        canvas.current.dataset.nodes = String(displayed.nodes.length)
        canvas.current.dataset.links = String(displayed.links.length)
      }
    }
  )
  const locate = (onlyOutside = false) => {
    const point =
        layout.nodes.find((n) => n.node.kind === 'call' && activeIds.has(n.node.id)) ??
        layout.nodes.find((n) => activeIds.has(n.node.id)),
      el = viewport.current
    if (!point || !el || !initialized.current) return
    const v = view.current,
      x = point.x * v.zoom + v.x,
      y = point.y * v.zoom + v.y
    if (
      onlyOutside &&
      x >= 16 &&
      y >= 16 &&
      x + point.width * v.zoom <= el.clientWidth - 16 &&
      y + point.height * v.zoom <= el.clientHeight - 16
    ) {
      redraw()
      return
    }
    const toX = el.clientWidth / 2 - (point.x + point.width / 2) * v.zoom,
      toY = el.clientHeight / 2 - (point.y + point.height / 2) * v.zoom
    if (paused || matchMedia('(prefers-reduced-motion: reduce)').matches) {
      v.x = toX
      v.y = toY
      camera.current = null
    } else camera.current = { fromX: v.x, fromY: v.y, toX, toY, elapsed: 0 }
    paintTransform()
    redraw()
  }
  useLayoutEffect(() => {
    initialized.current = false
    manual.current = false
    const el = viewport.current
    if (!el) return
    const resize = () => {
      if (!el.clientWidth || !el.clientHeight) return
      const previous = size.current
      size.current = { width: el.clientWidth, height: el.clientHeight }
      if (!initialized.current || !manual.current) center()
      else {
        stopFollowing()
        view.current.x += (el.clientWidth - previous.width) / 2
        view.current.y += (el.clientHeight - previous.height) / 2
        paintTransform()
        redraw()
      }
    }
    resize()
    const observer = new ResizeObserver(resize)
    observer.observe(el)
    return () => observer.disconnect()
  }, [layout])
  useEffect(() => {
    locate(true)
    redraw()
  }, [event?.id, related, activeIds])
  useEffect(() => {
    const el = viewport.current
    if (!el) return
    const wheel = (event: WheelEvent) => {
      event.preventDefault()
      const delta =
        event.deltaY * (event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? el.clientHeight : 1)
      zoomAt(view.current.zoom * Math.exp(-delta * 0.0025), { x: event.clientX, y: event.clientY })
    }
    const hidden = () => {
      if (document.hidden) stopFollowing()
    }
    el.addEventListener('wheel', wheel, { passive: false })
    document.addEventListener('visibilitychange', hidden)
    return () => {
      el.removeEventListener('wheel', wheel)
      document.removeEventListener('visibilitychange', hidden)
    }
  }, [])
  const startPointer = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return
    stopFollowing()
    manual.current = true
    skipClick.current = false
    const capture = (e.target as HTMLElement).closest('button') ?? e.currentTarget
    capture.setPointerCapture(e.pointerId)
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY })
    if (pointers.current.size === 2) {
      const [a, b] = [...pointers.current.values()] as [
          { x: number; y: number },
          { x: number; y: number }
        ],
        rect = e.currentTarget.getBoundingClientRect()
      pinch.current = {
        distance: Math.max(1, Math.hypot(a.x - b.x, a.y - b.y)),
        zoom: view.current.zoom,
        worldX: ((a.x + b.x) / 2 - rect.left - view.current.x) / view.current.zoom,
        worldY: ((a.y + b.y) / 2 - rect.top - view.current.y) / view.current.zoom
      }
      skipClick.current = true
      return
    }
    panGesture.current = {
      id: e.pointerId,
      x: e.clientX,
      y: e.clientY,
      left: view.current.x,
      top: view.current.y,
      moved: false
    }
  }
  const movePointer = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!pointers.current.has(e.pointerId)) return
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY })
    if (pinch.current && pointers.current.size === 2) {
      const [a, b] = [...pointers.current.values()] as [
          { x: number; y: number },
          { x: number; y: number }
        ],
        p = pinch.current,
        rect = e.currentTarget.getBoundingClientRect(),
        next = Math.max(0.1, Math.min(4, (p.zoom * Math.hypot(a.x - b.x, a.y - b.y)) / p.distance))
      view.current = {
        x: (a.x + b.x) / 2 - rect.left - p.worldX * next,
        y: (a.y + b.y) / 2 - rect.top - p.worldY * next,
        zoom: next
      }
      setZoom(next)
    } else {
      const p = panGesture.current
      if (!p || p.id !== e.pointerId) return
      const dx = e.clientX - p.x,
        dy = e.clientY - p.y
      if (!p.moved && Math.hypot(dx, dy) < 4) return
      p.moved = true
      view.current.x = p.left + dx
      view.current.y = p.top + dy
    }
    e.currentTarget.dataset.dragging = 'true'
    paintTransform()
    redraw()
  }
  const endPointer = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!pointers.current.has(e.pointerId)) return
    if (panGesture.current?.moved || pinch.current) skipClick.current = true
    pointers.current.delete(e.pointerId)
    pinch.current = null
    const next = [...pointers.current.entries()][0]
    panGesture.current = next
      ? {
          id: next[0],
          x: next[1].x,
          y: next[1].y,
          left: view.current.x,
          top: view.current.y,
          moved: true
        }
      : null
    e.currentTarget.dataset.dragging = 'false'
  }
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
            disabled={zoom <= 0.1}
            onClick={() => zoomAt(view.current.zoom - 0.1)}
          >
            −
          </button>
          <input
            type="range"
            aria-label="拓扑缩放"
            min="10"
            max="400"
            step="1"
            value={Math.round(zoom * 100)}
            onChange={(e) => zoomAt(Number(e.target.value) / 100)}
          />
          <output>{Math.round(zoom * 100)}%</output>
          <button
            className="icon-btn"
            aria-label="放大拓扑"
            disabled={zoom >= 4}
            onClick={() => zoomAt(view.current.zoom + 0.1)}
          >
            +
          </button>
          <button className="text-link trace-locate" onClick={() => locate()}>
            定位焦点
          </button>
          <button className="text-link trace-fit" onClick={() => center()}>
            居中全览
          </button>
          <button className="text-link trace-reset" onClick={() => center(1)}>
            100%
          </button>
        </div>
      </div>
      <div className="trace-columnbar">
        <div ref={labels} className="trace-layers">
          {traceColumns.map((label, i) => (
            <span key={label}>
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
          aria-label="自由拓扑画布，拖动平移，滚轮缩放，双指捏合，Home 居中全览，0 恢复比例"
          onPointerDown={startPointer}
          onPointerMove={movePointer}
          onPointerUp={endPointer}
          onPointerCancel={endPointer}
          onLostPointerCapture={endPointer}
          onClickCapture={(e) => {
            if (skipClick.current && e.detail > 0) {
              e.preventDefault()
              e.stopPropagation()
            }
            skipClick.current = false
          }}
          onKeyDown={(e) => {
            if (e.target !== e.currentTarget) return
            if (
              [
                'ArrowLeft',
                'ArrowRight',
                'ArrowUp',
                'ArrowDown',
                'Home',
                '0',
                '+',
                '=',
                '-'
              ].includes(e.key)
            ) {
              e.preventDefault()
              stopFollowing()
              manual.current = true
              if (e.key === 'Home') center()
              else if (e.key === '0') center(1)
              else if (e.key === '+' || e.key === '=') zoomAt(view.current.zoom + 0.1)
              else if (e.key === '-') zoomAt(view.current.zoom - 0.1)
              else {
                view.current.x += e.key === 'ArrowLeft' ? 60 : e.key === 'ArrowRight' ? -60 : 0
                view.current.y += e.key === 'ArrowUp' ? 60 : e.key === 'ArrowDown' ? -60 : 0
                paintTransform()
                redraw()
              }
            }
          }}
        >
          <div className="trace-world">
            <div
              ref={world}
              className="trace-world-content"
              style={{ width: layout.width, height: layout.height }}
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
                    onFocus={(event) => {
                      if (event.currentTarget.matches(':focus-visible') && viewport.current) {
                        stopFollowing()
                        manual.current = true
                        view.current.x =
                          viewport.current.clientWidth / 2 - (p.x + p.width / 2) * view.current.zoom
                        view.current.y =
                          viewport.current.clientHeight / 2 -
                          (p.y + p.height / 2) * view.current.zoom
                        paintTransform()
                        redraw()
                      }
                    }}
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
        <span>拖动平移 · 滚轮缩放 · 双指捏合</span>
      </div>
    </div>
  )
}
