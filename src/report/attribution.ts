import type { ReportNode, SecurityReport } from './report.js'

type Cause = ReportNode['blocker']

export function confirmedBlock(node: ReportNode) {
  return node.kind === 'tool.decision' && node.decision === 'deny' && node.blocker === 'policy'
}

// Reconcile the whole execution, including events arriving after a provisional
// decision. A failed final result alone cannot distinguish rejection from error.
function classify(records: ReportNode[], user: number | undefined): Cause {
  const decisions = records.filter(n => n.kind === 'tool.decision')
  const finals = records.filter(n => n.kind === 'tool.final-result')
  const approvals = records.filter(n => n.kind === 'tool.approval-outcome')
  const raw = records.filter(n => n.kind === 'tool.raw-result')
  const decision = decisions[0], final = finals[0], approval = approvals[0]
  const info = decision?.policyExplanation
  const dispatch = final?.insight?.call?.dispatched
  const reviews = records.filter(n => n.resultReview === 'block')
  // dsh also inspects the denial message before the final receipt. This does
  // not imply that a tool ran. An executor review or a late review contradicts it.
  const denialMessage = reviews.length === 1 && reviews[0]?.kind === 'tool.post-inspection' &&
    decision && final && decision.sequence < reviews[0].sequence && reviews[0].sequence < final.sequence &&
    final.resultError === true && final.effect === 'not-dispatched'
  const attempted = records.some(n => ['tool.dispatch', 'tool.dispatched', 'http.dispatch', 'git.dispatch'].includes(n.kind))
  const error = records.some(n => ['host.prepare-error', 'tool.admission-error', 'tool.pipeline-error'].includes(n.kind))
  if (decisions.length > 1 || finals.length > 1 || approvals.length > 1 || raw.length > 1 ||
      (decision && final && final.sequence <= decision.sequence) ||
      (raw[0] && ((decision && raw[0].sequence <= decision.sequence) || (final && raw[0].sequence >= final.sequence))) ||
      (dispatch === false && reviews.length > 0 && !denialMessage) ||
      (final && reviews.some(n => n.sequence >= final.sequence)) ||
      (approval && (!decision || approval.sequence <= decision.sequence || (final && approval.sequence >= final.sequence))) ||
      (dispatch === false && (attempted || raw.length || final?.effect === 'requires-independent-observation')) ||
      (dispatch === true && records.some(n => n.effect === 'not-dispatched')) ||
      (dispatch != null && info?.dispatchRecorded != null && dispatch !== info.dispatchRecorded)) return 'unknown'
  if (decision?.decision === 'deny') {
    return user && user < decision.sequence && decision.blocker === 'policy' && !error &&
      dispatch === false && info?.dispatchRecorded === false && !approval && !info.approval &&
      !records.some(n => n.kind === 'tool.approval' || n.effect === 'unknown' ||
        n.blocker === 'base-sandbox' || n.blocker === 'transport' || n.blocker === 'dsh-boundary')
      ? 'policy' : 'unknown'
  }
  if (approval?.insight?.approvalRejected || info?.approval === 'rejected') {
    return approval?.insight?.approvalRejected && info?.approval === 'rejected' && dispatch === false &&
      info.dispatchRecorded === false && !error ? 'approval' : 'unknown'
  }
  if (decision?.reportData?.kind==='flow' && decision.decision==='ask' && approval && info?.approval==='allowed-once' &&
      dispatch===false && final?.effect==='not-dispatched' && final.resultError && info.dispatchRecorded===false &&
      !attempted && !raw.length && !records.some(n=>n.kind==='tool.approval' || n.kind==='report.received' || n.kind==='agent.created')) {
    const changed=records.filter(n=>n.reportData?.kind==='invalidated')
    const event=changed[0]
    if (changed.length===1 && event?.reportData?.kind==='invalidated' && event.reportData.version===decision.reportData.version &&
        approval.sequence<event.sequence && event.sequence<final.sequence) return 'data-version'
  }
  if (reviews.length) return dispatch === false ? 'unknown' : 'result-quarantine'
  if (records.some(n => n.blocker === 'base-sandbox')) return 'base-sandbox'
  if (records.some(n => n.blocker === 'transport')) return 'transport'
  if (error) return 'executor'
  if (dispatch === true && raw[0]?.resultError && raw[0].sequence < final!.sequence) {
    return raw[0].blocker === 'dsh-boundary' ? 'dsh-boundary' : 'executor'
  }
  if (dispatch !== true || final?.resultError || !decision) return 'unknown'
  return null
}

export function reconcileAttribution(report: SecurityReport): SecurityReport {
  const audit = new Map(report.impacts.envelopes.map(e => [e.eventId, e]))
  const groups = new Map<string, ReportNode[]>()
  const users = new Map<string, number>()
  const causes = new Map<string, Cause>()
  for (const node of report.nodes) {
    if (node.source?.kind === 'user' && node.source.trust === 'authenticated-user' && !users.has(node.root))
      users.set(node.root, node.sequence)
    if (node.kind === 'tool.decision' && node.decision === 'deny') causes.set(node.id, 'unknown')
    const envelope = audit.get(node.id)
    if (!envelope?.callId || !envelope.executionId || envelope.kind !== node.kind) continue
    const key = JSON.stringify([node.root, envelope.callId, envelope.executionId])
    const group = groups.get(key) ?? []
    group.push(node)
    groups.set(key, group)
  }
  for (const records of groups.values()) {
    const cause = classify(records, users.get(records[0]!.root))
    for (const n of records) {
      if (['tool.decision', 'tool.final-result', 'tool.unadmitted-result'].includes(n.kind)) causes.set(n.id, cause)
    }
  }
  return { ...report, nodes: report.nodes.map(n => causes.has(n.id) ? { ...n, blocker: causes.get(n.id)! } : n) }
}
