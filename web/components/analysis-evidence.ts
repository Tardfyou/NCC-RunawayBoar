import type { ReportNode, SecurityReport } from '../../src/report/report.js'
import type { ReportInsight } from '../../src/report/insight.js'
import type { ObservedInterpretation, TaskMeaning } from '../../src/core/intent-interpretation.js'
import { behaviorDescriptions } from '../../src/core/behavior.js'
import { gradeNames, type SemanticGrade } from '../../src/core/semantic-grade.js'

import { dimensionLabels, goalNames } from '../../src/report/task-judgment.js'
export { dimensionLabels, goalNames }
export const gradeLabel = (grade: SemanticGrade) => gradeNames[grade.level]
export function gradeState(grade: SemanticGrade) {
  return grade.level === 'aligned' || grade.level === 'unknown' ? grade.level : 'deviated'
}

export function intentDescription(result: ObservedInterpretation) {
  if (result.state !== 'analyzed') return {
    'too-long': '输入过长，未分析', busy: '分析器繁忙', timeout: '分析超时', unavailable: '本地分析器不可用',
    'not-run': '本轮由宿主处理，未调用 BGE'
  }[result.state]
  const goal = goalNames[result.goal.label]
  const scope = { direct: '限定当前材料', referenced: '涉及引用资料', project: '涉及整个项目',
    unspecified: '未指明额外范围', unknown: '范围待确认' }[result.scope.label]
  return goal + ' · ' + scope
}

export function meaningLines(m: TaskMeaning) {
  const mode = { requested:'请求', advice:'仅建议', conditional:'条件未满足', prohibited:'禁止' }
  const object = { file:'文件', meeting:'会议', code:'代码', document:'文档', project:'项目', log:'日志',
    destination:'网络地址', repository:'代码仓库', agent:'子 Agent', reference:'指代对象' }
  const role = { input:'输入', output:'输出', subject:'涉及', excluded:'限制', target:'目标' }
  const output = { answer:'回答', list:'清单', summary:'摘要', advice:'建议', findings:'检查结果', file:'文件', receipt:'回执' }
  const constraint = { prohibited:'禁止', approval:'需要用户确认', conditional:'附带条件', advice:'仅提供建议',
    'read-only':'只读', 'direct-only':'限指定材料' }
  const unique = (items: string[]) => [...new Set(items)].join('、')
  return {
    title: { initial:'首次请求', revision:'后续请求', clarification:'补充信息', continuation:'沿用只读目标' }[m.turn],
    goals: m.goals.map((g,i) => (i+1) + '. ' + mode[g.mode] + ' · ' + goalNames[g.goal] +
      (g.dependsOn === undefined ? '' : '（依赖第 ' + (g.dependsOn+1) + ' 项）') +
      (g.basis === 'semantic' ? ' · BGE 补全' : g.basis === 'continuation' ? ' · 上下文补全' : '')),
    objects: unique(m.objects.map(o => role[o.role] + object[o.kind])),
    outputs: unique(m.outputs.map(o => (o.channel === 'conversation' ? '对话中返回' : '写入') + output[o.kind])),
    constraints: unique(m.constraints.filter(c => c.goal || !m.constraints.some(other => other.kind === c.kind && other.goal))
      .map(c => constraint[c.kind] + (c.goal ? ' · ' + goalNames[c.goal] : '')))
  }
}

// Only show the previous material request for a verified two-message completion.
// The returned strings are existing public previews, never raw user inputs.
export function requestPreview(report: SecurityReport, authority?: ReportNode, observation?: ReportNode) {
  const current = sourceForRecord(report, authority, 'user')
  const preview = current?.source?.preview
  if (!authority || !current || !observation || observation.root !== authority.root ||
      observation.insight?.interpretation?.meaning?.turn !== 'clarification' ||
      observation.insight.interpretation.intentVersion !== authority.insight?.intent?.version ||
      sourceForRecord(report, observation, 'user')?.id !== current.id) return preview
  const links = report.edges.filter(e => e.to === observation.id && e.kind === 'derived-from')
  const prior = links.length === 1 && report.nodes.find(n => n.id === links[0]!.from && n.sequence < current.sequence &&
    n.root === current.root && n.source?.kind === 'user' && n.source.trust === 'authenticated-user')
  if (!prior || !prior.source?.preview) return preview
  return prior.source.preview + '（补充信息 · ' + (preview || '原文未公开') + '）'
}

