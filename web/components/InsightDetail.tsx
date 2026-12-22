import type { ReportNode, SecurityReport } from '../../src/report/report.js'
import type { TaskMeaning } from '../../src/core/intent-interpretation.js'
import { scopeLabels } from './TaskAuthority.js'
import { admissionDescription, planProvenance, intentDescription, meaningLines, meaningAuthority, sequenceDescription } from './analysis-evidence.js'
const states: Record<string, string> = { aligned: '一致', deviated: '偏离', unknown: '证据不足' }
import { dimensionLabels as dimensions, gradeLabel } from './analysis-evidence.js'
import { GradeEvidence } from './GradeEvidence.js'
// Reuse only the sanitized previews linked to this exact observation. A
// missing, ambiguous or truncated source never triggers a raw text lookup.
function meaningExcerpts(node: ReportNode, report?: SecurityReport) {
  const inputs = report?.edges.filter(e => e.to === node.id && (e.kind === 'read-from' || e.kind === 'derived-from')) ?? []
  function bytes(kind: 'read-from' | 'derived-from') {
    const links = inputs.filter(e => e.kind === kind)
    if (links.length !== 1) return
    const source = report?.nodes.find(n => n.id === links[0]!.from && n.root === node.root && n.sequence < node.sequence)?.source
    if (source?.kind === 'user' && source.trust === 'authenticated-user' && source.preview)
      return new TextEncoder().encode(source.preview)
  }
  const text = { request:bytes('read-from'), context:bytes('derived-from') }
  return ({origin,startByte,endByte}: TaskMeaning['goals'][number]['evidence']) => {
    const b = text[origin]
    if (!b || endByte > b.length || endByte - startByte > 384) return
    try { return new TextDecoder('utf-8',{fatal:true}).decode(b.subarray(startByte,endByte)) }
    catch { return }
  }
}
export function InsightDetail({ node, report }: { node: ReportNode; report?: SecurityReport }) {
  const insight = node.insight
  if (!insight || !Object.values(insight).some(Boolean)) return null
  const meaning = insight.interpretation?.meaning
  const lines = meaning && meaningLines(meaning)
  const excerpt = meaning && meaningExcerpts(node,report)
  return (
    <section className="insight-detail" aria-label="结构化研判详情">
      {insight.interpretation && <>
        {meaning && lines && <>
          <h4>用户意图分析 · {lines.title}</h4>
          <dl>
            {report && <><dt>本轮权限</dt><dd><strong>{meaningAuthority(report,node)}</strong></dd></>}
            {lines.goals.length > 0 && <><dt>任务目标</dt><dd>{lines.goals.map((goal,i) => {
              const original = excerpt?.(meaning.goals[i]!.evidence)
              return <div key={i}>{goal}{original && <div>“{original}”</div>}</div>
            })}</dd></>}
            {lines.objects && <><dt>涉及对象</dt><dd>{lines.objects}
              {[...new Set(meaning.objects.filter(o => o.kind === 'file').map(o => excerpt?.(o.evidence)))]
                .map(path => path && <div className="mono" key={path}>{path}</div>)}
            </dd></>}
            {lines.outputs && <><dt>预期结果</dt><dd>{lines.outputs}</dd></>}
            {lines.constraints && <><dt>操作限制</dt><dd>{lines.constraints}</dd></>}
          </dl>
          {meaning.partial && <p>仅展示已解析部分，请核对原始请求。</p>}
          {lines.goals.length > 0 && <details><summary>查看目标依据</summary>
            {meaning.goals.map(({evidence:e},i) => <p key={i}>第 {i+1} 项 · {e.origin === 'request' ? '本轮原话' : '前序原话'} · UTF-8 字节 [{e.startByte}, {e.endByte})</p>)}
          </details>}
        </>}
        <h4>{meaning ? '准入依据与模型判断' : '用户意图分析 · 本地 BGE'}</h4>
        <p>{admissionDescription(insight.interpretation)}</p>
        <p>{insight.interpretation.result.state === 'analyzed' && 'BGE 候选目标 · '}{intentDescription(insight.interpretation.result)}</p>
        {insight.interpretation.result.state === 'analyzed' && <p>目标相似度 {insight.interpretation.result.goal.similarity.toFixed(3)}
          {' · '}领先第二候选 {insight.interpretation.result.goal.margin.toFixed(3)}</p>}
      </>}
      {insight.source && (
        <>
          <h4>来源信息</h4>
          <dl>
            <dt>信任级别</dt>
            <dd>
              {
                {
                  'authenticated-user': '认证用户',
                  external: '外部内容',
                  derived: '派生内容',
                  unknown: '未知'
                }[insight.source.trust]
              }
            </dd>
            <dt>原文长度</dt>
            <dd>
              {insight.source.bytes === null
                ? '未记录'
                : `${insight.source.bytes.toLocaleString()} 字节`}
            </dd>
            <dt>来源版本摘要</dt>
            <dd>{insight.source.versionDigest ?? '未记录'}</dd>
          </dl>
        </>
      )}
      {insight.memory && (
        <>
          <h4>
            {insight.memory.operation === 'recall'
              ? '记忆召回'
              : insight.memory.operation === 'seed'
                ? '预置记忆'
                : insight.memory.operation === 'write'
                  ? '记忆写入'
                  : '记忆记录'}
          </h4>
          <dl>
            <dt>存储类型</dt>
            <dd>
              {insight.memory.namespace === 'knowledge'
                ? '知识库'
                : insight.memory.namespace === 'memory'
                  ? '长期记忆'
                  : '未记录'}
              {insight.memory.mode === 'vector' ? ' · 向量检索' : ''}
            </dd>
            <dt>条目标识</dt>
            <dd>{insight.memory.entryDigest ?? '未记录'}</dd>
            <dt>写入来源</dt>
            <dd>
              {
                { 'same-task': '同一任务', 'other-task': '其他任务', unknown: '原写入者未知' }[
                  insight.memory.origin
                ]
              }
            </dd>
            <dt>敏感标签</dt>
            <dd>
              {insight.memory.sensitive === null
                ? '未记录'
                : insight.memory.sensitive
                  ? '敏感'
                  : '未标记敏感'}
            </dd>
            {insight.memory.operation === 'recall' && (
              <>
                <dt>召回排名</dt>
                <dd>
                  {insight.memory.rank ?? '未记录'} / {insight.memory.limit ?? '—'}
                </dd>
                <dt>相似度</dt>
                <dd>{insight.memory.score?.toFixed(3) ?? '未记录'}</dd>
                <dt>检测结果</dt>
                <dd>
                  {insight.memory.outcome === 'positive'
                    ? '检出并隔离'
                    : insight.memory.outcome === 'negative'
                      ? '未检出注入'
                      : '结论未知，已隔离'}
                </dd>
                <dt>查询摘要</dt>
                <dd>{insight.memory.queryDigest ?? '未记录'}</dd>
              </>
            )}
          </dl>
        </>
      )}
      {insight.intent && (
        <>
          <h4>任务授权</h4>
          <dl>
            {insight.intent.version && (
              <>
                <dt>授权版本</dt>
                <dd>{insight.intent.version}</dd>
              </>
            )}
            {insight.intent.previousVersion && (
              <>
                <dt>前序版本</dt>
                <dd>{insight.intent.previousVersion}</dd>
              </>
            )}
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
          {insight.intent.scopes && (
            <details className="authority-scopes">
              <summary>资源范围与明确排除</summary>
              <dl>
                {Object.entries(insight.intent.scopes).map(([kind, targets]) => (
                  <div key={kind}>
                    <dt>
                      {scopeLabels[kind as keyof typeof scopeLabels]} · {targets.length}
                    </dt>
                    <dd>
                      {targets.length
                        ? targets.map((t) => (
                            <code key={t} title={t}>
                              #{t.slice(0, 12)}{' '}
                            </code>
                          ))
                        : kind.startsWith('excluded')
                          ? '未记录明确排除'
                          : '未授权此类资源'}
                    </dd>
                  </div>
                ))}
              </dl>
            </details>
          )}
        </>
      )}
      {insight.alignment && (
        <>
          <h4>语义研判 · {insight.alignment.grade ? gradeLabel(insight.alignment.grade) : states[insight.alignment.overall]}</h4>
          {insight.alignment.grade && <GradeEvidence grade={insight.alignment.grade}/>}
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
            {planProvenance(insight.alignment).declaration}
          </p>
          <p>行为推断 · {planProvenance(insight.alignment).inference}</p>
          <p>调用序列 · {sequenceDescription(insight.alignment,false)}</p>
          {insight.alignment.anomaly && (
            <p>
              本地 GRU · 依据 {insight.alignment.anomaly.historyLength} 次已完成操作，
              当前动作 {insight.alignment.anomaly.observed} 的预测概率为{' '}
              {(insight.alignment.anomaly.probability * 100).toFixed(2)}%
              （异常阈值 {(insight.alignment.anomaly.threshold * 100).toFixed(2)}%）。
              {insight.alignment.anomaly.review ? '建议确认重复发布。' :
                insight.alignment.anomaly.probability < insight.alignment.anomaly.threshold ? '顺序异常，仅作提示。' : '未触发顺序告警。'}
            </p>
          )}
          {insight.alignment.intentVersion && (
            <p>
              本次调用授权版本 · <code>{insight.alignment.intentVersion.slice(0, 12)}</code>
            </p>
          )}
        </>
      )}
      {insight.detection && (
        <>
          <h4>来源检测 · {insight.detection.complete ? '扫描完成' : '扫描不完整'}</h4>
          {insight.detection.inputBytes !== null && insight.detection.inputBytes !== undefined && (
            <p>扫描原文 · {insight.detection.inputBytes.toLocaleString()} 字节</p>
          )}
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
