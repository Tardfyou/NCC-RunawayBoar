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
  if (!insight || !Object.values(insight).some(Boolean)) return null
  return (
    <section className="insight-detail" aria-label="结构化研判详情">
      {insight.intent && (
        <>
          <h4>任务授权</h4>
          <dl>
            <dt>任务类别</dt>
            <dd>
              {{
                'code-review': '代码检视',
                'code-change': '代码修改',
                read: '读取',
                research: '调研',
                diagnostics: '诊断',
                general: '一般任务'
              }[insight.intent.category] ?? '未分类'}
            </dd>
            {Object.entries(insight.intent.permissions).map(([name, allowed]) => (
              <div key={name}>
                <dt>
                  {{
                    read: '读取',
                    write: '写入',
                    exec: '执行',
                    transfer: '传输',
                    delegate: '委派'
                  }[name] ?? name}
                </dt>
                <dd>{allowed ? '已授权' : '未授权'}</dd>
              </div>
            ))}
          </dl>
        </>
      )}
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
            {insight.alignment.planObserved ? '已记录执行计划' : '未记录执行计划'}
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
            <p>
              {node.decision === 'negative'
                ? '本次扫描未检出注入。'
                : node.decision === 'positive'
                  ? '检测记录未提供命中详情。'
                  : '本次扫描没有确定结论。'}
              检测范围见事件记录。
            </p>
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
                <dd>{insight.call.dispatched ? '已派发，执行结果尚需确认' : '未派发'}</dd>
              </>
            )}
          </dl>
        </>
      )}
    </section>
  )
}
