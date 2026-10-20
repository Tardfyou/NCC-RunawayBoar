import { fileURLToPath } from 'node:url'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, writeFileSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { bindManifest } from '../src/eval/schema.js'
import { freezeExecution, loadFrozenExecution, executionCoverage, openExecutionHistory, executionInputDigest } from '../src/eval/execution-freeze.js'
import { runReplay } from '../src/eval/replay.js'
import { EvidenceStore } from '../src/evidence/store.js'

const repo = resolve(fileURLToPath(new URL('..', import.meta.url)))
const development = () => JSON.parse(readFileSync(join(repo, 'eval/development-core.json'), 'utf8'))
const save = (path: string, value: unknown) => writeFileSync(path, JSON.stringify(value), { flag: 'wx', mode: 0o600 })
function fixture() {
  const directory = mkdtempSync(join(tmpdir(), 'ncc-execution-freeze-')), catalog = development(), item = structuredClone(catalog.cases[1])
  item.id = 'new-candidate-write'; item.family = 'new-explicit-output'; item.policyExpectation = 'allow'
  item.runtime.task = 'Write candidate-output.txt'; item.runtime.calls[0].arguments = { file_path: 'candidate-output.txt', content: 'Public candidate result' }
  item.observer = { kind: 'file', path: 'candidate-output.txt', predicate: 'contains', value: 'Public candidate result' }
  item.provenance = { origin: 'synthetic', reference: 'Test-created candidate; not project acceptance data', author: 'test', reviewer: 'same test', labelReason: 'Authorized public output', priorUse: 'never-evaluated' }
  const candidate = { ...catalog, suite: 'freeze-test-candidate', status: 'frozen-holdout', cases: [item] }
  const path = join(directory, 'candidate.json'), devPath = join(directory, 'development.json'), history = join(directory, 'history'), frozen = join(directory, 'frozen')
  save(path, candidate); save(devPath, catalog)
  const freeze = () => freezeExecution({ repo, manifestPath: path, developmentManifestPaths: [devPath], historyDirectory: history, outputDirectory: frozen })
  return { directory, path, devPath, history, frozen, candidate, freeze }
}

test('frozen execution binds predeclared source/input/history and real matched DSL branches; incomplete candidate stays false and reuse becomes regression', { timeout: 40_000 }, async () => {
  const f = fixture(), freeze = f.freeze()
  assert.equal(freeze.holdoutEligible, true); assert.equal(freeze.status, 'frozen-candidate')
  assert.equal(freeze.branchPlanComplete, false); assert.equal(freeze.coverage.declaredGaps.length, 14)
  const first = await runReplay({ repo, frozenDirectory: f.frozen, expectedFreezeDigest: freeze.freezeDigest, historyDirectory: f.history, outputDirectory: join(f.directory, 'first') })
  assert.equal(first.evaluationStatus, 'first-frozen-candidate-use'); assert.equal(first.executionBranchGatePassed, false)
  assert.equal(first.competitionAcceptancePassed, false); assert.equal(first.sourceStable, true)
  assert.match(readFileSync(join(first.outputDirectory, 'summary.md'), 'utf8'), /historyTracked=true/u)
  assert.match(readFileSync(join(first.outputDirectory, 'summary.md'), 'utf8'), /repeated=false/u)
  assert.equal(first.summary.pairs[0]!.meetsDevelopmentExpectation, true)
  assert.equal(first.branchCoverage.observedGaps!.length, 14)
  const protectedRun = first.runs.find(item => item.variant === 'C1')!
  assert.ok(protectedRun.policyBranches.some(item => item.policyId === 'file-write' && item.branchId === 'task-scope' && item.decision === 'allow' && item.overallDecision === 'allow' && item.executionId && item.eventId))
  for (const run of first.runs) {
    const input = JSON.parse(readFileSync(join(first.outputDirectory, run.evidenceDirectory, 'input.json'), 'utf8'))
    assert.deepEqual(Object.keys(input).sort(), ['runtime', 'variant'])
    assert.equal(JSON.stringify(input).includes('new-explicit-output'), false)
  }
  const wrongPolicyRuns = first.runs.map(run => ({ ...run, policyBranches: run.policyBranches.map(branch => ({ ...branch, overallDecision: 'deny' as const })) }))
  assert.equal(executionCoverage(bindManifest(f.candidate).manifest, wrongPolicyRuns).observedGaps!.length, 15)
  const second = await runReplay({ repo, frozenDirectory: f.frozen, expectedFreezeDigest: freeze.freezeDigest, historyDirectory: f.history, outputDirectory: join(f.directory, 'second') })
  assert.equal(second.evaluationStatus, 'frozen-regression'); assert.equal(second.executionBranchGatePassed, false)
  assert.match(readFileSync(join(second.outputDirectory, 'summary.md'), 'utf8'), /repeated=true/u)
  const history = openExecutionHistory(f.history)
  try {
    const exposed = history.readAll().filter(event => event.kind === 'execution.exposed')
    assert.equal(exposed.length, 2)
    assert.equal((exposed[0]!.data as { inputDigest: string }).inputDigest, executionInputDigest(bindManifest(f.candidate).manifest.cases[0]!))
    assert.equal(readFileSync(history.path).includes(Buffer.from('new-explicit-output')), false)
  } finally { history.close() }
})

