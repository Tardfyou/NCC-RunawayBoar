import type { ReportNode } from '../../src/report/report.js'

const labels = new Map([
  ['allow', '放行'], ['ask', '需确认'], ['deny', '阻断'],
  ['low', '低风险'], ['medium', '中风险'], ['high', '高风险'], ['critical', '严重风险']
])

export function PolicyExplanation({ node, compact }: { node: ReportNode; compact?: boolean }) {
  const info = node.policyExplanation
  if (!info) return null
  const label = (value: string | null) => value ? labels.get(value) ?? '未知' : '未记录'
  const approvals = { 'allowed-once': '单次批准', rejected: '已拒绝', cancelled: '已取消', unavailable: '审批不可用' }
  const layers = new Map([['behavior', 'GRU 行为复核'], ['context-guard', '上下文规则'], ['sequence-risk', '跨步骤风险'], ['linked-policy', '注入与偏离联动']])
  return (
    <section className="policy-explanation" aria-label="策略决策解释">
      <h4>策略决策解释 · #{node.sequence}</h4>
      <p>根任务 {node.root}</p>
      <div className="decision-chain" aria-label="决策链">
        <span><small>基础策略</small><b>{label(info.baseDecision)}</b><i>{label(info.baseRisk)}</i></span>
        <em>→</em>
        <span><small>行为复核后</small><b>{label(info.reviewedDecision)}</b><i>{label(info.reviewedRisk)}</i></span>
        <em>→</em>
        <span><small>最终决策</small><b data-decision={node.decision}>{label(node.decision)}</b><i>{label(node.risk)}</i></span>
      </div>
      {node.blocker === 'policy' && <strong className="policy-stop">RunawayBoar 策略阻断</strong>}
      {info.dynamicReasons.length > 0 && <p>动态风险依据 · {info.dynamicReasons.join('、')}</p>}
      {info.priorCalls !== null && <p>本次授权下已有 {info.priorCalls} 次已结束调用</p>}
      {info.approval && <p>审批回执 · {approvals[info.approval]}</p>}
      <p>派发回执 · {info.dispatchRecorded === null ? '未记录，待核实' : info.dispatchRecorded ? '已派发，实际效果需另行核实' : '未派发'}</p>
      {compact && info.matches.length > 0 && <p>{info.matches.at(-1)?.reason}</p>}
      <details open={!compact}>
        <summary>命中规则 · {info.matches.length} 条</summary>
        {info.matches.length ? <ul>{info.matches.map((m, index) => (
          <li key={index}>
            <strong>{layers.get(m.policyId) ?? '基础策略'} · {m.policyId} / {m.branchId}</strong>
            <span>{m.reason}</span>
            {m.actionIndex !== undefined && <span>动作 #{m.actionIndex + 1}</span>}
            {!!m.basis?.length && <span>判断字段 · {m.basis.join('、')}</span>}
            {m.raisedDecision && <span>提高了决策要求</span>}
            {m.raisedRisk && <span>提高了风险等级</span>}
          </li>
        ))}</ul> : <p>未记录命中分支</p>}
        {info.truncated && <p>仅显示最后 64 条命中记录</p>}
        {info.unknownFields.length > 0 && <p>未知事实字段 · {info.unknownFields.join('、')}</p>}
        {info.policyVersion && <p title={info.policyVersion}>策略版本摘要 · {info.policyVersion.slice(0, 12)}</p>}
      </details>
    </section>
  )
}
