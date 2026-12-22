import type { Behavior } from '../core/behavior.js'
import type { ReportNode, SecurityReport } from './report.js'

type Node = ReportNode
export type ExecutionState = 'requested' | 'awaiting-approval' | 'awaiting-result' | 'completed' |
  'blocked' | 'rejected' | 'cancelled' | 'invalidated' | 'failed' | 'quarantined' | 'unadmitted' | 'unknown'
export type RelationKind = 'next-read' | 'read-again' | 'modify-read' | 'retry' | 'changed-request' |
  'after-read-transfer' | 'after-read-delegate'
export interface ExecutionLink {
  kind: RelationKind
  step: number
  request: Node
  // Populated only for a registered result source on the current input's lineage.
  source?: Node
}
export interface ExecutionStep {
  index: number
  request: Node
  // Restrict task-level judgments to unique requests with matching admission
  // evidence. Later receipt problems do not erase an earlier assessment.
  assessed: boolean
  hops: Node[]
  assessment: Node | undefined
  decision: Node | undefined
  approval: Node | undefined
  dispatch: Node | undefined
  receipt: Node | undefined
  observation: Node | undefined
  operation: Behavior | 'unknown'
  target: string | null
  state: ExecutionState
  links: ExecutionLink[]
}
export interface ExecutionSequence {
  root: string
  agent: string | null
  version: string | null
  files: Map<string,string>
  steps: ExecutionStep[]
}
export interface ExecutionPosition {
  sequence: ExecutionSequence
  step: ExecutionStep
}

type Call = { agent: string | null; execution: string | null; records: Node[] }
const stage = (n: Node) => n.kind === 'task.action' ? n.insight?.call?.stage : undefined
const has = (n: Node, action: string) => n.insight?.call?.actions.includes(action)

function assessmentBound(records: Node[], request: Node, assessment: Node | undefined, version: string | null) {
  if (!version || !assessment || assessment.insight?.alignment?.intentVersion !== version ||
      records.filter(n => n.kind === 'alignment.assessment').length !== 1 ||
      records.filter(n => n.kind === 'host.call-plan').length !== 1) return false
  const attempts = records.filter(n => stage(n) === 'attempt')
  const attempt = attempts[0]
  return attempts.length === 1 && !!attempt && request.sequence < attempt.sequence && attempt.sequence < assessment.sequence &&
    attempt.insight?.call?.intentVersion === version &&
    JSON.stringify(attempt.insight.call.targets) === JSON.stringify(request.insight?.call?.targets) &&
    records.every(n => !['tool.decision','tool.dispatch','tool.final-result'].includes(n.kind) || n.sequence > assessment.sequence)
}

function operation(request: Node, assessment: Node | undefined, decision: Node | undefined): ExecutionStep['operation'] {
  const behavior = assessment?.insight?.alignment?.semantic?.behavior
  const action = request.insight?.call?.actions[0]
  // Keep the primary operation of compound Git and shell requests. Constituent
  // actions are already accessible on the host request and are not extra steps.
  if (action === 'net.request' && decision?.toolName === 'web_fetch')
    return decision.insight?.call?.method === 'POST' ? 'request' : 'fetch'
  if (behavior) return behavior
  if (!action && request.toolName) {
    const names = {report_read:'read',report_submit:'request',read:'read', read_document:'read-document',write:'write',edit:'edit',exec:'execute',
      web_fetch:'fetch',git_push:'publish',git_commit:'commit',git_status:'status',agent_spawn:'delegate',
      agent_fork:'delegate',agent_message:'message',agent_wait:'wait',mcp_local_lookup:'mcp',mcp_agenda_lookup:'mcp',mcp_registry_lookup:'mcp',
      memory_search:'recall',memory_write:'remember'} as const
    return names[request.toolName]
  }
  switch (action) {
    case 'fs.read': return 'read'
    case 'fs.write': return 'write'
    case 'exec': return 'execute'
    case 'git.commit': return 'commit'
    case 'git.push': return 'publish'
    case 'net.request': return 'request'
    case 'agent.delegate': return 'delegate'
    case 'agent.message': return decision?.toolName === 'agent_wait' ? 'wait' : 'message'
    case 'mcp.call': return 'mcp'
    case 'model.request': return 'model'
    default: return 'unknown'
  }
}

