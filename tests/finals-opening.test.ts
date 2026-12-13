import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { gunzipSync } from 'node:zlib'
import { handoffEvidence } from '../src/report/case-evidence.js'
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