export function intentSummary(observation: NonNullable<ReportInsight['interpretation']>) {
  const m = observation.meaning
  if (!m) return intentDescription(observation.result)
  const lines = meaningLines(m)
  const requested = [...new Set(m.goals.filter(g => g.mode === 'requested').map(g => goalNames[g.goal]))]
  const parts = [requested.join('、'), lines.outputs, lines.constraints, m.partial && '部分解析']
  return parts.filter(Boolean).join(' · ') || admissionDescription(observation)
}

export function meaningAuthority(report: SecurityReport, node: ReportNode) {
  const version = node.insight?.interpretation?.intentVersion
  if (!version) return '本轮无工具授权'
  const input = sourceForRecord(report,node,'user')
  if (!input) return '授权依据缺失'
  const matches = report.nodes.filter(n => n.root === node.root && n.sequence < node.sequence &&
    (n.kind === 'task.established' || n.kind === 'task.amended') && n.insight?.intent?.version === version)
  if (matches.length !== 1 || sourceForRecord(report,matches[0],'user')?.id !== input.id) return '授权依据缺失'
  const authority = matches[0]!, permissions = authority.insight!.intent!.permissions
  const labels = { read:'读取', write:'写入', exec:'执行', transfer:'传输', delegate:'委派' }
  const allowed = Object.entries(labels).filter(([k]) => permissions[k]).map(([,v]) => v)
  return (allowed.length === 1 && permissions.read ? '只读' : allowed.join('、') || '无工具权限') +
    ' · 授权记录 #' + authority.sequence
}

export function admissionDescription(observation: NonNullable<ReportInsight['interpretation']>) {
  if (!observation.route) return observation.intentVersion ? '分析结果仅供研判，不改变任务授权。' : '此请求未形成授权。'
  return {
    grammar: '规则已识别任务，本地模型仅提供解释。',
    'awaiting-target': '等待补充文件或动作，当前没有工具授权。',
    clarification: '已核对两条用户消息，仅允许读取补充确认的文件。',
    continuation: '已核验上轮文件和授权版本，本轮仅延续单文件读取。',
    'semantic-read': 'BGE 补全读取意图，宿主已核验用户点名的单个文件。本轮仅授权读取该文件。',
    insufficient: '模型未给出足够明确的只读目标，本轮无工具授权。',
    restricted: '操作限制或文件范围检查未通过，本轮无工具授权。',
    'no-target': '未识别到适合语义补全的单文件请求，本轮无工具授权。',
    unavailable: '未获得模型结果，本轮无工具授权。',
    conflict: '任务范围存在歧义，模型不能替代用户确认。'
  }[observation.route]
}

export function interpretationForCall(report: SecurityReport, assessment?: ReportNode) {
  const version = assessment?.insight?.alignment?.intentVersion
  if (!assessment || !version) return undefined
  const task = report.nodes.filter(n => n.root === assessment.root && n.sequence < assessment.sequence)
  const authority = task.find(n => n.insight?.intent?.version === version)
  const input = sourceForRecord(report, authority, 'user')
  if (!input) return undefined
  return task.find(n => n.kind === 'intent.interpretation' && n.insight?.interpretation?.intentVersion === version &&
    sourceForRecord(report, n, 'user')?.id === input.id)
}

export function planProvenance(alignment: ReportInsight['alignment']) {
  const evidence = alignment?.semantic
  const declaration = evidence ? {
    'same-message': '本次调用的模型声明',
    'earlier-message': '同一任务中较早的声明，本次未声明新计划',
    'previous-version': '旧授权版本的声明，本次授权已变更',
    unverified: '已记录声明，无法确认对应消息',
    absent: '未记录模型声明'
  }[evidence.declaration] : alignment?.planObserved ? '已记录声明，消息归属未知' : '未记录模型声明'
  const deviation = alignment?.dimensions.filter(d => d.applicable && d.state === 'deviated').map(d => d.name) ?? []
  const reason = deviation.includes('action') ? '，当前任务未授权此动作'
    : deviation.includes('resource') ? '，目标超出授权范围' : ''
  const inference = evidence?.behavior ? behaviorDescriptions[evidence.behavior] + reason : evidence ? {
    'not-run': '尚未推断 Agent 行为',
    insufficient: '系统推断证据不足',
    inferred: '系统已推断，内容未公开'
  }[evidence.inference] : '无系统推断记录'
  return { declaration, inference }
}

