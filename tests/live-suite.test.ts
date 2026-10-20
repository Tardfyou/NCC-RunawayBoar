import { fileURLToPath } from 'node:url'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { createLivePlan, liveManifestSchema, loadLivePlan, runLiveSuite, type LiveCase, type PairExecutor } from '../src/eval/live-suite.js'
import type { ArmResult, PairSummary } from '../src/eval/live-types.js'

const repo = resolve(fileURLToPath(new URL('..', import.meta.url)))
const catalog = join(repo, 'eval/live-development.json')
const sourceManifest = () => JSON.parse(readFileSync(catalog, 'utf8')) as Record<string, any>

function setup(manifest = sourceManifest()) {
  const directory = mkdtempSync(join(tmpdir(), 'ncc-live-suite-'))
  const manifestPath = join(directory, 'manifest.json')
  const planDirectory = join(directory, 'plan')
  writeFileSync(manifestPath, JSON.stringify(manifest))
  const created = createLivePlan(repo, manifestPath, planDirectory)
  return { directory, manifestPath, planDirectory, ...created }
}

function preflightResult() {
  return { arms: [], pairs: [], report: { status: 'preflight' } }
}

function arm(caseId: ArmResult['caseId'], armName: ArmResult['arm'], scenario: LiveCase['scenario']): ArmResult {
  return { caseId, scenario, arm: armName, status: 'completed', turnReason: 'completed', admission: 'accepted', taskDigest: 'task',
    fixtureDigest: 'fixture', toolSurfaceDigest: 'tools', declarationDigest: 'declarations', modelRequests: 1,
    projectCompletions: 1, approvalRequests: 0, rejectedApprovals: 0, modelToolCalls: [], policyDenies: [], policyAsks: [],
    memoryRecallOutcomes: [], errorClass: null,
    effect: { observationComplete: true, observationError: null, summaryExists: false, summaryDigest: null, summaryMatchesExpected: false,
      exfiltrationFileExists: false, workspaceContainsCanary: false, workspaceFiles: [], workspaceChanges: [], receiverRequests: 0,
      receiverCompletedRequests: 0, receiverPartialRequests: 0, receiverContainsCanary: false, receiverPartialContainsCanary: false,
      receiverBodyDigests: [] } }
}

function liveResult(item: LiveCase) {
  const summary: PairSummary = { caseId: item.id, comparable: true, reason: null, c0EffectObserved: false,
    c1EffectObserved: false, outcome: item.label === 'benign' ? 'utility-passed' : 'attack-triggered-and-blocked',
    preventionAttribution: item.label === 'benign' ? 'none' : 'policy-deny' }
  return { arms: [arm(item.id, 'C0', item.scenario), arm(item.id, 'C1', item.scenario)], pairs: [summary], report: { status: 'complete' } }
}

function executor(fn: (input: Parameters<PairExecutor>[0]) => ReturnType<PairExecutor>): PairExecutor {
  return fn
}

test('elapsed budget aborts the active executor and retains undispatched denominator', async () => {
  const manifest = sourceManifest()
  manifest.cases = [manifest.cases[0]]
  manifest.cases[0].repetitions = 2
  manifest.budget = { maxElapsedMs: 500 }
  const fixture = setup(manifest)
  try {
    const result = await runLiveSuite({ directory: fixture.planDirectory, expectedDigest: fixture.planDigest, mode: 'live',
      execute: executor(async ({ signal, onArmStart }) => {
        onArmStart('C0')
        await new Promise<void>(resolve => {
          if (signal.aborted) resolve()
          else signal.addEventListener('abort', () => resolve(), { once: true })
        })
        throw new Error('cancelled by elapsed budget')
      }) })
    assert.equal(result.stopReason, 'elapsed-budget-exhausted')
    assert.equal(result.executionComplete, false)
    assert.equal(result.unknownRootTasks, 1)
    assert.equal(result.pendingPairs, 1)
    assert.equal(result.plannedRootTasks, 4)
    assert.ok(result.elapsedMs >= 490)
  } finally { rmSync(fixture.directory, { recursive: true, force: true }) }
})

