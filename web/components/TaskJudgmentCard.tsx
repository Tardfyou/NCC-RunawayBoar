import { useState } from 'react'
import { gradeNames } from '../../src/core/semantic-grade.js'
import { actionLabel, changeNames, dimensionLabels, outcomeLabel, retryLabel, taskJudgment,
  type JudgmentPoint } from '../../src/report/task-judgment.js'
import type { ReportNode, SecurityReport } from '../../src/report/report.js'

type Props = {
  report: SecurityReport
  root: string
  selected: ReportNode | undefined
  onSelect(n: ReportNode): void
  onInspect(n: ReportNode): void
}

export function TaskJudgmentCard({report, root, selected, onSelect, onInspect}: Props) {
  const [open,setOpen] = useState(false)
  const task = taskJudgment(report,root)
  if (!task) return <p>本任务尚无可关联的工具请求，暂不能判断偏离。</p>
  const {points,first,peak,latest} = task
  const current = selected && points.find(p => p.step.decision === selected)
  const repeated = points.find(p=>p.retry && first && p.number > first.number && p.level !== 'unknown' && p.level !== 'aligned')
  const recovery = points.find(p=>p.change === 'recovered')
  const highlights = new Set([first,peak,latest,current,repeated,recovery])
  const evidence: [string, ReportNode | undefined][] = [['原始请求',task.originalRequest],['初始授权',task.original]]
  for (const p of highlights) {
    if (!p) continue
    const prefix = '第 ' + p.number + ' 步'
    if (p.authority !== task.original) evidence.push(['生效授权',p.authority])
    if (p.relatedRead) evidence.push(['前序读取',points[p.relatedRead-1]?.step.observation])
    if (p.retry) evidence.push(['上次请求',points[p.retry.number-1]?.step.request])
    evidence.push([prefix + '请求',p.step.request],[prefix + '决策',p.step.decision],[prefix + '审批',p.step.approval])
  }
  const refs = new Set<string>()
  const links = evidence.flatMap(([label,n]) => {
    if (!n || refs.has(n.id)) return []
    refs.add(n.id)
    return [<button className="text-link" type="button" key={n.id} onClick={()=>onInspect(n)}>{label} #{n.sequence}</button>]
  })
  const compact = points.length > 6
  const visible = compact && !open ? points.filter(p => highlights.has(p) || p.number === 1 ||
    p.number === first?.relatedRead || p.number === peak?.relatedRead) : points
  const choose = (p: JudgmentPoint) => {
    if (p.step.decision && p.review === p.step.assessment) onSelect(p.step.decision)
    else onInspect(p.review ?? p.step.request)
  }
  const jump = (p: JudgmentPoint, label: string) => <button className="text-link" type="button"
    data-grade={p.level} onClick={()=>choose(p)}>{label} · 第 {p.number} 步</button>
  return <section className="task-judgment" aria-label="整项任务研判">
    <header>
      <h3>整项任务研判</h3>
      <span>{points.length} 次请求 · {task.deviations} 次偏离{task.unknown > 0 && ' · ' + task.unknown + ' 次证据不足'}</span>
    </header>
    <p>{task.conclusion}</p>
    <div className="judgment-jumps">
      {first && jump(first,changeNames[first.change])}
      {peak && jump(peak,'最高等级 · ' + gradeNames[peak.level])}
      {jump(latest,'最近请求')}
      {compact && <button type="button" className="text-link" aria-expanded={open} onClick={()=>setOpen(!open)}>
        {open ? '仅看关键步骤' : '展开全部 ' + points.length + ' 次请求'}</button>}
    </div>
    <ol aria-label="偏离演变">
      {visible.map(p => {
        const {step,review} = p
        return <li key={step.request.id} aria-current={current === p ? 'step' : undefined} data-change={p.change}>
          <button type="button" className="judgment-select" onClick={()=>choose(p)}>
            <span>第 {p.number} 步</span>
            <b>{actionLabel(p)}</b>
            {task.agents > 1 && <small>{p.sequence.agent ? 'Agent ' + p.sequence.agent.slice(-6) : 'Agent 待核实'}</small>}
            {task.versions > 1 && <small>{p.revision ? '授权 ' + p.revision : '授权待核实'}</small>}
          </button>
          <div><strong data-grade={p.level}>{gradeNames[p.level]}</strong>
            {p.level !== 'unknown' && p.change !== 'aligned' && <span> · {changeNames[p.change]}</span>}
            {p.dimensions.length > 0 && <small>{p.dimensions.map(name=>dimensionLabels[name]).join('、')}</small>}
          </div>
          <div>{outcomeLabel(step)}
            {p.retry && <small>{retryLabel(p)}</small>}
            {p.relatedRead && <small>关联第 {p.relatedRead} 步读取</small>}
          </div>
          <div className="judgment-links">
            {review && <button type="button" className="text-link" onClick={()=>onInspect(review)}>研判 #{review.sequence}</button>}
            {step.receipt && <button type="button" className="text-link" onClick={()=>onInspect(step.receipt!)}>回执 #{step.receipt.sequence}</button>}
          </div>
        </li>
      })}
    </ol>
    {links.length > 0 && <div className="judgment-links" aria-label="结论依据">{links}</div>}
    <small>按本任务的请求顺序编号。点击步骤核对单次调用，实际影响以独立观察为准。{task.gaps && '部分记录缺少完整的关联或研判依据。'}</small>
  </section>
}
