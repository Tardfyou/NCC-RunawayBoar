import { useEffect, useRef, type ReactNode } from 'react'
import { useCanvasScene } from '../vendor/aihot/useCanvasScene.js'
import { BorderBeam } from '../vendor/magicui/BorderBeam.js'

type Mode = 'delegation' | 'tokens' | 'collaboration'
const labels = {
  delegation: ['PARENT', 'SCOPE', 'CHILD'],
  tokens: ['SOURCE', 'TOKEN', 'ORIGIN'],
  collaboration: ['AGENT', 'PROXY', 'MCP']
}

/** A relationship illustration. Movement never represents execution or progress. */
function WorkbenchSignal({ mode, paused }: { mode: Mode; paused: boolean }) {
  const canvas = useRef<HTMLCanvasElement>(null),
    phase = useRef(0)
  useCanvasScene(canvas, paused, ({ ctx, width: w, height: h, dt, moving, colors }) => {
    if (moving) phase.current += dt
    const t = phase.current,
      accent = colors.accent!,
      violet = colors['code-title']!,
      point = (x: number, y: number) => ({ x: x * w, y: y * h })
    const line = (
      a: { x: number; y: number },
      b: { x: number; y: number },
      tone: string,
      alpha: number
    ) => {
      ctx.strokeStyle = tone
      ctx.globalAlpha = alpha
      ctx.lineWidth = 1
      ctx.beginPath()
      ctx.moveTo(a.x, a.y)
      ctx.lineTo(b.x, b.y)
      ctx.stroke()
    }
    const dot = (x: number, y: number, r: number, tone: string, alpha = 1) => {
      ctx.fillStyle = tone
      ctx.globalAlpha = alpha
      ctx.beginPath()
      ctx.arc(x, y, r, 0, Math.PI * 2)
      ctx.fill()
    }
    for (let x = 8; x < w; x += 20) for (let y = 10; y < h; y += 20) dot(x, y, 0.65, accent, 0.16)
    const glow = ctx.createRadialGradient(w * 0.5, h * 0.5, 0, w * 0.5, h * 0.5, w * 0.48)
    glow.addColorStop(0, accent + '1a')
    glow.addColorStop(1, 'transparent')
    ctx.globalAlpha = 1
    ctx.fillStyle = glow
    ctx.fillRect(0, 0, w, h)
    const route = (
      a: { x: number; y: number },
      b: { x: number; y: number },
      tone: string,
      offset: number
    ) => {
      const at = (p: number) => ({
        x: a.x + (b.x - a.x) * p,
        y: a.y + (b.y - a.y) * (p * p * (3 - 2 * p))
      })
      ctx.globalAlpha = 0.25
      ctx.strokeStyle = tone
      ctx.lineWidth = 1
      ctx.beginPath()
      for (let i = 0; i <= 48; i++) {
        const p = at(i / 48)
        i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)
      }
      ctx.stroke()
      const head = (t * 0.13 + offset) % 1
      for (let i = 0; i < 15; i++) {
        const p = at(Math.max(0, head - i * 0.008))
        dot(p.x, p.y, i ? 1 : 2.2, tone, (1 - i / 15) * 0.9)
      }
    }
    const nodes =
      mode === 'delegation'
        ? [
            [0.12, 0.5],
            [0.46, 0.5],
            [0.86, 0.2],
            [0.86, 0.5],
            [0.86, 0.8]
          ]
        : mode === 'tokens'
          ? [
              [0.1, 0.2],
              [0.1, 0.5],
              [0.1, 0.8],
              [0.43, 0.5],
              [0.88, 0.5]
            ]
          : [
              [0.1, 0.5],
              [0.35, 0.5],
              [0.61, 0.25],
              [0.61, 0.75],
              [0.9, 0.25],
              [0.9, 0.75]
            ]
    const links =
      mode === 'delegation'
        ? [
            [0, 1],
            [1, 2],
            [1, 3],
            [1, 4]
          ]
        : mode === 'tokens'
          ? [
              [0, 3],
              [1, 3],
              [2, 3],
              [3, 4]
            ]
          : [
              [0, 1],
              [1, 2],
              [1, 3],
              [2, 4],
              [3, 5]
            ]
    links.forEach(([a, b], i) =>
      route(
        point(...(nodes[a!] as [number, number])),
        point(...(nodes[b!] as [number, number])),
        i % 2 ? violet : accent,
        i * 0.19
      )
    )
    const center = point(mode === 'delegation' ? 0.46 : mode === 'tokens' ? 0.43 : 0.35, 0.5)
    ctx.strokeStyle = accent
    ctx.globalAlpha = 0.25
    ctx.lineWidth = 1
    ctx.beginPath()
    ctx.arc(center.x, center.y, h * 0.28, 0, Math.PI * 2)
    ctx.stroke()
    ctx.globalAlpha = 0.7
    ctx.beginPath()
    ctx.arc(center.x, center.y, h * 0.28, -t * 0.2, -t * 0.2 + 0.8)
    ctx.stroke()
    nodes.forEach(([x, y], i) => {
      const p = point(x!, y!),
        tone = i % 2 ? violet : accent
      if (mode === 'tokens' && i === 4) return
      ctx.globalAlpha = 0.85
      ctx.fillStyle = colors.surface!
      ctx.strokeStyle = tone
      ctx.beginPath()
      ctx.roundRect(p.x - 8, p.y - 8, 16, 16, 4)
      ctx.fill()
      ctx.stroke()
      dot(p.x, p.y, 2, tone, 0.9)
    })
    if (mode === 'tokens') {
      for (let i = 0; i < 8; i++) {
        const x = w * (0.5 + i * 0.049),
          y = h * 0.5,
          tone = i % 3 === 1 ? violet : accent
        ctx.globalAlpha = 0.24 + (0.2 * (1 + Math.sin(t * 1.3 - i * 0.7))) / 2
        ctx.fillStyle = tone
        ctx.fillRect(x, y - 12, w * 0.031, 24)
        line({ x, y: y + 19 }, { x: x + w * 0.031, y: y + 19 }, tone, 0.55)
      }
    }
    if (mode === 'collaboration')
      for (const y of [0.25, 0.75]) {
        line(point(0.61, y + 0.15), point(0.9, y + 0.15), accent, 0.18)
        for (let i = 0; i < 8; i++) dot(w * (0.61 + i * 0.041), h * (y + 0.15), 1, accent, 0.3)
      }
    ctx.globalAlpha = 1
    if (canvas.current) canvas.current.dataset.phase = t.toFixed(3)
  })
  return (
    <div className="workbench-signal" aria-hidden="true">
      <canvas ref={canvas} className="workbench-signal-canvas" data-mode={mode} />
      <div className="workbench-signal-labels">
        {labels[mode].map((label) => (
          <span key={label}>{label}</span>
        ))}
      </div>
    </div>
  )
}

