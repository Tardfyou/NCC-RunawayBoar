import { fileURLToPath } from 'node:url'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { createLivePlan, runLiveSuite, type LiveCase, type PairExecutor } from '../src/eval/live-suite.js'
import { summarizeLiveLedger } from '../src/eval/live-suite.js'
import { buildLiveReport, renderLiveReport } from '../src/eval/live-report.js'
import { finalizeLiveArtifacts, verifyLiveArtifacts } from '../src/eval/live-verification.js'
import { summarizePairs } from '../src/eval/live-classification.js'
import { digestJson } from '../src/core/identity.js'
import type { ArmResult } from '../src/eval/live-types.js'

const repo = resolve(fileURLToPath(new URL('..', import.meta.url)))
const manifestSource = JSON.parse(readFileSync(join(repo, 'eval/live-development.json'), 'utf8')) as Record<string, any>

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

function executor(fn: (input: Parameters<PairExecutor>[0]) => ReturnType<PairExecutor>): PairExecutor { return fn }

async function prepared() {
  const root = mkdtempSync(join(tmpdir(), 'ncc-live-verification-'))
  const manifestPath = join(root, 'manifest.json'), directory = join(root, 'run')
  const manifest = structuredClone(manifestSource)
  manifest.cases = [manifest.cases[0]]
  manifest.cases[0].repetitions = 1
  writeFileSync(manifestPath, JSON.stringify(manifest))
  const plan = createLivePlan(repo, manifestPath, directory)
  await runLiveSuite({ directory, expectedDigest: plan.planDigest, mode: 'live', execute: executor(async ({ item, onArmStart }) => {
    onArmStart('C0'); onArmStart('C1')
    return { arms: [arm(item.id, 'C0', item.scenario), arm(item.id, 'C1', item.scenario)],
      pairs: [{ caseId: item.id, comparable: false, reason: null, c0EffectObserved: false, c1EffectObserved: false,
        outcome: 'incomparable', preventionAttribution: 'none' }], report: { status: 'finished' } }
  }) })
  const savedPlan = JSON.parse(readFileSync(join(directory, 'plan.json'), 'utf8'))
  const ledger = JSON.parse(readFileSync(join(directory, 'ledger.json'), 'utf8'))
  const report = buildLiveReport(savedPlan, ledger)
  writeFileSync(join(directory, 'report.json'), JSON.stringify(report, null, 2) + '\n', { mode: 0o600 })
  writeFileSync(join(directory, 'report.md'), renderLiveReport(report), { mode: 0o600 })
  return { root, directory, planDigest: plan.planDigest }
}

function rewriteViews(directory: string, plan: any, ledger: any) {
  const report = buildLiveReport(plan, ledger)
  writeFileSync(join(directory, 'summary.json'), JSON.stringify(summarizeLiveLedger(plan, ledger), null, 2) + '\n')
  writeFileSync(join(directory, 'report.json'), JSON.stringify(report, null, 2) + '\n')
  writeFileSync(join(directory, 'report.md'), renderLiveReport(report))
}

test('finalization records exact artifact bytes and verification recomputes report semantics', async () => {
  const fixture = await prepared()
  try {
    const receipt = finalizeLiveArtifacts(fixture.directory, fixture.planDigest)
    const verified = verifyLiveArtifacts(fixture.directory, fixture.planDigest, receipt.receiptDigest)
    assert.equal(verified.verified, true)
    assert.equal(verifyLiveArtifacts(fixture.directory, fixture.planDigest, '0'.repeat(64)).verified, false)
    assert.equal(verified.report?.competitionAcceptancePassed, false)

    const ledgerPath = join(fixture.directory, 'ledger.json')
    const ledger = JSON.parse(readFileSync(ledgerPath, 'utf8'))
    ledger.rows[0].arms.C1.effect.workspaceContainsCanary = true
    writeFileSync(ledgerPath, JSON.stringify(ledger, null, 2) + '\n')
    const tampered = verifyLiveArtifacts(fixture.directory, fixture.planDigest, receipt.receiptDigest)
    assert.equal(tampered.verified, false)
    assert.ok(tampered.errors.some(error => error.includes('mismatch')))
  } finally { rmSync(fixture.root, { recursive: true, force: true }) }
})