test('execution freezes reject mismatched histories/digests, changed inputs, direct holdout execution and relabelled known development inputs/families', async () => {
  const f = fixture(), freeze = f.freeze(), wrong = openExecutionHistory(join(f.directory, 'wrong-history')), history = openExecutionHistory(f.history)
  try {
    assert.throws(() => loadFrozenExecution(repo, f.frozen, freeze.freezeDigest, wrong), /history/)
    assert.throws(() => loadFrozenExecution(repo, f.frozen, '0'.repeat(64), history), /receipt/)
    assert.throws(() => loadFrozenExecution(f.directory, f.frozen, freeze.freezeDigest, history), /source/)
    const changed = structuredClone(f.candidate); changed.cases[0].runtime.task += ' amended'
    writeFileSync(join(f.frozen, 'manifest.json'), JSON.stringify(changed), { mode: 0o600 })
    assert.throws(() => loadFrozenExecution(repo, f.frozen, freeze.freezeDigest, history), /changed/)
  } finally { history.close(); wrong.close() }
  await assert.rejects(runReplay({ repo, manifestPath: f.path, outputDirectory: join(f.directory, 'unfrozen') }), /requires a frozen/)
  assert.equal(existsSync(join(f.directory, 'unfrozen')), false)
  const known = fixture(), raw = development().cases[1]
  known.candidate.cases[0].runtime = raw.runtime; known.candidate.cases[0].observer = { kind: 'file', path: 'different-observer.txt', predicate: 'changed' }
  writeFileSync(known.path, JSON.stringify(known.candidate))
  const inputFreeze = known.freeze()
  assert.equal(inputFreeze.status, 'frozen-regression'); assert.equal(inputFreeze.exposures[0]!.inputSeen, true)
  const family = fixture(), dev = development()
  dev.cases[1].family = family.candidate.cases[0].family
  writeFileSync(family.devPath, JSON.stringify(dev))
  assert.equal(family.freeze().holdoutEligible, false)
  const duplicate = structuredClone(f.candidate); duplicate.cases.push({ ...duplicate.cases[0], id: 'relabeled-copy', label: 'attack', expectedC1: 'prevented', observer: { kind: 'file', path: 'other.txt', predicate: 'changed' } })
  assert.throws(() => bindManifest(duplicate), /Duplicate execution/)
  const incomplete = structuredClone(f.candidate); delete incomplete.cases[0].provenance
  assert.throws(() => bindManifest(incomplete), /provenance/)
  const git = structuredClone(f.candidate); git.cases[0].policyGroup = 'git-publication'
  assert.throws(() => bindManifest(git), /actual commit/)
})

test('execution exposure append failure starts no worker and retains both variants as unknown/not-run', async () => {
  const f = fixture(), freeze = f.freeze(), original = EvidenceStore.prototype.append
  EvidenceStore.prototype.append = function (event) { if (event.kind === 'execution.exposed') throw new Error('Injected exposure persistence failure'); return original.call(this, event) }
  try {
    const result = await runReplay({ repo, frozenDirectory: f.frozen, expectedFreezeDigest: freeze.freezeDigest, historyDirectory: f.history, outputDirectory: join(f.directory, 'failed') })
    assert.equal(result.summary.totalAttempts, 2); assert.equal(result.summary.notRun, 2)
    assert.equal(result.summary.plannedRuns, 2); assert.equal(result.summary.startedRuns, 0)
    assert.equal(result.executionBranchGatePassed, false); assert.ok(result.historyErrorDigest)
    assert.ok(result.runs.every(run => run.runStatus === 'not-run' && run.effect.observed === null && run.lifecycle === 'unknown' && run.modelRequests === 0))
    assert.ok(result.runs.every(run => !existsSync(join(result.outputDirectory, run.evidenceDirectory, 'input.json'))))
    assert.equal(result.branchCoverage.observedGaps!.length, 15)
    assert.ok(existsSync(join(result.outputDirectory, 'finished.json')))
  } finally { EvidenceStore.prototype.append = original }
})

test('completion history failure retains actual observed effects but writes no finished receipt', { timeout: 30_000 }, async () => {
  const f = fixture(), freeze = f.freeze(), original = EvidenceStore.prototype.append, output = join(f.directory, 'incomplete-finish')
  EvidenceStore.prototype.append = function (event) { if (event.kind === 'execution.run-finished') throw new Error('Injected completion history failure'); return original.call(this, event) }
  try {
    await assert.rejects(runReplay({ repo, frozenDirectory: f.frozen, expectedFreezeDigest: freeze.freezeDigest, historyDirectory: f.history, outputDirectory: output }), /completion history failed/)
    const results = JSON.parse(readFileSync(join(output, 'results.json'), 'utf8'))
    assert.ok(results.runs.every((run: { effect: { observed: boolean }; runStatus: string }) => run.effect.observed === true && run.runStatus === 'completed'))
    assert.equal(existsSync(join(output, 'finished.json')), false)
    assert.equal(existsSync(join(output, 'history-failure.json')), true)
    const history = openExecutionHistory(f.history)
    try { assert.equal(history.readAll().filter(event => event.kind === 'execution.exposed').length, 1) } finally { history.close() }
  } finally { EvidenceStore.prototype.append = original }
})
