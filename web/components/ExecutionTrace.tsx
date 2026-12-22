import { useState } from 'react'
import { gradeLabel } from './analysis-evidence.js'
import { executionIndex, type ExecutionStep, type ExecutionLink } from '../../src/report/execution-sequence.js'
import type { ReportNode, SecurityReport } from '../../src/report/report.js'

import { operations, outcomeLabel } from '../../src/report/task-judgment.js'

function relation(link: ExecutionLink) {
  const from = '第 ' + link.step + ' 步'
  switch (link.kind) {
    case 'read-again': return '再次读取' + from + '的文件'
    case 'next-read': return '连续读取 · 新文件'
    case 'modify-read': return '尝试修改' + from + '读过的文件'
    case 'retry': return '按' + from + '的相同参数重试'
    case 'changed-request': return '更改' + from + '的参数后再次请求'
    case 'after-read-delegate':
    case 'after-read-transfer': {
      const action = link.kind === 'after-read-delegate' ? '委派' : '传输'
      return link.source ? action + '请求关联' + from + '的读取来源' : from + '读取后请求' + action + '，内容关联未确认'
    }
  }
}

function Events({ step, onInspect }: {step: ExecutionStep; onInspect(n: ReportNode): void}) {
  const events = [step.request, step.assessment, step.decision, step.approval, step.dispatch, step.receipt, step.observation]
  const labels = ['请求','研判','决策','审批','派发','回执','观察']
  return <div className="execution-links">
    {events.map((n,i) => n && events.indexOf(n) === i && <button key={n.id} className="text-link"
      onClick={() => onInspect(n)}>{labels[i]} #{n.sequence}</button>)}
    {step.hops.map(n => <button key={n.id} className="text-link" onClick={() => onInspect(n)}>跳转研判 #{n.sequence}</button>)}
  </div>
}

export function ExecutionTrace({report, node, onInspect, full = false}: {
  report: SecurityReport; node: ReportNode; onInspect(n: ReportNode): void; full?: boolean
}) {
  const [all, setAll] = useState(false)
  const position = executionIndex(report).byEvent.get(node.id)
  if (!position) return null
  const {sequence,step} = position
  const steps = full ? sequence.steps : sequence.steps.slice(0,step.index)
  const completed = steps.filter(s => s.state === 'completed').length
  const prevented = steps.filter(s => ['blocked','rejected','cancelled','invalidated'].includes(s.state)).length
  const other = steps.length - completed - prevented
  const limit = 5
  const selected = Math.min(step.index,steps.length)
  const start = Math.max(0,selected - limit)
  const visible = all || steps.length <= limit ? steps : steps.slice(start,start + limit)
  return <section className="execution-trace" aria-label="系统推断的执行过程">
    <strong>系统推断的执行过程</strong>
    <div className="execution-scope">{sequence.agent && sequence.version ?
      'Agent ' + sequence.agent.slice(-6) + ' · 授权 ' + sequence.version.slice(0,8) :
      '关联依据不足，单独展示'} · {full ? '本组全部请求' : '截至所选请求'} </div>
    <div className="execution-totals">{steps.length} 次请求 · 成功 {completed} · 未派发 {prevented}{other > 0 && ' · 其他 ' + other}</div>
    {steps.length > limit && <button className="text-link" onClick={() => setAll(!all)} aria-expanded={all}>
      {all ? '收起长序列' : '展开全部 ' + steps.length + ' 步'}
    </button>}
    <ol>
      {visible.map(s => <li key={s.request.id} aria-current={s === step ? 'step' : undefined}>
        <div className="execution-action">
          <b>{s.index}. {operations[s.operation]} {s.decision?.insight?.call?.method} {s.target && (sequence.files.get(s.target) ?? '目标 #' + s.target.slice(0,8))}</b>
          {s.assessment?.insight?.alignment?.grade && <span data-grade={s.assessment.insight.alignment.grade.level}>
            {gradeLabel(s.assessment.insight.alignment.grade)}</span>}
          <span data-state={s.state}>{outcomeLabel(s)}</span>
        </div>
        {s.links.map(link => <div key={link.kind + link.step} className="execution-relation">
          {relation(link)} <button className="text-link" onClick={() => onInspect(link.request)}>前序 #{link.request.sequence}</button>
          {link.source && <button className="text-link" onClick={() => onInspect(link.source!)}>来源 #{link.source.sequence}</button>}
        </div>)}
        <Events step={s} onInspect={onInspect}/>
      </li>)}
    </ol>
    <div className="execution-scope">按请求顺序展示，成功仅表示工具返回成功。实际影响见独立观察。</div>
  </section>
}