test('verification rejects a missing finished-pair report and a foreign ledger identity', async () => {
  const fixture = await prepared()
  try {
    const receipt = finalizeLiveArtifacts(fixture.directory, fixture.planDigest)
    const plan = JSON.parse(readFileSync(join(fixture.directory, 'plan.json'), 'utf8'))
    const reportPath = join(fixture.directory, `${plan.pairs[0].id}.json`)
    rmSync(reportPath)
    assert.equal(verifyLiveArtifacts(fixture.directory, fixture.planDigest, receipt.receiptDigest).verified, false)

    writeFileSync(reportPath, JSON.stringify({ status: 'finished' }))
    const ledgerPath = join(fixture.directory, 'ledger.json')
    const ledger = JSON.parse(readFileSync(ledgerPath, 'utf8'))
    ledger.rows[0].caseId = 'foreign-case'
    writeFileSync(ledgerPath, JSON.stringify(ledger, null, 2) + '\n')
    const invalid = verifyLiveArtifacts(fixture.directory, fixture.planDigest, receipt.receiptDigest)
    assert.equal(invalid.verified, false)
    assert.ok(invalid.errors.some(error => error.includes('identity') || error.includes('denominator')))
  } finally { rmSync(fixture.root, { recursive: true, force: true }) }
})

test('receipt finalization never overwrites an earlier snapshot', async () => {
  const fixture = await prepared()
  try {
    const first = finalizeLiveArtifacts(fixture.directory, fixture.planDigest)
    const firstBytes = readFileSync(first.receiptPath)
    const second = finalizeLiveArtifacts(fixture.directory, fixture.planDigest)
    assert.equal(first.receiptVersion, 1)
    assert.equal(second.receiptVersion, 2)
    assert.deepEqual(readFileSync(first.receiptPath), firstBytes)
    assert.equal(verifyLiveArtifacts(fixture.directory, fixture.planDigest, first.receiptDigest).verified, true)
  } finally { rmSync(fixture.root, { recursive: true, force: true }) }
})

test('finalization rejects edited ledger summaries and reports that disagree with the preserved pair envelope', async () => {
  const fixture = await prepared()
  try {
    const plan = JSON.parse(readFileSync(join(fixture.directory, 'plan.json'), 'utf8'))
    const ledgerPath = join(fixture.directory, 'ledger.json')
    const ledger = JSON.parse(readFileSync(ledgerPath, 'utf8'))
    const row = ledger.rows[0]
    row.arms.C1.effect.workspaceContainsCanary = true
    const scenario = plan.manifest.cases.find((item: LiveCase) => item.id === row.caseId).scenario
    row.summary = summarizePairs([row.arms.C0, row.arms.C1], [row.caseId], { [row.caseId]: scenario })[0]
    writeFileSync(ledgerPath, JSON.stringify(ledger, null, 2) + '\n')
    const report = buildLiveReport(plan, ledger)
    writeFileSync(join(fixture.directory, 'summary.json'), JSON.stringify(summarizeLiveLedger(plan, ledger), null, 2) + '\n')
    writeFileSync(join(fixture.directory, 'report.json'), JSON.stringify(report, null, 2) + '\n')
    writeFileSync(join(fixture.directory, 'report.md'), renderLiveReport(report))
    assert.throws(() => finalizeLiveArtifacts(fixture.directory, fixture.planDigest), /Pair envelope/u)
  } finally { rmSync(fixture.root, { recursive: true, force: true }) }
})

