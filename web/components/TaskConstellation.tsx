import { useEffect, useMemo, useRef } from 'react'
import { OverviewCount } from '../vendor/aisafety-overview/Count.js'
import { createConstellation } from '../vendor/aisafety-overview/constellation.js'
import { watchAppearance } from '../vendor/aihot/appearance.js'
import { sourceLabels, type TaskSummary } from '../report-tasks.js'
import { missionTitle } from './mission-data.js'
import type { ReportNode } from '../../src/report/report.js'
function Orbit({ task, paused }: { task: TaskSummary; paused: boolean }) {
  const canvas = useRef<HTMLCanvasElement>(null),
    controller = useRef<ReturnType<typeof createConstellation> | null>(null)
  const participants = useMemo(
    () =>
      [...task.sources].map((kind) => ({
        name: sourceLabels[kind] ?? kind,
        kind: 'editorial' as const
      })),
    [task]
  )
  useEffect(() => {
    if (!canvas.current) return
    const element = canvas.current,
      media = matchMedia('(prefers-reduced-motion: reduce)')
    const instance = createConstellation({
      canvas: element,
      participants: [
        ...participants,
        ...[...new Set(task.nodes.map((n) => n.lane))]
          .slice(0, 8)
          .map((name) => ({ name, kind: 'signal' as const }))
      ],
      heat: task.count,
      reduce: media.matches
    })
    controller.current = instance
    instance.setPaused(paused)
    const resize = new ResizeObserver(() => instance.resize())
    resize.observe(element)
    let inView = false
    const seen = new IntersectionObserver(([entry]) => {
      inView = !!entry?.isIntersecting
      instance.setVisible(inView && !document.hidden)
    })
    seen.observe(element)
    const visibility = () => instance.setVisible(inView && !document.hidden),
      motion = () => instance.setReduced(media.matches),
      unwatch = watchAppearance(() => instance.refreshTheme())
    media.addEventListener('change', motion)
    document.addEventListener('visibilitychange', visibility)
    return () => {
      resize.disconnect()
      seen.disconnect()
      unwatch()
      instance.destroy()
      media.removeEventListener('change', motion)
      document.removeEventListener('visibilitychange', visibility)
      controller.current = null
    }
  }, [task, participants])
  useEffect(() => controller.current?.setPaused(paused), [paused])
  return <canvas ref={canvas} aria-label="任务来源与执行通道轨道" />
}
export function TaskConstellation({
  tasks,
  activeRoot,
  paused,
  onInspect
}: {
  tasks: TaskSummary[]
  activeRoot: string
  paused: boolean
  onInspect(node: ReportNode): void
}) {
  const active = tasks.find((t) => t.id === activeRoot) ?? tasks[0]
  const choices = useMemo(
    () =>
      [...new Set(tasks.map((t) => t.group))]
        .map(
          (group) =>
            tasks.find((t) => t.group === group && t.decisions.deny) ??
            tasks.find((t) => t.group === group)!
        )
        .slice(0, 4),
    [tasks]
  )
  if (!active) return null
  return (
    <section className="overview-watch">
      <header>
        <span>04 / 任务观察</span>
        <small>来源、执行通道与工具决策</small>
      </header>
      <div className="overview-watch-grid">
        <div className="overview-orbit">
          <Orbit task={active} paused={paused} />
          <div>
            <b>{active.sources.size}</b>
            <span>类来源</span>
            <small>{missionTitle(active.label, active.id)}</small>
          </div>
        </div>
        <div className="overview-watch-cards">
          {choices.map((task) => (
            <button
              key={task.id}
              onClick={() => {
                const node = task.nodes.find((n) => n.decision === 'deny') ?? task.nodes[0]
                if (node) onInspect(node)
              }}
            >
              <span>{task.group}</span>
              <strong>{missionTitle(task.label, task.id)}</strong>
              <div>
                <b>
                  <OverviewCount value={task.count} paused={paused} />
                </b>{' '}
                条事件 <i>↗</i>
              </div>
              <footer>
                {task.decisions.allow} 放行 · {task.decisions.ask} 确认 · {task.decisions.deny} 阻断
              </footer>
            </button>
          ))}
        </div>
      </div>
    </section>
  )
}
