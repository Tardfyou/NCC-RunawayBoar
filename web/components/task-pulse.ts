import type { ReportNode } from '../../src/report/report.js'
import type { HeatPoint } from '../vendor/aihot/HeatChart.js'
/** Equal real-time intervals, with an exclusive end and no synthetic activity. */
export function taskPulse(nodes: readonly ReportNode[], count = 24): HeatPoint[] {
  if (!nodes.length) return []
  const times = nodes.map((n) => Date.parse(n.time)),
    start = Math.min(...times),
    last = Math.max(...times)
  const step = Math.max(1, Math.ceil((last - start + 1) / count))
  const bins = Array.from({ length: count }, (_, i) => ({
    time: start + i * step,
    start: start + i * step,
    end: start + (i + 1) * step,
    count: 0
  }))
  for (const time of times) bins[Math.min(count - 1, Math.floor((time - start) / step))]!.count++
  return bins
}
