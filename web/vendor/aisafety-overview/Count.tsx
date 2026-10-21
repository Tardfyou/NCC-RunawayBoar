// 900ms cubic-out count reveal from all-CNdjE8dw.js (Vt); see NOTICE.md.
import { useEffect, useRef } from 'react'
export function OverviewCount({ value, paused }: { value: number; paused: boolean }) {
  const element = useRef<HTMLSpanElement>(null),
    animated = useRef<number | null>(null)
  useEffect(() => {
    const el = element.current
    if (!el) return
    let frame = 0,
      started = 0,
      visible = false
    const reduce = matchMedia('(prefers-reduced-motion: reduce)')
    const finish = () => {
      cancelAnimationFrame(frame)
      frame = 0
      el.textContent = value.toLocaleString()
    }
    const draw = (time: number) => {
      if (!started) started = time
      const u = Math.min(1, (time - started) / 900)
      el.textContent = Math.round(value * (1 - (1 - u) ** 3)).toLocaleString()
      if (u < 1) frame = requestAnimationFrame(draw)
    }
    const start = () => {
      if (paused || reduce.matches || document.hidden || !visible) {
        finish()
        return
      }
      if (animated.current !== value) {
        animated.current = value
        frame = requestAnimationFrame(draw)
      }
    }
    const seen = new IntersectionObserver(([entry]) => {
      visible = !!entry?.isIntersecting
      start()
    })
    seen.observe(el)
    reduce.addEventListener('change', start)
    document.addEventListener('visibilitychange', start)
    return () => {
      finish()
      seen.disconnect()
      reduce.removeEventListener('change', start)
      document.removeEventListener('visibilitychange', start)
    }
  }, [value, paused])
  return (
    <span>
      <span ref={element} aria-hidden="true">
        {value.toLocaleString()}
      </span>
      <span className="sr-only">{value.toLocaleString()}</span>
    </span>
  )
}
