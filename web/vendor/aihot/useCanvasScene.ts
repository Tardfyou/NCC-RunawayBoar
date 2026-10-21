// Adapted from AIHOT SignalRiver (MIT): DPR sizing, appearance watching, visible-only frame
// scheduling and cleanup. The supplied scene geometry belongs to the report application.
import { useCallback, useEffect, useRef, type RefObject } from 'react'
import { watchAppearance } from './appearance.js'
export interface SceneFrame {
  ctx: CanvasRenderingContext2D
  width: number
  height: number
  time: number
  dt: number
  moving: boolean
  colors: Record<string, string>
}
export function useCanvasScene(
  canvas: RefObject<HTMLCanvasElement | null>,
  paused: boolean,
  draw: (frame: SceneFrame) => void
) {
  const current = useRef(draw)
  current.current = draw
  const redraw = useRef<() => void>(() => {})
  useEffect(() => {
    const element = canvas.current,
      ctx = element?.getContext('2d')
    if (!element || !ctx) return
    let width = 0,
      height = 0,
      frame = 0,
      visible = false,
      disposed = false,
      last = 0,
      time = 0
    const media = matchMedia('(prefers-reduced-motion: reduce)')
    let colors: Record<string, string> = {}
    const palette = () => {
      const style = getComputedStyle(document.documentElement)
      colors = Object.fromEntries(
        [
          'accent',
          'hot',
          'amber',
          'ok',
          'ink',
          'ink-3',
          'ink-4',
          'line',
          'surface',
          'code-title'
        ].map((key) => [key, style.getPropertyValue('--' + key).trim()])
      )
    }
    const paint = (dt = 0) => {
      if (disposed || !width || !height) return
      ctx.clearRect(0, 0, width, height)
      current.current({ ctx, width, height, time, dt, moving: !paused && !media.matches, colors })
      element.dataset.ready = 'true'
    }
    const schedule = () => {
      if (!frame && visible && !document.hidden && !paused && !media.matches && !disposed)
        frame = requestAnimationFrame(tick)
    }
    const tick = (now: number) => {
      frame = 0
      if (disposed || !visible || document.hidden || paused || media.matches) {
        last = 0
        return
      }
      const dt = last ? Math.min(0.05, (now - last) / 1000) : 0
      last = now
      time += dt
      paint(dt)
      schedule()
    }
    const size = () => {
      width = element.clientWidth
      height = element.clientHeight
      const dpr = Math.min(2, devicePixelRatio || 1)
      element.width = Math.round(width * dpr)
      element.height = Math.round(height * dpr)
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
      paint()
    }
    const refresh = () => {
      last = 0
      if (frame) cancelAnimationFrame(frame)
      frame = 0
      palette()
      paint()
      schedule()
    }
    const resize = new ResizeObserver(size)
    const seen = new IntersectionObserver(([entry]) => {
      visible = !!entry?.isIntersecting
      refresh()
    })
    const unwatch = watchAppearance(refresh)
    redraw.current = () => paint()
    palette()
    size()
    resize.observe(element)
    seen.observe(element)
    document.addEventListener('visibilitychange', refresh)
    media.addEventListener('change', refresh)
    return () => {
      disposed = true
      cancelAnimationFrame(frame)
      resize.disconnect()
      seen.disconnect()
      unwatch()
      document.removeEventListener('visibilitychange', refresh)
      media.removeEventListener('change', refresh)
      redraw.current = () => {}
    }
  }, [canvas, paused])
  return useCallback(() => redraw.current(), [])
}