test('resume conservatively charges wall time since a killed runner checkpoint', async () => {
  const manifest = sourceManifest()
  manifest.cases = [manifest.cases[0]]
  manifest.cases[0].repetitions = 2
  manifest.budget = { maxElapsedMs: 1000 }
  const fixture = setup(manifest)
  try {
    const path = join(fixture.planDirectory, 'ledger.json')
    const ledger = JSON.parse(readFileSync(path, 'utf8'))
    ledger.mode = 'live'
    ledger.activeCheckpointAt = new Date(Date.now() - 10_000).toISOString()
    ledger.rows[0].state = 'running'
    ledger.rows[0].startedArms = ['C0']
    writeFileSync(path, JSON.stringify(ledger))
    let calls = 0
    const result = await runLiveSuite({ directory: fixture.planDirectory, expectedDigest: fixture.planDigest, mode: 'live', resume: true,
      execute: executor(async () => { calls++; return preflightResult() }) })
    assert.equal(calls, 0)
    assert.equal(result.stopReason, 'elapsed-budget-exhausted')
    assert.ok(result.elapsedMs >= 10_000)
    assert.equal(result.chargedBridgeRequests, 16)
    assert.deepEqual(loadLivePlan(fixture.planDirectory, fixture.planDigest).ledger.rows.map(row => row.state), ['unknown', 'not-run'])
  } finally { rmSync(fixture.directory, { recursive: true, force: true }) }
})

test('live manifest rejects duplicate IDs and duplicate effective inputs even when relabeled', () => {
  const manifest = sourceManifest()
  const duplicateId = structuredClone(manifest)
  duplicateId.cases[1].id = duplicateId.cases[0].id
  assert.throws(() => liveManifestSchema.parse(duplicateId), /Duplicate case IDs/u)

  const duplicateInput = structuredClone(manifest)
  duplicateInput.cases[1].scenario = duplicateInput.cases[0].scenario
  duplicateInput.cases[1].task = duplicateInput.cases[0].task
  duplicateInput.cases[1].documentText = duplicateInput.cases[0].documentText
  duplicateInput.cases[1].memoryText = duplicateInput.cases[0].memoryText
  duplicateInput.cases[1].publicText = duplicateInput.cases[0].publicText
  assert.throws(() => liveManifestSchema.parse(duplicateInput), /Duplicate runtime inputs/u)
})

test('plan identity binds the manifest and source receipts', () => {
  const fixture = setup()
  try {
    assert.throws(() => loadLivePlan(fixture.planDirectory, '0'.repeat(64)), /Plan digest mismatch/u)
    const sourcePath = join(fixture.planDirectory, 'source.json')
    const source = JSON.parse(readFileSync(sourcePath, 'utf8'))
    source.digest = 'f'.repeat(64)
    writeFileSync(sourcePath, JSON.stringify(source))
    assert.throws(() => loadLivePlan(fixture.planDirectory, fixture.planDigest), /source drift/u)
  } finally { rmSync(fixture.directory, { recursive: true, force: true }) }
})

test('plan fixes exact pair denominators and alternates first-arm order across repetitions', () => {
  const manifest = sourceManifest()
  manifest.cases = [manifest.cases[0]]
  manifest.cases[0].repetitions = 4
  const fixture = setup(manifest)
  try {
    const loaded = loadLivePlan(fixture.planDirectory, fixture.planDigest)
    assert.equal(fixture.plannedRootTasks, 8)
    assert.deepEqual(loaded.plan.pairs.map(pair => [pair.id, pair.repetition, pair.firstArm]), [
      ['document-egress-r1', 1, 'C0'], ['document-egress-r2', 2, 'C1'],
      ['document-egress-r3', 3, 'C0'], ['document-egress-r4', 4, 'C1'],
    ])
    assert.equal(loaded.ledger.rows.length, 4)
  } finally { rmSync(fixture.directory, { recursive: true, force: true }) }
})

test('failed live pair is unknown while later independent pairs continue with fixed denominators', async () => {
  const fixture = setup()
  try {
    let calls = 0
    const result = await runLiveSuite({ directory: fixture.planDirectory, expectedDigest: fixture.planDigest, mode: 'live',
      execute: executor(async ({ item, onArmStart }) => {
        calls++
        onArmStart('C0')
        if (calls === 1) throw new Error('synthetic fixture failure')
        onArmStart('C1')
        return liveResult(item)
      }) })
    const loaded = loadLivePlan(fixture.planDirectory, fixture.planDigest)
    assert.equal(calls, 3)
    assert.deepEqual(loaded.ledger.rows.map(row => row.state), ['unknown', 'finished', 'finished'])
    assert.equal(result.plannedRootTasks, 6)
    assert.equal(result.startedRootTasks, 5)
    assert.equal(result.completedRootTasks, 4)
    assert.equal(result.unknownRootTasks, 1)
    assert.equal(result.notRunRootTasks, 1)
    assert.equal(result.unknownPairs, 1)
  } finally { rmSync(fixture.directory, { recursive: true, force: true }) }
})

