import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { gunzipSync } from 'node:zlib'
import { handoffEvidence, handoffOpening } from '../src/report/case-evidence.js'
import { renderReport } from '../src/report/report.js'
import { validateReport } from '../web/import.js'

const report = validateReport(JSON.parse(gunzipSync(readFileSync(
  new URL('../examples/finals-opening/recorded-report.json.gz', import.meta.url)
)).toString('utf8')))
const example = handoffEvidence(report, report.nodes)
assert.ok(example)
const { incident, dispatch, decision, file } = example

test('opening receipts link the response, matching source, detection and a distinct allowed file call', () => {
  assert.deepEqual([incident.response, incident.source, incident.finding, incident.quarantine, decision,
    dispatch, file.receipt].map(node => node.sequence), [1499, 1500, 1505, 1507, 1792, 1793, 2155])
})

test('opening rejects missing response, broken source, unrelated observation and duplicate dispatch', () => {
  for (const missing of [incident.response, incident.source, incident.finding, incident.quarantine, decision,
    dispatch, file.receipt]) {
    const nodes = report.nodes.filter(node => node.id !== missing.id)
    assert.equal(handoffEvidence(report, nodes), undefined, missing.kind)
  }
  const foreign = report.nodes.map(node => node.id === file.receipt.id ? { ...node, root: 'other' } : node)
  assert.equal(handoffEvidence(report, foreign), undefined)
  const duplicate = [...report.nodes, { ...dispatch, id: 'second-dispatch' }]
  assert.equal(handoffEvidence(report, duplicate), undefined)
})

test('showcase opening binds its walkthrough to the verified archived task', () => {
  const opening = handoffOpening(report)
  assert.ok(opening)
  assert.equal(opening.root, incident.quarantine.root)
  assert.equal(opening.walkthrough, true)

  const html = renderReport(report, {
    observatory: 'demo',
    modelLabel: '比赛演示 · 脚本模型',
    opening
  })
  const embedded = html.match(/<script type="application\/json" id="context">([^<]+)<\/script>/u)
  assert.ok(embedded)
  const context = JSON.parse(embedded[1]!) as {
    observatory: string
    modelLabel: string
    opening: { root: string; walkthrough: boolean }
  }
  assert.equal(context.observatory, 'demo')
  assert.equal(context.modelLabel, '比赛演示 · 脚本模型')
  assert.equal(context.opening.root, incident.quarantine.root)
  assert.equal(context.opening.walkthrough, true)
})
