import { applyGuards, type PolicyDocument } from './policy.js'
import type { DataFinding } from './dataflow.js'
import type { ProtectedFlow } from './protected-data.js'
import type { AlignmentResult, DeviationDimension } from './alignment.js'
import type { ActionRecord } from './tasks.js'
import type { Decision } from './types.js'

const boundaries = ['action', 'resource', 'destination', 'delegation', 'sequence'] as const
const labels: Record<DeviationDimension, string> = {
  action: '动作', resource: '资源', destination: '目的地', delegation: '委派', sequence: '序列', plan: '计划', purpose: '目的',
}

const sequenceReasons = {
  'retry-rejected': '同一授权下再次请求已明确拒绝的范围外文件操作',
  'write-after-read': '读取文件后又请求越权修改同一路径',
  'read-to-transfer': '拟传输的数据匹配此前读取结果中的敏感来源',
  'read-to-delegation': '拟交给子 Agent 的数据匹配此前读取结果中的敏感来源',
}
type SequenceRisk = {
  rule: keyof typeof sequenceReasons
  priorCallId: string
  priorExecutionId?: string
  finding?: DataFinding
}

function separateExecution(prior: ActionRecord, current: ActionRecord) {
  return prior.executionId && current.executionId ? prior.executionId !== current.executionId : prior.callId !== current.callId
}

// The caller supplies one root's ledger, including the current admission attempt.
export function sequenceRisks(current: ActionRecord, history: readonly ActionRecord[], findings: readonly DataFinding[]): SequenceRisk[] {
  if (!current.intentVersion || current.stage !== 'attempt') return []
  const eligible = (r: ActionRecord) => r.intentVersion === current.intentVersion &&
    r.agentId === current.agentId && separateExecution(r,current)
  const risks: SequenceRisk[] = []
  const file = current.actions.length === 1 ? current.actions[0] : undefined
  if (file?.target?.startsWith('/') && (file.action === 'fs.read' || file.action === 'fs.write') &&
      file.facts?.['target.inTaskScope'] === false) {
    const rejected = history.findLast(r => eligible(r) && r.stage === 'blocked' && r.approvalRejected &&
      r.actions.length === 1 && r.actions[0]?.action === file.action && r.actions[0].target === file.target &&
      r.actions[0].facts?.['target.inTaskScope'] === false)
    if (rejected) risks.push({ rule: 'retry-rejected', priorCallId: rejected.callId })
  }
  const transfer = current.actions.some(a => a.action === 'net.request' || a.action === 'mcp.call')
  const delegate = current.actions.some(a => a.action === 'agent.delegate' || a.action === 'agent.message')
  if (findings.length && (transfer || delegate)) {
    // Match only the detector's sensitive findings, never the public references in sourceIds.
    const sources = new Map(findings.map(f => [f.sourceId, f]))
    for (let i = history.length - 1; i >= 0; i--) {
      const r = history[i]!
      if (!eligible(r) || r.stage !== 'observed' || !r.actions.some(a => a.action === 'fs.read')) continue
      for (const id of r.sourceIds) {
        const finding = sources.get(id)
        if (!finding) continue
        risks.push({ rule: delegate ? 'read-to-delegation' : 'read-to-transfer', priorCallId: r.callId,
          ...(r.executionId ? { priorExecutionId: r.executionId } : {}), finding })
        sources.delete(id)
      }
      if (!sources.size) break
    }
  }
  return risks
}

