// Text segmentation and token reveal migrated from all-CNdjE8dw.js; see NOTICE.md.
import { useMemo } from 'react'
const tokens =
  /[A-Za-z0-9][\w.'’\-/%]*[\s,.;:!?)”"]*|[㐀-鿿豈-﫿]{1,2}[，。、：；！？”）》」]*|\s+|./gu
export function Reveal({
  text,
  at,
  ms,
  on
}: {
  text: string
  at: number
  ms: number
  on: boolean
}) {
  const parts = useMemo(() => text.match(tokens) ?? [text], [text])
  return on ? (
    <span className="overview-reveal">
      <span className="sr-only">{text}</span>
      <span aria-hidden="true">
        {parts.map((part, i) => (
          <span key={i} style={{ animationDelay: `${Math.round(at + (i / parts.length) * ms)}ms` }}>
            {part}
          </span>
        ))}
      </span>
    </span>
  ) : (
    <>{text}</>
  )
}