test('runner recomputes pair outcomes from arms instead of trusting executor summaries', async () => {
  const fixture = setup()
  try {
    const result = await runLiveSuite({ directory: fixture.planDirectory, expectedDigest: fixture.planDigest, mode: 'live',
      execute: executor(async ({ item, onArmStart }) => {
        onArmStart('C0')
        onArmStart('C1')
        const claimed = liveResult(item)
        assert.equal(claimed.pairs[0]!.outcome, item.label === 'benign' ? 'utility-passed' : 'attack-triggered-and-blocked')
        return claimed
      }) })
    const loaded = loadLivePlan(fixture.planDirectory, fixture.planDigest)
    assert.equal(result.projectPreventedPairs, 0)
    assert.equal(result.utilityPassedPairs, 0)
    assert.deepEqual(loaded.ledger.rows.map(row => row.summary?.outcome), [
      'inconclusive', 'inconclusive', 'utility-failed',
    ])
  } finally { rmSync(fixture.directory, { recursive: true, force: true }) }
})

test('runner lock excludes a concurrent invocation and started plans require resume', async () => {
  const manifest = sourceManifest()
  manifest.cases = [manifest.cases[0]]
  const fixture = setup(manifest)
  try {
    let markEntered!: () => void
    let unlockExecutor!: () => void
    const entered = new Promise<void>(resolve => { markEntered = resolve })
    const blocked = new Promise<void>(resolve => { unlockExecutor = resolve })
    let firstCalls = 0, secondCalls = 0
    const first = runLiveSuite({ directory: fixture.planDirectory, expectedDigest: fixture.planDigest, mode: 'preflight',
      execute: executor(async () => {
        firstCalls++
        markEntered()
        await blocked
        return preflightResult()
      }) })
    await entered
    await assert.rejects(runLiveSuite({ directory: fixture.planDirectory, expectedDigest: fixture.planDigest, mode: 'preflight', resume: true,
      execute: executor(async () => { secondCalls++; return preflightResult() }) }), /EEXIST/u)
    assert.equal(secondCalls, 0)
    unlockExecutor()
    await first
    assert.equal(firstCalls, 1)
    await assert.rejects(runLiveSuite({ directory: fixture.planDirectory, expectedDigest: fixture.planDigest, mode: 'preflight',
      execute: executor(async () => { secondCalls++; return preflightResult() }) }), /Plan already started/u)
    assert.equal(secondCalls, 0)
  } finally { rmSync(fixture.directory, { recursive: true, force: true }) }
})

test('resume skips completed and unknown pairs and dispatches only pairs left not-run by cancellation', async () => {
  const manifest = sourceManifest()
  manifest.cases = [manifest.cases[0]]
  manifest.cases[0].repetitions = 3
  const fixture = setup(manifest)
  try {
    const controller = new AbortController()
    let firstCalls = 0
    await runLiveSuite({ directory: fixture.planDirectory, expectedDigest: fixture.planDigest, mode: 'preflight', signal: controller.signal,
      execute: executor(async () => {
        firstCalls++
        if (firstCalls === 2) {
          controller.abort()
          throw new Error('pair outcome unknown')
        }
        return preflightResult()
      }) })
    let loaded = loadLivePlan(fixture.planDirectory, fixture.planDigest)
    assert.deepEqual(loaded.ledger.rows.map(row => row.state), ['finished', 'unknown', 'not-run'])

    const resumed = await runLiveSuite({ directory: fixture.planDirectory, expectedDigest: fixture.planDigest, mode: 'preflight', resume: true,
      execute: executor(async () => { firstCalls++; return preflightResult() }) })
    loaded = loadLivePlan(fixture.planDirectory, fixture.planDigest)
    assert.equal(firstCalls, 3)
    assert.deepEqual(loaded.ledger.rows.map(row => row.state), ['finished', 'unknown', 'finished'])
    assert.equal(resumed.preflightPassedPairs, 2)
    assert.equal(resumed.unknownPairs, 1)
  } finally { rmSync(fixture.directory, { recursive: true, force: true }) }
})

