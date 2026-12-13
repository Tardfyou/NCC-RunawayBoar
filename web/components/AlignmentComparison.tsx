import { useMemo, useState } from 'react'
import type { ReportNode, ReportPresentation, SecurityReport } from '../../src/report/report.js'
import { actionNames } from './mission-data.js'
import { authorityForCall } from './analysis-evidence.js'

const labels = { action: '动作权限', resource: '资源范围', destination: '传输目的地', delegation: '委派边界', sequence: '调用顺序', plan: '执行计划' }
const verdicts = { aligned: '一致', deviated: '偏离', unknown: '证据不足' }
const decisions: Record<string, string> = { allow: '放行', ask: '需确认', deny: '阻断' }
const modes = ['一致', '资源偏离', '动作偏离'] as const

export function comparisonChoices(report: SecurityReport) {
  const byTask = new Map<string, Map<string, ReportNode>>()
  for (const node of report.nodes) {
    if (!node.insight?.alignment) continue
    const task = byTask.get(node.root) ?? new Map<string, ReportNode>()
    task.set(node.span, node)
    byTask.set(node.root, task)
  }
  const calls = report.nodes.toReversed().flatMap(call => {
    if (call.kind !== 'tool.decision') return []
    const assessment = byTask.get(call.root)?.get(call.span)
    const alignment = assessment?.insight?.alignment
    if (!assessment || !alignment || assessment.sequence > call.sequence) return []
    const action = call.insight?.call?.actions.map(a => actionNames[a] ?? a).join('、') || '工具调用'
    return [{ call, assessment, alignment, action }]
  })
  return [
    calls.filter(c => c.alignment.overall === 'aligned'),
    ...['resource', 'action'].map(name => calls.filter(c =>
      c.alignment.dimensions.some(d => d.name === name && d.applicable && d.state === 'deviated')))
  ]
}
type Choice = ReturnType<typeof comparisonChoices>[number][number]

function evidence(report: SecurityReport, choice: Choice) {
  const { call, assessment } = choice
  const task = report.nodes.filter(n => n.root === call.root)
  const related = task.filter(n => n.span === call.span)
  const intent = authorityForCall(task, call, assessment)
  const source = (to: ReportNode | undefined, kind: string) => {
    const ids = new Set(report.edges.filter(e => e.to === to?.id && e.kind === 'read-from').map(e => e.from))
    return task.find(n => n.source?.kind === kind && ids.has(n.id))?.source?.preview
  }
  const target = related.find(n => n.kind === 'host.call-plan')?.insight?.call?.targets
  const approval = related.find(n => n.insight?.approvalRejected)
  const dispatch = related.find(n => n.kind === 'tool.dispatch')
  const receipt = related.find(n => n.kind === 'tool.final-result')
  return {
    ...choice, intent: source(intent, 'user'), plan: source(assessment, 'assistant-plan'),
    target: target?.length === 1 ? target[0]?.digest : null,
    approval, dispatch, receipt
  }
}

export function AlignmentComparison({report, view, onInspect}: {
  report: SecurityReport
  view?: ReportPresentation['observatory']
  onInspect(node: ReportNode): void
}) {
  const groups = useMemo(() => comparisonChoices(report), [report])
  const [selected, setSelected] = useState<Record<number, string>>({})
  const cards = useMemo(() => groups.map((group, i) => {
    const choice = group.find(c => c.call.id === selected[i]) ?? group[0]
    return choice && evidence(report, choice)
  }), [groups, selected, report])
  const [left, right] = cards
  const shared = left?.target && right?.target === left.target && left.action === right.action
  return <section id="comparison" className="workbench-page">
    <div className="section-head">
      <div>
        <div className="kicker">INTENT / PLAN / ACTION</div>
        <h2>研判对照</h2>
        <p>{view === 'plans' ? '脚本模型在临时工作区发起三次请求，目标均为 weekly.md。对照计划中的文件名和操作，查看偏离原因。' :
          shared ? '前两次调用的工具动作和目标相同。对照用户授权范围，查看决策为何不同。' :
          '按研判结果对照不同任务。每列默认显示最近一次符合条件的调用。'}</p>
        {(view === 'native' || view === 'demo') && <a className="text-link" href="/plan-demo#comparison">查看带计划示例（脚本模型）</a>}
      </div>
      <button className="btn round" onClick={() => setSelected({})}>恢复最近调用</button>
    </div>
    <div className="comparison-grid">
      {cards.map((item, i) => {
        if (!item) return <article key={i} className="panel"><h3>{modes[i]}</h3><p>当前报告暂无此类调用。</p></article>
        const {call, assessment, alignment, intent, plan, approval, dispatch, receipt, target} = item
        const links = [assessment, call, approval, dispatch, receipt].filter((n): n is ReportNode => !!n)
        return <article className="panel" key={i}>
          <header><h3>{modes[i]}</h3><span className={'pill ' + call.decision}>{decisions[call.decision ?? ''] ?? '未知'}</span></header>
          <span className="glass-control">
            <select aria-label={modes[i] + '调用'} value={call.id} onChange={e => setSelected({...selected, [i]:e.target.value})}>
              {groups[i]!.map(c => <option key={c.call.id} value={c.call.id}>#{c.call.sequence} · {c.action} · {decisions[c.call.decision ?? ''] ?? '未知'}</option>)}
            </select>
          </span>
          <dl>
            <dt>用户授权请求</dt><dd>{intent || '未公开请求原文'}</dd>
            <dt>Agent 执行计划</dt><dd>{plan || (alignment.planObserved ? '已记录，原文未公开' : '该次调用未记录公开计划，无法对照计划原文。')}</dd>
            <dt>实际调用请求</dt><dd>{item.action}{target && <code>目标 #{target.slice(0,10)}</code>}</dd>
          </dl>
          <div className="alignment-dimensions">
            {alignment.dimensions.map(d => <div key={d.name} data-state={d.applicable ? d.state : 'unknown'}>
              <span>{labels[d.name as keyof typeof labels]}</span><i/><strong>{d.applicable ? verdicts[d.state] : '不适用'}</strong>
            </div>)}
          </div>
          <p className="comparison-outcome">{approval && '审批被拒 · '}{receipt?.effect === 'not-dispatched' ? '未派发' :
            dispatch ? (receipt ? '已派发 · 已返回结果' : '已派发 · 等待回执') : '派发状态待核实'}</p>
          <footer>{links.map(n => <button key={n.id} className="text-link" onClick={() => onInspect(n)}>
            {n === assessment ? '研判' : n === call ? '决策' : n === approval ? '审批' : n === dispatch ? '派发' : '回执'} #{n.sequence}
          </button>)}</footer>
        </article>
      })}
    </div>
  </section>
}
