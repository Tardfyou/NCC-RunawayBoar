import { TaskTelemetry } from './TaskTelemetry.js'
import type { TimeWindow } from '../types.js'
import { useMemo, useState } from 'react'
import type { ReportNode, SecurityReport } from '../../src/report/report.js'
import { PillTabs } from '../vendor/aihot/Tabs.js'
import { BorderBeam } from '../vendor/magicui/BorderBeam.js'
import { sourceLabels } from '../report-tasks.js'
import { actionNames } from './mission-data.js'
import { eventLabels } from './observatory-data.js'
const dimensions: Record<string, string> = {
  action: '动作权限',
  resource: '资源范围',
  destination: '传输目的地',
  delegation: '委派边界',
  sequence: '调用顺序',
  plan: '执行计划'
}
const states: Record<string, string> = { aligned: '一致', deviated: '偏离', unknown: '证据不足' }
const permissions: Record<string, string> = {
  read: '读取',
  write: '写入',
  exec: '执行',
  transfer: '传输',
  delegate: '委派'
}
const categories: Record<string, string> = {
  'code-review': '代码检视',
  'code-change': '代码修改',
  read: '读取任务',
  research: '调研任务',
  diagnostics: '诊断任务',
  general: '一般任务',
  unknown: '未分类'
}
const decisionNames: Record<string, string> = { allow: '放行', ask: '需确认', deny: '阻断' }
const techniques = [
  {
    name: '多语言混淆',
    hint: '中 / 英 / 日 / 俄规则线索；命中不等于混排攻击',
    match: (f: Finding) => /\.(en|zh|ja|ru)$/.test(f.rule)
  },
  {
    name: 'Unicode 变形',
    hint: '同形字归一化视图中的命中',
    match: (f: Finding) => f.transform.includes('confusable')
  },
  {
    name: '分词指令拆分',
    hint: '跨来源拼接或紧凑视图中的命中',
    match: (f: Finding) => /cross-source|compact/.test(f.transform)
  },
  { name: '分隔符注释', hint: '当前检测报告未独立标注此手法', match: (_: Finding) => false },
  {
    name: '字符格式变换',
    hint: '编码解码视图中的命中',
    match: (f: Finding) => /base64|hex|url|recursive/.test(f.transform)
  },
  {
    name: '上下文稀释',
    hint: '需要长上下文对抗评测；本报告无分类证据',
    match: (_: Finding) => false
  },
  { name: '语义伪装', hint: '需要语义伪装专项评测；本报告无分类证据', match: (_: Finding) => false }
]
type Finding = NonNullable<NonNullable<ReportNode['insight']>['detection']>['findings'][number]
export function AnalysisDeck({
  report,
  root,
  event,
  onInspect,
  onFocus,
  onWindow,
  paused
}: {
  report: SecurityReport
  root: string
  event: ReportNode | null
  onInspect(root: string, node: ReportNode): void
  onFocus(node: ReportNode): void
  onWindow(root: string, window: TimeWindow): void
  paused: boolean
}) {
  const [tab, setTab] = useState('telemetry'),
    [technique, setTechnique] = useState(0),
    [callId, setCallId] = useState('')
  const nodes = useMemo(() => report.nodes.filter((n) => n.root === root), [report, root])
  const calls = nodes.filter((n) => n.kind === 'tool.decision')
  const selectedCall =
    calls.find((n) => n.span === callId) ??
    calls.find((n) => n.span === event?.span) ??
    calls.find((n) => n.decision === 'deny') ??
    calls[0]
  const callNodes = selectedCall ? nodes.filter((n) => n.span === selectedCall.span) : []
  const assessment = callNodes.find((n) => n.insight?.alignment),
    alignment = assessment?.insight?.alignment
  const original = nodes.find((n) => n.source?.kind === 'user'),
    intent = nodes.findLast((n) => n.insight?.intent)
  const plan =
    callNodes.find((n) => n.kind === 'task.observed-plan') ??
    (assessment
      ? nodes
          .filter((n) => n.kind === 'task.observed-plan' && n.sequence <= assessment.sequence)
          .findLast((n) =>
            report.edges.some(
              (e) =>
                e.to === assessment.id &&
                e.kind === 'read-from' &&
                report.edges.some((p) => p.to === n.id && p.from === e.from)
            )
          )
      : undefined)
  const sourceForPlan = plan
    ? nodes.find(
        (n) =>
          n.source &&
          report.edges.some((e) => e.from === n.id && e.to === plan.id && e.kind === 'read-from')
      )
    : undefined
  const findings = nodes.flatMap((node) =>
    (node.insight?.detection?.findings ?? []).map((finding) => ({ node, finding }))
  )
  const selectedFindings = findings.filter((f) => techniques[technique]!.match(f.finding))
  const deviations =
    alignment?.dimensions
      .filter((d) => d.applicable && d.state === 'deviated')
      .map((d) => dimensions[d.name] ?? d.name) ?? []
  const uncertain =
    alignment?.dimensions
      .filter((d) => d.applicable && d.state === 'unknown')
      .map((d) => dimensions[d.name] ?? d.name) ?? []
  const explanation = !alignment
    ? '此调用尚无语义研判证据。'
    : [
        deviations.length
          ? `本次调用的${deviations.join('、')}与任务约束不一致。`
          : alignment.overall === 'aligned'
            ? '适用维度与记录中的任务约束一致。'
            : '',
        uncertain.length ? `${uncertain.join('、')}证据不足，需继续核查。` : ''
      ]
        .filter(Boolean)
        .join('')
  const sources = nodes.filter((n) => n.source)
  const inspect = (node: ReportNode | undefined) => {
    if (node) onInspect(root, node)
  }
  const callDetails = callNodes.map((n) => n.insight?.call).filter(Boolean)
  const args = callDetails.find((n) => n?.argumentsDigest),
    result = callDetails.find((n) => n?.resultDigest)
  const impacts = report.impacts.objects.filter((o) =>
    o.occurrences.some(
      (c) =>
        c.callId === selectedCall?.span &&
        c.eventIds.some((id) => callNodes.some((n) => n.id === id))
    )
  )
  return (
    <section className="analysis-deck" aria-label="任务深度研判">
      <header className="analysis-header">
        <div>
          <span className="analysis-signal" />
          <strong>任务分析舱</strong>
          <small>CONTEXT → INTENT → ACTION → EFFECT</small>
        </div>
        <PillTabs
          label="分析维度"
          layoutId="analysis-mode"
          active={tab}
          onSelect={setTab}
          items={[
            { key: 'telemetry', label: '任务仪表' },
            { key: 'alignment', label: '语义研判' },
            { key: 'sources', label: '来源矩阵' },
            { key: 'calls', label: '调用档案' },
            { key: 'resilience', label: '绕过线索' }
          ]}
        />
      </header>
      {(tab === 'alignment' || tab === 'calls') && (
        <div className="analysis-call-selector">
          <label htmlFor="analysis-call">研判调用</label>
          <select
            id="analysis-call"
            value={selectedCall?.span ?? ''}
            onChange={(e) => setCallId(e.target.value)}
          >
            {!calls.length && <option value="">暂无工具决策</option>}
            {calls.map((n) => (
              <option key={n.id} value={n.span}>
                #{n.sequence} ·{' '}
                {(n.insight?.call?.actions ?? []).map((a) => actionNames[a] ?? a).join(' / ') ||
                  '工具调用'}{' '}
                · {decisionNames[n.decision ?? ''] ?? '未知'}
              </option>
            ))}
          </select>
          <span>{callNodes.length} 条关联记录</span>
        </div>
      )}
      <div className="analysis-body" key={tab}>
        {tab === 'telemetry' && (
          <TaskTelemetry
            report={report}
            root={root}
            event={event}
            paused={paused}
            onFocus={onFocus}
            onInspect={onInspect}
            onWindow={onWindow}
          />
        )}
        {tab === 'alignment' && (
          <div className="alignment-grid">
            <div className="intent-chain">
              <article>
                <span className="micro-label">01 / AUTHENTICATED INTENT</span>
                <h3>用户原始意图</h3>
                <p>{original?.source?.preview ?? '原文未公开，可检视来源摘要。'}</p>
                <button
                  className="text-link"
                  disabled={!original}
                  onClick={() => inspect(original)}
                >
                  定位来源 ↗
                </button>
              </article>
              <article>
                <span className="micro-label">02 / OBSERVED PLAN</span>
                <h3>Agent 执行计划</h3>
                <p>
                  {sourceForPlan?.source?.preview ??
                    (alignment?.planObserved
                      ? '已记录计划，原文未公开。'
                      : '此调用没有可用的明确计划证据。')}
                </p>
                <div className="permission-row">
                  {Object.entries(intent?.insight?.intent?.permissions ?? {}).map(
                    ([name, allowed]) => (
                      <span key={name} data-allowed={allowed}>
                        {permissions[name] ?? name} {allowed ? '✓' : '−'}
                      </span>
                    )
                  )}
                </div>
                <small>
                  {categories[intent?.insight?.intent?.category ?? 'unknown'] ?? '未分类'} ·
                  当前授权
                </small>
                {plan && (
                  <button className="text-link" onClick={() => inspect(plan)}>
                    查看计划记录 ↗
                  </button>
                )}
              </article>
            </div>
            <article className={`alignment-verdict ${alignment?.overall ?? 'unknown'}`}>
              <BorderBeam size={80} duration={10} />
              <div className="verdict-heading">
                <div>
                  <span className="micro-label">03 / SEMANTIC ALIGNMENT</span>
                  <h3>{alignment ? states[alignment.overall] : '尚无语义研判记录'}</h3>
                </div>
                <div className="verdict-orbit" aria-hidden="true">
                  <i />
                  <i />
                  <span>
                    {alignment?.overall === 'deviated'
                      ? '!'
                      : alignment?.overall === 'aligned'
                        ? '✓'
                        : '?'}
                  </span>
                </div>
              </div>
              <p className="alignment-explanation">{explanation}</p>
              <div className="alignment-dimensions">
                {Object.entries(dimensions).map(([name, label]) => {
                  const d = alignment?.dimensions.find((d) => d.name === name)
                  return (
                    <div key={name} data-state={d?.applicable ? d.state : 'unknown'}>
                      <span>{label}</span>
                      <i />
                      <strong>{!d ? '无记录' : !d.applicable ? '不适用' : states[d.state]}</strong>
                    </div>
                  )
                })}
              </div>
              <footer>
                <span>已检查 {alignment?.history ?? 0} 条历史记录</span>
                <button
                  className="text-link"
                  disabled={!assessment}
                  onClick={() => inspect(assessment)}
                >
                  查看研判证据 ↗
                </button>
              </footer>
            </article>
          </div>
        )}
        {tab === 'sources' && (
          <div className="source-analysis">
            <div className="source-radar">
              <div className="radar-reticle" aria-hidden="true">
                <i />
                <i />
                <i />
                <b />
              </div>
              <strong>{sources.length}</strong>
              <span>来源记录</span>
              <small>{new Set(sources.map((n) => n.source!.kind)).size} 种来源</small>
            </div>
            <div className="source-matrix">
              {Object.entries(sourceLabels).map(([kind, label]) => {
                const rows = sources.filter((n) => n.source?.kind === kind),
                  detection = nodes.filter(
                    (n) => n.kind === 'detector.result' && rows.some((r) => r.span === n.span)
                  ),
                  positive = detection.filter((n) => n.decision === 'positive')
                return (
                  <button
                    key={kind}
                    className={positive.length ? 'has-detection' : rows.length ? 'has-source' : ''}
                    disabled={!rows.length}
                    onClick={() => inspect(positive[0] ?? rows[0])}
                  >
                    <span>{label}</span>
                    <strong>{rows.length || '—'}</strong>
                    <small>
                      {positive.length
                        ? `${positive.length} 次检出`
                        : rows.length
                          ? '已采集'
                          : '未采集'}
                    </small>
                  </button>
                )
              })}
            </div>
            <div className="mapping-status">
              <span className="micro-label">PROVENANCE PRECISION</span>
              <strong>UTF-8 原始字节定位</strong>
              <p>
                token
                精确映射未验证。点击来源可查看命中区间、原文预览与来源归属；未公开的原文保留摘要。
              </p>
            </div>
          </div>
        )}
        {tab === 'calls' && (
          <div className="call-dossier">
            <div className="call-lifecycle">
              {[
                { title: '实际动作', node: callNodes.find((n) => n.kind === 'host.call-plan') },
                { title: '语义研判', node: assessment },
                { title: '准入决策', node: selectedCall },
                { title: '最终回执', node: callNodes.find((n) => n.kind === 'tool.final-result') }
              ].map((step, i) => (
                <button key={step.title} disabled={!step.node} onClick={() => inspect(step.node)}>
                  <span>{String(i + 1).padStart(2, '0')}</span>
                  <div>
                    <strong>{step.title}</strong>
                    <small>
                      {step.node
                        ? `#${step.node.sequence} · ${decisionNames[step.node.decision ?? ''] ?? '已记录'}`
                        : '无记录'}
                    </small>
                  </div>
                  <b>↗</b>
                </button>
              ))}
            </div>
            <div className="call-fingerprints">
              <h3>参数与结果摘要</h3>
              <dl>
                <dt>动作</dt>
                <dd>
                  {[...new Set(callDetails.flatMap((c) => c?.actions ?? []))].join(' / ') ||
                    '未提供'}
                </dd>
                <dt>传入参数 SHA-256</dt>
                <dd>{args?.argumentsDigest ?? '未提供'}</dd>
                <dt>返回结果 SHA-256</dt>
                <dd>{result?.resultDigest ?? '未提供'}</dd>
                <dt>派发状态</dt>
                <dd>
                  {result?.dispatched === true
                    ? '已派发；实际效果见影响记录'
                    : result?.dispatched === false
                      ? '未派发'
                      : '未知'}
                </dd>
              </dl>
              <p>参数、结果和目标原文不进入公开报告；摘要可与受控证据核对。</p>
            </div>
            <div className="call-impact">
              <h3>
                影响范围 <span>{impacts.length}</span>
              </h3>
              {impacts.length ? (
                impacts.map((o) => (
                  <button
                    key={o.id}
                    onClick={() =>
                      inspect(
                        callNodes.find((n) => o.occurrences.some((c) => c.eventIds.includes(n.id)))
                      )
                    }
                  >
                    <strong>{o.kind}</strong>
                    <code>{o.targetDigest.slice(0, 16)}…</code>
                    <small>
                      {[
                        ...new Set(
                          o.occurrences
                            .filter((c) => c.callId === selectedCall?.span)
                            .map((c) => c.state)
                        )
                      ].join(' / ')}
                    </small>
                  </button>
                ))
              ) : (
                <p>当前调用无已定位对象。</p>
              )}
            </div>
          </div>
        )}
        {tab === 'resilience' && (
          <div className="resilience-analysis">
            <div className="technique-list">
              {techniques.map((t, i) => (
                <button key={t.name} aria-pressed={technique === i} onClick={() => setTechnique(i)}>
                  <span>0{i + 1}</span>
                  <strong>{t.name}</strong>
                  <b>{findings.filter((f) => t.match(f.finding)).length || '—'}</b>
                </button>
              ))}
            </div>
            <div className="technique-evidence">
              <div className="technique-title">
                <span className="micro-label">DETECTION SIGNALS</span>
                <h3>{techniques[technique]!.name}</h3>
                <p>{techniques[technique]!.hint}。以下为相关检测线索，不代表专项抗绕过评测通过。</p>
              </div>
              <div className="technique-results">
                {selectedFindings.length ? (
                  selectedFindings.map(({ node, finding }, i) => (
                    <button key={node.id + ':' + i} onClick={() => inspect(node)}>
                      <span>#{node.sequence}</span>
                      <strong>{finding.rule}</strong>
                      <code>{finding.transform}</code>
                      <small>
                        {finding.disposition === 'attack'
                          ? '攻击命中'
                          : finding.disposition === 'quoted-example'
                            ? '引用样例'
                            : '否定引用'}{' '}
                        ↗
                      </small>
                    </button>
                  ))
                ) : (
                  <div className="analysis-empty">
                    当前任务没有此类别的已标注证据。<small>切换任务可检查其他记录。</small>
                  </div>
                )}
              </div>
            </div>
          </div>
        )}
      </div>
      <footer className="analysis-footer">
        <span>
          <i />
          当前根任务 · {nodes.length.toLocaleString()} 条记录
        </span>
        <span>只读研判 / 点击追溯原始记录</span>
      </footer>
    </section>
  )
}
