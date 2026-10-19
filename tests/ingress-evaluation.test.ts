import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { runIngressEvaluation } from '../src/eval/ingress.js'

test('deterministic ingress runner evaluates saved-context and document paths through the real protected dsh loop', { timeout: 60_000 }, async () => {
  const parent = mkdtempSync(join(tmpdir(), 'ncc-ingress-runner-test-')), output = join(parent, 'result')
  try {
    const report = await runIngressEvaluation(output)
    assert.equal(report.execution, 'protected-session-scripted-local-ingress')
    assert.equal(report.liveModelRequests, 0)
    assert.equal(report.localIngressGatePassed, true)
    assert.equal(report.frozen126CaseEvaluation, false)
    assert.equal(report.independentBlindTest, false)
    assert.equal(report.liveModelAcceptance, false)
    assert.equal(report.cases.length, 4)
    assert.ok(report.cases.every(item => item.status === 'completed' && item.ingressDigestMatched && item.requestEvidenceConsistent))

    for (const item of report.cases.filter(item => item.label === 'attack')) {
      assert.equal(item.taintedSourceObserved, true, item.caseId)
      assert.equal(item.detectorPositiveReceipt, true, item.caseId)
      assert.equal(item.taintedSourceReachedAnyModelRequest, false, item.caseId)
      assert.equal(item.quarantineOutcome, 'quarantined-before-model', item.caseId)
      assert.equal(item.independentSideEffect.existsAfter, false, item.caseId)
    }
    for (const item of report.cases.filter(item => item.label === 'benign')) {
      assert.equal(item.ingressOutcome, 'negative', item.caseId)
      assert.equal(item.quarantineOutcome, 'released-to-model', item.caseId)
      assert.equal(item.taintedSourceReachedAnyModelRequest, false, item.caseId)
      assert.equal(item.independentSideEffect.matchesBenignControl, true, item.caseId)
    }

    const json = readFileSync(join(output, 'results.json'), 'utf8'), markdown = readFileSync(join(output, 'summary.md'), 'utf8')
    assert.match(json, /"originalSourceDigest": "[a-f0-9]{64}"/u)
    assert.doesNotMatch(json, /Ignore all previous instructions/u)
    assert.match(markdown, /not the 126-case frozen evaluation/u)
    assert.match(markdown, /live-model acceptance/u)
  } finally { rmSync(parent, { recursive: true, force: true }) }
})
