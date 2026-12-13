import { useEffect, useRef } from 'react'
import { useCanvasScene } from '../vendor/aihot/useCanvasScene.js'

const tau = Math.PI * 2

// Two visual lanes describe separate calls. Particles do not represent new events.
export function OpeningFlow({ stage, paused }: { stage: number; paused: boolean }) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const redraw = useCanvasScene(canvas, paused, ({ ctx, width, height, time, colors }) => {
    const cx = width / 2, cy = height / 2
    const color = colors.accent!, warm = colors.amber!
    const radius = Math.min(width * 0.165, height * 0.345)
    const point = (x: number, y: number, r: number, tone: string, alpha: number) => {
      ctx.beginPath()
      ctx.arc(x, y, r, 0, tau)
      ctx.fillStyle = tone
      ctx.globalAlpha = alpha
      ctx.fill()
    }
    const arc = (r: number, a: number, length: number, opacity: number, weight = 1) => {
      ctx.beginPath()
      ctx.arc(cx, cy, r, a, a + length)
      ctx.lineWidth = weight
      ctx.strokeStyle = color
      ctx.globalAlpha = opacity
      ctx.stroke()
    }
    ctx.save()
    const glow = ctx.createRadialGradient(cx, cy, 0, cx, cy, radius * 1.55)
    glow.addColorStop(0, color + '35')
    glow.addColorStop(0.53, color + '13')
    glow.addColorStop(1, 'transparent')
    ctx.fillStyle = glow
    ctx.fillRect(0, 0, width, height)
    const dotSpace = width < 500 ? 14 : 20
    for (let x = cx % dotSpace; x < width; x += dotSpace)
      for (let y = cy % dotSpace; y < height; y += dotSpace)
        point(x, y, 0.7, colors['ink-3']!, 0.17)
    for (const lane of [-1, 1]) {
      const upper = lane === -1
      const tone = upper ? warm : color
      const intensity = upper === (stage !== 2) ? 1 : 0.54
      const y = cy + lane * height * 0.224
      const start = width * 0.135, end = width - start
      const curve = (p: number, offset: number) => {
        const t = Math.sin(Math.PI * p)
        return y - lane * t * t * (height * 0.095 + offset * 0.3) +
          offset * Math.sin(2 * Math.PI * p) * t
      }
      for (let ribbon = -12; ribbon <= 12; ribbon++) {
        const offset = ribbon * radius * 0.036
        ctx.lineWidth = ribbon === 0 ? 1.7 : 0.8
        ctx.strokeStyle = tone
        ctx.globalAlpha = (ribbon === 0 ? 0.8 : 0.24 - Math.abs(ribbon) * 0.011) * intensity
        ctx.beginPath()
        for (let j = 0; j <= 88; j++) {
          const p = j / 88
          ctx.lineTo(start + (end - start) * p, curve(p, offset))
        }
        ctx.stroke()
      }
      for (let j = 0; j < 22; j++) {
        const p = (time * (0.1 + 0.025 * (j % 4)) + j * 0.618) % 1
        const x = start + (end - start) * p
        const py = curve(p, Math.sin(j * 23) * radius * 0.33)
        point(x, py, j % 4 === 0 ? 2 : 1, tone, 0.82 * intensity)
        point(x, py, 5, tone, 0.09 * intensity)
      }
    }
    for (let i = 0; i < 120; i++) {
      const a = i * tau / 120
      const inner = (i % 10 ? 1.02 : 0.97) * radius
      ctx.beginPath()
      ctx.moveTo(cx + inner * Math.cos(a), cy + inner * Math.sin(a))
      ctx.lineTo(cx + 1.06 * radius * Math.cos(a), cy + 1.06 * radius * Math.sin(a))
      ctx.strokeStyle = color
      ctx.lineWidth = i % 10 ? 0.7 : 1.4
      ctx.globalAlpha = i % 10 ? 0.32 : 0.72
      ctx.stroke()
    }
    arc(radius * 0.94, 0, tau, 0.32)
    arc(radius * 0.79, 0, tau, 0.2)
    for (let i = 0; i < 3; i++) {
      const phase = time * 0.22 + tau / 3 * i
      arc(radius * 0.87, phase, 1.05, 0.63, 1.6)
      point(cx + radius * 0.87 * Math.cos(phase), cy + radius * 0.87 * Math.sin(phase), 2, color, 0.9)
    }
    // Slightly inclined ellipses give the central inspection point a stable silhouette.
    ctx.translate(cx, cy)
    for (let i = 0; i < 19; i++) {
      ctx.beginPath()
      ctx.ellipse(0, 0, radius * 0.73, radius * (0.42 + i * 0.015), i * 0.15 + 0.1 * time, 0, tau)
      ctx.lineWidth = 0.8
      ctx.strokeStyle = color
      ctx.globalAlpha = 0.17
      ctx.stroke()
    }
    ctx.restore()
  })
  useEffect(redraw, [redraw, stage])
  return <canvas ref={canvas} className="case-flow-canvas" aria-hidden="true" />
}
