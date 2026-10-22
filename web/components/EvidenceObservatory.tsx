import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react'
import type { ReportNode, SecurityReport } from '../../src/report/report.js'
import type { TimeWindow } from '../types.js'
import { Galaxy, sphereId, type SphereArrival } from './Galaxy.js'
import { OverviewTimeRiver, type RiverHandle } from './OverviewTimeRiver.js'
import { galaxyGroups, eventLabels, timeText } from './observatory-data.js'
import { summarizeTasks, sourceLabels } from '../report-tasks.js'
import { missionTitle, eventSummary, missionSteps } from './mission-data.js'
import { Reveal } from '../vendor/aisafety-overview/Reveal.js'
import { scrollBehavior } from '../vendor/aihot/motion.js'
import { TaskConstellation } from './TaskConstellation.js'
export function EvidenceObservatory({
  report,
  paused,
  onInspect,
  onWindow
}: {
  report: SecurityReport
  paused: boolean
  onInspect(node: ReportNode): void
  onWindow(window: TimeWindow): void
}) {
  const section = useRef<HTMLElement>(null),
    fx = useRef<HTMLCanvasElement>(null),
    spectrum = useRef<HTMLCanvasElement>(null),
    send = useRef<HTMLElement>(null),
    flow = useRef<HTMLOListElement>(null)
  const river = useRef<RiverHandle | null>(null)
  const [sectionIndex, setSectionIndex] = useState('scan')
  const [delivered, setDelivered] = useState<ReportNode | null>(null)
  const groups = useMemo(() => galaxyGroups(report), [report])
  const tasks = useMemo(() => summarizeTasks(report).filter((t) => t.hasUser), [report])
  const cards = useMemo(
    () =>
      tasks.flatMap((task) => {
        const source = task.nodes.find(
          (n) =>
            n.kind === 'source.register' &&
            n.source?.kind !== 'user' &&
            n.source?.kind !== 'mcp-description' &&
            n.source?.preview
        )
        const decision =
          task.nodes.find((n) => n.kind === 'tool.decision' && n.decision === 'deny') ??
          task.nodes.find((n) => n.kind === 'tool.decision')
        return [source, decision]
          .filter((n): n is ReportNode => !!n)
          .map((event) => ({
            event,
            task,
            title: missionTitle(task.label, task.id),
            summary:
              event.source?.preview?.slice(0, 170) ??
              `${eventSummary(event)}。该任务记录 ${task.count} 条事件，包含 ${task.sources.size} 类来源。`,
            route: groups.filter((g) => g.nodes.some((n) => n.id === event.id)).map(sphereId)
          }))
      }),
    [tasks, groups]
  )
  const [index, setIndex] = useState(0),
    [turning, setTurning] = useState(false),
    [hover, setHover] = useState(false),
    [visible, setVisible] = useState(false),
    [reduce, setReduce] = useState(false),
    [hidden, setHidden] = useState(document.hidden),
    [arrival, setArrival] = useState<SphereArrival | null>(null),
    [logs, setLogs] = useState<
      { event: ReportNode; title: string; route: string[]; lit: string[]; key: number }[]
    >([]),
    [flowIndex, setFlowIndex] = useState(0),
    [seen, setSeen] = useState<Set<string>>(new Set())
  const clock = useRef({ elapsed: 0, sent: false, target: -1, flow: 0, serial: 0 })
  const card = cards[index % Math.max(1, cards.length)],
    next =
      cards[
        (clock.current.target >= 0 ? clock.current.target : index + 1) % Math.max(1, cards.length)
      ]
  const riverNodes = useMemo(() => {
    const ids = new Set([
      ...tasks.flatMap((task) => missionSteps(report, task.id).map((n) => n.id)),
      ...cards.map((card) => card.event.id)
    ])
    return report.nodes.filter(
      (node) =>
        ids.has(node.id) || node.kind === 'alignment.assessment' || node.kind === 'tool.approval'
    )
  }, [report, tasks, cards])
  const logsRef = useRef(logs)
  logsRef.current = logs
  const running = !paused && !reduce && !hover && visible && !hidden
  const lookup = useMemo(() => new Map(groups.map((g) => [sphereId(g), g])), [groups])
  useEffect(() => {
    const media = matchMedia('(prefers-reduced-motion: reduce)'),
      motion = () => setReduce(media.matches),
      visibility = () => setHidden(document.hidden)
    motion()
    media.addEventListener('change', motion)
    document.addEventListener('visibilitychange', visibility)
    const observer = new IntersectionObserver(([entry]) => setVisible(!!entry?.isIntersecting), {
      threshold: 0.05
    })
    if (section.current) observer.observe(section.current)
    return () => {
      observer.disconnect()
      media.removeEventListener('change', motion)
      document.removeEventListener('visibilitychange', visibility)
    }
  }, [])
  const receive = () => {
    if (!card || clock.current.sent) return
    clock.current.sent = true
    const rect = send.current?.getBoundingClientRect(),
      key = ++clock.current.serial
    setArrival({
      key,
      ids: card.route,
      from: rect ? { x: rect.right, y: rect.top + rect.height / 2 } : null
    })
    setLogs((old) =>
      [{ event: card.event, title: card.title, route: card.route, lit: [], key }, ...old].slice(
        0,
        3
      )
    )
    setSeen((old) => new Set([...old, card.event.id]))
  }
  const receiveRef = useRef(receive)
  receiveRef.current = receive
  useEffect(() => {
    if (!running || !card) return
    let frame = 0,
      last = performance.now()
    const tick = (now: number) => {
      const dt = Math.min(64, now - last)
      last = now
      clock.current.elapsed += dt
      clock.current.flow += dt * 0.02
      if (clock.current.flow >= 24) {
        clock.current.flow -= 24
        setFlowIndex((i) => (i + 1) % cards.length)
      }
      if (flow.current) flow.current.style.transform = `translateY(${-clock.current.flow}px)`
      if (clock.current.elapsed >= 3000) receiveRef.current()
      if (clock.current.elapsed >= 4300) setTurning(true)
      if (clock.current.elapsed >= 5250) {
        const target = clock.current.target
        clock.current.elapsed = 0
        clock.current.sent = false
        clock.current.target = -1
        setTurning(false)
        setIndex((i) => (target >= 0 ? target : i + 1) % cards.length)
        return
      }
      frame = requestAnimationFrame(tick)
    }
    frame = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(frame)
  }, [running, index, cards.length])
  const step = (delta: number) => {
    if (!cards.length) return
    const target = (index + delta + cards.length) % cards.length
    if (!running) {
      clock.current.elapsed = 0
      clock.current.sent = false
      clock.current.target = -1
      setTurning(false)
      setIndex(target)
    } else {
      clock.current.target = target
      clock.current.elapsed = 4300
      clock.current.sent = true
      setTurning(true)
    }
  }
  const style = (i: number) => ({ '--i': i }) as CSSProperties
  const renderCard = (item: NonNullable<typeof card>, state: 'under' | 'turning' | 'current') => (
    <article
      key={item.event.id + ':' + (state === 'under' ? 'under' : 'front')}
      className="overview-flip-card"
      data-state={state}
      data-event-id={item.event.id}
      aria-hidden={state === 'under'}
      inert={state === 'under'}
      style={
        {
          '--fam':
            item.event.decision === 'deny'
              ? '216 106 82'
              : item.event.decision === 'ask'
                ? '184 135 58'
                : 'var(--scan-neutral)'
        } as CSSProperties
      }
    >
      <svg className="overview-flip-trace" aria-hidden="true">
        <rect
          className="overview-flip-trace-line"
          width="100%"
          height="100%"
          rx="11"
          pathLength="1"
        />
        <rect
          className="overview-flip-trace-head"
          width="100%"
          height="100%"
          rx="11"
          pathLength="1"
        />
      </svg>
      <p className="overview-flip-meta">
        <span className="overview-flip-kind">{eventLabels[item.event.kind] ?? '事件记录'}</span>
        <span className="overview-flip-source">{item.task.group}</span>
        <time dateTime={item.event.time}>{timeText(item.event.time)}</time>
      </p>
      <h3 className="overview-flip-title">
        <button onClick={() => onInspect(item.event)}>
          <Reveal text={item.title} at={450} ms={700} on={!reduce && state !== 'under'} />
        </button>
      </h3>
      <p className="overview-flip-summary">
        <Reveal text={item.summary} at={1150} ms={1000} on={!reduce && state !== 'under'} />
      </p>
      <p className="overview-flip-topics">
        <span>
          {item.event.source
            ? (sourceLabels[item.event.source.kind] ?? item.event.source.kind)
            : '工具准入'}
        </span>
        <span>#{item.event.sequence}</span>
      </p>
      <dl className="overview-flip-labels">
        {[
          ['来源', String(item.task.sources.size) + ' 类'],
          ['调用', String(Object.values(item.task.decisions).reduce((a, b) => a + b, 0)) + ' 次'],
          [
            '决策',
            item.event.decision
              ? ({ allow: '放行', ask: '确认', deny: '阻断', positive: '检出' }[
                  item.event.decision
                ] ?? '未提供')
              : '未提供'
          ]
        ].map(([name, value], i) => (
          <div key={name} style={style(i)}>
            <dt>{name}</dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>
      <footer className="overview-flip-send">
        <span>{seen.has(item.event.id) ? '已展示' : '归档证据'}</span>
        <i ref={state === 'under' ? undefined : send}>关联星图</i>
      </footer>
    </article>
  )
  if (!card) return null
  return (
    <section
      ref={section}
      id="home-observatory"
      className="evidence-observatory"
      aria-label="任务观测总览"
      data-running={running}
      data-reduce={reduce}
      data-static={paused || reduce || hover}
    >
      <header className="overview-heading">
        <strong>任务观测台</strong>
        <nav className="overview-index" aria-label="本页内容">
          <ol>
            {[
              { key: 'scan', label: '证据扫描' },
              { key: 'map', label: '立体星图' },
              { key: 'river', label: '事件时间流' },
              { key: 'tasks', label: '任务观察' }
            ].map((item, i) => (
              <li key={item.key}>
                <button
                  data-observation-section={item.key}
                  aria-current={sectionIndex === item.key ? 'location' : undefined}
                  onClick={() => {
                    setSectionIndex(item.key)
                    const target = section.current?.querySelector<HTMLElement>(
                      '[data-observation-target=' + item.key + ']'
                    )
                    target?.scrollIntoView({ behavior: scrollBehavior(), block: 'start' })
                    target?.focus({ preventScroll: true })
                  }}
                >
                  <small>{String(i + 1).padStart(2, '0')}</small>
                  <span>{item.label}</span>
                </button>
              </li>
            ))}
          </ol>
        </nav>
        <span>
          <i className="dot signal-dot" aria-hidden="true" />
          {paused ? '回放已暂停' : '归档回放'}
        </span>
      </header>
      <canvas ref={fx} className="overview-fx" aria-hidden="true" />
      <div className="overview-deck">
        <section
          className="overview-flip-scan"
          data-observation-target="scan"
          aria-label="证据扫描"
          tabIndex={-1}
        >
          <header className="overview-flip-heading">
            <span>01 / 证据扫描</span>
            <span className="overview-flip-count">
              {index + 1} / {cards.length}
            </span>
            <span className="overview-flip-steps">
              <button aria-label="上一条扫描证据" onClick={() => step(-1)}>
                ‹
              </button>
              <button aria-label="下一条扫描证据" onClick={() => step(1)}>
                ›
              </button>
            </span>
          </header>
          <div
            className="overview-flip-stage"
            data-turning={turning}
            onPointerEnter={(e) => {
              if (e.pointerType === 'mouse') setHover(true)
            }}
            onPointerLeave={() => setHover(false)}
            onFocus={() => setHover(true)}
            onBlur={(e) => {
              if (!e.currentTarget.contains(e.relatedTarget)) setHover(false)
            }}
          >
            <i className="overview-flip-page" aria-hidden="true" />
            <i className="overview-flip-page" aria-hidden="true" />
            {next && next !== card && renderCard(next, 'under')}
            {renderCard(card, turning ? 'turning' : 'current')}
          </div>
          <div className="overview-flow">
            <p>
              证据流 <span>已展示的标 ✓</span>
            </p>
            <div>
              <ol ref={flow}>
                {Array.from({ length: 10 }, (_, i) => cards[(flowIndex + i) % cards.length]!).map(
                  (item, i) => (
                    <li key={flowIndex + ':' + i}>
                      <i />
                      <time>{timeText(item.event.time)}</time>
                      <button onClick={() => onInspect(item.event)}>{item.title}</button>
                      {seen.has(item.event.id) && <b>✓</b>}
                    </li>
                  )
                )}
              </ol>
            </div>
          </div>
        </section>
        <div
          className="overview-sphere"
          data-observation-target="map"
          role="region"
          aria-label="立体星图"
          tabIndex={-1}
        >
          <Galaxy
            groups={groups}
            activeEvent={logs[0]?.event.id ?? card.event.id}
            paused={!running}
            onInspect={onInspect}
            arrival={arrival}
            fx={fx}
            spectrum={spectrum}
            landing={() => river.current?.landing(logs[0]?.event ?? card.event) ?? null}
            onDelivered={(key) => {
              const record = logsRef.current.find((log) => log.key === key)
              if (record) setDelivered(record.event)
            }}
            onImpact={(id) =>
              setLogs((old) =>
                old.map((log, i) =>
                  i === 0 && !log.lit.includes(id) ? { ...log, lit: [...log.lit, id] } : log
                )
              )
            }
          />
          <div className="overview-low">
            <section>
              <header>
                关联记录 <small>按当前证据归属定位</small>
              </header>
              <div className="overview-log">
                {logs.length ? (
                  logs.map((log) => (
                    <article key={log.key}>
                      <button onClick={() => onInspect(log.event)}>
                        <time>{timeText(log.event.time)}</time>
                        {log.title}
                      </button>
                      <div>
                        {log.route.map((id, i) => (
                          <span key={id} data-lit={log.lit.includes(id)} style={style(i)}>
                            {lookup.get(id)?.arm === 2
                              ? missionTitle(lookup.get(id)!.label, lookup.get(id)!.id)
                              : lookup.get(id)?.label}
                          </span>
                        ))}
                      </div>
                    </article>
                  ))
                ) : (
                  <p>选择一条证据，或等待扫描关联。</p>
                )}
              </div>
            </section>
            <section>
              <header>
                记录频谱 <small>柱高对应记录数量</small>
              </header>
              <canvas
                ref={spectrum}
                className="overview-spectrum"
                aria-label="上下文来源、工具调用与根任务记录数量频谱"
              />
            </section>
          </div>
        </div>
      </div>
      <div
        className="observation-section"
        data-observation-target="river"
        role="region"
        aria-label="事件时间流"
        tabIndex={-1}
      >
        <OverviewTimeRiver
          nodes={riverNodes}
          paused={!running}
          received={delivered}
          onInspect={onInspect}
          handle={river}
        />
      </div>
      <div className="overview-complete">
        <button
          className="text-link"
          onClick={() =>
            onWindow({
              label: '全部归档事件',
              kind: '',
              start: Math.min(...report.nodes.map((n) => Date.parse(n.time))),
              end: Math.max(...report.nodes.map((n) => Date.parse(n.time))) + 1
            })
          }
        >
          查看全部 {report.nodes.length.toLocaleString()} 条事件 ↗
        </button>
      </div>
      <div
        className="observation-section"
        data-observation-target="tasks"
        role="region"
        aria-label="任务观察"
        tabIndex={-1}
      >
        <TaskConstellation
          tasks={tasks}
          activeRoot={logs[0]?.event.root ?? card.task.id}
          paused={!running}
          onInspect={onInspect}
        />
      </div>
    </section>
  )
}
