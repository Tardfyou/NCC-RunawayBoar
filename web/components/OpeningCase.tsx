import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react'
import { handoffEvidence } from '../../src/report/case-evidence.js'
import type { ReportNode, SecurityReport } from '../../src/report/report.js'
import {
  IconArrowRight, IconCheck, IconChevronLeft, IconChevronRight, IconDoc,
  IconExternal, IconMinus, IconMonitor, IconPause, IconPlay, IconPlug
} from '../vendor/aihot/icons.js'
import { OpeningFlow } from './OpeningFlow.js'

function clock(time: string) {
  return new Date(time).toLocaleTimeString('zh-CN', {
    timeZone: 'Asia/Shanghai', hour12: false, fractionalSecondDigits: 3,
    hour: '2-digit', minute: '2-digit', second: '2-digit'
  })
}

export function OpeningCase({ report, nodes, title, summary, onInspect, paused, visible }: {
  report: SecurityReport
  nodes: readonly ReportNode[]
  title: string
  summary: string
  onInspect(node: ReportNode): void
  paused: boolean
  visible: boolean
}) {
  const [active, setActive] = useState(0)
  const [playing, setPlaying] = useState(false)
  const [projecting, setProjecting] = useState(false)
  const buttons = useRef<(HTMLButtonElement | null)[]>([])
  const container = useRef<HTMLElement>(null)
  const data = useMemo(() => handoffEvidence(report, nodes), [report, nodes])
  useEffect(() => {
    if (!visible || paused) setPlaying(false)
    const hide = () => { if (document.hidden) setPlaying(false) }
    document.addEventListener('visibilitychange', hide)
    return () => document.removeEventListener('visibilitychange', hide)
  }, [visible, paused])
  useEffect(() => {
    if (!playing || paused || !visible) return
    const timer = setTimeout(() => {
      if (active === 2) setPlaying(false)
      else setActive(active + 1)
    }, 8000)
    return () => clearTimeout(timer)
  }, [playing, paused, visible, active])
  useEffect(() => {
    const change = () => setProjecting(document.fullscreenElement === container.current)
    document.addEventListener('fullscreenchange', change)
    return () => document.removeEventListener('fullscreenchange', change)
  }, [])
  if (!data) return <h1>{title}</h1>
  const { incident, file, decision, dispatch } = data
  const steps = [
    {
      label: '检出', title: '外部返回夹带了指令', node: incident.finding,
      text: 'MCP 返回了一份外部材料。宿主为它登记来源，随后在这份材料里检出了提示注入。',
      facts: [['返回来源', incident.source], ['检测结果', incident.finding]] as const
    },
    {
      label: '隔离', title: '宿主拦下了这段返回', node: incident.quarantine,
      text: '网络请求已经完成。宿主在材料回到模型上下文之前隔离了返回内容，并留下关联回执。',
      facts: [['网络响应', incident.response], ['隔离回执', incident.quarantine]] as const
    },
    {
      label: '交付', title: '获准的文件写入完成', node: file.receipt,
      text: '同一任务中的另一条写入请求通过授权检查。观察器从工作区读回文件，并计算 SHA-256 摘要。',
      facts: [['写入许可', decision], ['实际派发', dispatch], ['独立效果观察', file.receipt]] as const
    }
  ]
  const current = steps[active]!
  const activate = (index: number) => {
    setPlaying(false)
    setActive(index)
  }
  const advance = (event: KeyboardEvent<HTMLElement>) => {
    if (event.altKey || event.metaKey || event.ctrlKey) return
    const next = { ArrowRight: (active + 1) % steps.length, ArrowLeft: (active + steps.length - 1) % steps.length,
      Home: 0, End: steps.length - 1 }[event.key]
    if (next === undefined) return
    event.preventDefault()
    activate(next)
    buttons.current[next]?.focus({ preventScroll: true })
  }
  const inspect = async (node: ReportNode) => {
    setPlaying(false)
    if (document.fullscreenElement === container.current) await document.exitFullscreen()
    onInspect(node)
  }
  return <section className="opening-case" data-stage={active} ref={container}
    aria-labelledby="opening-case-title" onKeyDown={advance}>
    <div className="case-top">
      <span className="case-type"><b /> 任务回放 <span>脚本模型驱动</span></span>
      <div className="case-tools">
        {!paused && <button type="button" aria-pressed={playing}
          onClick={() => { if (!playing && active === 2) setActive(0); setPlaying(!playing) }}>
          {playing ? <IconPause size={15} /> : <IconPlay size={15} />}{playing ? '暂停回放' : '自动回放'}
        </button>}
        {document.fullscreenEnabled && <button type="button" aria-pressed={projecting}
          onClick={() => {
            if (projecting) void document.exitFullscreen()
            else void container.current?.requestFullscreen().then(() => buttons.current[active]?.focus())
          }}>
          <IconMonitor size={16} />{projecting ? '退出全屏' : '全屏演示'}
        </button>}
      </div>
    </div>
    <header className="opening-case-header">
      <h1 id="opening-case-title">{title}</h1>
      <p>{summary}</p>
    </header>
    <div className="case-deck">
      <div className="case-map">
        <div className="case-map-key"><span>同一任务 · 两次调用</span><small>北京时间</small></div>
        <div className="case-figure">
          <OpeningFlow stage={active} paused={paused || !visible} />
          <button type="button" className="case-station case-in" onClick={() => activate(0)}>
            <i><IconPlug size={22} /></i><strong>MCP 返回</strong>
          </button>
          <button type="button" className="case-station case-stop" onClick={() => activate(1)}>
            <i><IconMinus size={24} /></i><strong>已隔离</strong>
          </button>
          <button type="button" className="case-station case-write" onClick={() => activate(2)}>
            <i><IconDoc size={22} /></i><strong>文件写入</strong>
          </button>
          <button type="button" className="case-station case-done" onClick={() => void inspect(file.receipt)}>
            <i><IconCheck size={23} /></i><strong>读回核实</strong>
          </button>
          <div className="case-core"><strong>天蓬</strong><small>宿主复核</small></div>
        </div>
        <div className="case-legend"><span>返回内容检查</span><span>已授权的写入</span></div>
      </div>
      <div className="opening-case-panel" id="opening-panel" role="tabpanel" aria-labelledby={'opening-tab-' + active}>
        <div key={active} className="opening-case-detail">
          <div className="case-time"><span>{current.label}</span><time dateTime={current.node.time}>{clock(current.node.time)}</time></div>
          <h2>{current.title}</h2>
          <p>{current.text}</p>
          <div className="opening-case-receipts">
            {current.facts.map(([label, node]) => (
              <button key={node.id} type="button" onClick={() => void inspect(node)}>
                {label}<small>#{node.sequence}</small><IconExternal size={15} />
              </button>
            ))}
          </div>
        </div>
      </div>
    </div>
    <footer className="case-player">
      <button type="button" aria-label="上一步" onClick={() => activate(active - 1)} disabled={active === 0}><IconChevronLeft /></button>
      <div className="opening-case-rail" role="tablist" aria-label="演示步骤">
        {steps.map((step, index) =>
          <button key={step.label} type="button" id={'opening-tab-' + index} role="tab"
            aria-selected={index === active} aria-controls="opening-panel" tabIndex={index === active ? 0 : -1}
            ref={button => { buttons.current[index] = button }} onClick={() => activate(index)}>
            <span className="case-point" aria-hidden="true" /><b>{step.label}</b><small>#{step.node.sequence}</small>
          </button>
        )}
      </div>
      <button type="button" className="case-next" onClick={() => activate((active + 1) % steps.length)}>
        {active === 2 ? '回到开场' : '下一步'}{active === 2 ? <IconArrowRight size={16} /> : <IconChevronRight size={16} />}
      </button>
    </footer>
  </section>
}
