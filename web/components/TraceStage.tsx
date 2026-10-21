import { useEffect, useMemo, useRef } from 'react'
import type { ReportNode } from '../../src/report/report.js'
import { useCanvasScene, type SceneFrame } from '../vendor/aihot/useCanvasScene.js'
import { cubicOut } from '../vendor/d3-ease/cubic.js'
import type { MissionNode, MissionScene } from './mission-data.js'
interface Point {
  x: number
  y: number
  z: number
  node: MissionNode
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
    camera = useRef({
      yaw: 0.06,
      pitch: 0.1,
      targetYaw: 0.06,
      targetPitch: 0.1,
      zoom: 1,
      drag: false,
      vx: 0,
      vy: 0
    }),
    hits = useRef<{ x: number; y: number; node: MissionNode }[]>([]),
    intro = useRef(0),
    introStarted = useRef<number | null>(null)
  const positions = useMemo(() => {
    const kinds = ['source', 'model', 'agent', 'call', 'impact'] as const
    return scene.nodes.map((node) => {
      const peers = scene.nodes.filter((item) => item.kind === node.kind),
        index = peers.indexOf(node)
      const x = { source: -390, model: -125, agent: -125, call: 145, impact: 410 }[node.kind]
      const step =
        node.kind === 'source'
          ? Math.min(72, 440 / Math.max(1, peers.length - 1))
          : Math.min(112, 420 / Math.max(1, peers.length - 1))
      const y =
        node.kind === 'model'
          ? -85
          : node.kind === 'agent'
            ? 80 + index * 85
            : (index - (peers.length - 1) / 2) * step
      return { x, y, z: Math.sin(index * 1.9 + kinds.indexOf(node.kind)) * 30, node }
    })
  }, [scene])
  const draw = ({ ctx, width: w, height: h, time, dt, moving, colors }: SceneFrame) => {
    const c = camera.current
    if (!c.drag && moving) {
      c.targetYaw += c.vx * dt
      c.targetPitch += c.vy * dt
      c.vx *= Math.exp(-dt * 7)
      c.vy *= Math.exp(-dt * 7)
    }
    c.targetYaw = Math.max(-0.65, Math.min(0.65, c.targetYaw))
    c.targetPitch = Math.max(-0.4, Math.min(0.5, c.targetPitch))
    const follow = moving ? 1 - Math.exp(-dt * 10) : 1
    c.yaw += (c.targetYaw - c.yaw) * follow
    c.pitch += (c.targetPitch - c.pitch) * follow
    if (introStarted.current === null) introStarted.current = performance.now()
    intro.current = moving ? Math.min(1, (performance.now() - introStarted.current) / 650) : 1
    const reveal = cubicOut(intro.current),
      scale = Math.min(w / 1110, h / 620) * c.zoom * (0.94 + 0.06 * reveal),
      cx = w / 2,
      cy = h / 2
    const project = (p: { x: number; y: number; z: number }) => {
      const x = p.x * Math.cos(c.yaw) + p.z * Math.sin(c.yaw),
        z = -p.x * Math.sin(c.yaw) + p.z * Math.cos(c.yaw),
        y = p.y * Math.cos(c.pitch) - z * Math.sin(c.pitch),
        depth = p.y * Math.sin(c.pitch) + z * Math.cos(c.pitch),
        perspective = 1000 / (1000 + depth)
      return { x: cx + x * scale * perspective, y: cy + y * scale * perspective, depth }
    }
    const color = (node: MissionNode) =>
      node.state === 'deny' || node.state === 'blocked' || node.state === 'positive'
        ? colors.hot!
        : node.state === 'ask'
          ? colors.amber!
          : node.kind === 'model' || node.kind === 'agent'
            ? colors['code-title']!
            : node.kind === 'impact'
              ? node.state === 'completed'
                ? colors.ok!
                : colors['ink-3']!
              : colors.accent!
    // Projected grid and floor rings give depth without adding data nodes.
    ctx.lineWidth = 0.6
    ctx.strokeStyle = colors.line!
    ctx.globalAlpha = 0.48
    for (let x = -520; x <= 520; x += 65) {
      ctx.beginPath()
      const a = project({ x, y: -270, z: -60 }),
        b = project({ x, y: 270, z: -60 })
      ctx.moveTo(a.x, a.y)
      ctx.lineTo(b.x, b.y)
      ctx.stroke()
    }
    for (let y = -260; y <= 260; y += 65) {
      ctx.beginPath()
      const a = project({ x: -520, y, z: -60 }),
        b = project({ x: 520, y, z: -60 })
      ctx.moveTo(a.x, a.y)
      ctx.lineTo(b.x, b.y)
      ctx.stroke()
    }
    const projected = positions.map((p) => ({ ...p, ...project(p) })),
      byId = new Map(projected.map((p) => [p.node.id, p]))
    const isActive = (node: MissionNode) => node.events.some((n) => n.id === event?.id)
    for (const [index, edge] of scene.links.entries()) {
      const a = byId.get(edge.from),
        b = byId.get(edge.to)
      if (!a || !b) continue
      const active = isActive(a.node) || isActive(b.node),
        tone = active ? color(isActive(b.node) ? b.node : a.node) : colors.accent!
      const bend = Math.max(45, Math.abs(a.x - b.x) * 0.42),
        x1 = a.x + bend,
        x2 = b.x - bend
      ctx.beginPath()
      ctx.moveTo(a.x, a.y)
      ctx.bezierCurveTo(x1, a.y, x2, b.y, b.x, b.y)
      ctx.globalAlpha = (active ? 0.6 : 0.16) * reveal
      ctx.strokeStyle = tone
      ctx.lineWidth = active ? 1.6 : 0.75
      ctx.stroke()
      if (moving && active) {
        const t = (time * 0.24 + index * 0.19) % 1,
          u = 1 - t,
          px = u * u * u * a.x + 3 * u * u * t * x1 + 3 * u * t * t * x2 + t * t * t * b.x,
          py = u * u * u * a.y + 3 * u * u * t * a.y + 3 * u * t * t * b.y + t * t * t * b.y
        const glow = ctx.createRadialGradient(px, py, 0, px, py, 9)
        glow.addColorStop(0, tone)
        glow.addColorStop(1, 'transparent')
        ctx.globalAlpha = 0.85
        ctx.fillStyle = glow
        ctx.fillRect(px - 9, py - 9, 18, 18)
        ctx.fillStyle = colors.ink!
        ctx.beginPath()
        ctx.arc(px, py, 1.8, 0, Math.PI * 2)
        ctx.fill()
      }
    }
    hits.current = []
    for (const p of projected.sort((a, b) => b.depth - a.depth)) {
      const unit = w < 540 ? 0.64 : 1
      const node = p.node,
        active = isActive(node),
        tone = color(node),
        size =
          node.kind === 'call'
            ? 24 * unit
            : node.kind === 'agent' || node.kind === 'model'
              ? 22
              : node.kind === 'source'
                ? 8
                : 12
      ctx.globalAlpha = reveal
      if (active) {
        const glow = ctx.createRadialGradient(p.x, p.y, 2, p.x, p.y, 70)
        glow.addColorStop(0, tone + '30')
        glow.addColorStop(1, 'transparent')
        ctx.fillStyle = glow
        ctx.fillRect(p.x - 70, p.y - 70, 140, 140)
        const pulse = moving ? (time * 0.55) % 1 : 0.35
        ctx.beginPath()
        ctx.arc(p.x, p.y, size + 10 + pulse * 17, 0, Math.PI * 2)
        ctx.globalAlpha = (1 - pulse) * 0.45
        ctx.strokeStyle = tone
        ctx.lineWidth = 1
        ctx.stroke()
      }
      for (let i = 0; i < Math.min(node.events.length, w < 540 ? 12 : 40); i++) {
        const angle = i * 2.39996,
          radius = (size + 9 + Math.sqrt(i) * 2.3) * unit
        ctx.globalAlpha = 0.24
        ctx.fillStyle = tone
        ctx.beginPath()
        ctx.arc(
          p.x + Math.cos(angle) * radius,
          p.y + Math.sin(angle) * radius * 0.62,
          0.7,
          0,
          Math.PI * 2
        )
        ctx.fill()
      }
      ctx.globalAlpha = reveal
      ctx.strokeStyle = tone
      ctx.fillStyle = colors.surface!
      ctx.lineWidth = active ? 2 : 1
      ctx.beginPath()
      if (node.kind === 'call') {
        ctx.roundRect(p.x - 37 * unit, p.y - 22 * unit, 74 * unit, 44 * unit, 12 * unit)
      } else if (node.kind === 'impact') {
        ctx.moveTo(p.x, p.y - 13)
        ctx.lineTo(p.x + 13, p.y)
        ctx.lineTo(p.x, p.y + 13)
        ctx.lineTo(p.x - 13, p.y)
        ctx.closePath()
      } else ctx.arc(p.x, p.y, size, 0, Math.PI * 2)
      ctx.fill()
      ctx.stroke()
      ctx.textAlign = 'center'
      ctx.textBaseline = 'middle'
      ctx.fillStyle = tone
      ctx.font = '600 11px system-ui'
      if (node.kind === 'call') {
        ctx.font = '600 ' + (w < 540 ? 8 : 10) + 'px system-ui'
        ctx.fillText(
          node.state === 'deny' ? 'DENY' : node.state === 'ask' ? 'ASK' : 'ALLOW',
          p.x,
          p.y - (w < 540 ? 0 : 7)
        )
        if (w >= 540) {
          ctx.font = '9px system-ui'
          ctx.fillText(node.label.slice(0, 10), p.x, p.y + 9)
        }
      } else if (node.kind === 'model' || node.kind === 'agent')
        ctx.fillText(node.kind === 'model' ? 'M' : 'A', p.x, p.y)
      else if (node.kind === 'source') {
        ctx.beginPath()
        ctx.arc(p.x, p.y, 2.5, 0, Math.PI * 2)
        ctx.fill()
      }
      if (node.kind !== 'call' && (w >= 540 || active)) {
        ctx.fillStyle = active ? colors.ink! : colors['ink-3']!
        ctx.font = (active ? '600 ' : '') + (w < 540 ? 9 : 11) + 'px system-ui'
        ctx.fillText(node.label.slice(0, 18), p.x, p.y + size + 16)
      }
      if (active && w >= 540) {
        ctx.font = '9px ui-monospace,monospace'
        ctx.globalAlpha = 0.55
        ctx.fillText(node.count + ' records', p.x, p.y + size + 31)
      }
      hits.current.push({ x: p.x, y: p.y, node })
    }
    ctx.globalAlpha = 1
    if (canvas.current) {
      canvas.current.dataset.camera = `${c.targetYaw.toFixed(3)},${c.targetPitch.toFixed(3)}`
      canvas.current.dataset.intro = intro.current.toFixed(2)
      canvas.current.dataset.nodes = String(scene.nodes.length)
      canvas.current.dataset.links = String(scene.links.length)
    }
  }
  const redraw = useCanvasScene(canvas, paused, draw)
  useEffect(() => {
    intro.current = 0
    introStarted.current = null
    redraw()
  }, [scene, redraw])
  useEffect(redraw, [event?.id, redraw])
  const pointer = useRef<{ x: number; y: number; distance: number } | null>(null)
  return (
    <>
      <canvas
        ref={canvas}
        className="trace-stage-canvas"
        tabIndex={0}
        aria-label="任务调用拓扑，拖动或方向键旋转，Home 复位"
        onPointerDown={(e) => {
          if (!e.isPrimary || e.button !== 0) return
          e.currentTarget.setPointerCapture(e.pointerId)
          pointer.current = { x: e.clientX, y: e.clientY, distance: 0 }
          camera.current.drag = true
          camera.current.vx = 0
          camera.current.vy = 0
        }}
        onPointerMove={(e) => {
          if (!pointer.current) return
          const dx = e.clientX - pointer.current.x,
            dy = e.clientY - pointer.current.y
          pointer.current.distance += Math.abs(dx) + Math.abs(dy)
          pointer.current.x = e.clientX
          pointer.current.y = e.clientY
          camera.current.targetYaw += dx * 0.003
          camera.current.targetPitch += dy * 0.003
          camera.current.vx = dx * 0.025
          camera.current.vy = dy * 0.025
          redraw()
        }}
        onPointerUp={(e) => {
          if (pointer.current && pointer.current.distance < 6) {
            const box = e.currentTarget.getBoundingClientRect(),
              x = e.clientX - box.left,
              y = e.clientY - box.top
            const hit = hits.current
              .filter((p) => Math.hypot(p.x - x, p.y - y) < 34)
              .sort((a, b) => Math.hypot(a.x - x, a.y - y) - Math.hypot(b.x - x, b.y - y))[0]
            if (hit) onPick(hit.node)
          }
          pointer.current = null
          camera.current.drag = false
          redraw()
        }}
        onPointerCancel={() => {
          pointer.current = null
          camera.current.drag = false
        }}
        onKeyDown={(e) => {
          if (['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home'].includes(e.key)) {
            e.preventDefault()
            if (e.key === 'Home')
              camera.current = {
                yaw: 0.06,
                pitch: 0.1,
                targetYaw: 0.06,
                targetPitch: 0.1,
                zoom: 1,
                drag: false,
                vx: 0,
                vy: 0
              }
            else if (e.key === 'ArrowLeft' || e.key === 'ArrowRight')
              camera.current.targetYaw += (e.key === 'ArrowLeft' ? -1 : 1) * 0.1
            else camera.current.targetPitch += (e.key === 'ArrowUp' ? -1 : 1) * 0.1
            redraw()
          }
        }}
      />
      <div className="trace-layers">
        <span>上下文来源</span>
        <span>模型 / Agent</span>
        <span>工具准入</span>
        <span>影响对象</span>
      </div>
      <div className="stage-tools">
        <button
          className="icon-btn"
          aria-label="缩小拓扑"
          onClick={() => {
            camera.current.zoom = Math.max(0.65, camera.current.zoom - 0.1)
            redraw()
          }}
        >
          −
        </button>
        <button
          className="icon-btn"
          aria-label="放大拓扑"
          onClick={() => {
            camera.current.zoom = Math.min(1.4, camera.current.zoom + 0.1)
            redraw()
          }}
        >
          +
        </button>
        <button
          className="text-link"
          onClick={() => {
            camera.current = {
              yaw: 0.06,
              pitch: 0.1,
              targetYaw: 0.06,
              targetPitch: 0.1,
              zoom: 1,
              drag: false,
              vx: 0,
              vy: 0
            }
            redraw()
          }}
        >
          复位镜头
        </button>
      </div>
    </>
  )
}
