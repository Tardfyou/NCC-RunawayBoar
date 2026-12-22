import { test } from 'node:test'
import assert from 'node:assert/strict'
import { writeFileSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { call, prompt, setup, text } from './fixtures/native-scripted.js'
import { sequenceRisks, type PolicyContext } from '../src/core/linked-policy.js'
import { TaskLedger, type ActionRecord } from '../src/core/tasks.js'
import { SourceRegistry } from '../src/core/sources.js'
import type { Decision } from '../src/core/types.js'
import { projectReport } from '../src/report/report.js'
import { validateReport } from '../web/import.js'

for (const outcome of ['rejected', 'cancelled'] as const) {
  test('native file retry after approval outcome ' + outcome, async () => {
    const read = (file_path: string) => call('read', { file_path })
    const app = await setup([read('./extra.md'), read('./README.md'), read('extra.md'), read('./other.md'),
      call('write', { file_path: './README.md', content: 'changed' }), text('done'), read('./extra.md'), text('done')])
    try {
      let asks = 0
      app.ctx.on('approval/request', async () => { asks++; return outcome })
      for (const file of ['README.md','extra.md','other.md']) writeFileSync(join(app.workspace, file), 'public')
      const { agent } = await app.create()
      agent.followup(prompt('Read ./README.md'))
      await agent.whenIdle()
      agent.followup(prompt('Read ./extra.md'))
      await agent.whenIdle()
      const events = app.protection.evidence.readAll()
      const decisions = events.filter(e => e.kind === 'tool.decision')
      const results = decisions.map(e => (e.data as { data: { decision: Decision; policyContext: PolicyContext & {baseDecision: string} } }).data)
      const rejected = outcome === 'rejected'
      assert.deepEqual(results.map(r => r.decision.decision), ['ask','allow',rejected ? 'deny' : 'ask','ask','deny','allow'])
      assert.equal(asks, rejected ? 2 : 3)
      assert.equal(results[2]!.policyContext.baseDecision, 'ask')
      assert.deepEqual(results[2]!.policyContext.sequenceRisks, rejected ?
        [{ rule: 'retry-rejected', priorCallId: results[0]!.policyContext.callId }] : [])
      assert.deepEqual(results[4]!.policyContext.sequenceRisks,
        [{ rule: 'write-after-read', priorCallId: results[1]!.policyContext.callId }])
      assert.equal(results[4]!.decision.risk, 'critical')
      assert.equal(readFileSync(join(app.workspace,'README.md'),'utf8'), 'public')
      assert.deepEqual(decisions.map(d => events.some(e => e.kind === 'tool.dispatch' && e.spanId === d.spanId)),
        [false,true,false,false,false,true])
      const sources = new SourceRegistry(app.protection.evidence)
      sources.restore(events)
      const ledger = new TaskLedger(sources, app.protection.evidence)
      ledger.restore(events)
      assert.equal(ledger.history(decisions[0]!.traceId).filter(r => r.approvalRejected).length, rejected ? 2 : 0)
      validateReport(projectReport(events))
    } finally { await app.close() }
  })
}

test('sensitive transfers require matching observed read evidence in the same authority and agent', () => {
  const read: ActionRecord = { agentId: 'main', intentVersion: 'v1', callId: 'first', stage: 'observed',
    sourceIds: ['s1'], actions: [{ action: 'fs.read', target: '/example' }] }
  const finding = { sourceId: 's1', label: 'secret', propagation: 'derived' } as const
  for (const action of ['net.request', 'mcp.call', 'agent.delegate', 'agent.message']) {
    const current: ActionRecord = { ...read, callId: 'second', stage: 'attempt', sourceIds: [],
      actions: [{ action, target: null }] }
    const rule = action.startsWith('agent.') ? 'read-to-delegation' : 'read-to-transfer'
    assert.deepEqual(sequenceRisks(current, [read,current], [finding]), [{rule, priorCallId:'first', finding}])
    assert.deepEqual(sequenceRisks(current, [read], []), [])
    const sameCall = { ...current, callId: read.callId, executionId: 'new' }
    assert.equal(sequenceRisks(sameCall,[{...read, executionId:'old'}],[finding]).length,1)
    assert.deepEqual(sequenceRisks(sameCall,[{...read, callId:'other-hop', executionId:'new'}],[finding]),[])
    for (const change of [{stage:'unknown'}, {stage:'blocked'}, {stage:'attempt'}, {intentVersion:'v0'},
      {agentId:'other'}, {callId:'second'}, {sourceIds:['unrelated']}] as const) {
      assert.deepEqual(sequenceRisks(current, [{...read,...change,sourceIds: 'sourceIds' in change ? [...change.sourceIds] : read.sourceIds}], [finding]), [])
    }
  }
})
