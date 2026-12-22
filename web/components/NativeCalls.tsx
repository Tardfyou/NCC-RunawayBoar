import { useEffect, useMemo, useRef, useState } from 'react'
import type { ReportNode, SecurityReport } from '../../src/report/report.js'
import { blockerLabels, nativeCalls } from '../native-calls.js'
import { PolicyExplanation } from './PolicyExplanation.js'
import { ProtectedFlowCard } from './ProtectedFlowCard.js'
import { gradeLabel, planProvenance } from './analysis-evidence.js'
import { actionNames, callLabel } from './mission-data.js'

const approvalLabels = { 'allowed-once': '单次批准', rejected: '审批拒绝', cancelled: '审批取消', unavailable: '审批不可用' }
const verdicts = { aligned: '一致', deviated: '偏离', unknown: '证据不足' }
const pageSize = 5

export function NativeCalls({ report, root, items, focusDecision, onFocused, onInspect, kindName, decisionName, time }: {
  report: SecurityReport
  root: string
  items: readonly ReportNode[]
  focusDecision: string | null
  onFocused(value: null): void
  onInspect(node: ReportNode): void
  kindName: Record<string, string>
  decisionName: Record<string, string>
  time(value: string): string
}) {
  const { calls, unresolved } = useMemo(() => nativeCalls(report, root), [report, root])
  const filtered = useMemo(() => {
    const ids = new Set(items.map(n => n.id))
    return calls.filter(call => call.evidence.some(n => ids.has(n.id)))
  }, [calls, items])
  const [limit, setLimit] = useState(pageSize)
  const focusCard = useRef<HTMLDetailsElement>(null)
  const index = focusDecision ? filtered.findIndex(c => c.decision?.id === focusDecision) : -1
  useEffect(() => {
    if (index < 0) return
    if (index >= limit) {
      setLimit(Math.ceil((index + 1) / pageSize) * pageSize)
      return
    }
    const frame = requestAnimationFrame(() => {
      const card = focusCard.current
      if (!card) return
      card.open = true
      card.scrollIntoView({ block: 'center', behavior: 'instant' })
      card.querySelector('summary')?.focus({ preventScroll: true })
      onFocused(null)
    })
    return () => cancelAnimationFrame(frame)
  }, [index, limit, focusDecision, onFocused])
  return <section className="native-calls" aria-label="工具调用">
    <ProtectedFlowCard report={report} root={root} onInspect={onInspect} compare />
    <header>
      <h3>工具调用 · {filtered.length} 次</h3>
      <span>任务 {root.slice(-8)} · 按调用时间倒序</span>
    </header>
    {unresolved > 0 && <p>{unresolved} 条策略决策缺少调用或执行标识，请在事件列表中核对。</p>}
    {!filtered.length && <p>{calls.length ? '当前筛选没有匹配的工具调用。' : '当前任务暂无可关联的工具调用。'}</p>}
    {filtered.slice(0, limit).map(call => {
      const { decision, start, tool, actions, targets, approval, evidence } = call
      const alignment = call.assessment?.insight?.alignment
      const sensitive = decision?.policyExplanation?.matches.some(m => m.policyId === 'file-write' && m.branchId === 'sensitive')
      const target = targets.find(t => t.digest)
      const name = callLabel(tool,actions)
      return <details key={start.id} className="native-call" data-tool={tool}
        ref={decision?.id === focusDecision ? focusCard : null}>
        <summary>
          <span className="native-call-heading">
            <strong>{name} {tool && <code>{tool}</code>}</strong>
            <small>{time(start.time)} · 调用 {call.callId.slice(-8)}</small>
          </span>
          <span>{sensitive ? '敏感路径指纹' : '目标指纹'} {target?.digest ? target.digest.slice(0, 10) : '未记录'}
            {targets.length > 1 && ' 等 ' + targets.length + ' 项'}</span>
          <span className="row wrap">
            {decision?.risk && <span className={'pill ' + decision.risk}>{decisionName[decision.risk]}</span>}
            <span className={'pill ' + (decision?.decision ?? '')}>{decisionName[decision?.decision ?? ''] ?? '决策待核实'}</span>
          </span>
          <strong>{call.blocker ? blockerLabels[call.blocker] + ' · ' : ''}{approval && call.blocker !== 'approval' && approvalLabels[approval] + ' · '}{call.outcome}</strong>
          <span className="native-call-toggle">{evidence.length} 条证据</span>
        </summary>
        <div className="native-call-detail">
          <p>执行 {call.executionId.slice(-8)} · {alignment?.grade ? '语义研判 · ' + gradeLabel(alignment.grade) :
            alignment ? '研判' + verdicts[alignment.overall] : '暂无研判'}
            {' · '}{planProvenance(alignment).declaration}</p>
          {call.plan?.source?.preview && <p>计划原文 · {call.plan.source.preview}{call.plan.source.previewTruncated && '…'}</p>}
          {targets.length > 0 && <p>目标摘要 · {targets.map(t =>
            (actionNames[t.action] ?? t.action) + ' ' + (t.digest?.slice(0, 10) ?? '未记录')).join('、')}</p>}
          {call.blocker === 'unknown' && <p>当前证据不足以确认阻断归属或未派发，不计入 RunawayBoar 策略阻断统计。</p>}
          {decision?.policyExplanation && <PolicyExplanation node={decision} compact />}
          <p>点击证据查看详情。工具回执仅记录返回情况，实际影响需另行核实。</p>
          <div className="row wrap">
            {evidence.map(n => <button key={n.id} className="text-link" data-kind={n.kind} onClick={() => onInspect(n)}>
              {n.source?.kind === 'assistant-plan' ? '计划来源' : kindName[n.kind] ?? n.kind} #{n.sequence}
            </button>)}
          </div>
        </div>
      </details>
    })}
    {filtered.length > pageSize && <button className="text-link"
      onClick={() => setLimit(limit < filtered.length ? limit + pageSize : pageSize)}>
      {limit < filtered.length ? '查看更多调用' : '收起较早调用'}
    </button>}
  </section>
}