export function WorkbenchHero({
  mode,
  title,
  eyebrow,
  description,
  paused,
  className = '',
  children
}: {
  mode: Mode
  title: string
  eyebrow: string
  description: string
  paused: boolean
  className?: string
  children?: ReactNode
}) {
  const header = useRef<HTMLElement>(null)
  useEffect(() => {
    const page = header.current?.closest<HTMLElement>('.workbench-page')
    if (!page) return
    let visible = false
    const reduce = matchMedia('(prefers-reduced-motion: reduce)')
    const sync = () => {
      page.dataset.visualMotion =
        visible && !paused && !document.hidden && !reduce.matches ? 'running' : 'paused'
    }
    const seen = new IntersectionObserver(([entry]) => {
      visible = !!entry?.isIntersecting
      sync()
    })
    seen.observe(page)
    reduce.addEventListener('change', sync)
    document.addEventListener('visibilitychange', sync)
    sync()
    return () => {
      seen.disconnect()
      reduce.removeEventListener('change', sync)
      document.removeEventListener('visibilitychange', sync)
      delete page.dataset.visualMotion
    }
  }, [paused])
  return (
    <header ref={header} className={'workbench-hero panel ' + className}>
      <BorderBeam size={90} duration={12} />
      <div className="workbench-hero-copy">
        <span className="micro-label">
          <i className="signal-dot" aria-hidden="true" />
          {eyebrow}
        </span>
        <h2>{title}</h2>
        <p>{description}</p>
        {children && <div className="workbench-hero-meta">{children}</div>}
      </div>
      <WorkbenchSignal mode={mode} paused={paused} />
    </header>
  )
}
