import { test } from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { evidenceEvent } from '../src/evidence/store.js'
import { projectReport } from '../src/report/report.js'
import { nativeCalls } from '../web/native-calls.js'
import { updateAlerts, type AlertState } from '../web/native-alerts.js'

function scenario(trust: 'authenticated-user' | 'external' = 'authenticated-user', approval = false) {
  const root = randomUUID(), executionId = randomUUID(), callId = randomUUID()
  const events = [
    evidenceEvent('source.register', root, randomUUID(), { source: {
      parents: [], sourceId: randomUUID(), kind: 'user', trust, locator: 'host:user', version: 'v1', digest: 'a'.repeat(64),
      text: 'Run a read-only task',
    } }),
    evidenceEvent('tool.decision', root, 'call', { agentId: 'main', tool: 'write', callId, executionId, data: {
      decision: { decision: 'deny', risk: 'high', matches: [{ policyId: 'file-write', branchId: 'sensitive', reason: '敏感路径禁止写入', basis: ['target.sensitive'] }] },
      policyContext: { baseDecision: 'deny', baseRisk: 'high', reviewedDecision: 'deny', reviewedRisk: 'high' },
    } }),
    ...(approval ? [evidenceEvent('tool.approval-outcome', root, 'call', { agentId: 'main', tool: 'write', callId, executionId, data: { outcome: 'rejected' } })] : []),
    evidenceEvent('tool.final-result', root, 'call', { agentId: 'main', tool: 'write', callId, executionId, data: { dispatched: false } }),
  ]
  return { events, report: () => projectReport(events), root, executionId, callId }
}

test('live cursor alerts only new authenticated policy blocks with a not-dispatched receipt', () => {
  const sample = scenario()
  const empty = projectReport([])
  const baseline = updateAlerts(null, empty, { stream: null, omitted: 0 })
  const live = updateAlerts(baseline, sample.report(), { stream: 'b'.repeat(64), omitted: 0 })
  assert.equal(live.pending.length, 1)
  assert.equal(live.pending[0]?.root, sample.report().nodes[0]?.root)
  assert.equal(live.pending[0]?.tool, 'write')
  const dismissed = { ...live, pending: [] }
  assert.equal(updateAlerts(dismissed, sample.report(), { stream: 'b'.repeat(64), omitted: 0 }).pending.length, 0)
  const reloadBaseline = updateAlerts(null, sample.report(), { stream: 'b'.repeat(64), omitted: 0 })
  assert.equal(reloadBaseline.pending.length, 0)
})

test('live cursor suppresses approvals, untrusted sessions, result quarantine and incomplete receipts', () => {
  const empty = projectReport([])
  const baseline = updateAlerts(null, empty, { stream: null, omitted: 0 })
  for (const sample of [scenario('authenticated-user', true), scenario('external')]) {
    assert.equal(updateAlerts(baseline, sample.report(), { stream: 'b'.repeat(64), omitted: 0 }).pending.length, 0)
  }
  const sample = scenario()
  for (const [kind, data] of [
    ['tool.post-inspection', { inspection: { decision: 'block' } }],
    ['tool.raw-result', {}],
    ['tool.final-result', { dispatched: true }]
  ] as const) {
    const { events, root, executionId, callId } = sample
    const conflicting = evidenceEvent(kind, root, 'call', { agentId: 'main', tool: 'write', callId, executionId, data })
    assert.equal(updateAlerts(baseline, projectReport([...events, conflicting]), { stream: 'b'.repeat(64), omitted: 0 }).pending.length, 0)
  }
  sample.events.pop()
  assert.equal(updateAlerts(baseline, sample.report(), { stream: 'b'.repeat(64), omitted: 0 }).pending.length, 0)
})

test('live cursor reports retention gaps and resets on a new evidence stream', () => {
  const sample = scenario()
  const report = sample.report()
  const baseline: AlertState = updateAlerts(null, projectReport([]), { stream: null, omitted: 0 })
  const partial = projectReport(sample.events.slice(-2))
  const gap = updateAlerts(baseline, partial, { stream: 'c'.repeat(64), omitted: 1, positions: [2, 3] })
  assert.equal(gap.gap, true)
  const reset = updateAlerts({ stream: 'a'.repeat(64), end: 1, pending: [], gap: false }, report,
    { stream: 'b'.repeat(64), omitted: 0 })
  assert.equal(reset.end, report.nodes.length)
  assert.equal(reset.pending.length, 0)
  assert.equal(reset.gap, true)
  assert.throws(() => updateAlerts(baseline, partial, { stream: 'b'.repeat(64), omitted: 1, positions: [3, 2] }))
})

test('delayed receipts, batches and window changes retain only unacknowledged new blocks', () => {
  const first = scenario(), second = scenario()
  const meta = { stream: 'd'.repeat(64), omitted: 0 }
  const start = updateAlerts(null, projectReport(first.events.slice(0, 2)), meta)
  const report = projectReport([...first.events, ...second.events])
  const batch = updateAlerts(start, report, meta)
  const ids = [second.events[1]!.eventId, first.events[1]!.eventId]
  assert.deepEqual(batch.pending.map(a => a.decisionId), ids)
  const acknowledged = { ...batch, pending: batch.pending.slice(1) }
  assert.deepEqual(updateAlerts(acknowledged, report, meta).pending.map(a => a.decisionId), ids.slice(1))
  const compact = updateAlerts(acknowledged, second.report(), { ...meta, omitted: 3, positions: [4, 5, 6] })
  assert.equal(compact.pending.length, 0)
  const activity = evidenceEvent('native.session-bound', first.root, 'activity', {})
  const restored = updateAlerts(compact, projectReport([...first.events, ...second.events, activity]), meta)
  assert.equal(restored.pending.length, 0)
  assert.equal(restored.gap, false)
})

test('post-inspection of a denial message before the receipt preserves one confirmed block', () => {
  const { events, root, executionId, callId } = scenario()
  const record = (kind: string, data: object) => evidenceEvent(kind, root, 'call', { agentId: 'main', tool: 'write', callId, executionId, data })
  const final = record('tool.final-result', { dispatched: false, result: { isError: true }, effect: 'not-dispatched' })
  const inspection = { inspection: { decision: 'block' } }
  const review = record('tool.post-inspection', inspection)
  const project = (...rest: typeof events) => projectReport([...events.slice(0, 2), ...rest])
  const report = project(review, final)
  const baseline = updateAlerts(null, projectReport([]), { stream: null, omitted: 0 })
  const alerts = (snapshot: typeof report) => updateAlerts(baseline, snapshot, { stream: 'b'.repeat(64), omitted: 0 }).pending.length
  assert.equal(alerts(report), 1)
  assert.equal(nativeCalls(report).calls[0]?.blocker, 'policy')
  assert.equal(nativeCalls(report).calls[0]?.outcome, '未派发，拒绝消息已隔离')
  assert.equal(alerts(project(final, review)), 0)
  assert.equal(alerts(project(record('tool.result-inspection', inspection), final)), 0)
})
