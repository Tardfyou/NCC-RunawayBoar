// Adapted from AIHOT Controls (MIT); retain the independent toggle and check indicator.
import type { ReactNode } from 'react'
import { IconCheck } from './icons.js'

/**
 * A filter that combines with others: a pill with its own small check mark, so a row of them reads
 * as "pick any" rather than the one-of-many `PillTabs` switch.
 */
export function ToggleChip({
  on,
  onToggle,
  children
}: {
  on: boolean
  onToggle: () => void
  children: ReactNode
}) {
  return (
    <button
      type="button"
      aria-pressed={on}
      onClick={onToggle}
      className={`toggle-chip ${on ? 'active' : ''}`}
    >
      <span aria-hidden="true" className="toggle-check">
        {on && <IconCheck size={11} strokeWidth={3} />}
      </span>
      {children}
    </button>
  )
}
