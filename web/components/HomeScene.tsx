import { useRef } from 'react'
import { useCanvasScene } from '../vendor/aihot/useCanvasScene.js'

const TAU = Math.PI * 2
const mesh = Array.from({ length: 64 }, (_, i) => {
  const a = i * 2.39996,
    y = 1 - (2 * (i + 0.5)) / 64,
    r = Math.sqrt(1 - y * y)
  return { x: r * Math.cos(a), y, z: r * Math.sin(a) }
})
const connections = mesh.flatMap((a, i) =>
  mesh
    .slice(i + 1)
    .flatMap((b, j) => (Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z) < 0.53 ? [[i, i + j + 1]] : []))
)

/** Relationship illustration, not a live topology or a sample of recorded events. */
export function HomeScene({ paused }: { paused: boolean }) {
  const canvas = useRef<HTMLCanvasElement>(null),
    pointer = useRef({ x: 0, y: 0 }),
    view = useRef({ x: 0, y: 0 }),
    phase = useRef(0)
  useCanvasScene(canvas, paused, ({ ctx, width: w, height: h, dt, moving, colors }) => {
    if (moving) {
      phase.current += dt
      const ease = 1 - Math.exp(-dt * 5)
      view.current.x += (pointer.current.x - view.current.x) * ease
      view.current.y += (pointer.current.y - view.current.y) * ease
    }
    const t = phase.current,
      scale = Math.min(w, h) * 0.235,
      cx = w * 0.5,
      cy = h * 0.5,
      accent = colors.accent!,
      yaw = t * 0.075 + view.current.x * 0.24,
      pitch = 0.32 + view.current.y * 0.12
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
    const dot = (x: number, y: number, radius: number, tone: string, alpha = 1) => {
      ctx.globalAlpha = alpha
      ctx.fillStyle = tone
      ctx.beginPath()
      ctx.arc(x, y, radius, 0, TAU)
      ctx.fill()
    }
    const arc = (r: number, a: number, length: number, tone: string, alpha: number, width = 1) => {
      ctx.globalAlpha = alpha
      ctx.strokeStyle = tone
      ctx.lineWidth = width
      ctx.beginPath()
      ctx.arc(cx, cy, r, a, a + length)
      ctx.stroke()
    }
    const glow = ctx.createRadialGradient(cx, cy, 0, cx, cy, scale * 2.1)
    glow.addColorStop(0, accent + '24')
    glow.addColorStop(0.6, accent + '0b')
    glow.addColorStop(1, 'transparent')
    ctx.fillStyle = glow
    ctx.fillRect(0, 0, w, h)

    // Sparse circuit substrate and an isometric base establish several planes of depth.
    for (let y = 28; y < h - 20; y += 24)
      for (let x = 14; x < w; x += 24) dot(x, y, 0.65, accent, 0.13)
    for (let i = -4; i <= 4; i++) {
      path(
        [
          { x: cx + i * w * 0.025, y: h * 0.72 },
          { x: cx + i * w * 0.115, y: h * 0.93 }
        ],
        accent,
        0.07
      )
    }
    for (const f of [0.74, 0.79, 0.85, 0.93])
      path(
        [
          { x: w * (0.5 - (f - 0.67) * 1.4), y: h * f },
          { x: w * (0.5 + (f - 0.67) * 1.4), y: h * f }
        ],
        accent,
        0.07
      )

    const tones = [accent, colors['code-title']!, colors.ok!, colors.amber!]
    // Fixed endpoints match the four DOM module slots at every viewport size.
    for (let i = 0; i < 4; i++) {
      const sx = i % 2 ? 1 : -1,
        sy = i > 1 ? 1 : -1,
        start = { x: cx + sx * scale * 0.64, y: cy + sy * scale * 0.72 },
        end = { x: w * (sx > 0 ? 0.78 : 0.22), y: h * (sy > 0 ? 0.75 : 0.25) },
        control = { x: end.x, y: start.y },
        point = (p: number) => ({
          x: (1 - p) ** 2 * start.x + 2 * (1 - p) * p * control.x + p * p * end.x,
          y: (1 - p) ** 2 * start.y + 2 * (1 - p) * p * control.y + p * p * end.y
        }),
        tone = tones[i]!
      path(
        Array.from({ length: 33 }, (_, j) => point(j / 32)),
        tone,
        0.3
      )
      for (let j = 0; j < 2; j++) {
        const p = (t * 0.12 + i * 0.23 + j * 0.5) % 1
        path(
          Array.from({ length: 12 }, (_, k) => point(Math.max(0, p - k * 0.007))),
          tone,
          0.75,
          1.6
        )
        const head = point(p)
        dot(head.x, head.y, 2, tone, 0.95)
      }
      dot(start.x, start.y, 2.4, tone, 0.8)
    }

    // The old meridian globe remains as a quiet inner layer of the trace core.
    for (let lat = -3; lat <= 3; lat++) {
      const phi = (lat * Math.PI) / 10
      path(
        Array.from({ length: 65 }, (_, i) => {
          const a = (i / 64) * TAU
          return project(Math.cos(phi) * Math.cos(a), Math.sin(phi), Math.cos(phi) * Math.sin(a))
        }),
        accent,
        0.12
      )
    }
    for (let lon = 0; lon < 12; lon++) {
      const a = (lon * Math.PI) / 6
      path(
        Array.from({ length: 49 }, (_, i) => {
          const phi = -Math.PI / 2 + (i / 48) * Math.PI
          return project(Math.cos(phi) * Math.cos(a), Math.sin(phi), Math.cos(phi) * Math.sin(a))
        }),
        accent,
        0.1
      )
    }
    const points = mesh.map((p) => project(p.x, p.y, p.z))
    for (const [a, b] of connections) {
      const p = points[a!]!,
        q = points[b!]!
      path([p, q], accent, p.depth < 0 && q.depth < 0 ? 0.28 : 0.07)
    }
    for (const [i, p] of points.entries())
      dot(
        p.x,
        p.y,
        p.depth < 0 ? 1.8 : 0.8,
        i % 11 ? accent : colors['code-title']!,
        p.depth < 0 ? 0.7 : 0.2
      )

    // Segmented instrument rings, travelling markers and the clipped sweep share one clock.
    arc(scale * 1.24, 0, TAU, accent, 0.15)
    for (let i = 0; i < 72; i++) {
      const a = (i / 72) * TAU,
        r = scale * 1.32
      path(
        [
          { x: cx + Math.cos(a) * r, y: cy + Math.sin(a) * r },
          {
            x: cx + Math.cos(a) * (r + (i % 6 ? 3 : 7)),
            y: cy + Math.sin(a) * (r + (i % 6 ? 3 : 7))
          }
        ],
        accent,
        i % 6 ? 0.14 : 0.5
      )
    }
    for (let i = 0; i < 3; i++) {
      const a = -t * 0.12 + (i * TAU) / 3
      arc(scale * 1.17, a, 0.65, tones[i]!, 0.8, 2)
      arc(scale * 1.42, t * 0.08 + (i * TAU) / 3, 0.25, accent, 0.4)
      dot(cx + Math.cos(a) * scale * 1.17, cy + Math.sin(a) * scale * 1.17, 2.6, tones[i]!)
    }
    ctx.save()
    ctx.beginPath()
    ctx.arc(cx, cy, scale * 1.05, 0, TAU)
    ctx.clip()
    const scanY = cy - scale + ((t * 0.14 + 0.2) % 1) * scale * 2,
      scan = ctx.createLinearGradient(0, scanY - scale * 0.3, 0, scanY)
    scan.addColorStop(0, 'transparent')
    scan.addColorStop(1, accent + '22')
    ctx.globalAlpha = 1
    ctx.fillStyle = scan
    ctx.fillRect(cx - scale * 1.1, scanY - scale * 0.3, scale * 2.2, scale * 0.3)
    path(
      [
        { x: cx - scale * 1.1, y: scanY },
        { x: cx + scale * 1.1, y: scanY }
      ],
      accent,
      0.35
    )
    ctx.restore()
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