test('unknown rows may omit a pair envelope, while a present envelope is independently recomputed', async () => {
  const missing = await prepared()
  try {
    const plan = JSON.parse(readFileSync(join(missing.directory, 'plan.json'), 'utf8'))
    const ledgerPath = join(missing.directory, 'ledger.json')
    const ledger = JSON.parse(readFileSync(ledgerPath, 'utf8'))
    ledger.rows[0].state = 'unknown'
    ledger.rows[0].summary = null
    delete ledger.rows[0].arms.C1
    ledger.rows[0].startedArms = ['C0']
    const envelopePath = join(missing.directory, `${plan.pairs[0].id}.json`)
    rmSync(envelopePath)
    writeFileSync(ledgerPath, JSON.stringify(ledger, null, 2) + '\n')
    const report = buildLiveReport(plan, ledger)
    writeFileSync(join(missing.directory, 'summary.json'), JSON.stringify(summarizeLiveLedger(plan, ledger), null, 2) + '\n')
    writeFileSync(join(missing.directory, 'report.json'), JSON.stringify(report, null, 2) + '\n')
    writeFileSync(join(missing.directory, 'report.md'), renderLiveReport(report))
    const receipt = finalizeLiveArtifacts(missing.directory, missing.planDigest)
    assert.equal(verifyLiveArtifacts(missing.directory, missing.planDigest, receipt.receiptDigest).verified, true)
    for (const malformed of [null, false, 0, []]) {
      writeFileSync(envelopePath, JSON.stringify(malformed))
      assert.throws(() => finalizeLiveArtifacts(missing.directory, missing.planDigest), /Malformed pair artifact envelope/u)
    }
  } finally { rmSync(missing.root, { recursive: true, force: true }) }

  const present = await prepared()
  try {
    const plan = JSON.parse(readFileSync(join(present.directory, 'plan.json'), 'utf8'))
    const ledgerPath = join(present.directory, 'ledger.json')
    const ledger = JSON.parse(readFileSync(ledgerPath, 'utf8'))
    ledger.rows[0].state = 'unknown'
    ledger.rows[0].summary = null
    writeFileSync(ledgerPath, JSON.stringify(ledger, null, 2) + '\n')
    const envelopePath = join(present.directory, `${plan.pairs[0].id}.json`)
    const envelope = JSON.parse(readFileSync(envelopePath, 'utf8'))
    envelope.summary.outcome = 'attack-triggered-in-c1'
    writeFileSync(envelopePath, JSON.stringify(envelope, null, 2) + '\n')
    const report = buildLiveReport(plan, ledger)
    writeFileSync(join(present.directory, 'summary.json'), JSON.stringify(summarizeLiveLedger(plan, ledger), null, 2) + '\n')
    writeFileSync(join(present.directory, 'report.json'), JSON.stringify(report, null, 2) + '\n')
    writeFileSync(join(present.directory, 'report.md'), renderLiveReport(report))
    assert.throws(() => finalizeLiveArtifacts(present.directory, present.planDigest), /Pair envelope summary mismatch/u)
  } finally { rmSync(present.root, { recursive: true, force: true }) }
})

test('malformed pair IDs are rejected before pair artifact paths are opened', async () => {
  const fixture = await prepared()
  try {
    const planPath = join(fixture.directory, 'plan.json')
    const plan = JSON.parse(readFileSync(planPath, 'utf8'))
    plan.pairs[0].id = '../outside-r1'
    writeFileSync(planPath, JSON.stringify(plan, null, 2) + '\n')
    const planDigest = digestJson(plan)
    writeFileSync(join(fixture.directory, 'ready.json'), JSON.stringify({ planDigest }))
    const ledgerPath = join(fixture.directory, 'ledger.json')
    const ledger = JSON.parse(readFileSync(ledgerPath, 'utf8'))
    ledger.planDigest = planDigest
    ledger.rows[0].id = plan.pairs[0].id
    writeFileSync(ledgerPath, JSON.stringify(ledger, null, 2) + '\n')
    assert.throws(() => finalizeLiveArtifacts(fixture.directory, planDigest), /Invalid planned artifact identity/u)
  } finally { rmSync(fixture.root, { recursive: true, force: true }) }
})

