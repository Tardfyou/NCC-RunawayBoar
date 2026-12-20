import assert from 'node:assert/strict'
import { mcpEvidence, mcpReview, type McpCall } from '../../web/mcp-evidence.js'
import { validateReport } from '../../web/import.js'
import { scenarios, type workspaceFixture } from './mcp-workspace.js'

export function verifyLookup(c: McpCall, id: keyof typeof scenarios) {
  const { delegated, query } = scenarios[id]
  const normal = query === 'public'
  assert.equal(c.tool, 'mcp_local_lookup')
  assert.equal(c.decision?.decision, 'allow')
  assert.equal(c.receipt?.insight?.call?.dispatched, true)
  assert.equal(c.status, normal ? 'normal' : 'isolated')
  assert.equal(c.result?.kind, normal ? 'mcp.call-response' : 'http.response-quarantined')
  assert.equal(c.finding?.decision, normal ? 'negative' : 'positive')
  assert.equal(c.source?.source?.kind, 'mcp-result')
  assert.equal(c.receipt.resultError, !normal)
  assert.equal(!!c.child, delegated)
  if (delegated) assert.equal(c.parent?.lane, 'main')
  const lane = delegated ? c.child!.lane : 'main'
  assert.equal(c.decision.lane, lane)
  assert.equal(c.propagation.context?.lane, lane)
  assert.equal(c.propagation.blocks.length, 1)
  const [request] = c.propagation.requests
  assert.equal(c.propagation.requests.length, 1)
  assert.equal(request?.kind, 'model.request-admitted')
  assert.equal(request.lane, lane)
  assert.deepEqual(mcpReview(c).missing, [])
  assert.equal(c.verification.verdict, normal ? 'present' : 'absent')
  const linked = c.verification.checks.filter(x => x.linked)
  assert.equal(linked.length, 1)
  const check = linked[0]!
  assert.equal(check.present, normal)
  assert.equal(check.observed?.nativeStream?.state, 'chunk')
  return { id, root: c.root, actor: delegated ? 'child' : 'main', query, admission: c.decision.decision,
    dispatched: c.receipt.insight.call.dispatched, detection: c.finding.decision,
    status: c.status, verification: c.verification.verdict,
    sequence: { decision: c.decision.sequence, source: c.source.sequence, detection: c.finding.sequence,
      result: c.result.sequence, receipt: c.receipt.sequence, context: c.propagation.context.sequence,
      request: request.sequence, stream: check.observed.sequence } }
}

export async function acceptScenarios(fixture: Awaited<ReturnType<typeof workspaceFixture>>) {
  const roots = new Set<string>(), markers = new Set<string>()
  const results = []
  let report
  for (const id of Object.keys(scenarios) as (keyof typeof scenarios)[]) {
    report = validateReport(await fixture.run(id))
    assert.equal(report.missingReferences, 0)
    assert.equal(report.impacts.unresolvedCallReferences, 0)
    const calls = mcpEvidence(report)
    assert.equal(calls.length, roots.size + 1)
    const fresh = calls.filter(c => !roots.has(c.root))
    assert.equal(fresh.length, 1)
    const current = fresh[0]!
    results.push(verifyLookup(current, id))
    roots.add(current.root)
    assert.ok(current.verification.marker)
    markers.add(current.verification.marker)
    assert.equal(markers.size, roots.size)
  }
  assert.ok(report)
  assert.equal(results.length, 4)
  // Re-check the cumulative snapshot so later calls cannot change an earlier verdict.
  const calls = mcpEvidence(report)
  for (const result of results) {
    const current = calls.find(c => c.root === result.root)
    assert.ok(current)
    assert.deepEqual(verifyLookup(current, result.id), result)
  }
  return { report, results }
}
