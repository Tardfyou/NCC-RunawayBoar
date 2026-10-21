import { useEffect, useMemo, useRef, useState } from 'react'
import { useCanvasScene, type SceneFrame } from '../vendor/aihot/useCanvasScene.js'
import {
  dimensionColors,
  dimensionNames,
  representative,
  type GalaxyGroup
} from './observatory-data.js'
import { prng } from '../vendor/aihot/random.js'
import type { ReportNode } from '../../src/report/report.js'

interface Hit {
  x: number
  y: number
  group: GalaxyGroup
}
export function Galaxy({
  groups,
  activeEvent,
  paused,
  onPick,
  onInspect
}: {
  groups: GalaxyGroup[]
  activeEvent: string | null
  paused: boolean
  onPick?(node: ReportNode): void
  onInspect(node: ReportNode): void
}) {
  const canvas = useRef<HTMLCanvasElement>(null),
    camera = useRef({ yaw: -0.4, pitch: 0.56, drag: false }),
    hits = useRef<Hit[]>([])
  const [selected, setSelected] = useState(''),
    [hover, setHover] = useState<string | null>(null)
  const active =
    groups.find((group) => group.id === selected) ??
    groups.find((group) => group.nodes.some((node) => node.id === activeEvent)) ??
    groups[0]
  const geometry = useMemo(
    () =>
      groups.map((group) => {
        const peers = groups.filter((other) => other.arm === group.arm),
          index = peers.indexOf(group),
          t = (index + 0.6) / (peers.length + 0.5)
        const angle = (group.arm * Math.PI * 2) / 3 + t * 4.9,
          radius = 30 + t * 280
        const random = prng(
          [...group.id].reduce((value, char) => value * 31 + char.charCodeAt(0), 17)
        )
        const particles = Array.from({ length: Math.min(180, group.nodes.length) }, () => {
          const a = angle + (random() + random() - 1) * 0.2,
            r = radius + (random() + random() - 1) * 32
          return { x: Math.cos(a) * r, y: Math.sin(a) * r, z: (random() - 0.5) * 20 }
        })
        const palette =
          group.arm === 1
            ? group.label.includes('阻断')
              ? 'hot'
              : group.label.includes('确认')
                ? 'amber'
                : 'ok'
            : ['accent', 'code-title', 'ok', 'amber'][index % 4]!
        return {
          group,
          angle,
          radius,
          height: Math.min(150, 24 + Math.sqrt(group.count) * 4),
          particles,
          palette
        }
      }),
    [groups]
  )
  const paint = ({ ctx, width: w, height: h, dt, time, moving, colors }: SceneFrame) => {
    if (moving && !camera.current.drag && !hover) camera.current.yaw += dt * 0.035
    const { yaw, pitch } = camera.current,
      scale = Math.min(w < 600 ? w * 0.43 : w * 0.35, h * 0.68) / 320,
      cx = w * (w < 600 ? 0.5 : 0.6),
      cy = h * 0.59
    const project = (x: number, y: number, z = 0) => {
      const rx = x * Math.cos(yaw) - y * Math.sin(yaw),
        ry = x * Math.sin(yaw) + y * Math.cos(yaw)
      const depth = ry * Math.cos(pitch) + z * Math.sin(pitch),
        perspective = 900 / (900 + depth * 0.3)
      return {
        x: cx + rx * scale * perspective,
        y: cy + (ry * Math.sin(pitch) - z * Math.cos(pitch)) * scale * perspective,
        depth
      }
    }
    const line = (
      points: { x: number; y: number }[],
      color: string,
      alpha: number,
      dashed = false
    ) => {
      ctx.beginPath()
      points.forEach((point, i) =>
        i ? ctx.lineTo(point.x, point.y) : ctx.moveTo(point.x, point.y)
      )
      ctx.strokeStyle = color
      ctx.globalAlpha = alpha
      ctx.lineWidth = 1
      ctx.setLineDash(dashed ? [2, 8] : [])
      ctx.stroke()
      ctx.setLineDash([])
    }
    for (const radius of [80, 160, 240, 320])
      line(
        Array.from({ length: 97 }, (_, i) => {
          const a = (i / 96) * Math.PI * 2
          return project(Math.cos(a) * radius, Math.sin(a) * radius)
        }),
        colors.line!,
        1
      )
    for (let i = 0; i < 64; i++) {
      const a = (i / 64) * Math.PI * 2
      line(
        [
          project(Math.cos(a) * 328, Math.sin(a) * 328),
          project(Math.cos(a) * 335, Math.sin(a) * 335)
        ],
        colors['ink-4']!,
        0.25
      )
    }
    for (const arm of [0, 1, 2])
      line(
        Array.from({ length: 64 }, (_, i) => {
          const t = i / 63,
            a = (arm * Math.PI * 2) / 3 + t * 4.9,
            r = 30 + t * 280
          return project(Math.cos(a) * r, Math.sin(a) * r)
        }),
        colors[dimensionColors[arm]!]!,
        0.25
      )
    const projected = geometry
      .map((item) => ({
        ...item,
        base: project(Math.cos(item.angle) * item.radius, Math.sin(item.angle) * item.radius),
        tip: project(
          Math.cos(item.angle) * item.radius,
          Math.sin(item.angle) * item.radius,
          item.height
        )
      }))
      .sort((a, b) => b.tip.depth - a.tip.depth)
    hits.current = []
    for (const item of projected) {
      const color = colors[item.palette]!,
        emphasized = item.group.id === active?.id || item.group.id === hover
      for (const [i, particle] of item.particles.entries()) {
        const p = project(particle.x, particle.y, particle.z)
        ctx.globalAlpha = 0.25 + (i % 4) * 0.08
        ctx.fillStyle = color
        ctx.beginPath()
        ctx.arc(p.x, p.y, 0.65 + (i % 3) * 0.25, 0, Math.PI * 2)
        ctx.fill()
      }
      line([item.base, item.tip], color, emphasized ? 0.9 : 0.3)
      ctx.globalAlpha = 1
      ctx.fillStyle = colors.surface!
      ctx.strokeStyle = color
      ctx.lineWidth = emphasized ? 2 : 1
      ctx.beginPath()
      ctx.arc(item.tip.x, item.tip.y, emphasized ? 6 : 3.4, 0, Math.PI * 2)
      ctx.fill()
      ctx.stroke()
      if (emphasized) {
        const phase = moving ? (time % 2) / 2 : 0.35
        ctx.globalAlpha = (1 - phase) * 0.45
        ctx.beginPath()
        ctx.arc(item.tip.x, item.tip.y, 8 + phase * 16, 0, Math.PI * 2)
        ctx.stroke()
      }
      hits.current.push({ x: item.tip.x, y: item.tip.y, group: item.group })
    }
    for (const arm of [0, 1, 2]) {
      const a = (arm * Math.PI * 2) / 3 + 4.95,
        p = project(Math.cos(a) * 345, Math.sin(a) * 345, 40)
      ctx.globalAlpha = 0.9
      ctx.fillStyle = colors[dimensionColors[arm]!]!
      ctx.font = '600 12px system-ui'
      ctx.textAlign = 'center'
      ctx.fillText(dimensionNames[arm]!, Math.max(45, Math.min(w - 45, p.x)), Math.max(20, p.y))
    }
    ctx.globalAlpha = 1
    if (canvas.current) canvas.current.dataset.camera = `${yaw.toFixed(4)},${pitch.toFixed(4)}`
  }
  const redraw = useCanvasScene(canvas, paused, paint)
  useEffect(redraw, [redraw, active?.id, hover, groups])
  const pointer = useRef<{ x: number; y: number; distance: number } | null>(null)
  const nearest = (x: number, y: number) =>
    hits.current.reduce<Hit | undefined>(
      (best, hit) =>
        Math.hypot(hit.x - x, hit.y - y) < 12 &&
        (!best || Math.hypot(hit.x - x, hit.y - y) < Math.hypot(best.x - x, best.y - y))
          ? hit
          : best,
      undefined
    )
  return (
    <div className="galaxy-stage">
      <div className="galaxy-caption">
        <span>02 / 立体证据星图</span>
        <span>拖动旋转 · 点选节点</span>
      </div>
      <canvas
        ref={canvas}
        className="galaxy-canvas"
        aria-label="立体证据星图，方向键旋转，Home 复位，Enter 查看选中证据"
        tabIndex={0}
        onPointerDown={(event) => {
          if (!event.isPrimary || event.button !== 0) return
          event.currentTarget.setPointerCapture(event.pointerId)
          pointer.current = { x: event.clientX, y: event.clientY, distance: 0 }
          camera.current.drag = true
        }}
        onPointerMove={(event) => {
          if (pointer.current) {
            const dx = event.clientX - pointer.current.x,
              dy = event.clientY - pointer.current.y
            camera.current.yaw += dx * 0.008
            camera.current.pitch = Math.max(0.2, Math.min(1.2, camera.current.pitch + dy * 0.005))
            pointer.current.distance += Math.abs(dx) + Math.abs(dy)
            pointer.current.x = event.clientX
            pointer.current.y = event.clientY
            redraw()
          } else {
            const box = event.currentTarget.getBoundingClientRect(),
              hit = nearest(event.clientX - box.left, event.clientY - box.top)
            setHover(hit?.group.id ?? null)
            event.currentTarget.style.cursor = hit ? 'pointer' : 'grab'
            event.currentTarget.title = hit
              ? `${hit.group.label} · ${hit.group.count} 条记录`
              : '拖动旋转证据星图'
          }
        }}
        onPointerUp={(event) => {
          if (pointer.current && pointer.current.distance < 6) {
            const box = event.currentTarget.getBoundingClientRect(),
              hit = nearest(event.clientX - box.left, event.clientY - box.top)
            if (hit) {
              setSelected(hit.group.id)
              onPick?.(representative(hit.group))
            }
          }
          pointer.current = null
          camera.current.drag = false
          redraw()
        }}
        onPointerCancel={() => {
          pointer.current = null
          camera.current.drag = false
        }}
        onPointerLeave={() => setHover(null)}
        onKeyDown={(event) => {
          if (
            ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'Enter'].includes(event.key)
          ) {
            event.preventDefault()
            if (event.key === 'Home') camera.current = { yaw: -0.4, pitch: 0.56, drag: false }
            else if (event.key === 'Enter') {
              if (active) onInspect(representative(active))
            } else if (event.key === 'ArrowLeft' || event.key === 'ArrowRight')
              camera.current.yaw += (event.key === 'ArrowLeft' ? -1 : 1) * 0.15
            else
              camera.current.pitch = Math.max(
                0.2,
                Math.min(1.2, camera.current.pitch + (event.key === 'ArrowUp' ? 0.1 : -0.1))
              )
            redraw()
          }
        }}
      />
      <div className="galaxy-access">
        <select
          aria-label="选择星图节点"
          value={active?.id ?? ''}
          onChange={(event) => {
            setSelected(event.target.value)
            const group = groups.find((group) => group.id === event.target.value)
            if (group) onPick?.(representative(group))
          }}
        >
          {groups.map((group) => (
            <option value={group.id} key={group.id}>
              {dimensionNames[group.arm]} · {group.label} · {group.count}
            </option>
          ))}
        </select>
        <button
          className="text-link"
          disabled={!active}
          onClick={() => active && onInspect(representative(active))}
        >
          查看选中证据 ↗
        </button>
        <button
          className="text-link"
          onClick={() => {
            camera.current = { yaw: -0.4, pitch: 0.56, drag: false }
            redraw()
          }}
        >
          复位视角
        </button>
      </div>
    </div>
  )
}
