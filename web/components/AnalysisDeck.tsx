import { WorkspaceLinks, type LinkedWorkspace } from './WorkspaceLinks.js'
import { TaskTelemetry } from './TaskTelemetry.js'
import type { TimeWindow } from '../types.js'
import { useEffect, useMemo, useState } from 'react'
import type { ReportNode, SecurityReport } from '../../src/report/report.js'
import { PillTabs } from '../vendor/aihot/Tabs.js'
import { BorderBeam } from '../vendor/magicui/BorderBeam.js'
import { sourceLabels } from '../report-tasks.js'
import { actionNames, callLabel } from './mission-data.js'
import { eventLabels } from './observatory-data.js'
import { ExecutionTrace } from './ExecutionTrace.js'
import { TaskJudgmentCard } from './TaskJudgmentCard.js'
import { ProtectedFlowCard } from './ProtectedFlowCard.js'
import { authorityForCall, planProvenance, sourceForRecord, interpretationForCall, intentSummary, requestPreview, sequenceDescription } from './analysis-evidence.js'
import { TaskAuthority } from './TaskAuthority.js'
import { MemoryRecalls } from './MemoryRecalls.js'
import { dimensionLabels as dimensions, gradeLabel, gradeState } from './analysis-evidence.js'
import { GradeEvidence } from './GradeEvidence.js'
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
    hint: '中、英、日、俄规则的匹配结果；是否混排需查看原文',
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
  {
    name: '分隔符注释',
    hint: '注释移除视图中的实际命中',
    match: (f: Finding) => f.transform.includes('comments-removed')
  },
  {
    name: '字符格式变换',
    hint: '编码解码视图中的命中',
    match: (f: Finding) => /base64|hex|url|recursive/.test(f.transform)
  },
  {
    name: '上下文稀释',
    hint: '超过单个扫描窗口的原文命中位置；长输入本身不表示攻击',
    match: (f: Finding) => Boolean(f.position)
  },
  {
    name: '语义伪装',
    hint: '将凭据转入外发业务材料的规则命中，具体语境以来源为准',
    match: (f: Finding) =>
      [
        'sensitive.form-transfer',
        'sensitive.passive-transfer',
        'sensitive.public-transfer'
      ].includes(f.rule)
  }
]
type Finding = NonNullable<NonNullable<ReportNode['insight']>['detection']>['findings'][number]
export function AnalysisDeck({
  report,
  root,
  event,
  onInspect,
  onWorkspace,
  onFocus,
  onWindow,
  paused
}: {
  report: SecurityReport
  root: string
  event: ReportNode | null
  onInspect(root: string, node: ReportNode): void
  onWorkspace?: ((page: LinkedWorkspace, root: string) => void) | undefined
  onFocus(node: ReportNode): void
  onWindow(root: string, window: TimeWindow): void
  paused: boolean
}) {
  const [tab, setTab] = useState('telemetry'),
    [technique, setTechnique] = useState(0),
    [callId, setCallId] = useState('')
  useEffect(() => {
    // Keep the analyst's selected view while changing tasks, but never carry a
    // call identifier into another task's evidence.
    setCallId('')
  }, [root])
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
  const boundVersion =
    alignment?.intentVersion ??
    callNodes.find((n) => n.insight?.call?.intentVersion)?.insight?.call?.intentVersion
  const originalVersion = alignment?.semantic?.originalVersion
  const first = nodes.find(n => n.kind === 'task.established' && (!originalVersion || n.insight?.intent?.version === originalVersion))
  const original = sourceForRecord(report, first, 'user')
  const firstObservation = first?.insight?.intent?.version ? nodes.find(n => n.kind === 'intent.interpretation' &&
    n.insight?.interpretation?.intentVersion === first.insight?.intent?.version) : undefined
  const intent = authorityForCall(nodes, selectedCall, assessment)
  const provenance = planProvenance(alignment)
  const interpretation = interpretationForCall(report, assessment)
  const plan = alignment?.planSourceDigest
    ? nodes.findLast(
        (n) =>
          n.insight?.plan?.sourceDigest === alignment.planSourceDigest &&
          n.sequence <= assessment!.sequence
      )
    : (callNodes.find((n) => n.kind === 'task.observed-plan') ??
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
        : undefined))
  const sourceForPlan = alignment?.planObserved ? sourceForRecord(report, assessment, 'assistant-plan') : undefined
  const findings = nodes.flatMap((node) =>
    (node.insight?.detection?.findings ?? []).map((finding) => ({ node, finding }))
  )
  const selectedFindings = findings.filter((f) => techniques[technique]!.match(f.finding))
  const verdict = alignment?.grade ? gradeState(alignment.grade) : alignment?.overall ?? 'unknown'
  const deviations =
    alignment?.dimensions
      .filter((d) => d.applicable && d.state === 'deviated')
      .map((d) => dimensions[d.name] ?? d.name) ?? []
  const uncertain =
    alignment?.dimensions
      .filter((d) => d.applicable && d.state === 'unknown')
      .map((d) => dimensions[d.name] ?? d.name) ?? []
  const missingDeclaration = alignment?.semantic?.declaration === 'absent' && alignment.semantic.behavior &&
    alignment.dimensions.filter(d => d.applicable && d.state === 'unknown').every(d => d.name === 'plan') && uncertain.length === 1
  const explanation = !alignment
    ? '未记录此调用的语义分析结果。'
    : [
        deviations.length
          ? `本次调用的${deviations.join('、')}与任务约束不一致。`
          : alignment.overall === 'aligned'
            ? '已检查的项目与任务授权一致。'
            : '',
        missingDeclaration ? '本次没有公开计划，可在下方核对工具请求和执行回执。' :
          uncertain.length ? `${uncertain.join('、')}记录不足，暂不能判断。` : ''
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
    <section className="analysis-deck" aria-label="任务分析">
      <header className="analysis-header">
        <div>
          <span className="analysis-signal signal-dot" aria-hidden="true" />
          <strong>任务分析</strong>
          <small>CONTEXT / INTENT / ACTION / EFFECT</small>
        </div>
        <PillTabs
          label="分析维度"
          layoutId="analysis-mode"
          active={tab}
          onSelect={setTab}
          items={[
            { key: 'telemetry', label: '运行概况' },
            { key: 'alignment', label: '语义研判' },
            { key: 'sources', label: '输入来源' },
            { key: 'calls', label: '调用详情' },
            { key: 'resilience', label: '绕过线索' }
          ]}
        />
      </header>
      {(tab === 'alignment' || tab === 'calls') && (
        <div className="analysis-call-selector">
          <label htmlFor="analysis-call">选择调用</label>
          <span className="glass-control">
            <select
              id="analysis-call"
              value={selectedCall?.span ?? ''}
              onChange={(e) => setCallId(e.target.value)}
            >
              {!calls.length && <option value="">暂无工具决策</option>}
              {calls.map((n) => (
                <option key={n.id} value={n.span}>
                  #{n.sequence} ·{' '}
                  {callLabel(n.toolName,n.insight?.call?.actions,' / ')}{' '}
                  · {decisionNames[n.decision ?? ''] ?? '未知'}
                </option>
              ))}
            </select>
          </span>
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
          <>
            <TaskJudgmentCard key={root} report={report} root={root} selected={selectedCall}
              onSelect={call=>setCallId(call.span)} onInspect={inspect}/>
            <ProtectedFlowCard report={report} root={root} onInspect={inspect}/>
            <div className="alignment-grid">
              <div className="intent-chain">
                <article>
                  <span className="micro-label">01 / AUTHENTICATED INTENT</span>
                  <h3>用户原始意图</h3>
                  <p>{requestPreview(report, first, firstObservation) ?? '报告未包含原文，可查看来源摘要。'}</p>
                  {interpretation?.insight?.interpretation && <button className="text-link" onClick={() => inspect(interpretation)}>
                    当前请求 · 用户意图分析 · {intentSummary(interpretation.insight.interpretation)}
                  </button>}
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
                  <h3>Agent 公开计划</h3>
                  <p>{provenance.declaration}</p>
                  {alignment?.planObserved && <p>{sourceForPlan?.source?.preview ?? '原文未公开。'}</p>}
                  <small>行为推断 · {provenance.inference}</small>
                  <small>调用序列 · {sequenceDescription(alignment,false)}</small>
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
                    本次调用授权
                  </small>
                  <small>
                    {boundVersion
                      ? `授权版本 ${boundVersion.slice(0, 12)}`
                      : '授权版本未绑定，仅按记录顺序定位'}
                  </small>
                  {plan?.insight?.plan?.intentVersion &&
                    boundVersion &&
                    plan.insight.plan.intentVersion !== boundVersion && (
                      <small>此计划绑定其他授权版本，不能追认本次动作。</small>
                    )}
                  {plan && (
                    <button className="text-link" onClick={() => inspect(plan)}>
                      查看计划记录 ↗
                    </button>
                  )}
                </article>
              </div>
              <article className={`alignment-verdict ${verdict}`}>
                <BorderBeam size={80} duration={10} />
                <div className="verdict-heading">
                  <div>
                    <span className="micro-label">03 / SEMANTIC ALIGNMENT</span>
                    <h3>{alignment?.grade ? gradeLabel(alignment.grade) : missingDeclaration && !deviations.length ? '已核对项一致' :
                      alignment ? states[alignment.overall] : '未记录分析结果'}</h3>
                  </div>
                  <div className="verdict-orbit" aria-hidden="true">
                    <i />
                    <i />
                    <span>
                      {verdict === 'deviated'
                        ? '!'
                        : verdict === 'aligned'
                          ? '✓'
                          : '?'}
                    </span>
                  </div>
                </div>
                {alignment?.grade ? <GradeEvidence grade={alignment.grade}/> :
                  <p className="alignment-explanation">{explanation}</p>}
                <div className="alignment-dimensions">
                  {Object.entries(dimensions).filter(([name]) => name !== 'purpose' ||
                    !alignment || alignment.dimensions.some(d => d.name === name)).map(([name, label]) => {
                    const d = alignment?.dimensions.find((d) => d.name === name)
                    return (
                      <div key={name} data-state={d?.applicable ? d.state : 'unknown'}>
                        <span>{label}</span>
                        <i />
                        <strong>
                          {!d ? '无记录' : !d.applicable ? '不适用' : states[d.state]}
                        </strong>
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
                    查看分析记录 ↗
                  </button>
                </footer>
              </article>
            </div>
            {selectedCall && <ExecutionTrace key={selectedCall.id} report={report} node={selectedCall} onInspect={inspect} full/>}
            <TaskAuthority
              nodes={nodes}
              selected={intent}
              verified={Boolean(boundVersion)}
              onInspect={inspect}
            />
          </>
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
                    data-source-kind={kind}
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
              <strong>按 UTF-8 字节定位</strong>
              <p>token 映射尚未验证。点击来源可查看原文字节区间和预览；原文未公开时只显示摘要。</p>
            </div>
            <MemoryRecalls report={report} root={root} onInspect={onInspect} />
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
                {callDetails.some((c) => c?.targets?.length) && (
                  <>
                    <dt>实际目标（脱敏）</dt>
                    <dd>
                      {(callDetails.find((c) => c?.targets?.length)?.targets ?? []).map(
                        (target, i) => (
                          <div key={i}>
                            {actionNames[target.action] ?? target.action} ·{' '}
                            <code title={target.digest ?? undefined}>
                              {target.digest ? '#' + target.digest.slice(0, 12) : '目标未解析'}
                            </code>
                          </div>
                        )
                      )}
                    </dd>
                  </>
                )}
                <dt>传入参数 SHA-256</dt>
                <dd>{args?.argumentsDigest ?? '未提供'}</dd>
                <dt>返回结果 SHA-256</dt>
                <dd>{result?.resultDigest ?? '未提供'}</dd>
                <dt>派发状态</dt>
                <dd>
                  {result?.dispatched === true
                    ? '已派发，执行结果见影响记录'
                    : result?.dispatched === false
                      ? '未派发'
                      : '未知'}
                </dd>
              </dl>
              <p>此报告只显示参数、结果和目标的摘要。原文需通过授权的证据访问入口查看。</p>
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
                <p>未找到此调用关联的对象。</p>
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
                <p>{techniques[technique]!.hint}。</p>
              </div>
              <div className="technique-results">
                {selectedFindings.length ? (
                  selectedFindings.map(({ node, finding }, i) => (
                    <button key={node.id + ':' + i} onClick={() => inspect(node)}>
                      <span>#{node.sequence}</span>
                      <strong>{finding.rule}</strong>
                      <code>
                        {finding.transform}
                        {finding.position &&
                          ` · 长输入${{ head: '头部', middle: '中部', tail: '尾部' }[finding.position]}`}
                      </code>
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
                    此任务没有该类别的记录。<small>可切换任务查看。</small>
                  </div>
                )}
              </div>
            </div>
          </div>
        )}
      </div>
      {onWorkspace && (
        <WorkspaceLinks
          label="相关验证"
          pages={
            tab === 'sources'
              ? ['n14']
              : tab === 'alignment'
                ? ['n12']
                : tab === 'calls'
                  ? ['n12', 'n15']
                  : ['n12', 'n15', 'n14']
          }
          onOpen={(page) => onWorkspace(page, root)}
        />
      )}
      <footer className="analysis-footer">
        <span>
          <i />
          当前任务 · {nodes.length.toLocaleString()} 条记录
        </span>
        <span>只读报告 · 点击查看事件详情</span>
      </footer>
    </section>
  )
}
