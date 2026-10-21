import { useEffect, useMemo, useRef, useState } from 'react'
import type { ReportNode, SecurityReport } from '../../src/report/report.js'
import { sourceLabels } from '../report-tasks.js'
import { Galaxy } from './Galaxy.js'
import { EventRiver } from './EventRiver.js'
import { galaxyGroups, dimensionNames, nodeTitle, timeText } from './observatory-data.js'
import { IssueDots, type IssueGrid } from '../vendor/aihot/IssueDots.js'
import { IconChevronLeft, IconChevronRight, IconArrowUpRight } from '../vendor/aihot/icons.js'
import type { TimeWindow } from './Activity.js'
function excerpt(node: ReportNode) {
  let text = node.source?.preview ?? nodeTitle(node)
  for (let i = 0; i < 5; i++)
    try {
      const value = JSON.parse(text)
      const next =
        typeof value.body === 'string'
          ? value.body
          : Array.isArray(value.content)
            ? value.content
                .filter((part: { text?: unknown }) => typeof part.text === 'string')
                .map((part: { text: string }) => part.text)
                .join('\n')
            : value.result && typeof value.result === 'object'
              ? JSON.stringify(value.result)
              : null
      if (!next) break
      text = next
    } catch {
      break
    }
  return text
}
export function Observatory({
  report,
  selected,
  paused,
  onPause,
  onSelect,
  onWindow
}: {
  report: SecurityReport
  selected: string | null
  paused: boolean
  onPause(): void
  onSelect(node: ReportNode): void
  onWindow(window: TimeWindow): void
}) {
  const [index, setIndex] = useState(0),
    [visible, setVisible] = useState(false)
  const container = useRef<HTMLElement>(null)
  const sources = useMemo(() => report.nodes.filter((node) => node.source), [report])
  const scanSources = useMemo(
    () =>
      sources
        .filter((node) => (node.source?.preview?.length ?? 0) >= 20)
        .sort(
          (a, b) =>
            Number(!!b.source?.ranges.length) * 10 +
            Number(!b.source?.preview?.trimStart().startsWith('{')) -
            (Number(!!a.source?.ranges.length) * 10 +
              Number(!a.source?.preview?.trimStart().startsWith('{')))
        ),
    [sources]
  )
  const groups = useMemo(() => galaxyGroups(report), [report])
  const currentIndex = scanSources.length ? index % scanSources.length : 0,
    current = scanSources[currentIndex]
  const recentDecisions = useMemo(
    () => report.nodes.filter((node) => node.kind === 'tool.decision').slice(-48),
    [report]
  )
  const grid = useMemo<IssueGrid>(
    () => ({
      columns: 16,
      cells: Array.from({ length: Math.max(32, recentDecisions.length) }, (_, i) => {
        const node = recentDecisions[i]
        return node
          ? {
              key: node.id,
              label: `#${node.sequence} · ${node.decision} · ${timeText(node.time)}`,
              state: node.id === selected ? 'current' : 'issue',
              decision: node.decision
            }
          : { key: `empty-${i}`, label: '', state: 'none' }
      })
    }),
    [recentDecisions, selected]
  )
  useEffect(() => {
    const observer = new IntersectionObserver(([entry]) => setVisible(!!entry?.isIntersecting))
    if (container.current) observer.observe(container.current)
    return () => observer.disconnect()
  }, [])
  useEffect(() => {
    if (paused || !visible || scanSources.length < 2) return
    const timer = setInterval(() => {
      if (!document.hidden) setIndex((i) => (i + 1) % scanSources.length)
    }, 5500)
    return () => clearInterval(timer)
  }, [paused, visible, scanSources])
  const choose = (id: string) => {
    const node = report.nodes.find((node) => node.id === id)
    if (node) onSelect(node)
  }
  const move = (step: number) => {
    onPause()
    setIndex((currentIndex + step + scanSources.length) % scanSources.length)
  }
  const queue = Array.from(
    { length: Math.min(6, scanSources.length) },
    (_, i) => scanSources[(currentIndex + i) % scanSources.length]!
  )
  return (
    <section className="evidence-atlas panel" aria-label="证据观测台" ref={container}>
      <div className="atlas-header">
        <strong>证据观测台</strong>
        <span>
          01 来源扫描 <i>→</i> 02 立体星图 <i>→</i> 03 事件流 <i>→</i> 04 风险观察
        </span>
        <span className="atlas-status">
          <i className={`dot ${paused ? '' : 'live'}`} />
          归档回放
        </span>
      </div>
      <div className="atlas-grid">
        <div className="atlas-scanner">
          <div className="section-tag">
            <span>01 / 来源扫描 · {sources.length.toLocaleString()} 条</span>
            <div className="scan-controls">
              <button
                aria-label="上一个来源"
                disabled={scanSources.length < 2}
                onClick={() => move(-1)}
              >
                <IconChevronLeft size={13} />
              </button>
              <button
                aria-label="下一个来源"
                disabled={scanSources.length < 2}
                onClick={() => move(1)}
              >
                <IconChevronRight size={13} />
              </button>
            </div>
          </div>
          {current ? (
            <button
              key={current.id}
              className="scan-card atlas-scan-card"
              onClick={() => onSelect(current)}
            >
              <div className="atlas-scan-light" aria-hidden="true" />
              <div className="atlas-source-meta">
                <span>{sourceLabels[current.source!.kind] ?? current.source!.kind}</span>
                <span className="mono">{timeText(current.time)}</span>
              </div>
              <h3>{excerpt(current).slice(0, 100)}</h3>
              <p>
                {excerpt(current).slice(100, 310) ||
                  `来源 #${current.sequence} · ${current.source!.ranges.length ? '包含检测定位' : '公开上下文片段'}`}
              </p>
              <div className="atlas-read-progress">
                <span />
              </div>
              <div className="atlas-card-foot">
                <span>{current.source!.ranges.length ? '含检测定位' : '已归档'}</span>
                <span>
                  查看证据 <IconArrowUpRight size={12} />
                </span>
              </div>
            </button>
          ) : (
            <div className="empty">当前报告没有公开来源片段</div>
          )}
          <div className="atlas-queue-title">
            来源流 <span>按归档片段浏览</span>
          </div>
          <div className="atlas-source-queue">
            {queue.map((node, i) => (
              <button
                key={node.id}
                className={i === 0 ? 'active' : ''}
                onClick={() => {
                  onPause()
                  setIndex((currentIndex + i) % scanSources.length)
                }}
              >
                <i />
                <time>{timeText(node.time)}</time>
                <span>{excerpt(node).slice(0, 75)}</span>
              </button>
            ))}
          </div>
          <div className="follow">
            <span>{paused ? '来源扫描已暂停' : '自动浏览归档来源'}</span>
            <span className="mono">
              {String(scanSources.length ? currentIndex + 1 : 0).padStart(2, '0')} /{' '}
              {scanSources.length}
            </span>
          </div>
        </div>
        <div className="atlas-main">
          <Galaxy
            groups={groups}
            activeEvent={current?.id ?? null}
            paused={paused}
            onInspect={onSelect}
          />
          <div className="atlas-lower">
            <div className="atlas-ledger">
              <div className="section-tag">
                <strong>汇入记录</strong>
                <span>来源片段与根任务</span>
              </div>
              {queue.slice(0, 4).map((node, i) => (
                <button
                  key={node.id}
                  className={i === 0 ? 'active' : ''}
                  onClick={() => onSelect(node)}
                >
                  <time>{timeText(node.time)}</time>
                  <span>{excerpt(node).slice(0, 65)}</span>
                  <small>{sourceLabels[node.source!.kind] ?? node.source!.kind}</small>
                </button>
              ))}
            </div>
            <div className="atlas-spectrum">
              <div className="section-tag">
                <strong>数据频谱</strong>
                <span>柱高为分组记录数</span>
              </div>
              <div className="spectrum-bars">
                {([0, 1, 2] as const).map((arm) => {
                  const members = groups.filter((group) => group.arm === arm),
                    max = Math.max(...members.map((group) => group.count), 1)
                  return (
                    <div className={`spectrum-arm arm-${arm}`} key={arm}>
                      <div>
                        {members.slice(0, 18).map((group) => (
                          <button
                            key={group.id}
                            style={{ height: `${Math.max(4, (group.count / max) * 100)}%` }}
                            aria-label={`${group.label}，${group.count} 条记录`}
                            title={`${group.label} · ${group.count}`}
                            onClick={() => onSelect(group.nodes[0]!)}
                          />
                        ))}
                      </div>
                      <span>{dimensionNames[arm]}</span>
                    </div>
                  )
                })}
              </div>
            </div>
          </div>
        </div>
      </div>
      <EventRiver report={report} activeTime={current?.time ?? null} onInspect={onWindow} />
      <div className="atlas-decision-strip">
        <div>
          <span className="eyebrow">DECISION INDEX</span>
          <strong>最近 {recentDecisions.length} 项工具决策</strong>
        </div>
        <IssueDots grid={grid} onSelect={choose} paused={paused} />
        <select
          id="decision-jump"
          aria-label="定位工具决策"
          value=""
          disabled={!recentDecisions.length}
          onChange={(event) => choose(event.target.value)}
        >
          <option value="">定位一条决策…</option>
          {recentDecisions.map((node) => (
            <option key={node.id} value={node.id}>
              #{node.sequence} · {node.decision} · {timeText(node.time)}
            </option>
          ))}
        </select>
      </div>
    </section>
  )
}