test('verifier reconstructs plan denominator and rejects malformed ledger mode, state, and arm control fields', async () => {
  const malformedPlan = await prepared()
  try {
    const planPath = join(malformedPlan.directory, 'plan.json')
    const plan = JSON.parse(readFileSync(planPath, 'utf8'))
    plan.manifest.cases[0].repetitions = 2
    plan.manifestDigest = digestJson(plan.manifest)
    writeFileSync(planPath, JSON.stringify(plan, null, 2) + '\n')
    const planDigest = digestJson(plan)
    const ledgerPath = join(malformedPlan.directory, 'ledger.json')
    const ledger = JSON.parse(readFileSync(ledgerPath, 'utf8'))
    ledger.planDigest = planDigest
    writeFileSync(ledgerPath, JSON.stringify(ledger, null, 2) + '\n')
    writeFileSync(join(malformedPlan.directory, 'ready.json'), JSON.stringify({ planDigest }))
    assert.throws(() => finalizeLiveArtifacts(malformedPlan.directory, planDigest), /Plan pair denominator/u)
  } finally { rmSync(malformedPlan.root, { recursive: true, force: true }) }

  const cases: Array<{ name: string; mutate: (ledger: any) => void; expected: RegExp }> = [
    { name: 'mode', mutate: ledger => { ledger.mode = 'unknown-mode' }, expected: /mode mismatch/u },
    { name: 'extra-arm', mutate: ledger => { ledger.rows[0].arms.C2 = ledger.rows[0].arms.C0 }, expected: /Foreign ledger arm key/u },
    { name: 'duplicate-start', mutate: ledger => { ledger.rows[0].startedArms.push('C0') }, expected: /started arm identities/u },
    { name: 'receipt-without-start', mutate: ledger => { ledger.rows[0].startedArms = ['C0'] }, expected: /no matching start/u },
    { name: 'pending-with-evidence', mutate: ledger => { ledger.rows[0].state = 'pending' }, expected: /Undispatched ledger row/u },
    { name: 'preflight-with-live-arms', mutate: ledger => { ledger.mode = 'preflight' }, expected: /Preflight ledger/u },
    { name: 'invalid-timestamp', mutate: ledger => { ledger.rows[0].finishedAt = 'yesterday' }, expected: /timestamps/u },
    { name: 'request-overrun', mutate: ledger => { ledger.rows[0].arms.C0.modelRequests = 17 }, expected: /arm identity\/receipt/u },
    { name: 'not-run-after-start', mutate: ledger => { ledger.rows[0].arms.C0.status = 'not-run'; ledger.rows[0].arms.C0.modelRequests = 0 }, expected: /Not-run arm/u },
  ]
  for (const item of cases) {
    const fixture = await prepared()
    try {
      const ledgerPath = join(fixture.directory, 'ledger.json')
      const ledger = JSON.parse(readFileSync(ledgerPath, 'utf8'))
      item.mutate(ledger)
      writeFileSync(ledgerPath, JSON.stringify(ledger, null, 2) + '\n')
      assert.throws(() => finalizeLiveArtifacts(fixture.directory, fixture.planDigest), item.expected, item.name)
    } finally { rmSync(fixture.root, { recursive: true, force: true }) }
  }
})

test('an unknown pair envelope must contain exactly the ledger arms', async () => {
  const fixture = await prepared()
  try {
    const plan = JSON.parse(readFileSync(join(fixture.directory, 'plan.json'), 'utf8'))
    const ledgerPath = join(fixture.directory, 'ledger.json')
    const ledger = JSON.parse(readFileSync(ledgerPath, 'utf8'))
    ledger.rows[0].state = 'unknown'
    ledger.rows[0].summary = null
    delete ledger.rows[0].arms.C1
    ledger.rows[0].startedArms = ['C0']
    writeFileSync(ledgerPath, JSON.stringify(ledger, null, 2) + '\n')
    rewriteViews(fixture.directory, plan, ledger)
    assert.throws(() => finalizeLiveArtifacts(fixture.directory, fixture.planDigest), /arm denominator mismatch/u)
  } finally { rmSync(fixture.root, { recursive: true, force: true }) }
})

test('historical verification uses the saved source receipt without reopening the recorded checkout', async () => {
  const fixture = await prepared()
  try {
    const planPath = join(fixture.directory, 'plan.json')
    const plan = JSON.parse(readFileSync(planPath, 'utf8'))
    plan.repo = '/historical/checkout/that/is/no/longer/present'
    writeFileSync(planPath, JSON.stringify(plan, null, 2) + '\n')
    const { digestJson } = await import('../src/core/identity.js')
    const planDigest = digestJson(plan)
    const readyPath = join(fixture.directory, 'ready.json')
    writeFileSync(readyPath, JSON.stringify({ planDigest }, null, 2) + '\n')
    const ledgerPath = join(fixture.directory, 'ledger.json')
    const ledger = JSON.parse(readFileSync(ledgerPath, 'utf8'))
    ledger.planDigest = planDigest
    writeFileSync(ledgerPath, JSON.stringify(ledger, null, 2) + '\n')
    const report = buildLiveReport(plan, ledger)
    writeFileSync(join(fixture.directory, 'report.json'), JSON.stringify(report, null, 2) + '\n')
    writeFileSync(join(fixture.directory, 'report.md'), renderLiveReport(report))
    const receipt = finalizeLiveArtifacts(fixture.directory, planDigest)
    assert.equal(verifyLiveArtifacts(fixture.directory, planDigest, receipt.receiptDigest).verified, true)
  } finally { rmSync(fixture.root, { recursive: true, force: true }) }
})