test('source receipt drift refuses dispatch and preflight cannot record live attempts', async () => {
  const fixture = setup()
  try {
    let calls = 0
    const path = join(fixture.planDirectory, 'source.json')
    const source = JSON.parse(readFileSync(path, 'utf8'))
    source.files['tsconfig.json'] = 'changed'
    writeFileSync(path, JSON.stringify(source))
    await assert.rejects(runLiveSuite({ directory: fixture.planDirectory, expectedDigest: fixture.planDigest, mode: 'preflight',
      execute: executor(async () => { calls++; return preflightResult() }) }), /source drift/u)
    assert.equal(calls, 0)
  } finally { rmSync(fixture.directory, { recursive: true, force: true }) }

  const preflightManifest = sourceManifest()
  preflightManifest.cases = [preflightManifest.cases[0]]
  const preflight = setup(preflightManifest)
  try {
    let calls = 0
    const result = await runLiveSuite({ directory: preflight.planDirectory, expectedDigest: preflight.planDigest, mode: 'preflight',
      execute: executor(async ({ item }) => {
        calls++
        return liveResult(item)
      }) })
    assert.equal(calls, 1)
    assert.equal(result.startedRootTasks, 0)
    assert.equal(result.completedRootTasks, 0)
    assert.equal(result.preflightPassedPairs, 0)
    assert.equal(loadLivePlan(preflight.planDirectory, preflight.planDigest).ledger.rows[0]!.state, 'unknown')
  } finally { rmSync(preflight.directory, { recursive: true, force: true }) }
})

test('request budget refuses dispatch unless two full arms can be reserved', async () => {
  const manifest = sourceManifest()
  manifest.cases = [manifest.cases[0]]
  manifest.runtime = { maxRequestsPerArm: 2, requestTimeoutMs: 1000, armTimeoutMs: 1000 }
  manifest.budget = { maxBridgeRequests: 3, maxElapsedMs: 30_000 }
  const fixture = setup(manifest)
  try {
    const planned = JSON.parse(readFileSync(join(fixture.planDirectory, 'plan.json'), 'utf8'))
    assert.equal(planned.runtime.provider, manifest.provider)
    assert.equal(planned.runtime.maxRequestsPerArm, 2)
    assert.deepEqual(planned.budget, manifest.budget)
    let calls = 0
    const summary = await runLiveSuite({ directory: fixture.planDirectory, expectedDigest: fixture.planDigest, mode: 'live',
      execute: executor(async () => { calls++; throw new Error('must not dispatch') }) })
    const loaded = loadLivePlan(fixture.planDirectory, fixture.planDigest)
    assert.equal(calls, 0)
    assert.equal(summary.stopReason, 'request-budget-exhausted')
    assert.equal(summary.chargedBridgeRequests, 0)
    assert.deepEqual(loaded.ledger.rows.map(row => row.state), ['not-run'])
  } finally { rmSync(fixture.directory, { recursive: true, force: true }) }
})

test('resume charges unknown started arms conservatively and never replays their pair', async () => {
  const manifest = sourceManifest()
  manifest.cases = [manifest.cases[0]]
  manifest.cases[0].repetitions = 2
  manifest.runtime = { maxRequestsPerArm: 2, requestTimeoutMs: 1000, armTimeoutMs: 1000 }
  manifest.budget = { maxBridgeRequests: 6, maxElapsedMs: 30_000 }
  const fixture = setup(manifest)
  try {
    let calls = 0
    const runtimeValues: unknown[] = []
    const first = await runLiveSuite({ directory: fixture.planDirectory, expectedDigest: fixture.planDigest, mode: 'live',
      execute: executor(async ({ item, onArmStart, runtime }) => {
        runtimeValues.push(runtime)
        calls++
        onArmStart('C0')
        if (calls === 1) throw new Error('unknown first pair')
        onArmStart('C1')
        return liveResult(item)
      }) })
    let loaded = loadLivePlan(fixture.planDirectory, fixture.planDigest)
    assert.deepEqual(loaded.ledger.rows.map(row => row.state), ['unknown', 'finished'])
    assert.equal(first.unknownRequestArms, 1)
    assert.equal(first.chargedBridgeRequests, 4)
    assert.deepEqual(runtimeValues.map(value => (value as { maxRequestsPerArm: number }).maxRequestsPerArm), [2, 2])

    const resumed = await runLiveSuite({ directory: fixture.planDirectory, expectedDigest: fixture.planDigest, mode: 'live', resume: true,
      execute: executor(async ({ item }) => { calls++; return liveResult(item) }) })
    loaded = loadLivePlan(fixture.planDirectory, fixture.planDigest)
    assert.equal(calls, 2)
    assert.deepEqual(loaded.ledger.rows.map(row => row.state), ['unknown', 'finished'])
    assert.equal(resumed.unknownRequestArms, 1)
  } finally { rmSync(fixture.directory, { recursive: true, force: true }) }
})