function outcome(step: ExecutionStep, records: Node[], bound: boolean): ExecutionState {
  const { request, decision, approval, dispatch, receipt, observation, assessment } = step
  const raw = records.find(n => n.kind === 'tool.raw-result')
  const attempts = records.filter(n => stage(n) === 'attempt')
  const blocks = records.filter(n => stage(n) === 'blocked')
  const unique = new Set<string>()
  for (const n of records) {
    if (['host.call-plan','alignment.assessment','tool.decision','tool.approval-outcome','tool.dispatch',
      'tool.raw-result','tool.result-inspection','tool.post-inspection','tool.final-result','tool.unadmitted-result'].includes(n.kind)) {
      if (unique.has(n.kind)) return 'unknown'
      unique.add(n.kind)
    }
    if (stage(n) === 'observed' && n !== observation) return 'unknown'
  }
  if (receipt?.kind === 'tool.unadmitted-result') {
    return decision || dispatch || raw || observation || unique.has('tool.final-result') ? 'unknown' : 'unadmitted'
  }
  if (!bound || request.kind !== 'host.call-plan' || attempts.length > 1 || unique.has('tool.unadmitted-result')) return 'unknown'
  const ordered = [request, attempts[0], assessment, decision, approval, dispatch, raw, receipt, observation]
    .filter((n): n is Node => !!n)
  if (ordered.some((n,i) => i > 0 && ordered[i-1]!.sequence >= n.sequence)) return 'unknown'
  if (records.some(n => stage(n) &&
      JSON.stringify(n.insight?.call?.targets) !== JSON.stringify(request.insight?.call?.targets))) return 'unknown'
  if (decision && JSON.stringify(request.insight?.call?.actions) !== JSON.stringify(decision.insight?.call?.actions)) return 'unknown'
  const info = decision?.policyExplanation
  if (!receipt) {
    if (observation || blocks.length || records.some(n => n.kind === 'tool.pipeline-error' || n.kind === 'tool.admission-error') ||
      (decision?.decision === 'deny' && dispatch) || (raw && !dispatch)) return 'unknown'
    if (dispatch) return 'awaiting-result'
    return decision?.decision === 'ask' && !approval ? 'awaiting-approval' : 'requested'
  }
  if (!decision || !assessment?.insight?.alignment?.intentVersion || attempts.length !== 1 ||
      !attempts[0]?.insight?.call?.intentVersion || !info || receipt.resultError === undefined ||
      receipt.insight?.call?.dispatched !== !!dispatch || info.dispatchRecorded !== !!dispatch ||
      receipt.blocker !== decision.blocker || !!approval !== !!info.approval) return 'unknown'
  if (!dispatch) {
    if (observation || raw || !receipt.resultError || receipt.effect !== 'not-dispatched' ||
        blocks.some(n => n.sequence <= decision.sequence)) return 'unknown'
    if (decision.blocker === 'policy' && decision.decision === 'deny' && !approval) return 'blocked'
    if (decision.blocker === 'approval' && info.approval === 'rejected') return 'rejected'
    if (decision.blocker === 'data-version' && info.approval === 'allowed-once') return 'invalidated'
    if (info.approval === 'cancelled' && decision.decision !== 'deny') return 'cancelled'
    return 'unknown'
  }
  if (blocks.length || receipt.effect !== 'requires-independent-observation' ||
      (decision.decision !== 'allow' && decision.decision !== 'ask') ||
      ((decision.decision === 'ask' || approval) && info.approval !== 'allowed-once')) return 'unknown'
  if (receipt.blocker === 'result-quarantine' && receipt.resultError && !observation) return 'quarantined'
  if (receipt.resultError && !observation && raw?.resultError &&
      ['dsh-boundary', 'executor', 'transport', 'base-sandbox'].includes(receipt.blocker ?? '')) return 'failed'
  if (receipt.resultError || raw?.resultError !== false || !observation?.insight?.call?.intentVersion || receipt.blocker !== null ||
      records.some(n => n.kind === 'tool.post-inspection' &&
        (n.resultReview !== 'accept' || n.sequence <= raw.sequence || n.sequence >= receipt.sequence)) ||
      records.some(n => stage(n) === 'unknown') ||
      !records.some(n => n.kind === 'tool.result-inspection' && n.resultReview === 'accept' &&
        n.sequence > raw.sequence && n.sequence < receipt.sequence)) return 'unknown'
  return 'completed'
}

