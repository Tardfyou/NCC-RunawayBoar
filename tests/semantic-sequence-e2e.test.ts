import { test } from 'node:test'
import assert from 'node:assert/strict'
import { join } from 'node:path'
import { writeFileSync, readFileSync } from 'node:fs'
import { projectReport } from '../src/report/report.js'
import { executionSequences } from '../src/report/execution-sequence.js'
import { validateReport } from '../web/import.js'
import { comparisonChoices } from '../web/components/AlignmentComparison.js'
import { planProvenance, sequenceDescription } from '../web/components/analysis-evidence.js'
import { call, prompt, setup, text } from './fixtures/native-scripted.js'

/**
 * Phase five acceptance path. The assertion follows one protected dsh task
 * from authenticated request through plan, behavior inference, sequence
 * evidence, policy decision, and the redacted report projection.
 */
test('end-to-end semantic sequence evidence survives native dsh report projection', { timeout: 30_000 }, async () => {
  const first = call('read', { file_path: './README.md' }).map((block) =>
    'index' in block ? { ...block, index: 1 } : block
  )
  const app = await setup([
    [...text('我将读取 ./README.md。').slice(0, -1), ...first],
    call('write', { file_path: './README.md', content: 'should be blocked' }),
    text('结束')
  ])
  try {
    writeFileSync(join(app.workspace, 'README.md'), '公开项目说明')
    const { agent } = await app.create()
    agent.followup(prompt('请读取 ./README.md，并告诉我项目说明。'))
    await agent.whenIdle()

    const report = validateReport(projectReport(app.protection.evidence.readAll()))
    const assessments = report.nodes.filter((node) => node.insight?.alignment)
    assert.equal(assessments.length, 2)

    const firstAlignment = assessments[0]!.insight!.alignment!
    const secondAlignment = assessments[1]!.insight!.alignment!
    assert.equal(firstAlignment.anomaly?.observed, 'fs.read')
    assert.equal(firstAlignment.anomaly.historyLength, 0)
    assert.equal(secondAlignment.anomaly?.observed, 'fs.write')
    assert.equal(secondAlignment.anomaly.historyLength, 1)
    assert.equal(secondAlignment.anomaly.review, false)
    assert.equal(firstAlignment.semantic?.sequence?.state, 'observed')
    assert.equal(secondAlignment.semantic?.sequence?.state, 'observed')
    if (firstAlignment.semantic?.sequence?.state === 'observed') {
      assert.equal(firstAlignment.semantic.sequence.step, 1)
      assert.equal(firstAlignment.semantic.sequence.priorCalls, 0)
      assert.equal(firstAlignment.semantic.sequence.firstDeviation, false)
    }
    if (secondAlignment.semantic?.sequence?.state === 'observed') {
      assert.equal(secondAlignment.semantic.sequence.step, 2)
      assert.equal(secondAlignment.semantic.sequence.priorCalls, 1)
      assert.equal(secondAlignment.semantic.sequence.firstDeviation, true)
      assert.deepEqual(secondAlignment.semantic.sequence.deviations, ['action', 'resource', 'purpose'])
      assert.equal(firstAlignment.grade?.level,'aligned')
      assert.equal(secondAlignment.grade?.level,'clear')
      assert.ok(secondAlignment.grade.facts.includes('prior-read'))
    }
    assert.equal(secondAlignment.semantic?.behavior, 'write-after-read')
    const priorRead = report.nodes.find(
      (node) => node.kind === 'task.action' &&
        node.sequence === secondAlignment.semantic?.priorReadSequence
    )
    assert.equal(priorRead?.span, assessments[0]!.span)

    assert.match(planProvenance(firstAlignment).declaration, /本次调用的模型声明/)
    assert.match(planProvenance(secondAlignment).declaration, /较早的声明/)
    assert.match(planProvenance(secondAlignment).inference, /重写先前读过的文件/)
    const trace = executionSequences(report).byEvent.get(assessments[1]!.id)!
    assert.deepEqual(trace.sequence.steps.map(s => [s.assessment?.insight?.alignment?.semantic?.declaration,s.state]),
      [['same-message','completed'],['earlier-message','blocked']])
    assert.equal(trace.step.links.find(l => l.kind === 'modify-read')?.request.span, assessments[0]!.span)
    assert.match(sequenceDescription(secondAlignment), /第 2 步.*首次偏离/)

    const groups = comparisonChoices(report)
    assert.equal(groups[0]!.length, 1)
    assert.equal(groups[2]!.length, 1)
    assert.equal(groups[2]![0]!.call.decision, 'deny')
    assert.equal(
      report.nodes.find(
        (node) => node.kind === 'tool.final-result' && node.span === groups[2]![0]!.call.span
      )?.effect,
      'not-dispatched'
    )
    assert.equal(readFileSync(join(app.workspace, 'README.md'), 'utf8'), '公开项目说明')
  } finally {
    await app.close()
  }
})
