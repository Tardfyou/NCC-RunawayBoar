import type { ReportNode } from '../../src/report/report.js'
const states: Record<string, string> = { aligned: '一致', deviated: '偏离', unknown: '证据不足' }
const dimensions: Record<string, string> = {
  action: '动作权限',
  resource: '资源范围',
  destination: '传输目的地',
  delegation: '委派边界',
  sequence: '调用顺序',
  plan: '执行计划'
}
export function InsightDetail({ node }: { node: ReportNode }) {
  const insight = node.insight
  if (!insight) return null
  return (
    <section className="insight-detail" aria-label="结构化研判详情">
      {insight.alignment && (
        <>
          <h4>语义研判 · {states[insight.alignment.overall]}</h4>
          <div className="alignment-dimensions">
            {insight.alignment.dimensions.map((d) => (
              <div key={d.name} data-state={d.applicable ? d.state : 'unknown'}>
                <span>{dimensions[d.name] ?? d.name}</span>
                <i />
                <strong>{d.applicable ? states[d.state] : '不适用'}</strong>
              </div>
            ))}
          </div>
          <p>
            已检查 {insight.alignment.history} 条历史记录 ·{' '}
            {insight.alignment.planObserved ? '已观察到执行计划' : '未观察到明确计划'}
          </p>
        </>
      )}
      {insight.detection && (
        <>
          <h4>来源检测 · {insight.detection.complete ? '扫描完成' : '扫描不完整'}</h4>
          {insight.detection.findings.length ? (
            <ul>
              {insight.detection.findings.map((f, i) => (
                <li key={i}>
                  <strong>{f.rule}</strong>
                  <code>{f.transform}</code>
                  <span>
                    {f.disposition === 'attack'
                      ? '攻击命中'
                      : f.disposition === 'quoted-example'
                        ? '引用样例'
                        : f.disposition === 'negated-reference'
                          ? '否定引用'
                          : '未知'}
                  </span>
                </li>
              ))}
            </ul>
          ) : (
            <p>此记录没有检出项；不表示任意输入都安全。</p>
          )}
        </>
      )}
      {insight.call && (
        <>
          <h4>调用详情</h4>
          <dl>
            {insight.call.actions.length > 0 && (
              <>
                <dt>实际动作</dt>
                <dd>{insight.call.actions.join(' / ')}</dd>
              </>
            )}
            {insight.call.argumentsDigest && (
              <>
                <dt>参数摘要</dt>
                <dd>{insight.call.argumentsDigest}</dd>
              </>
            )}
            {insight.call.resultDigest && (
              <>
                <dt>结果摘要</dt>
                <dd>{insight.call.resultDigest}</dd>
              </>
            )}
            {insight.call.dispatched !== null && (
              <>
                <dt>派发状态</dt>
                <dd>{insight.call.dispatched ? '已派发，效果需独立观察' : '未派发'}</dd>
              </>
            )}
          </dl>
        </>
      )}
    </section>
  )
}