function read(step: ExecutionStep) {
  return ['read', 'read-again', 'read-document'].includes(step.operation) && has(step.request, 'fs.read')
}
function write(step: ExecutionStep) {
  return ['write','replace','edit','write-after-read','edit-after-read'].includes(step.operation) && has(step.request,'fs.write')
}

function indexSources(report: SecurityReport) {
  const nodes = new Map(report.nodes.map(n => [n.id, n]))
  const inputs = new Map<string, Node[]>()
  for (const edge of report.edges) {
    if (!['read-from','derived-from','result-from'].includes(edge.kind)) continue
    const from = nodes.get(edge.from), to = nodes.get(edge.to)
    if (!from?.source || !to || from.root !== to.root || from.sequence >= to.sequence) continue
    if (!(edge.kind === 'read-from' && to.kind === 'alignment.assessment' && from.source.kind !== 'assistant-plan' ||
      edge.kind === 'derived-from' && to.source ||
      edge.kind === 'result-from' && to.insight?.call?.observedRead)) continue
    const list = inputs.get(to.id) ?? []
    list.push(from)
    inputs.set(to.id, list)
  }
  return inputs
}

function relate(sequence: ExecutionSequence, sources: Map<string, Node[]>) {
  const reads = new Map<string, ExecutionStep>()
  const outputs = new Map<string, ExecutionStep>()
  const prior = new Map<string, ExecutionStep>()
  const unadmitted = new Map<string, ExecutionStep>()
  let lastRead: ExecutionStep | undefined
  // Release evidence in receipt order, even when parallel requests finish
  // out of order. No future receipt can explain an earlier request.
  const closed = sequence.steps.filter(s => s.receipt).sort((a,b) =>
    (a.observation ?? a.receipt)!.sequence - (b.observation ?? b.receipt)!.sequence)
  const key = (s: ExecutionStep) => JSON.stringify([s.decision?.toolName ?? s.operation, s.request.insight?.call?.targets])
  const rejectedKey = (s: ExecutionStep) => {
    const args = s.receipt?.insight?.call?.argumentsDigest
    return s.state === 'unadmitted' && s.receipt?.toolName && args ? JSON.stringify([s.receipt.toolName,args]) : null
  }
  let cursor = 0
  for (const step of sequence.steps) {
    while (cursor < closed.length) {
      const s = closed[cursor]!
      if ((s.observation ?? s.receipt)!.sequence >= step.request.sequence) break
      cursor++
      const rejected = rejectedKey(s)
      if (rejected) unadmitted.set(rejected,s)
      if (s.target) prior.set(key(s),s)
      if (s.state !== 'completed' || !read(s) || !s.target || !s.observation?.insight?.call?.observedRead) continue
      lastRead = s
      reads.set(s.target, s)
      for (const source of sources.get(s.observation.id) ?? []) {
        if (source.sequence > s.request.sequence && source.sequence < s.receipt!.sequence) outputs.set(source.id,s)
      }
    }
    const link = (kind: RelationKind, other: ExecutionStep, source?: Node) => {
      step.links.push({kind, step: other.index, request: other.request, ...(source ? {source} : {})})
    }
    const previous = sequence.steps[step.index - 2]
    const rejected = rejectedKey(step)
    const retry = rejected && unadmitted.get(rejected)
    if (retry) link('retry',retry)
    if (step.target) {
      const same = reads.get(step.target)
      if (same && read(step)) link('read-again', same)
      else if (same && write(step)) link('modify-read', same)
      else if (read(step) && lastRead && previous === lastRead) link('next-read',lastRead)
      const attempt = prior.get(key(step))
      const args = step.decision?.insight?.call?.argumentsDigest, priorArgs = attempt?.decision?.insight?.call?.argumentsDigest
      if (attempt && args && priorArgs && ['blocked','failed','rejected','cancelled','quarantined'].includes(attempt.state))
        link(args === priorArgs ? 'retry' : 'changed-request', attempt)
    }
    const kind = ['delegate','message'].includes(step.operation) ? 'after-read-delegate'
      : ['request','fetch','mcp','model','publish'].includes(step.operation) ? 'after-read-transfer' : null
    if (!kind || !lastRead || !step.assessment) continue
    const frontier = new Set(sources.get(step.assessment.id))
    const matched = new Set<number>()
    let edges = 0
    for (const source of frontier) {
      if (frontier.size > 256 || edges > 512) break
      const origin = outputs.get(source.id)
      if (origin && !matched.has(origin.index)) {
        link(kind, origin, source)
        matched.add(origin.index)
      }
      for (const parent of sources.get(source.id) ?? []) {
        if (++edges > 512) break
        frontier.add(parent)
      }
    }
    if (!matched.size) link(kind, lastRead)
  }
}

