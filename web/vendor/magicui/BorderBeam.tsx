// Adapted from Magic UI BorderBeam (MIT). CSS drives the original offset-path motion
// so the offline report can share its pause/reduced-motion controls without another animation runtime.
import type { CSSProperties } from 'react'
export function BorderBeam({
  size = 65,
  duration = 7,
  colorFrom = 'var(--accent)',
  colorTo = 'var(--ok)',
  reverse = false
}: {
  size?: number
  duration?: number
  colorFrom?: string
  colorTo?: string
  reverse?: boolean
}) {
  return (
    <div className="border-beam" aria-hidden="true">
      <div
        style={
          {
            width: size,
            offsetPath: `rect(0 auto auto 0 round ${size}px)`,
            '--color-from': colorFrom,
            '--color-to': colorTo,
            animationDuration: duration + 's',
            animationDirection: reverse ? 'reverse' : 'normal'
          } as CSSProperties
        }
      />
    </div>
  )
}
