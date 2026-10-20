import { memo, useMemo, useState } from 'react'
import type { SecurityReport } from '../../src/report/report.js'
import { HeatChart, eventTime, type HeatPoint } from '../vendor/aihot/HeatChart.js'
import { PillTabs } from '../vendor/aihot/Tabs.js'

export interface TimeWindow {
  start: number
  end: number
  label: string
  kind: string | null
}

export const Activity = memo(function Activity({
  report,
  paused,
  onInspect
}: {
  report: SecurityReport
  paused: boolean
  onInspect(window: TimeWindow): void
}) {
  const [series, setSeries] = useState('all')
  const data = useMemo(() => {
    const groups = {
      all: report.nodes,
      tools: report.nodes.filter((n) => n.kind === 'tool.decision'),
      sources: report.nodes.filter((n) => n.kind === 'source.register')
    }
    const nodes = groups[series as keyof typeof groups]
    if (!report.nodes.length || !nodes.length) return { groups, points: [] }
    const times = report.nodes.map((n) => Date.parse(n.time))
    const start = Math.min(...times),
      end = Math.max(...times) + 1
    const bins = Math.min(32, end - start)
    const width = (end - start) / bins
    const points: HeatPoint[] = Array.from({ length: bins }, (_, i) => ({
      time: start + i * width,
      start: Math.ceil(start + i * width),
      end: Math.ceil(start + (i + 1) * width),
      count: 0
    }))
    for (const node of nodes) {
      const index = Math.min(bins - 1, Math.floor((Date.parse(node.time) - start) / width))
      points[index]!.count++
    }
    return { groups, points }
  }, [report, series])
  return (
    <section className="panel activity-panel" aria-label="归档事件节奏">
      <div className="panel-header">
        <div className="panel-heading">
          <span className="eyebrow">EVENT RHYTHM</span>
          <h2>运行的节奏，一眼可见。</h2>
        </div>
        <PillTabs
          label="曲线事件类型"
          layoutId="activity-series"
          active={series}
          onSelect={setSeries}
          items={[
            { key: 'all', label: '全部事件', count: data.groups.all.length },
            { key: 'tools', label: '工具决策', count: data.groups.tools.length },
            { key: 'sources', label: '来源注册', count: data.groups.sources.length }
          ]}
        />
      </div>
      <HeatChart
        key={series + report.generatedAt}
        points={data.points}
        paused={paused}
        onInspect={(point) =>
          onInspect({
            start: point.start,
            end: point.end,
            label: `${eventTime(point.start)} — ${eventTime(point.end - 1)}`,
            kind:
              series === 'tools' ? 'tool.decision' : series === 'sources' ? 'source.register' : null
          })
        }
      />
    </section>
  )
})