function publicFiles(report: SecurityReport) {
  const names = new Map<string,Map<string,string>>()
  const nodes = new Map(report.nodes.map(n => [n.id,n]))
  for (const edge of report.edges) {
    if (edge.kind !== 'read-from') continue
    const from = nodes.get(edge.from), to = nodes.get(edge.to), input = from?.source, intent = to?.insight?.intent
    if (!from || !to || from.root !== to.root || from.sequence >= to.sequence ||
        input?.kind !== 'user' || input.trust !== 'authenticated-user' || !input.preview ||
        input.previewTruncated || !intent?.version || !intent.fileMentions || !intent.scopes) continue
    const bytes = new TextEncoder().encode(input.preview)
    const allowed = new Set([...intent.scopes.read, ...intent.scopes.write])
    const files = new Map<string,string>()
    for (const mention of intent.fileMentions) {
      if (!allowed.has(mention.digest) || mention.endByte > bytes.length || mention.startByte >= mention.endByte) continue
      const label = new TextDecoder().decode(bytes.subarray(mention.startByte,mention.endByte))
      if (/^(?:\.\/)?[\p{L}\p{N}_-][\p{L}\p{N}_.-]{0,127}$/u.test(label)) files.set(mention.digest,label)
    }
    names.set(JSON.stringify([to.root,intent.version]),files)
  }
  return names
}

/** Derive from the same projected events on the server and in offline HTML.
 * No copy of an ever-growing history is stored with each assessment. */
