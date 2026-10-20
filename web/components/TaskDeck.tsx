import { memo, useEffect, useMemo, useRef, useState } from 'react'
import { PillTabs } from '../vendor/aihot/Tabs.js'
import { ToggleChip } from '../vendor/aihot/Controls.js'
import { SourceAvatar } from '../vendor/aihot/SourceAvatar.js'
import { Sparkline } from '../vendor/aihot/Sparkline.js'
import { IconArrowUpRight, IconChevronLeft, IconChevronRight } from '../vendor/aihot/icons.js'
import { sourceLabels, type TaskSummary } from '../report-tasks.js'

export const TaskDeck = memo(function TaskDeck({
  tasks,
  paused,
  onInspect
}: {
  tasks: TaskSummary[]
  paused: boolean
  onInspect(root: string, decision: 'deny' | null): void
}) {
  const [group, setGroup] = useState(''),
    [attention, setAttention] = useState(false),
    [selected, setSelected] = useState('')
  const rail = useRef<HTMLDivElement>(null)
  const available = useMemo(() => tasks.filter((task) => task.hasUser), [tasks])
  const groups = useMemo(() => [...new Set(available.map((task) => task.group))], [available])
  const effectiveGroup = groups.includes(group) ? group : ''
  const filtered = useMemo(
    () =>
      available.filter(
        (task) =>
          (!effectiveGroup || task.group === effectiveGroup) &&
          (!attention || task.decisions.deny + task.decisions.ask + task.detections > 0)
      ),
    [available, effectiveGroup, attention]
  )
  const task = filtered.find((task) => task.id === selected) ?? filtered[0]
  const index = task ? filtered.indexOf(task) : -1
  useEffect(() => {
    const container = rail.current
    const card = container?.querySelector<HTMLElement>('[aria-pressed="true"]')
    if (container && card)
      container.scrollTo({
        left:
          container.scrollLeft +
          card.getBoundingClientRect().left -
          container.getBoundingClientRect().left -
          (container.clientWidth - card.clientWidth) / 2,
        behavior: paused ? 'auto' : 'smooth'
      })
  }, [task?.id, paused])
  if (!available.length) return null
  const decisions = task ? Object.values(task.decisions).reduce((sum, value) => sum + value, 0) : 0
  const allowAngle = task && decisions ? (task.decisions.allow / decisions) * 360 : 0
  const askAngle =
    task && decisions ? ((task.decisions.allow + task.decisions.ask) / decisions) * 360 : 0
  const shift = (delta: number) => {
    const next = filtered[(index + delta + filtered.length) % filtered.length]
    if (next) setSelected(next.id)
  }
  return (
    <section className="task-deck panel" id="tasks" aria-label="任务巡览">
      <div className="panel-header">
        <div className="panel-heading">
          <span className="eyebrow">TASK EXPLORER</span>
          <h2>把一次任务，展开来看。</h2>
        </div>
        <span className="task-total mono">{available.length} 项归档任务</span>
      </div>
      <div className="task-filters">
        <PillTabs
          label="任务业务线"
          layoutId="task-projects"
          active={effectiveGroup}
          onSelect={setGroup}
          items={[
            { key: '', label: '全部任务', count: available.length },
            ...groups.map((key) => ({
              key,
              label: key,
              count: available.filter((task) => task.group === key).length
            }))
          ]}
        />
        <ToggleChip on={attention} onToggle={() => setAttention(!attention)}>
          仅看需关注
        </ToggleChip>
      </div>
      {task ? (
        <>
          <div className="task-spotlight" data-task-id={task.id} key={task.id}>
            <div className="task-story">
              <div className="task-eyeline">
                <SourceAvatar name={task.group} size={28} />
                <span>{task.group}</span>
                <span className="mono">
                  {String(index + 1).padStart(2, '0')} / {String(filtered.length).padStart(2, '0')}
                </span>
              </div>
              <h3>{task.label ?? task.id}</h3>
              <p>
                {task.count.toLocaleString()} 条事件串联本次任务，涵盖 {task.sources.size}{' '}
                种上下文来源。
              </p>
              <div className="task-sources">
                {[...task.sources].map((kind) => (
                  <span key={kind}>{sourceLabels[kind] ?? kind}</span>
                ))}
              </div>
              <div className="task-actions">
                <button className="btn primary round" onClick={() => onInspect(task.id, null)}>
                  进入任务证据 <IconArrowUpRight size={13} />
                </button>
                <button
                  className="btn round"
                  disabled={!task.decisions.deny}
                  onClick={() => onInspect(task.id, 'deny')}
                >
                  查看阻断 · {task.decisions.deny}
                </button>
              </div>
            </div>
            <div className="task-outcomes">
              <div
                className="decision-orbit"
                aria-label={`${decisions} 次工具决策：放行 ${task.decisions.allow}，确认 ${task.decisions.ask}，阻断 ${task.decisions.deny}`}
              >
                <div
                  className="decision-donut"
                  style={{
                    background: decisions
                      ? `conic-gradient(var(--accent) 0deg ${allowAngle}deg, var(--amber) ${allowAngle}deg ${askAngle}deg, var(--hot) ${askAngle}deg 360deg)`
                      : 'var(--line)'
                  }}
                >
                  <div>
                    <strong>{decisions}</strong>
                    <span>工具决策</span>
                  </div>
                </div>
              </div>
              <div className="decision-legend">
                {(['allow', 'ask', 'deny'] as const).map((key, i) => (
                  <div key={key}>
                    <span className={`decision-key ${key}`} />
                    {['放行', '确认', '阻断'][i]}
                    <strong>{task.decisions[key]}</strong>
                  </div>
                ))}
              </div>
              <span className="task-detection">
                注入检出 <strong>{task.detections}</strong> 次
              </span>
            </div>
          </div>
          <div className="task-rail-header">
            <span>切换任务，逐条浏览</span>
            <div>
              <button
                className="icon-btn"
                aria-label="上一个任务"
                disabled={filtered.length < 2}
                onClick={() => shift(-1)}
              >
                <IconChevronLeft size={14} />
              </button>
              <button
                className="icon-btn"
                aria-label="下一个任务"
                disabled={filtered.length < 2}
                onClick={() => shift(1)}
              >
                <IconChevronRight size={14} />
              </button>
            </div>
          </div>
          <div className="task-rail" ref={rail}>
            {filtered.map((item) => {
              const bins = Array.from({ length: 12 }, () => 0)
              item.nodes.forEach((node, i) => {
                if (node.kind === 'tool.decision')
                  bins[Math.min(11, Math.floor((i * 12) / item.count))]!++
              })
              return (
                <button
                  key={item.id}
                  className="task-card"
                  aria-pressed={item.id === task.id}
                  onClick={() => setSelected(item.id)}
                >
                  <div className="task-card-top">
                    <SourceAvatar name={item.group} size={20} />
                    <span>{item.group}</span>
                    <span
                      className={`task-state ${item.decisions.deny ? 'deny' : item.decisions.ask || item.detections ? 'ask' : ''}`}
                    >
                      {item.decisions.deny
                        ? `${item.decisions.deny} 次阻断`
                        : item.decisions.ask || item.detections
                          ? '需关注'
                          : '已归档'}
                    </span>
                  </div>
                  <strong>{item.label ?? item.id}</strong>
                  <div className="task-card-bottom">
                    <span>{item.count.toLocaleString()} 条事件</span>
                    <Sparkline
                      values={bins}
                      className="task-spark"
                      label="按任务事件顺序分为十二段的工具决策数"
                    />
                  </div>
                </button>
              )
            })}
          </div>
        </>
      ) : (
        <div className="empty task-empty">
          该业务线没有需要关注的任务。
          <button className="text-link" onClick={() => setAttention(false)}>
            查看全部任务
          </button>
        </div>
      )}
    </section>
  )
})