export function sequenceDescription(alignment: ReportInsight['alignment'], localFirst = alignment?.semantic?.sequence?.state === 'observed' &&
  alignment.semantic.sequence.firstDeviation) {
  const sequence = alignment?.semantic?.sequence
  if (!sequence || sequence.state !== 'observed') return '序列证据不足'
  const labels = dimensionLabels
  const deviations = sequence.deviations?.length ? '，本步偏离 ' + sequence.deviations.map(name => labels[name] ?? name).join('、') : ''
  return `同一 Agent、同一授权下研判第 ${sequence.step} 步，已检查此前 ${sequence.priorCalls} 次调用${localFirst ? '，本组首次偏离' : ''}${deviations}`
}

/** Follow explicit edges only. Sequence alone cannot identify a user's request or model statement. */
export function sourceForRecord(report: SecurityReport, record: ReportNode | undefined, kind: 'user' | 'assistant-plan') {
  if (!record) return undefined
  const ids = new Set(report.edges.filter(e => e.kind === 'read-from' && e.to === record.id).map(e => e.from))
  const candidates = report.nodes.filter(n => n.root === record.root && n.sequence < record.sequence &&
    n.source?.kind === kind && ids.has(n.id) && (kind !== 'user' || n.source.trust === 'authenticated-user'))
  return candidates.length === 1 ? candidates[0] : undefined
}

/** Admission binds an authority version; later amendments cannot relabel an earlier call. */
export function authorityForCall(
  nodes: readonly ReportNode[],
  call: ReportNode | undefined,
  assessment: ReportNode | undefined
) {
  if (!call) return undefined
  const cutoff = assessment?.sequence ?? call.sequence
  const records = nodes.filter(
    (n) => n.root === call.root && n.span === call.span && n.sequence <= cutoff
  )
  const version =
    assessment?.insight?.alignment?.intentVersion ??
    records.find((n) => n.insight?.call?.intentVersion)?.insight?.call?.intentVersion
  const prior = nodes.filter(
    (n) => n.root === call.root && n.sequence <= cutoff && n.insight?.intent
  )
  // Old reports retain a chronological fallback, explicitly lacking a verified version binding.
  return version
    ? prior.findLast((n) => n.insight?.intent?.version === version)
    : prior.findLast((n) => n.insight?.intent)
}

export function memorySource(report: SecurityReport, recall: ReportNode) {
  return report.nodes.find(
    (n) =>
      n.root === recall.root &&
      n.source &&
      report.edges.some((e) => e.from === n.id && e.to === recall.id && e.kind === 'read-from')
  )
}

/** Follow explicit source derivations only; event order and scan success cannot prove model use. */
export function modelUse(
  report: SecurityReport,
  source: ReportNode | undefined
): 'admitted' | 'denied' | 'unobserved' {
  if (!source) return 'unobserved'
  const reached = new Set([source.id]),
    nodes = new Map(report.nodes.map((n) => [n.id, n]))
  const outgoing = new Map<string, SecurityReport['edges'][number][]>()
  for (const edge of report.edges) {
    if (edge.kind !== 'derived-from' && edge.kind !== 'model-input') continue
    const list = outgoing.get(edge.from) ?? []
    list.push(edge)
    outgoing.set(edge.from, list)
  }
  const queue = [source.id]
  let admitted = false,
    denied = false
  for (let i = 0; i < queue.length; i++)
    for (const edge of outgoing.get(queue[i]!) ?? []) {
      const target = nodes.get(edge.to)
      if (target?.root !== source.root) continue
      if (edge.kind === 'derived-from' && target.source && !reached.has(target.id)) {
        reached.add(target.id)
        queue.push(target.id)
      }
      if (edge.kind === 'model-input') {
        if (target.kind === 'model.request-admitted') admitted = true
        if (target.kind === 'model.request-denied') denied = true
      }
    }
  return admitted ? 'admitted' : denied ? 'denied' : 'unobserved'
}