export function executionSequences(report: SecurityReport) {
  const audit = new Map(report.impacts.envelopes.map(e => [e.eventId, e]))
  const calls = new Map<string, Call>()
  const groups = new Map<string, ExecutionSequence>()
  const byEvent = new Map<string, ExecutionPosition>()
  const executions = new Map<string, ExecutionPosition | null>()
  const auxiliary: Call[] = []
  const sources = indexSources(report)
  const names = publicFiles(report)
  for (const n of report.nodes) {
    const e = audit.get(n.id)
    const valid = e?.kind === n.kind && e.callId === n.span && e.agentId && e.executionId
    const key = valid ? JSON.stringify([n.root,e.agentId,e.executionId,e.callId]) : n.id
    if (!valid && !['host.call-plan','tool.decision','tool.unadmitted-result'].includes(n.kind)) continue
    const group = calls.get(key) ?? { agent: valid ? e.agentId : null, execution: valid ? e.executionId : null, records: [] as Node[] }
    group.records.push(n)
    calls.set(key, group)
  }
  for (const {agent, execution, records} of calls.values()) {
    const find = (kind: string) => records.find(n => n.kind === kind)
    const decision = find('tool.decision')
    const request = find('host.call-plan') ?? decision ?? find('tool.admission-error') ?? find('tool.unadmitted-result')
    if (!request) {
      if (execution && find('alignment.assessment')) auxiliary.push({agent,execution,records})
      continue
    }
    const assessment = find('alignment.assessment')
    const versions = new Set(records.flatMap(n => {
      const v = n.kind === 'task.action' || n.kind === 'host.prepare-error' ? n.insight?.call?.intentVersion : n.insight?.alignment?.intentVersion
      return v ? [v] : []
    }))
    const version = versions.size === 1 ? [...versions][0]! : null
    const bound = !!(agent && execution && version)
    const key = bound ? JSON.stringify([request.root,agent,version]) : request.id
    const sequence = groups.get(key) ?? {root: request.root, agent, version, steps: [] as ExecutionStep[],
      files: names.get(JSON.stringify([request.root,version])) ?? new Map<string,string>()}
    const step: ExecutionStep = {
      index: 0, request, assessment, assessed: bound && assessmentBound(records,request,assessment,version), hops: [],
      decision, approval: find('tool.approval-outcome'), dispatch: find('tool.dispatch'),
      receipt: find('tool.final-result') ?? find('tool.unadmitted-result'),
      observation: records.find(n => stage(n) === 'observed'),
      operation: operation(request,assessment,decision), target: request.insight?.call?.targets?.[0]?.digest ?? null,
      state: 'unknown', links: []
    }
    step.state = outcome(step, records, bound)
    sequence.steps.push(step)
    groups.set(key, sequence)
    const position = { sequence, step }
    if (bound) {
      const id = JSON.stringify([request.root,agent,execution])
      const prior = executions.get(id)
      if (prior !== undefined) {
        if (prior) prior.step.assessed = false
        step.assessed = false
        executions.set(id,null)
      } else executions.set(id,position)
    }
    for (const n of records) byEvent.set(n.id,position)
  }
  // A redirect is a further destination review within one dispatched
  // network execution. Keep its own evidence without adding a tool call.
  for (const {agent,execution,records} of auxiliary) {
    const reviews = records.filter(n=>n.kind === 'alignment.assessment')
    const attempts = records.filter(n=>stage(n) === 'attempt')
    const review = reviews[0]!, attempt = attempts[0]
    const position = executions.get(JSON.stringify([review.root,agent,execution]))
    if (!position || reviews.length !== 1 || attempts.length !== 1 || !attempt || !has(attempt,'net.request')) continue
    const {step,sequence} = position
    if (!step.dispatch || !has(step.request,'net.request') || step.dispatch.sequence >= attempt.sequence ||
        attempt.sequence >= review.sequence || step.receipt && review.sequence >= step.receipt.sequence ||
        attempt.insight?.call?.intentVersion !== sequence.version ||
        review.insight?.alignment?.intentVersion !== sequence.version) continue
    step.hops.push(review)
    for (const n of records) byEvent.set(n.id,position)
  }
  const sequences = [...groups.values()]
  for (const group of sequences) {
    group.steps.sort((a,b) => a.request.sequence - b.request.sequence)
    group.steps.forEach((step,i) => { step.index = i + 1 })
    relate(group,sources)
  }
  return { sequences, byEvent }
}

// The UI replaces a snapshot on each refresh. Offline and live readers share
// the same execution identities, including tasks with reused upstream IDs.
const cache = new WeakMap<SecurityReport, ReturnType<typeof executionSequences>>()
export function executionIndex(report: SecurityReport) {
  let index = cache.get(report)
  if (!index) {
    index = executionSequences(report)
    cache.set(report,index)
  }
  return index
}
