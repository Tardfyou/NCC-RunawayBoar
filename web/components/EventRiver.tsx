import { useMemo, useState } from 'react'
import type { SecurityReport } from '../../src/report/report.js'
import { curvePath, type Pt } from '../vendor/aihot/curve.js'
import type { TimeWindow } from '../types.js'
import { eventLabels, timeText } from './observatory-data.js'
const channels = [
  'source.register',
  'detector.result',
  'alignment.assessment',
  'tool.decision',
  'tool.approval',
  'tool.final-result',
  'agent.created',
  'effect.observed'
]
const colors = [
  'var(--accent)',
  'var(--hot)',
  'var(--code-title)',
  'var(--amber)',
  'var(--ok)',
  'var(--note)',
  'var(--rank-rest)',
  'var(--ink-3)'
]
export function EventRiver({
  report,
  activeTime,
  onInspect
}: {
  report: Pick<SecurityReport, 'nodes'>
  activeTime: string | null
  onInspect(window: TimeWindow): void
}) {
  const [selection, setSelection] = useState<{ row: number; bin: number } | null>(null)
  const data = useMemo(() => {
    const times = report.nodes.map((node) => Date.parse(node.time)),
      start = times.length ? Math.min(...times) : 0,
      end = times.length ? Math.max(...times) + 1 : 1
    const size = (end - start) / 32
    const rows = channels
      .map((kind, row) => {
        const nodes = report.nodes.filter((node) => node.kind === kind),
          bins = Array.from({ length: 32 }, () => 0)
        nodes.forEach(
          (node) => bins[Math.min(31, Math.floor((Date.parse(node.time) - start) / size))]!++
        )
        return { kind, row, nodes, bins }
      })
      .filter((row) => row.nodes.length)
    return { rows, start, end, size }
  }, [report])
  const x = (index: number) => 180 + ((index + 0.5) / 32) * 840
  const inspect = (row: number, bin: number) => {
    const channel = data.rows[row]
    if (!channel || !channel.bins[bin]) return
    const start = Math.ceil(data.start + bin * data.size),
      end = Math.ceil(data.start + (bin + 1) * data.size)
    onInspect({
      start,
      end,
      kind: channel.kind,
      label: `${eventLabels[channel.kind]} · ${timeText(start)} — ${timeText(end - 1)}`
    })
  }
  const selected = selection && data.rows[selection.row],
    selectedCount = selected && selection ? selected.bins[selection.bin] : null
  const scan = activeTime
    ? Math.max(0, Math.min(1, (Date.parse(activeTime) - data.start) / (data.end - data.start)))
    : null
  return (
    <section className="event-river" aria-label="分层事件流">
      <div className="module-heading">
        <div>
          <span className="mono">03 /</span>
          <h3>事件流</h3>
          <span>按真实归档时间排列，密集记录汇入时间窗口</span>
        </div>
        <span>{report.nodes.length.toLocaleString()} 条记录</span>
      </div>
      {!data.rows.length ? (
        <div className="empty">暂无可展开的事件类别</div>
      ) : (
        <>
          <div className="event-river-scroll">
            <svg
              viewBox={`0 0 1050 ${data.rows.length * 46 + 42}`}
              role="group"
              aria-label="按事件类型分层的时间分布"
            >
              {Array.from({ length: 9 }, (_, i) => (
                <line
                  key={i}
                  x1={180 + i * 105}
                  x2={180 + i * 105}
                  y1="0"
                  y2={data.rows.length * 46}
                  className="stream-grid"
                />
              ))}
              {scan !== null && (
                <rect
                  x={180 + scan * 840 - 12}
                  width="24"
                  y="0"
                  height={data.rows.length * 46}
                  className="stream-cursor"
                />
              )}
              {data.rows.map((row, index) => {
                const y = index * 46 + 24,
                  max = Math.max(...row.bins, 1),
                  upper: Pt[] = row.bins.map((n, i) => [x(i), y - 2 - Math.sqrt(n / max) * 9]),
                  lower: Pt[] = row.bins.map((n, i) => [x(i), y + 2 + Math.sqrt(n / max) * 9])
                const path =
                  curvePath(upper) + curvePath([...lower].reverse()).replace(/^M/, 'L') + 'Z'
                const first = row.bins.findIndex((n) => n > 0),
                  current = selection?.row === index ? selection.bin : first
                return (
                  <g
                    key={row.kind}
                    className="stream-lane"
                    role="button"
                    tabIndex={0}
                    aria-label={`${eventLabels[row.kind]}，${row.nodes.length} 条，左右键选择时间窗口，Enter 查看`}
                    onFocus={() => setSelection({ row: index, bin: first })}
                    onKeyDown={(event) => {
                      if (
                        ['ArrowLeft', 'ArrowRight', 'Home', 'End', 'Enter', ' '].includes(event.key)
                      ) {
                        event.preventDefault()
                        if (event.key === 'Enter' || event.key === ' ') inspect(index, current)
                        else {
                          const filled = row.bins.map((n, i) => (n ? i : -1)).filter((i) => i >= 0),
                            at = filled.indexOf(current),
                            next =
                              event.key === 'Home'
                                ? filled[0]
                                : event.key === 'End'
                                  ? filled.at(-1)
                                  : filled[
                                      (at + (event.key === 'ArrowLeft' ? -1 : 1) + filled.length) %
                                        filled.length
                                    ]
                          if (next !== undefined) setSelection({ row: index, bin: next })
                        }
                      }
                    }}
                  >
                    <circle cx="12" cy={y} r="4" fill={colors[row.row]} />
                    <text x="25" y={y + 4} className="stream-label">
                      {eventLabels[row.kind]}
                    </text>
                    <text x="158" y={y + 4} textAnchor="end" className="stream-count">
                      {row.nodes.length}
                    </text>
                    <path
                      d={path}
                      fill={colors[row.row]}
                      fillOpacity=".1"
                      stroke={colors[row.row]}
                      strokeOpacity=".28"
                    />
                    {row.bins.map(
                      (count, bin) =>
                        count > 0 && (
                          <g
                            key={bin}
                            className="stream-window"
                            onPointerEnter={() => setSelection({ row: index, bin })}
                            onClick={() => inspect(index, bin)}
                          >
                            <circle cx={x(bin)} cy={y} r="17" fill="transparent" />
                            <circle
                              cx={x(bin)}
                              cy={y}
                              r={2 + Math.sqrt(count / max) * 4}
                              fill={colors[row.row]}
                              opacity={selection?.row === index && selection.bin === bin ? 1 : 0.65}
                            />
                            {selection?.row === index && selection.bin === bin && (
                              <circle
                                cx={x(bin)}
                                cy={y}
                                r="12"
                                className="stream-point-ring"
                                stroke={colors[row.row]}
                              />
                            )}
                            <title>
                              {timeText(data.start + bin * data.size)} · {count} 条
                              {eventLabels[row.kind]}
                            </title>
                          </g>
                        )
                    )}
                  </g>
                )
              })}
              {[0, 0.25, 0.5, 0.75, 1].map((t) => (
                <text
                  key={t}
                  x={180 + t * 840}
                  y={data.rows.length * 46 + 28}
                  textAnchor={t === 0 ? 'start' : t === 1 ? 'end' : 'middle'}
                  className="stream-time"
                >
                  {timeText(data.start + t * (data.end - data.start - 1))}
                </text>
              ))}
            </svg>
          </div>
          <div className="stream-readout" aria-live="polite">
            {selected && selection ? (
              <>
                <span>
                  {eventLabels[selected.kind]} · {timeText(data.start + selection.bin * data.size)}{' '}
                  · {selectedCount} 条记录
                </span>
                <button className="text-link" onClick={() => inspect(selection.row, selection.bin)}>
                  查看该时间段 ↗
                </button>
              </>
            ) : (
              <span>悬停查看分布，点击时间窗口进入对应事件。</span>
            )}
          </div>
        </>
      )}
    </section>
  )
}
