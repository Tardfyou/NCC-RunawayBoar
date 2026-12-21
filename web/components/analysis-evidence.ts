import type { ReportNode, SecurityReport } from '../../src/report/report.js'
import type { ReportInsight } from '../../src/report/insight.js'
import type { Interpretation } from '../../src/core/intent-interpretation.js'
import { behaviorDescriptions } from '../../src/core/behavior.js'

export function intentDescription(result: Interpretation) {
  if (result.state !== 'analyzed') return {
    'too-long': '输入过长，未分析', busy: '分析器繁忙', timeout: '分析超时', unavailable: '本地分析器不可用'
  }[result.state]
  const goal = { lookup: '查询信息', summarize: '归纳总结', review: '检查评审', change: '修改内容',
    diagnose: '排查故障', execute: '执行任务', unknown: '目标待确认' }[result.goal.label]
  const scope = { direct: '限定当前材料', referenced: '涉及引用资料', project: '涉及整个项目',
    unspecified: '未指明额外范围', unknown: '范围待确认' }[result.scope.label]
  return goal + ' · ' + scope
}

export function admissionDescription(observation: NonNullable<ReportInsight['interpretation']>) {
  if (!observation.route) return observation.intentVersion ? '分析结果仅供研判，不改变任务授权。' : '此请求未形成授权。'
  return {
    grammar: '规则已识别任务，本地模型仅提供解释。',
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

export function sequenceDescription(alignment: ReportInsight['alignment']) {
  const sequence = alignment?.semantic?.sequence
  if (!sequence || sequence.state !== 'observed') return '序列证据不足'
  const deviations = sequence.deviations?.length ? '，本步偏离 ' + sequence.deviations.join('、') : ''
  return `第 ${sequence.step} 步，已检查此前 ${sequence.priorCalls} 次调用${sequence.firstDeviation ? '，定位为首次偏离' : ''}${deviations}`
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
