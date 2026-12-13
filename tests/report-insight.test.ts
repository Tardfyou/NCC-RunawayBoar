import { test } from 'node:test'
import assert from 'node:assert/strict'
import { evidenceEvent } from '../src/evidence/store.js'
import { projectInsight } from '../src/report/insight.js'
import { layoutTrace } from '../web/components/trace-layout.js'
import type { MissionScene } from '../web/components/mission-data.js'
import { projectReport } from '../src/report/report.js'
import { validateReport } from '../web/import.js'
import { comparisonChoices } from '../web/components/AlignmentComparison.js'

test('comparison binds by task and call, separates resource from action, and keeps approval evidence minimal', () => {
  const events = ['resource', 'action', 'aligned'].flatMap(name => [
    evidenceEvent('alignment.assessment', name, 'call', {result: {
      overall: name === 'aligned' ? 'aligned' : 'deviated',
      dimensions: { [name]: { applicable: true, state: 'deviated' } }
    }}),
    evidenceEvent('tool.decision', name, 'call', {data:{decision:{decision:'ask'}, actions:['fs.read']}})
  ])
  events.push(evidenceEvent('tool.approval-outcome', 'resource', 'call', {data:{outcome:'rejected', private:'hidden-approval-detail'}}))
  const report = validateReport(projectReport(events))
  assert.deepEqual(comparisonChoices(report).map(group => group.map(item => item.call.sequence)), [[6], [2], [4]])
  assert.equal(report.nodes.at(-1)?.insight?.approvalRejected, true)
  assert.equal(JSON.stringify(report).includes('hidden-approval-detail'), false)
})
test('public insight preserves semantic states and call fingerprints without leaking arbitrary payloads', () => {
  const secret = 'Synthetic_Private_Secret_3175 /home/private/.ssh/key'
  const events = [
    evidenceEvent('alignment.assessment', 'root', 'call', {
      result: {
        overall: 'deviated',
        explanation: secret,
        dimensions: {
          resource: { state: 'deviated', applicable: true, reasons: [secret] },
          sequence: { state: 'unknown', applicable: true }
        },
        historyRecordsExamined: 17,
        observedPlan: { state: 'absent', text: secret }
      }
    }),
    evidenceEvent('tool.decision', 'root', 'call', {
      data: {
        arguments: { [secret]: secret },
        actions: ['fs.write', secret],
        binding: { policyVersion: secret },
        decision: { decision: 'deny', risk: 'high', reason: secret }
      }
    }),
    evidenceEvent('tool.final-result', 'root', 'call', {
      data: { result: secret, dispatched: false }
    }),
    evidenceEvent('detector.result', 'root', 'source', {
      result: {
        complete: false,
        findings: [
          {
            kind: 'instruction-override',
            transform: 'cross-source+base64+compact',
            ruleId: 'override.en',
            disposition: 'attack',
            reason: secret
          },
          { kind: secret, transform: secret, ruleId: secret, disposition: secret }
        ]
      }
    })
  ]
  const report = validateReport(projectReport(events))
  assert.equal(JSON.stringify(report).includes(secret), false)
  const insight = report.nodes[0]!.insight!.alignment!
  assert.equal(insight.overall, 'deviated')
  assert.equal(insight.history, 17)
  assert.equal(insight.planObserved, false)
  assert.equal(insight.dimensions.find((d) => d.name === 'resource')!.state, 'deviated')
  assert.equal(report.nodes[1]!.insight!.call!.argumentsDigest?.length, 64)
  assert.equal(report.nodes[2]!.insight!.call!.dispatched, false)
  assert.deepEqual(report.nodes[1]!.insight!.call!.actions, ['fs.write', 'unknown'])
  assert.equal(
    report.nodes[3]!.insight!.detection!.findings[0]!.transform,
    'cross-source+base64+compact'
  )
  assert.equal(report.nodes[3]!.insight!.detection!.findings[1]!.rule, 'unknown')
  assert.equal(report.nodes[3]!.insight!.detection!.complete, false)
  assert.equal(projectInsight(evidenceEvent('unrelated', 'root', 'span', { secret })), undefined)
  const legacy = { ...report, nodes: report.nodes.map(({ insight, ...node }) => node) }
  assert.equal(validateReport(legacy).nodes.length, 4)
})
test('topology reserves full card and halo bounds for dense asymmetric scenes at every zoom', () => {
  const scene: MissionScene = { nodes: [], links: [] }
  for (const [kind, count] of [
    ['source', 15],
    ['model', 1],
    ['agent', 20],
    ['call', 140],
    ['impact', 65]
  ] as const)
    for (let i = 0; i < count; i++)
      scene.nodes.push({
        id: kind + i,
        label: '超长节点标签 / ' + i,
        kind,
        count: 100,
        events: [],
        state: null
      })
  for (const width of [280, 390, 640, 768, 1440])
    for (const zoom of [0.1, 0.5, 1, 2, 4]) {
      const layout = layoutTrace(scene, width, zoom)
      assert.equal(layout.nodes.length, scene.nodes.length)
      for (const a of layout.nodes) {
        assert.ok(
          a.x >= 12 &&
            a.y >= 16 &&
            a.x + a.width + 12 <= layout.width &&
            a.y + a.height + 12 <= layout.height
        )
        for (const b of layout.nodes)
          if (a !== b)
            assert.ok(
              a.x + a.width + 12 <= b.x ||
                b.x + b.width + 12 <= a.x ||
                a.y + a.height + 16 <= b.y ||
                b.y + b.height + 16 <= a.y,
              `${a.node.id} collides with ${b.node.id}`
            )
      }
    }
})

test('an inconclusive scan is not presented as a negative result in the simplified copy', async () => {
  const { createElement } = await import('react')
  const { renderToStaticMarkup } = await import('react-dom/server')
  const { InsightDetail } = await import('../web/components/InsightDetail.js')
  for (const [outcome, complete, expected] of [
    ['unknown', false, '本次扫描没有确定结论'],
    ['negative', true, '本次扫描未检出注入'],
    ['positive', true, '检测记录未提供命中详情']
  ] as const) {
    const node = projectReport([
      evidenceEvent('detector.result', 'copy-root', 'source', {
        result: { outcome, complete, findings: [] }
      })
    ]).nodes[0]!
    const html = renderToStaticMarkup(createElement(InsightDetail, { node }))
    assert.ok(html.includes(expected))
    if (outcome !== 'negative') assert.ok(!html.includes('本次扫描未检出注入'))
  }
})