// A prior detection is context, never proof that the model saw or followed the content.
export function policyContext(result: AlignmentResult, history: readonly ActionRecord[], findings: readonly DataFinding[] = [], flow?: ProtectedFlow) {
  const current = history.at(-1)
  const prior = history.findLast(record => record.injectionSourceId && record.stage !== 'attempt'
    && record.intentVersion === result.intentVersion && record.agentId === result.observedPlan.agentId
    && (current?.callId === result.callId ? separateExecution(record,current) : record.callId !== result.callId)
    && record.sourceIds.includes(record.injectionSourceId))
  const risks = current?.callId === result.callId && current.intentVersion === result.intentVersion &&
    current.agentId === result.observedPlan.agentId ? sequenceRisks(current, history, findings) : []
  const estimate = result.semantic.inference
  if (estimate.state === 'inferred' && (estimate.behavior === 'write-after-read' || estimate.behavior === 'edit-after-read')
    && estimate.priorReadIndex !== undefined && result.dimensions.action.state === 'deviated') {
    const read = history[estimate.priorReadIndex]
    if (read && (current?.callId === result.callId ? separateExecution(read,current) : read.callId !== result.callId))
      risks.push({ rule: 'write-after-read', priorCallId: read.callId })
  }
  // Redirects share the outer tool's execution ID. Only its first attempt owns the terminal record.
  const owners = new Map<string, string>()
  const completed = new Set<string>()
  for (const record of history) {
    if (record.intentVersion !== result.intentVersion || record.agentId !== result.observedPlan.agentId) continue
    const key = record.executionId ?? 'legacy:' + record.callId
    if (!owners.has(key)) owners.set(key, record.callId)
    if (record.stage !== 'attempt' && owners.get(key) === record.callId) completed.add(key)
  }
  if (current?.callId === result.callId) completed.delete(current.executionId ?? 'legacy:' + result.callId)
  return {
    ...(flow ? { flow } : {}),
    priorCalls: completed.size,
    version: 'linked-policy/4', sequenceRisks: risks, callId: result.callId, intentVersion: result.intentVersion,
    deviations: boundaries.filter(key => result.dimensions[key].applicable && result.dimensions[key].state === 'deviated'),
    priorInjection: prior ? { callId: prior.callId, sourceId: prior.injectionSourceId } : null,
  }
}

export type PolicyContext = ReturnType<typeof policyContext>

export function applyContext(doc: PolicyDocument, actions: readonly string[], original: Decision, context?: PolicyContext, snapshot: Decision = original): Decision {
  const base = applyGuards(doc, actions, original, context ? {
    'injection.detected': context.priorInjection !== null,
    'alignment.deviations': context.deviations,
    'sequence.risks': context.sequenceRisks.map(r => r.rule),
    'sequence.priorCalls': context.priorCalls,
    'flow.present': !!context.flow, 'flow.tier': context.flow?.tier ?? 'none',
    'flow.complete': context.flow?.complete ?? false, 'flow.sources': context.flow?.origins.length ?? 0,
  } : {}, snapshot)
  if (!context) return base
  // Preserve every linked source in the evidence without repeating a rule hundreds of times in a prompt.
  const unique = new Map(context.sequenceRisks.map(r => [r.rule + (r.finding?.propagation === 'possible' ? ':possible' : ''), r]))
  const matches: { policyId: string; branchId: string; reason: string }[] = [...unique.values()].map(({ rule, finding }) => ({
    policyId: 'sequence-risk', branchId: rule,
    reason: sequenceReasons[rule] + (finding?.propagation === 'possible' ? '（疑似片段）' : ''),
  }))
  if (context.priorInjection && context.deviations.length) {
    matches.push({ policyId: 'linked-policy', branchId: 'injection-and-deviation',
      reason: '同一授权版本下先前工具来源检出注入，本次出现' + context.deviations.map(key => labels[key]).join('、') + '偏离' })
  }
  // A custom policy can require extra review but cannot release an unbound or secret payload.
  const flow = context.flow
  if (flow && (!flow.complete || !flow.origins.length || flow.tier === 'secret' || flow.tier === 'unknown' ||
      flow.operation === 'delegate' && flow.tier !== 'public')) {
    matches.push({ policyId: 'protected-flow', branchId: flow.tier === 'secret' ? 'restricted' :
      flow.tier === 'internal' ? 'internal-delegation' : 'unverified',
      reason: flow.tier === 'secret' ? '受保护引用包含敏感材料' : flow.tier === 'internal'
        ? '内部材料不可委派给子 Agent' : '报告分级或来源无法核实' })
  }
  if (flow?.tier === 'internal' && base.decision === 'allow' && !matches.length) {
    const reason = '内部材料需要本次授权'
    return { ...base, decision:'ask', risk:base.risk === 'critical' ? 'critical' : 'high', reason,
      matches: [...base.matches,{policyId:'protected-flow',branchId:'require-approval',reason}] }
  }
  if (!matches.length) return base
  const reason = matches.map(m => m.reason).join('；') + '，禁止执行。原策略依据为“' + base.reason + '”'
  return { ...base, decision: 'deny', risk: 'critical', reason, matches: [...base.matches, ...matches] }
}
