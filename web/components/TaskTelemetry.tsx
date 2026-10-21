import { useMemo } from 'react'
import type { ReportNode, SecurityReport } from '../../src/report/report.js'
import { HeatChart } from '../vendor/aihot/HeatChart.js'
import { BorderBeam } from '../vendor/magicui/BorderBeam.js'
import { sourceLabels } from '../report-tasks.js'
import { actionNames } from './mission-data.js'
import { taskPulse } from './task-pulse.js'
import type { TimeWindow } from '../types.js'
import { ModelRouteCard } from './ModelRouteCard.js'
const decisionLabels: Record<string, string> = {
  allow: '合规放行',
  ask: '单次确认',
  deny: '强制阻断'
}
const effectLabels: Record<string, string> = {
  completed: '效果已确认',
  blocked: '已阻断',
  attempted: '已尝试',
  unknown: '效果未知'
}
export function TaskTelemetry({
  report,
  root,
  event,
  paused,
  onFocus,
  onInspect,
  onWindow
}: {
  report: SecurityReport
  root: string
  event: ReportNode | null
  paused: boolean
  onFocus(node: ReportNode): void
  onInspect(root: string, node: ReportNode): void
  onWindow(root: string, window: TimeWindow): void
}) {
  const nodes = useMemo(() => report.nodes.filter((n) => n.root === root), [report, root]),
    calls = useMemo(() => nodes.filter((n) => n.kind === 'tool.decision'), [nodes]),
    pulse = useMemo(() => taskPulse(nodes), [nodes])
  const footprints = useMemo(() => {
    const ids = new Set(nodes.map((n) => n.id))
    return report.impacts.objects.flatMap((object) =>
      object.occurrences
        .filter((o) => o.eventIds.some((id) => ids.has(id)))
        .map((occurrence) => ({ object, occurrence }))
    )
  }, [report, nodes])
  const sources = useMemo(() => {
    const map = new Map<string, ReportNode[]>()
    for (const n of nodes)
      if (n.source) {
        const list = map.get(n.source.kind) ?? []
        list.push(n)
        map.set(n.source.kind, list)
      }
    return [...map]
  }, [nodes])
  let offset = 0
  const segments = ['allow', 'ask', 'deny'].map((state) => {
    const records = calls.filter((n) => n.decision === state),
      portion = calls.length ? (records.length / calls.length) * 100 : 0,
      result = { state, records, portion, offset }
    offset += portion
    return result
  })
  const elapsed = nodes.length
    ? Math.max(0, Date.parse(nodes.at(-1)!.time) - Date.parse(nodes[0]!.time))
    : 0
  return (
    <div className="task-telemetry">
      <ModelRouteCard model={report.model} />
      <div className="telemetry-instruments">
        <article className="decision-instrument">
          <BorderBeam duration={11} />
          <span className="micro-label">TOOL DECISIONS</span>
          <div className="decision-dial">
            <div className="dial-orbits" aria-hidden="true" />
            <svg viewBox="0 0 180 180" aria-hidden="true">
              <circle cx="90" cy="90" r="68" className="dial-track" />
              {segments
                .filter((s) => s.portion)
                .map((s) => (
                  <circle
                    key={s.state}
                    cx="90"
                    cy="90"
                    r="68"
                    pathLength="100"
                    strokeDasharray={`${Math.max(0, s.portion - 1)} ${101 - s.portion}`}
                    strokeDashoffset={-s.offset}
                    className={'dial-segment ' + s.state}
                  />
                ))}
              <circle cx="90" cy="90" r="51" className="dial-inner" />
            </svg>
            <div className="dial-value">
              <strong>{calls.length}</strong>
              <span>工具准入决策</span>
            </div>
          </div>
          <div className="decision-legend">
            {segments.map((s) => (
              <button
                key={s.state}
                className={s.state}
                disabled={!s.records.length}
                onClick={() => onInspect(root, s.records[0]!)}
              >
                <i />
                <span>{decisionLabels[s.state]}</span>
                <b>{s.records.length}</b>
              </button>
            ))}
          </div>
          <div className="telemetry-duration">
            <span>记录跨度</span>
            <strong>{elapsed < 1000 ? elapsed + ' ms' : (elapsed / 1000).toFixed(2) + ' s'}</strong>
          </div>
        </article>
        <article className="pulse-instrument">
          <header>
            <div>
              <span className="micro-label">EVENTS OVER TIME</span>
              <h3>事件分布</h3>
            </div>
            <span className="pulse-records">{nodes.length.toLocaleString()} 条记录</span>
          </header>
          <HeatChart
            points={pulse}
            paused={paused}
            onInspect={(p) =>
              onWindow(root, { start: p.start, end: p.end, label: '事件时间区间', kind: null })
            }
          />
          <div className="pulse-source-band">
            {sources.map(([kind, rows]) => (
              <button key={kind} onClick={() => onInspect(root, rows[0]!)}>
                <span>{sourceLabels[kind] ?? kind}</span>
                <strong>{rows.length}</strong>
              </button>
            ))}
          </div>
        </article>
        <article className="effect-instrument">
          <span className="micro-label">EXECUTION RESULTS</span>
          <h3>影响记录</h3>
          <div className="footprint-total">
            <strong>{new Set(footprints.map((f) => f.object.id)).size}</strong>
            <span>个关联对象</span>
          </div>
          <div className="effect-bars">
            {['completed', 'blocked', 'attempted', 'unknown'].map((state) => {
              const rows = footprints.filter((f) => f.occurrence.state === state)
              return (
                <button
                  key={state}
                  data-state={state}
                  disabled={!rows.length}
                  onClick={() => {
                    const node = nodes.find((n) => rows[0]!.occurrence.eventIds.includes(n.id))
                    if (node) onInspect(root, node)
                  }}
                >
                  <span>{effectLabels[state]}</span>
                  <strong>{rows.length}</strong>
                  <i>
                    <b
                      style={{
                        width: `${footprints.length ? (rows.length / footprints.length) * 100 : 0}%`
                      }}
                    />
                  </i>
                </button>
              )
            })}
          </div>
          <p>按操作记录计数，一个对象可对应多次调用。</p>
        </article>
      </div>
      <div className="telemetry-call-header">
        <span className="micro-label">CALL SEQUENCE</span>
        <span>点击调用，定位回放事件</span>
      </div>
      <div className="telemetry-call-track" aria-label="当前任务工具序列">
        {calls.map((node, i) => (
          <button
            key={node.id}
            className={node.decision ?? ''}
            aria-pressed={node.span === event?.span}
            data-call-event={node.id}
            onClick={() => onFocus(node)}
          >
            <span className="call-order">
              {String(i + 1).padStart(2, '0')}
              <i />
            </span>
            <strong>
              {node.insight?.call?.actions.map((a) => actionNames[a] ?? a).join(' / ') ||
                '工具调用'}
            </strong>
            <span>
              {decisionLabels[node.decision ?? ''] ?? '未知'}
              <small>#{node.sequence}</small>
            </span>
          </button>
        ))}
      </div>
    </div>
  )
}
