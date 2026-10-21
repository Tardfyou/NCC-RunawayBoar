import { useEffect, useImperativeHandle, useMemo, useRef, useState, type RefObject } from 'react'
import { createTimeRiver } from '../vendor/aisafety-overview/time-river.js'
import { watchAppearance } from '../vendor/aihot/appearance.js'
import { eventLabels, timeText } from './observatory-data.js'
import type { TimeWindow } from '../types.js'
import type { ReportNode } from '../../src/report/report.js'
const lanes: Record<string, string> = {
  'source.register': 'opinion',
  'detector.result': 'attack',
  'alignment.assessment': 'alignment',
  'tool.decision': 'defense',
  'tool.approval': 'governance',
  'tool.final-result': 'tools',
  'tool.unadmitted-result': 'tools',
  'agent.created': 'agent',
  'model.request-admitted': 'eval',
  'effect.observed': 'incident'
}
export interface RiverHandle {
  landing(node: ReportNode): { x: number; y: number } | null
}
export function OverviewTimeRiver({
  nodes,
  paused,
  received,
  onInspect,
  onWindow,
  compact = false,
  handle
}: {
  nodes: ReportNode[]
  paused: boolean
  received: ReportNode | null
  onInspect(node: ReportNode): void
  handle?: RefObject<RiverHandle | null>
  onWindow?(window: TimeWindow): void
  compact?: boolean
}) {
  const canvas = useRef<HTMLCanvasElement>(null),
    engine = useRef<ReturnType<typeof createTimeRiver> | null>(null),
    open = useRef(onInspect)
  open.current = onInspect
  const fallbackHandle = useRef<RiverHandle | null>(null)
  const windowCallback = useRef(onWindow)
  windowCallback.current = onWindow
  const [windowKind, setWindowKind] = useState(''),
    [windowBin, setWindowBin] = useState(0)
  const [selected, setSelected] = useState('')
  const data = useMemo(() => {
    const cards = nodes.map((node) => ({
      id: node.id,
      title: `#${node.sequence} ${eventLabels[node.kind] ?? node.kind} · ${node.source?.preview?.slice(0, 60) ?? node.lane}`,
      at: node.time,
      topicSlugs: [lanes[node.kind] ?? 'ainews'],
      href: node.id,
      sourceIds: node.source ? [node.id] : []
    }))
    return {
      cards,
      from: new Date(
        cards.length ? Math.min(...cards.map((card) => Date.parse(card.at))) : 0
      ).toISOString(),
      snapshotAt: new Date(
        cards.length ? Math.max(...cards.map((card) => Date.parse(card.at))) : 1
      ).toISOString()
    }
  }, [nodes])
  useImperativeHandle(
    handle ?? fallbackHandle,
    () => ({
      landing(node) {
        return (
          engine.current?.landing({ topics: [lanes[node.kind] ?? 'ainews'], at: node.time }) ?? null
        )
      }
    }),
    []
  )
  useEffect(() => {
    if (!canvas.current || !nodes.length) return
    const el = canvas.current,
      media = matchMedia('(prefers-reduced-motion: reduce)')
    const instance = createTimeRiver({
      canvas: el,
      data,
      reduce: media.matches,
      onWindow(window) {
        const kinds = [
          ...new Set(
            nodes.filter((node) => lanes[node.kind] === window.lane).map((node) => node.kind)
          )
        ]
        windowCallback.current?.({
          start: window.start,
          end: window.end,
          kind: kinds.length === 1 ? kinds[0]! : null,
          label: '所选时间窗口'
        })
      },
      onOpen(id) {
        const node = nodes.find((n) => n.id === id)
        if (node) {
          setSelected(id)
          open.current(node)
        }
      }
    })
    engine.current = instance
    instance.setPaused(paused)
    let inView = false
    const resize = new ResizeObserver(() => instance.resize())
    resize.observe(el)
    const observer = new IntersectionObserver(([entry]) => {
      inView = !!entry?.isIntersecting
      instance.setVisible(inView && !document.hidden)
    })
    observer.observe(el)
    const unwatch = watchAppearance(() => instance.refreshTheme()),
      visibility = () => instance.setVisible(inView && !document.hidden),
      motion = () => instance.setReduced(media.matches)
    media.addEventListener('change', motion)
    document.addEventListener('visibilitychange', visibility)
    return () => {
      resize.disconnect()
      observer.disconnect()
      unwatch()
      instance.destroy()
      engine.current = null
      media.removeEventListener('change', motion)
      document.removeEventListener('visibilitychange', visibility)
    }
  }, [data, nodes])
  useEffect(() => engine.current?.setPaused(paused), [paused])
  useEffect(() => {
    if (received) {
      setSelected(received.id)
      const card = data.cards.find((c) => c.id === received.id)
      if (card)
        engine.current?.receive({
          ...card,
          topics: card.topicSlugs,
          category: null,
          sources: card.sourceIds.length
        })
    }
  }, [received, data])
  return (
    <section className={`overview-time-river ${compact ? 'task-time-river' : ''}`}>
      <header>
        <strong>{compact ? '时间分布' : '03 / 关键证据时间流'}</strong>
        <span>
          {nodes.length.toLocaleString()} 条{compact ? '事件' : '关键记录'} · 按原始时间排列
        </span>
      </header>
      <div className="overview-time-scroll">
        <canvas ref={canvas} aria-label="关键证据时间分布，扫描光带仅表示浏览动画" />
      </div>
      {onWindow && (
        <div className="time-window-controls">
          <span className="glass-control">
            <select
              aria-label="时间分布类型"
              value={windowKind}
              onChange={(e) => setWindowKind(e.target.value)}
            >
              <option value="">全部类型</option>
              {[...new Set(nodes.map((node) => node.kind))].map((kind) => (
                <option key={kind} value={kind}>
                  {eventLabels[kind] ?? kind}
                </option>
              ))}
            </select>
          </span>
          <label>
            时间窗口{' '}
            <input
              aria-label="时间窗口"
              type="range"
              min="0"
              max="31"
              value={windowBin}
              onChange={(e) => setWindowBin(Number(e.target.value))}
            />
          </label>
          <button
            className="text-link"
            data-start={
              Date.parse(data.from) +
              ((Date.parse(data.snapshotAt) + 1 - Date.parse(data.from)) * windowBin) / 32
            }
            data-end={
              Date.parse(data.from) +
              ((Date.parse(data.snapshotAt) + 1 - Date.parse(data.from)) * (windowBin + 1)) / 32
            }
            onClick={() =>
              onWindow({
                start:
                  Date.parse(data.from) +
                  ((Date.parse(data.snapshotAt) + 1 - Date.parse(data.from)) * windowBin) / 32,
                end:
                  Date.parse(data.from) +
                  ((Date.parse(data.snapshotAt) + 1 - Date.parse(data.from)) * (windowBin + 1)) /
                    32,
                kind: windowKind || null,
                label: '所选时间窗口'
              })
            }
          >
            查看窗口记录 ↗
          </button>
        </div>
      )}
      <footer>
        <span className="glass-control">
          <select
            aria-label="选择时间流证据"
            value={selected || nodes[0]?.id || ''}
            onChange={(e) => setSelected(e.target.value)}
          >
            {nodes.map((node) => (
              <option value={node.id} key={node.id}>
                #{node.sequence} · {timeText(node.time)} · {eventLabels[node.kind] ?? node.kind}
              </option>
            ))}
          </select>
        </span>
        <button
          className="text-link"
          onClick={() => {
            const node = nodes.find((n) => n.id === selected) ?? nodes[0]
            if (node) onInspect(node)
          }}
        >
          查看证据 ↗
        </button>
        <span>光带与粒子为回放提示</span>
      </footer>
    </section>
  )
}
