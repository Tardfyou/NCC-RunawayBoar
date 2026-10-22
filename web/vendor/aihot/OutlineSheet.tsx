// An outline as a bottom sheet (phones): an article's headings, a report's pages. The section being read
// is marked, and choosing one scrolls there.
import { Sheet } from './Sheet.js'

export interface OutlineEntry {
  id: string
  text: string
  /** 2 or less: a top-level entry, numbered in order; deeper ones are indented. */
  level: number
  /** In place of the running number ("" for none). */
  mark?: string
  /** On the right: how much the section holds ("5 件"). */
  group?: string
  note?: string
}

export function OutlineSheet({
  open,
  onClose,
  outline,
  title = '目录',
  current,
  go
}: {
  current: string | null
  go: (id: string) => void
  open: boolean
  onClose: () => void
  outline: OutlineEntry[]
  title?: string
}) {
  let n = 0
  return (
    <Sheet open={open} onClose={onClose} title={title}>
      <ol className="outline-list">
        {outline.map((o, index) => {
          const top = o.level <= 2
          if (top && o.mark === undefined) n += 1
          const mark = o.mark ?? (top ? String(n).padStart(2, '0') : '')
          const on = o.id === current
          return (
            <li key={o.id}>
              {o.group && (index === 0 || outline[index - 1]?.group !== o.group) && (
                <div className="outline-group">{o.group}</div>
              )}
              <a
                href={`#${o.id}`}
                onClick={(e) => {
                  e.preventDefault()
                  onClose()
                  requestAnimationFrame(() => go(o.id))
                }}
                aria-current={on ? 'location' : undefined}
                className={`outline-entry ${on ? 'active' : ''} ${top ? '' : 'nested'}`}
              >
                {top && <span className="outline-number mono">{mark}</span>}
                <span className="outline-label">{o.text}</span>
                {on ? (
                  <span className="outline-note">当前位置</span>
                ) : (
                  o.note && <span className="outline-note mono">{o.note}</span>
                )}
              </a>
            </li>
          )
        })}
      </ol>
    </Sheet>
  )
}
