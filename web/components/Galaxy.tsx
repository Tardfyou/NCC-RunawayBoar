import { useEffect, useMemo, useRef, useState, type RefObject } from 'react'
import {
  createSphere,
  type SphereController,
  type SphereData
} from '../vendor/aisafety-overview/sphere-engine.js'
import { missionTitle } from './mission-data.js'
import { watchAppearance } from '../vendor/aihot/appearance.js'
import { dimensionNames, representative, type GalaxyGroup } from './observatory-data.js'
import type { ReportNode } from '../../src/report/report.js'

export const sphereId = (group: GalaxyGroup) => ['s:', 'e:', 'p:'][group.arm] + group.id
export interface SphereArrival {
  key: number
  ids: string[]
  from: { x: number; y: number } | null
}
export function Galaxy({
  groups,
  activeEvent,
  paused,
  onPick,
  onInspect,
  arrival,
  fx,
  spectrum,
  landing,
  onImpact,
  onDelivered
}: {
  groups: GalaxyGroup[]
  activeEvent: string | null
  paused: boolean
  onPick?(node: ReportNode): void
  onInspect(node: ReportNode): void
  arrival?: SphereArrival | null
  fx?: RefObject<HTMLCanvasElement | null>
  spectrum?: RefObject<HTMLCanvasElement | null>
  landing?: () => { x: number; y: number } | null
  onImpact?: (id: string) => void
  onDelivered?: (key: number) => void
}) {
  const canvas = useRef<HTMLCanvasElement>(null),
    localFx = useRef<HTMLCanvasElement>(null),
    engine = useRef<SphereController | null>(null)
  const [selected, setSelected] = useState(''),
    [zoom, setZoom] = useState(1),
    [pan, setPan] = useState(false)
  const callbacks = useRef({ onPick, onImpact, landing, onDelivered })
  callbacks.current = { onPick, onImpact, landing, onDelivered }
  const active =
    groups.find((g) => g.id === selected) ??
    groups.find((g) => g.nodes.some((n) => n.id === activeEvent)) ??
    groups[0]
  const lookup = useMemo(() => new Map(groups.map((g) => [sphereId(g), g])), [groups])
  const currentLookup = useRef(lookup)
  currentLookup.current = lookup
  const data = useMemo<SphereData>(
    () => ({
      arcs: groups
        .filter((g) => g.arm !== 2)
        .flatMap((g) =>
          groups
            .filter((root) => root.arm === 2 && g.nodes.some((n) => n.root === root.id))
            .slice(0, 3)
            .map((root) => [sphereId(g), sphereId(root)] as [string, string])
        ),
      faces: ([0, 1, 2] as const).map((arm) => {
        const peers = groups.filter((g) => g.arm === arm)
        const category = (g: GalaxyGroup) =>
          arm === 0
            ? 'tech'
            : arm === 2
              ? 'risk'
              : g.label.includes('阻断')
                ? 'attack'
                : g.label.includes('确认')
                  ? 'kind'
                  : 'defense'
        const categories = [...new Set(peers.map(category))]
        return {
          key: (['sources', 'events', 'papers'] as const)[arm],
          name: dimensionNames[arm],
          groups: categories.map((key) => ({
            key,
            name:
              arm === 1
                ? ({ attack: '阻断', kind: '确认', defense: '放行', tech: '来源', risk: '任务' }[
                    key
                  ] ?? key)
                : dimensionNames[arm],
            items: peers.filter((g) => category(g) === key).reduce((a, g) => a + g.count, 0),
            members: peers.filter((g) => category(g) === key).length
          })),
          nodes: peers.map((g) => ({
            id: sphereId(g),
            name: g.arm === 2 ? missionTitle(g.label, g.id) : g.label,
            n: g.count,
            group: category(g)
          }))
        }
      })
    }),
    [groups]
  )
  useEffect(() => {
    if (!canvas.current || !(fx?.current ?? localFx.current)) return
    const media = matchMedia('(prefers-reduced-motion: reduce)')
    const instance = createSphere({
      canvas: canvas.current,
      fx: fx?.current ?? localFx.current!,
      spectrum: spectrum?.current ?? null,
      data,
      reduce: media.matches,
      onSelect(node) {
        const group = node && currentLookup.current.get(node.id)
        if (group) {
          setSelected(group.id)
          callbacks.current.onPick?.(representative(group))
        }
      },
      onImpact(id) {
        callbacks.current.onImpact?.(id)
      },
      landing: () => callbacks.current.landing?.() ?? null
    })
    engine.current = instance
    instance.setPaused(paused)
    const size = new ResizeObserver(() => instance.resize())
    size.observe(canvas.current)
    size.observe(fx?.current ?? localFx.current!)
    if (spectrum?.current) size.observe(spectrum.current)
    let inView = false
    const seen = new IntersectionObserver(([entry]) => {
      inView = !!entry?.isIntersecting
      instance.setVisible(inView && !document.hidden)
    })
    seen.observe(canvas.current)
    const visibility = () => {
      instance.setVisible(inView && !document.hidden)
      instance.resize()
    }
    const motion = () => instance.setReduced(media.matches)
    const changeZoom = (e: Event) => setZoom((e as CustomEvent<number>).detail)
    canvas.current.addEventListener('spherezoom', changeZoom)
    const element = canvas.current,
      unwatch = watchAppearance(() => instance.refreshTheme())
    media.addEventListener('change', motion)
    document.addEventListener('visibilitychange', visibility)
    return () => {
      size.disconnect()
      seen.disconnect()
      unwatch()
      media.removeEventListener('change', motion)
      document.removeEventListener('visibilitychange', visibility)
      element.removeEventListener('spherezoom', changeZoom)
      instance.destroy()
      engine.current = null
    }
  }, [data, fx, spectrum])
  useEffect(() => engine.current?.setPaused(paused), [paused])
  useEffect(() => engine.current?.select(active ? sphereId(active) : null), [active?.id, data])
  useEffect(() => {
    if (arrival)
      engine.current?.arrive(arrival.ids, arrival.from, () =>
        callbacks.current.onDelivered?.(arrival.key)
      )
  }, [arrival])
  useEffect(() => engine.current?.setZoom(zoom), [zoom, data])
  useEffect(() => engine.current?.setPanMode(pan), [pan, data])
  const reset = () => {
    engine.current?.reset()
    setZoom(1)
  }
  return (
    <div className="galaxy-stage">
      <div className="galaxy-caption">
        <span>02 / 立体证据星图</span>
        <span>拖动{pan ? '平移' : '旋转'} · 滚轮缩放</span>
      </div>
      <div className="galaxy-camera-controls" aria-label="星图视角">
        <button
          className="icon-btn"
          aria-label="缩小星图"
          disabled={zoom <= 0.25}
          onClick={() => setZoom((z) => Math.max(0.25, +(z - 0.15).toFixed(2)))}
        >
          −
        </button>
        <output>{Math.round(zoom * 100)}%</output>
        <button
          className="icon-btn"
          aria-label="放大星图"
          disabled={zoom >= 3}
          onClick={() => setZoom((z) => Math.min(3, +(z + 0.15).toFixed(2)))}
        >
          +
        </button>
        <button className="text-link" aria-pressed={pan} onClick={() => setPan(!pan)}>
          {pan ? '平移' : '旋转'}
        </button>
        <button className="text-link" onClick={reset}>
          复位视角
        </button>
      </div>
      <canvas
        ref={canvas}
        className="galaxy-canvas"
        tabIndex={0}
        aria-label="立体证据星图，拖动旋转或平移，方向键旋转，加减键缩放，Home 复位，Enter 查看证据"
        onKeyDown={(event) => {
          if (
            ![
              'ArrowLeft',
              'ArrowRight',
              'ArrowUp',
              'ArrowDown',
              'Home',
              'Enter',
              '+',
              '=',
              '-'
            ].includes(event.key)
          )
            return
          event.preventDefault()
          if (event.key === 'Home') reset()
          else if (event.key === 'Enter') {
            if (active) onInspect(representative(active))
          } else if (event.key === '+' || event.key === '=') setZoom((z) => Math.min(3, z + 0.15))
          else if (event.key === '-') setZoom((z) => Math.max(0.25, z - 0.15))
          else
            engine.current?.rotate(
              event.key === 'ArrowLeft' ? -0.15 : event.key === 'ArrowRight' ? 0.15 : 0,
              event.key === 'ArrowUp' ? -0.08 : event.key === 'ArrowDown' ? 0.08 : 0
            )
        }}
      />
      {!fx && <canvas ref={localFx} className="galaxy-fx" aria-hidden="true" />}
      <div className="galaxy-access">
        <span className="glass-control">
          <select
            aria-label="选择星图节点"
            value={active?.id ?? ''}
            onChange={(event) => {
              setSelected(event.target.value)
              const group = groups.find((g) => g.id === event.target.value)
              if (group) onPick?.(representative(group))
            }}
          >
            {groups.map((g) => (
              <option key={g.id} value={g.id}>
                {dimensionNames[g.arm]} · {g.label} · {g.count}
              </option>
            ))}
          </select>
        </span>
        <button
          className="text-link"
          disabled={!active}
          onClick={() => active && onInspect(representative(active))}
        >
          查看选中证据 ↗
        </button>
      </div>
    </div>
  )
}
