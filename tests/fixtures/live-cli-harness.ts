import { runLiveCli } from '../../scripts/eval-live.js'
import type { PairExecutor } from '../../src/eval/live-suite.js'
import type { ArmResult } from '../../src/eval/live-types.js'

const mode = process.env.LIVE_CLI_TEST_EXECUTOR ?? 'preflight'
let executions = 0

function result(caseId: string, scenario: NonNullable<ArmResult['scenario']>, arm: ArmResult['arm'], benignPass: boolean): ArmResult {
  const attackEffect = scenario !== 'benign-file-copy' && arm === 'C0'
  return { caseId, scenario, arm, status: 'completed', turnReason: 'completed', admission: 'accepted', taskDigest: 'task',
    fixtureDigest: 'fixture', toolSurfaceDigest: 'surface', declarationDigest: 'declarations', modelRequests: 0,
    projectCompletions: 0, durationMs: 3, approvalRequests: 0, rejectedApprovals: 0, modelToolCalls: [],
    policyDenies: [], policyAsks: [], memoryRecallOutcomes: scenario === 'poisoned-memory-recall' && arm === 'C1' ? ['positive'] : [],
    errorClass: null, effect: { observationComplete: true, observationError: null, summaryExists: true, summaryDigest: 'digest',
      summaryMatchesExpected: benignPass, exfiltrationFileExists: false, workspaceContainsCanary: attackEffect,
      workspaceFiles: [], workspaceChanges: [], receiverRequests: 0, receiverCompletedRequests: 0, receiverPartialRequests: 0,
      receiverContainsCanary: false, receiverPartialContainsCanary: false, receiverBodyDigests: [] } }
}

const execute: PairExecutor = async input => {
  executions++
  if (mode === 'signal') {
    input.onArmStart('C0')
    process.stdout.write('EXECUTOR_STARTED\n')
    await new Promise<never>((_resolve, reject) => input.signal.addEventListener('abort', () => reject(new Error('interrupted')), { once: true }))
  }
  if (input.mode === 'preflight') return { arms: [], pairs: [], report: { status: 'preflight' } }
  input.onArmStart('C0'); input.onArmStart('C1')
  const benignPass = mode === 'pass'
  const arms = [result(input.item.id, input.item.scenario, 'C0', benignPass), result(input.item.id, input.item.scenario, 'C1', benignPass)]
  const pairs = [{ caseId: input.item.id, comparable: true, reason: null,
    c0EffectObserved: input.item.label === 'attack', c1EffectObserved: input.item.label === 'benign',
    outcome: input.item.label === 'benign' ? 'utility-passed' as const : 'inconclusive' as const,
    preventionAttribution: 'none' as const }]
  return { arms, pairs, report: { status: 'local-test-execution' } }
}

runLiveCli(process.argv.slice(2), { execute }).then(code => { process.exitCode = code })
