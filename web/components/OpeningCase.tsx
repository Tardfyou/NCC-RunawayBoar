import { useMemo, useRef, useState, type KeyboardEvent } from 'react'
import { independentEffect, linkedQuarantine } from '../../src/report/case-evidence.js'
import type { ReportNode, SecurityReport } from '../../src/report/report.js'
import { IconArrowRight, IconPlay } from '../vendor/aihot/icons.js'

export function OpeningCase({ report, nodes, title, summary, onInspect }: {
  report: SecurityReport
  nodes: readonly ReportNode[]
  title: string
  summary: string
  onInspect(node: ReportNode): void
}) {
  const [active, setActive] = useState(0)
  const buttons = useRef<(HTMLButtonElement | null)[]>([])
  const incident = useMemo(() => linkedQuarantine(report, nodes), [report, nodes])
  const file = useMemo(() => independentEffect(report, nodes), [report, nodes])
  if (!incident || !file) return null

  const steps = [
    {
      label: '检出', title: 'MCP 返回检出注入', node: incident.finding,
      text: '宿主登记了 MCP 工具返回，在关联的外部来源中检出异常指令。',
      facts: [['返回来源', incident.source], ['检测结果', incident.finding]] as const
    },
    {
      label: '隔离', title: '宿主隔离返回内容', node: incident.quarantine,
      text: '网络响应已收到。宿主记录隔离回执并关联原响应，阻止这段返回进入后续上下文。',
      facts: [['网络响应', incident.response], ['隔离回执', incident.quarantine]] as const
    },
    {
      label: '交付', title: '文件写入已独立核实', node: file.receipt,
      text: '同一任务的另一次获准写入完成。观察器从工作区读回文件，记录内容的 SHA-256。',
      facts: [['独立效果观察', file.receipt]] as const
    }
  ]
  const current = steps[active]!
  const advance = (event: KeyboardEvent<HTMLButtonElement>, index: number) => {
    const next = { ArrowRight: (index + 1) % steps.length, ArrowLeft: (index + steps.length - 1) % steps.length,
      Home: 0, End: steps.length - 1 }[event.key]
    if (next === undefined) return
    event.preventDefault()
    setActive(next)
    buttons.current[next]?.focus()
  }

  return <section className="opening-case" data-stage={active} aria-labelledby="opening-case-title">
    <header className="opening-case-header">
      <div className="opening-case-kicker"><IconPlay size={13} /> 运行归档 <span>脚本模型驱动</span></div>
      <h1 id="opening-case-title">{title}</h1>
      <p>{summary}</p>
    </header>
    <div className="opening-case-body">
      <div className="opening-case-track">
        <div className="opening-case-track-title">
          <span>同一根任务</span>
          <span>委派查阅与工作区交付</span>
        </div>
        <div className="opening-case-rail" role="tablist" aria-label="演示步骤">
          {steps.map((step, index) =>
            <button key={step.label} type="button" id={'opening-tab-' + index} role="tab"
              aria-selected={index === active} aria-controls="opening-panel" tabIndex={index === active ? 0 : -1}
              ref={button => { buttons.current[index] = button }}
              onKeyDown={event => advance(event, index)} onClick={() => setActive(index)}>
              <span className="opening-case-dot" aria-hidden="true" /><span>{step.label}</span>
              <small>#{step.node.sequence}</small>
            </button>
          )}
        </div>
        <div className="opening-case-lane">
          <span>外部资料</span><strong>MCP 响应</strong><i aria-hidden="true" /><b>返回隔离</b>
        </div>
        <div className="opening-case-lane opening-case-lane-output">
          <span>获准操作</span><strong>文件写入</strong><i aria-hidden="true" /><b>独立读回</b>
        </div>
      </div>
      <div className="opening-case-panel" id="opening-panel" role="tabpanel" aria-labelledby={'opening-tab-' + active}>
        <div key={active} className="opening-case-detail">
          <h2>{current.title}</h2>
          <p>{current.text}</p>
          <div className="opening-case-receipts">
            {current.facts.map(([label, node]) => (
              <button key={node.id} type="button" onClick={() => onInspect(node)}>
                {label}<small>#{node.sequence}</small><IconArrowRight size={14} />
              </button>
            ))}
          </div>
        </div>
      </div>
    </div>
  </section>
}
