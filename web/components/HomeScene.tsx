import { useRef } from 'react'
import { useCanvasScene } from '../vendor/aihot/useCanvasScene.js'
/** Decorative field geometry. Operational counts and evidence are rendered separately in DOM. */
export function HomeScene({ paused }: { paused: boolean }) {
  const canvas = useRef<HTMLCanvasElement>(null),
    pointer = useRef({ x: 0, y: 0 }),
    phase = useRef(0)
  useCanvasScene(canvas, paused, ({ ctx, width: w, height: h, dt, moving, colors }) => {
    if (moving) phase.current += dt
    const t = phase.current,
      scale = Math.min(w, h) / 2.65,
      cx = w * 0.5,
      cy = h * 0.48
    const yaw = t * 0.09 + pointer.current.x * 0.16,
      pitch = 0.32 + pointer.current.y * 0.08
    const project = (x: number, y: number, z: number) => {
      const xx = x * Math.cos(yaw) - z * Math.sin(yaw),
        zz = x * Math.sin(yaw) + z * Math.cos(yaw),
        yy = y * Math.cos(pitch) - zz * Math.sin(pitch),
        depth = y * Math.sin(pitch) + zz * Math.cos(pitch),
        p = 3.8 / (3.8 + depth)
      return { x: cx + xx * scale * p, y: cy + yy * scale * p, depth }
    }
    const path = (points: { x: number; y: number }[], tone: string, alpha: number, width = 1) => {
      ctx.globalAlpha = alpha
      ctx.strokeStyle = tone
      ctx.lineWidth = width
      ctx.beginPath()
      points.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)))
      ctx.stroke()
    }
    const glow = ctx.createRadialGradient(cx, cy, 0, cx, cy, scale * 1.3)
    glow.addColorStop(0, colors.accent! + '20')
    glow.addColorStop(0.55, colors.accent! + '08')
    glow.addColorStop(1, 'transparent')
    ctx.fillStyle = glow
    ctx.fillRect(0, 0, w, h)
    for (let lat = -4; lat <= 4; lat++) {
      const phi = (lat * Math.PI) / 12
      path(
        Array.from({ length: 97 }, (_, i) => {
          const a = (i / 96) * Math.PI * 2
          return project(Math.cos(phi) * Math.cos(a), Math.sin(phi), Math.cos(phi) * Math.sin(a))
        }),
        colors.accent!,
        0.16
      )
    }
    for (let lon = 0; lon < 18; lon++) {
      const a = (lon * Math.PI) / 9
      path(
        Array.from({ length: 65 }, (_, i) => {
          const phi = -Math.PI / 2 + (i / 64) * Math.PI
          return project(Math.cos(phi) * Math.cos(a), Math.sin(phi), Math.cos(phi) * Math.sin(a))
        }),
        colors.accent!,
        lon % 3 === 0 ? 0.24 : 0.1
      )
    }
    for (let orbit = 0; orbit < 3; orbit++) {
      const tilt = [0.28, -0.65, 0.9][orbit]!,
        radius = 1.14 + orbit * 0.07,
        tone = [colors.accent!, colors['code-title']!, colors['ink-3']!][orbit]!
      const point = (a: number) =>
        project(
          Math.cos(a) * radius,
          Math.sin(a) * Math.sin(tilt) * radius,
          Math.sin(a) * Math.cos(tilt) * radius
        )
      path(
        Array.from({ length: 121 }, (_, i) => point((i / 120) * Math.PI * 2)),
        tone,
        orbit === 1 ? 0.5 : 0.32
      )
      const a = t * (orbit === 1 ? -0.25 : 0.19) + orbit * 2,
        p = point(a)
      ctx.globalAlpha = 0.9
      ctx.shadowColor = tone
      ctx.shadowBlur = 14
      ctx.fillStyle = tone
      ctx.beginPath()
      ctx.arc(p.x, p.y, 3, 0, Math.PI * 2)
      ctx.fill()
      ctx.shadowBlur = 0
    }
    // Front-facing meridian intersections create depth; they are decoration, not event samples.
    for (let i = 0; i < 48; i++) {
      const a = i * 2.39996,
        y = 1 - (2 * (i + 0.5)) / 48,
        r = Math.sqrt(1 - y * y),
        p = project(r * Math.cos(a), y, r * Math.sin(a))
      if (p.depth > 0.2) continue
      ctx.globalAlpha = 0.45 + Math.sin(t * 0.6 + i) * 0.12
      ctx.fillStyle = colors.accent!
      ctx.beginPath()
      ctx.arc(p.x, p.y, 1.2, 0, Math.PI * 2)
      ctx.fill()
    }
    ctx.globalAlpha = 1
    if (canvas.current) canvas.current.dataset.phase = t.toFixed(3)
  })
  return (
    <canvas
      ref={canvas}
      className="home-scene-canvas"
      aria-hidden="true"
      onPointerMove={(e) => {
        const r = e.currentTarget.getBoundingClientRect()
        pointer.current = {
          x: (e.clientX - r.left) / r.width - 0.5,
          y: (e.clientY - r.top) / r.height - 0.5
        }
      }}
      onPointerLeave={() => {
        pointer.current = { x: 0, y: 0 }
      }}
    />
  )
}
