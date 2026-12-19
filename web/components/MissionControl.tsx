import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react'
import type { ReportNode, SecurityReport } from '../../src/report/report.js'
import {
  buildMission,
  eventSummary,
  missionSteps,
  missionTitle,
  summarizeTasks,
  type MissionNode
} from './mission-data.js'
import { Sheet } from '../vendor/aihot/Sheet.js'
import { Sparkline } from '../vendor/aihot/Sparkline.js'
import { taskPulse } from './task-pulse.js'
import { WorkspaceLinks, type LinkedWorkspace } from './WorkspaceLinks.js'
import { OpeningCase } from './OpeningCase.js'
import { TaskEvidenceBrief } from './TaskEvidenceBrief.js'
import { AnalysisDeck } from './AnalysisDeck.js'
import { TraceStage } from './TraceStage.js'
import { Galaxy } from './Galaxy.js'
import { OverviewTimeRiver } from './OverviewTimeRiver.js'
import { galaxyGroups, eventLabels, timeText } from './observatory-data.js'
import { PillTabs } from '../vendor/aihot/Tabs.js'
import { BorderBeam } from '../vendor/magicui/BorderBeam.js'
import Starfield from '../vendor/reactbits/Starfield.jsx'
import {
  IconPause,
  IconPlay,
  IconChevronLeft,
  IconChevronRight,
  IconExternal
} from '../vendor/aihot/icons.js'
import type { TimeWindow } from '../types.js'
export function MissionControl({
  report,
  active = true,
  opening,
  root,
  paused,
  onTask,
  onInspect,
  onWorkspace,
  onWindow
}: {
  report: SecurityReport
  opening?: { root?: string; title: string; summary: string; walkthrough?: true } | undefined
  active?: boolean
  root: string
  paused: boolean
  onTask(root: string): void
  onInspect(root: string, node: ReportNode): void
  onWorkspace?(page: LinkedWorkspace, root: string): void
  onWindow(root: string, window: TimeWindow): void
}) {
  const tasks = useMemo(() => summarizeTasks(report).filter((task) => task.hasUser), [report])
  const task =
    tasks.find((task) => task.id === opening?.root) ??
    tasks.find((task) => task.id === root) ??
    tasks.find((task) => task.nodes.some((node) => node.resultReview === 'block') && task.detections) ??
    tasks.find((task) => task.label?.includes(' · ') && task.decisions.deny) ??
    tasks.find((task) => task.decisions.deny) ??
    tasks[0]
  const [cursor, setCursor] = useState(0),
    [playing, setPlaying] = useState(false),
    [speed, setSpeed] = useState(1),
    [view, setView] = useState('trace'),
    [attention, setAttention] = useState(false),
    [expanded, setExpanded] = useState(false),
    [taskQuery, setTaskQuery] = useState(''),
    [project, setProject] = useState(''),
    [focusId, setFocusId] = useState('')
  const steps = useMemo(() => (task ? missionSteps(report, task.id) : []), [report, task?.id])
  const scene = useMemo(
    () => (task ? buildMission(report, task.id) : { nodes: [], links: [] }),
    [report, task?.id]
  )
  const taskPulses = useMemo(
    () => new Map(tasks.map((t) => [t.id, taskPulse(t.nodes, 12).map((p) => p.count)])),
    [tasks]
  )
  const pendingEvent = useRef<string | null>(null)
  const groups = useMemo(() => galaxyGroups(report), [report])
  const current = Math.min(cursor, Math.max(0, steps.length - 1)),
    event = steps[current] ?? null
  useEffect(() => {
    setCursor(
      Math.max(
        0,
        pendingEvent.current
          ? steps.findIndex((node) => node.id === pendingEvent.current)
          : steps.findIndex((node) => node.decision === 'deny')
      )
    )
    setPlaying(false)
    setFocusId('')
    pendingEvent.current = null
  }, [task?.id, report])
  useEffect(() => {
    if (paused || !active) setPlaying(false)
  }, [paused, active])
  useEffect(() => {
    const stopWhenHidden = () => {
      if (document.hidden) setPlaying(false)
    }
    document.addEventListener('visibilitychange', stopWhenHidden)
    return () => document.removeEventListener('visibilitychange', stopWhenHidden)
  }, [])
  useEffect(() => {
    if (!playing || paused) return
    if (current >= steps.length - 1) {
      setPlaying(false)
      return
    }
    const timer = setTimeout(() => {
      setFocusId('')
      setCursor(current + 1)
    }, 1000 / speed)
    return () => clearTimeout(timer)
  }, [current, playing, paused, speed, steps.length])
  const pick = (node: MissionNode) => {
    const step =
      steps.find((step) => step.decision === 'deny' && node.events.some((n) => n.id === step.id)) ??
      steps.find((step) => node.events.some((n) => n.id === step.id))
    if (step) {
      setCursor(steps.indexOf(step))
      setFocusId(node.id)
      setPlaying(false)
    }
  }
  const focusGlobal = (node: ReportNode) => {
    setPlaying(false)
    setFocusId('')
    if (node.root === task?.id)
      setCursor(
        Math.max(
          0,
          steps.findIndex((step) => step.id === node.id)
        )
      )
    else {
      pendingEvent.current = node.id
      onTask(node.root)
    }
  }
  const step = (offset: number) => {
    setFocusId('')
    setPlaying(false)
    setCursor(Math.max(0, Math.min(steps.length - 1, current + offset)))
  }
  const matches = (node: MissionNode) => node.events.some((n) => n.id === event?.id)
  const focusedNode =
    scene.nodes.find((node) => node.id === focusId && matches(node)) ??
    scene.nodes.find((node) => node.kind === 'call' && matches(node)) ??
    scene.nodes.find(matches)
  const visibleTasks = tasks.filter(
    (task) =>
      (!attention || task.decisions.deny || task.decisions.ask || task.detections) &&
      (!project || task.group === project) &&
      (!taskQuery.trim() ||
        [task.label, task.id].join(' ').toLowerCase().includes(taskQuery.trim().toLowerCase()))
  )
  const focusEvent = (node: ReportNode) => {
    const index = steps.findIndex((s) => s.id === node.id)
    if (index >= 0) {
      setPlaying(false)
      setFocusId('')
      setCursor(index)
    }
  }
  if (!task)
    return (
      <section className="mission-empty panel">
        <h1>任务研判</h1>
        <p>报告中没有可回放的任务。</p>
      </section>
    )
  const stage = (
    <div className="mission-stage" data-view={view}>
      <div className="mission-starfield" aria-hidden="true">
        <Starfield
          disableAnimation={paused || !active}
          starColors={['#12ccd8', '#8ca9bd', '#d0c4ee']}
          density={0.65}
          glowIntensity={0.3}
          starSpeed={0.07}
          speed={0.25}
          rotationSpeed={0.008}
          mouseInteraction={false}
          clickWarp={false}
          intro={!paused}
          layers={3}
          opacity={0.7}
          dpr={1.2}
        />
      </div>
      <div className="mission-scanlines" aria-hidden="true" />
      {view === 'trace' ? (
        <TraceStage
          key={task.id}
          scene={scene}
          event={event}
          paused={paused || !active}
          onPick={pick}
        />
      ) : view === 'galaxy' ? (
        <Galaxy
          groups={groups}
          activeEvent={event?.id ?? null}
          paused={paused}
          onInspect={(node) => {
            setExpanded(false)
            onInspect(node.root, node)
          }}
          onPick={focusGlobal}
        />
      ) : (
        <OverviewTimeRiver
          compact
          nodes={task.nodes}
          received={event}
          paused={paused || !active}
          onInspect={(node) => {
            setExpanded(false)
            onInspect(task.id, node)
          }}
          onWindow={(window) => {
            setExpanded(false)
            onWindow(task.id, window)
          }}
        />
      )}
      <div className="mission-stage-label">
        <span>
          {view === 'trace'
            ? 'TRACE TOPOLOGY'
            : view === 'galaxy'
              ? 'GLOBAL TRACES'
              : 'EVENT TIMELINE'}
        </span>
        <span>
          {view === 'trace'
            ? `${scene.nodes.length} 节点 / ${scene.links.length} 关联`
            : view === 'galaxy'
              ? `${groups.length} 分组`
              : `${task.count} 条记录`}
        </span>
      </div>
    </div>
  )
  return (
    <section className="mission-control" aria-label="任务研判工作台">
      {opening?.walkthrough ? <OpeningCase
        report={report} nodes={task.nodes} paused={paused} visible={active} title={opening.title} summary={opening.summary}
        onInspect={(node) => onInspect(task.id, node)}
      /> : <div className="mission-heading">
        <div>
          <span className="eyebrow">天蓬巡迹 / TRACE OPERATIONS</span>
          <h1>
            {opening?.title ?? <>任务研判<span>工作台</span></>}
          </h1>
        </div>
        <div className="mission-report-status">
          <i className="dot signal-dot" aria-hidden="true" />
          事件记录<span>{report.nodes.length.toLocaleString()} EVENTS</span>
        </div>
      </div>}
      {opening && !opening.walkthrough && <p className="mission-opening-summary">{opening.summary}</p>}
      <div className="mission-commandbar" hidden={opening?.walkthrough}>
        <div className="mission-task-select">
          <label htmlFor="mission-task">当前任务</label>
          <span className="glass-control">
            <select id="mission-task" value={task.id} onChange={(e) => onTask(e.target.value)}>
              {tasks.map((item) => (
                <option key={item.id} value={item.id}>
                  {missionTitle(item.label, item.id)}
                </option>
              ))}
            </select>
          </span>
        </div>
        <div className="mission-counters">
          <span>
            <i />
            来源 <b>{task.sources.size}</b>
          </span>
          <span>
            调用 <b>{Object.values(task.decisions).reduce((a, b) => a + b, 0)}</b>
          </span>
          <span className="hot">
            阻断 <b>{task.decisions.deny}</b>
          </span>
          <span className="amber">
            确认 <b>{task.decisions.ask}</b>
          </span>
        </div>
      </div>
      {!opening?.walkthrough && <TaskEvidenceBrief report={report} task={task} onInspect={(node) => onInspect(task.id, node)} />}
      <div className="mission-queue-controls" hidden={opening?.walkthrough}>
        <label htmlFor="mission-search">搜索任务</label>
        <span className="glass-control">
          <input
            id="mission-search"
            type="search"
            value={taskQuery}
            onChange={(e) => setTaskQuery(e.target.value)}
            placeholder="搜索任务名称…"
          />
        </span>
        <span className="glass-control">
          <select
            id="mission-project"
            aria-label="业务线"
            value={project}
            onChange={(e) => setProject(e.target.value)}
          >
            <option value="">全部业务线</option>
            {[...new Set(tasks.map((t) => t.group))].map((group) => (
              <option key={group} value={group}>
                {group}
              </option>
            ))}
          </select>
        </span>
        <span>
          {visibleTasks.length} / {tasks.length} TASKS
        </span>
        {(taskQuery || project) && (
          <button
            className="text-link"
            onClick={() => {
              setTaskQuery('')
              setProject('')
            }}
          >
            清除
          </button>
        )}
      </div>
      <div className="mission-layout" hidden={opening?.walkthrough}>
        <aside className="mission-queue" aria-label="任务队列">
          <div className="mission-queue-head">
            <strong>
              任务队列 <small>{tasks.length}</small>
            </strong>
            <button aria-pressed={attention} onClick={() => setAttention(!attention)}>
              需关注
            </button>
          </div>
          <div className="mission-task-list">
            {!visibleTasks.length && <div className="empty">没有匹配任务</div>}
            {visibleTasks.map((item, index) => (
              <button
                key={item.id}
                className={item.id === task.id ? 'active' : ''}
                onClick={() => onTask(item.id)}
                aria-pressed={item.id === task.id}
              >
                <span className="mission-task-number">{String(index + 1).padStart(2, '0')}</span>
                <span>
                  <strong>{missionTitle(item.label, item.id)}</strong>
                  <small>
                    {item.count.toLocaleString()} 条事件 ·{' '}
                    {item.decisions.deny
                      ? `${item.decisions.deny} 次阻断`
                      : item.decisions.ask
                        ? `${item.decisions.ask} 次确认`
                        : '已归档'}
                  </small>
                  <span className="mission-queue-spark">
                    <Sparkline
                      values={taskPulses.get(item.id) ?? []}
                      className="queue-spark"
                      label="本任务的事件时间分布"
                    />
                  </span>
                </span>
                <i className={item.decisions.deny ? 'deny' : item.decisions.ask ? 'ask' : ''} />
              </button>
            ))}
          </div>
          <div className="mission-queue-foot">
            <span>仅显示当前任务的记录</span>
            <span className="mono">{tasks.length} TRACES</span>
          </div>
        </aside>
        <div className="mission-scene-column">
          <div className="mission-viewbar">
            <PillTabs
              label="研判视图"
              layoutId="mission-view"
              active={view}
              onSelect={setView}
              items={[
                { key: 'trace', label: '调用拓扑' },
                { key: 'galaxy', label: '全局星图' },
                { key: 'time', label: '时间分布' }
              ]}
            />
            <button
              id="mission-focus-trigger"
              className="text-link mission-expand"
              onClick={() => setExpanded(true)}
            >
              放大查看 ↗
            </button>
            <span className="mission-mode">
              <i className={`dot ${playing ? 'live' : ''}`} />
              {playing ? '回放中' : '查看记录'}
            </span>
          </div>
          {expanded ? (
            <div className="mission-stage-placeholder">调用图已在放大视图中打开</div>
          ) : (
            stage
          )}
          <div className="mission-node-picker">
            <label>聚焦节点</label>
            <span className="glass-control">
              <select
                id="mission-node"
                aria-label="选择拓扑节点"
                value={focusedNode?.id ?? ''}
                onChange={(e) => {
                  const node = scene.nodes.find((node) => node.id === e.target.value)
                  if (node) pick(node)
                }}
              >
                <option value="">选择证据节点</option>
                {scene.nodes.map((node) => (
                  <option value={node.id} key={node.id}>
                    {node.label} · {node.count} 条
                  </option>
                ))}
              </select>
            </span>
            <span>滚动查看 · 点击节点查看详情</span>
          </div>
        </div>
        <aside className="mission-inspector" aria-label="当前回放证据">
          <BorderBeam
            colorFrom={event?.decision === 'deny' ? 'var(--hot)' : 'var(--accent)'}
            colorTo="var(--code-title)"
          />
          <div className="mission-inspector-head">
            <span>SELECTED EVENT</span>
            <span className="mono">
              {String(current + 1).padStart(2, '0')} / {steps.length}
            </span>
          </div>
          {event && (
            <div className="mission-event" key={event.id} data-event-id={event.id}>
              <div className={`mission-event-mark ${event.decision ?? ''}`}>
                {event.decision === 'deny'
                  ? '×'
                  : event.decision === 'ask'
                    ? '?'
                    : event.kind === 'source.register'
                      ? '↳'
                      : '⌁'}
              </div>
              <span className="mission-event-type">{eventLabels[event.kind] ?? event.kind}</span>
              <h2>
                {event.decision === 'deny'
                  ? '调用被阻断'
                  : event.decision === 'ask'
                    ? '确认请求'
                    : event.decision === 'positive'
                      ? '检出提示注入'
                      : (focusedNode?.label ?? '事件详情')}
              </h2>
              <dl>
                <div>
                  <dt>事件编号</dt>
                  <dd>#{event.sequence}</dd>
                </div>
                <div>
                  <dt>记录时间</dt>
                  <dd>{timeText(event.time)}</dd>
                </div>
                <div>
                  <dt>执行通道</dt>
                  <dd>{event.lane === 'main' ? '主 Agent' : event.lane}</dd>
                </div>
                {event.risk && (
                  <div>
                    <dt>风险等级</dt>
                    <dd>
                      {{ low: '低', medium: '中', high: '高', critical: '严重' }[event.risk] ??
                        event.risk}
                    </dd>
                  </div>
                )}
              </dl>
              <pre>{eventSummary(event).slice(0, 430)}</pre>
              <button className="btn primary" onClick={() => onInspect(task.id, event)}>
                查看事件详情 <IconExternal size={13} />
              </button>
            </div>
          )}
        </aside>
      </div>
      <div className="mission-playback">
        <div className="mission-playback-main">
          <button
            className="playback-primary"
            aria-label={playing ? '暂停任务回放' : '开始任务回放'}
            disabled={paused || steps.length < 2}
            onClick={() => {
              if (current >= steps.length - 1) setCursor(0)
              setPlaying(!playing)
            }}
          >
            {playing ? <IconPause size={15} /> : <IconPlay size={15} />}
          </button>
          <button
            className="icon-btn"
            aria-label="上一个回放事件"
            disabled={current === 0}
            onClick={() => step(-1)}
          >
            <IconChevronLeft size={14} />
          </button>
          <button
            className="icon-btn"
            aria-label="下一个回放事件"
            disabled={current >= steps.length - 1}
            onClick={() => step(1)}
          >
            <IconChevronRight size={14} />
          </button>
          <div>
            <strong>任务回放</strong>
            <small>
              {event ? timeText(event.time) : '—'} · 关键事件 {current + 1}/{steps.length}
            </small>
          </div>
          <span className="glass-control">
            <select
              id="mission-speed"
              aria-label="任务回放速度"
              value={speed}
              onChange={(e) => setSpeed(Number(e.target.value))}
            >
              <option value={0.5}>0.5×</option>
              <option value={1}>1×</option>
              <option value={2}>2×</option>
            </select>
          </span>
        </div>
        <div className="mission-timeline">
          <div className="mission-event-ticks">
            {steps.map((node, index) => (
              <button
                key={node.id}
                data-event-id={node.id}
                aria-label={`回放事件 ${node.sequence} ${eventLabels[node.kind] ?? node.kind}`}
                aria-pressed={index === current}
                className={`${node.decision ?? ''} ${index <= current ? 'reached' : ''}`}
                onClick={() => {
                  setPlaying(false)
                  setFocusId('')
                  setCursor(index)
                }}
                title={`#${node.sequence} · ${timeText(node.time)}`}
              >
                <span />
              </button>
            ))}
          </div>
          <div
            className="mission-scrubber"
            key={task.id}
            style={
              {
                '--replay-progress': `${steps.length > 1 ? (current / (steps.length - 1)) * 100 : 0}%`
              } as CSSProperties
            }
          >
            <div className="mission-progress-rail" aria-hidden="true">
              <span className="mission-progress-fill" />
              <span className="mission-progress-thumb" />
            </div>
            <input
              type="range"
              id="mission-progress"
              aria-label="任务回放进度"
              min={0}
              max={Math.max(0, steps.length - 1)}
              value={current}
              onChange={(e) => {
                setPlaying(false)
                setFocusId('')
                setCursor(Number(e.target.value))
              }}
            />
          </div>
          <div className="mission-time-labels">
            <span>{steps[0] ? timeText(steps[0].time) : '—'}</span>
            <span>来源、决策与工具结果</span>
            <span>{steps.at(-1) ? timeText(steps.at(-1)!.time) : '—'}</span>
          </div>
        </div>
      </div>
      <Sheet
        open={expanded}
        onClose={() => setExpanded(false)}
        title={missionTitle(task.label, task.id) + ' · 放大视图'}
        centered
        wide
      >
        <div className="mission-focus">
          {expanded && stage}
          <div className="mission-focus-controls">
            <button className="btn" disabled={current === 0} onClick={() => step(-1)}>
              上一事件
            </button>
            <button
              className="btn"
              aria-label={playing ? '暂停专注回放' : '开始专注回放'}
              disabled={paused || steps.length < 2}
              onClick={() => {
                if (current >= steps.length - 1) setCursor(0)
                setPlaying(!playing)
              }}
            >
              {playing ? '暂停' : '播放'}
            </button>
            <div>
              <strong>{event ? (eventLabels[event.kind] ?? event.kind) : '事件记录'}</strong>
              <span>
                {current + 1} / {steps.length} · {event ? timeText(event.time) : ''}
              </span>
            </div>
            <button className="btn" disabled={current >= steps.length - 1} onClick={() => step(1)}>
              下一事件
            </button>
            <button
              className="btn primary"
              disabled={!event}
              onClick={() => {
                setExpanded(false)
                if (event) onInspect(task.id, event)
              }}
            >
              查看详情 ↗
            </button>
          </div>
        </div>
      </Sheet>
      <AnalysisDeck
        key={task.id}
        report={report}
        root={task.id}
        event={event}
        onInspect={onInspect}
        onWorkspace={onWorkspace}
        onFocus={focusEvent}
        onWindow={onWindow}
        paused={paused || !active}
      />
      {onWorkspace && (
        <WorkspaceLinks
          pages={['timeline', 'trace']}
          onOpen={(page) => onWorkspace(page, task.id)}
        />
      )}
    </section>
  )
}
