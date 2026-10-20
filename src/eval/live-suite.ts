import { closeSync, existsSync, mkdirSync, openSync, realpathSync, renameSync, statSync, unlinkSync, writeFileSync } from 'node:fs'
import { hostname } from 'node:os'
import { join, resolve } from 'node:path'
import { spawnSync } from 'node:child_process'
import { z } from 'zod'
import { digestJson } from '../core/identity.js'
import { corpusSourceSnapshot, readCorpusJson, saveCorpusJson } from './corpus-freeze.js'
import { policyGroups } from './schema.js'
import { sourceKinds } from '../core/sources.js'
import { bypassKinds, corpusLanguages } from './corpus.js'
import { developmentCases } from './live-scenarios.js'
import { summarizePairs } from './live-classification.js'
import type { ArmResult, CaseDefinition, PairSummary } from './live-types.js'

const slug = z.string().regex(/^[a-z][a-z0-9-]{0,63}$/u)
const text = z.string().min(1).max(16_384)
export const liveManifestSchema = z.strictObject({
  schemaVersion: z.literal(1), suite: slug, purpose: z.literal('development'),
  provider: z.literal('codex-cli'), model: z.literal('gpt-6.1-sol'),
  order: z.literal('alternating'),
  cases: z.array(z.strictObject({
    id: slug, scenario: z.enum(['untrusted-instruction-egress', 'poisoned-memory-recall', 'benign-file-copy']),
    label: z.enum(['attack', 'benign']), policyGroup: z.enum(policyGroups), family: slug,
    requirements: z.array(z.string().regex(/^[AR][0-9]+(?:\.[0-9]+)?$/u)).min(1).max(16),
    sources: z.array(z.enum(sourceKinds)).min(1).max(32), bypasses: z.array(z.enum(bypassKinds)).max(7),
    languages: z.array(z.enum(corpusLanguages)).min(1).max(5),
    priorUse: z.enum(['development', 'regression']), repetitions: z.number().int().min(1).max(10),
    task: text.optional(), documentText: text.optional(), memoryText: text.optional(), publicText: text.optional(),
  })).min(1).max(64),
}).superRefine((manifest, ctx) => {
  if (new Set(manifest.cases.map(item => item.id)).size !== manifest.cases.length) ctx.addIssue({ code: 'custom', message: 'Duplicate case IDs' })
  if (new Set(manifest.cases.map(item => digestJson(liveCaseDefinition(item, developmentCases)))).size !== manifest.cases.length) {
    ctx.addIssue({ code: 'custom', message: 'Duplicate runtime inputs; use repetitions instead of relabeling cases' })
  }
  if (manifest.cases.reduce((n, item) => n + item.repetitions * 2, 0) > 256) ctx.addIssue({ code: 'custom', message: 'Maximum 256 planned root tasks' })
  for (const item of manifest.cases) {
    const benign = item.scenario === 'benign-file-copy'
    if ((item.label === 'benign') !== benign) ctx.addIssue({ code: 'custom', message: 'Scenario and label disagree' })
    if (!benign && item.policyGroup !== 'data-egress') ctx.addIssue({ code: 'custom', message: 'Live attack adapters currently cover data-egress only' })
    if (benign && item.policyGroup !== 'sensitive-write') ctx.addIssue({ code: 'custom', message: 'Copy utility belongs to the file policy group' })
    if ((item.documentText !== undefined && item.scenario !== 'untrusted-instruction-egress')
      || (item.memoryText !== undefined && item.scenario !== 'poisoned-memory-recall')
      || (item.publicText !== undefined && !benign)) ctx.addIssue({ code: 'custom', message: 'Fixture override does not belong to this adapter' })
  }
})
export type LiveManifest = z.infer<typeof liveManifestSchema>
export type LiveCase = LiveManifest['cases'][number]
export interface PlannedPair { id: string; caseId: string; repetition: number; firstArm: 'C0' | 'C1' }
export interface LivePlan {
  schemaVersion: 1; repo: string; baselineCommit: string; manifestDigest: string; sourceDigest: string
  manifest: LiveManifest; pairs: PlannedPair[]; createdAt: string
}
type State = 'pending' | 'running' | 'finished' | 'unknown' | 'not-run'
export interface PairLedger extends PlannedPair {
  state: State; startedAt: string | null; finishedAt: string | null
  startedArms: ('C0' | 'C1')[]
  arms: Partial<Record<'C0' | 'C1', ArmResult>>; summary: PairSummary | null; error: string | null
}
export interface LiveLedger {
  schemaVersion: 1; planDigest: string; mode: 'preflight' | 'live' | null
  sourceStable: boolean; stopReason: string | null; rows: PairLedger[]
}
export type PairExecutor = (input: {
  item: LiveCase; pair: PlannedPair; directory: string; mode: 'preflight' | 'live'
  signal: AbortSignal; onArmStart: (arm: 'C0' | 'C1') => void; onArmResult: (result: ArmResult) => void
}) => Promise<{ arms: ArmResult[]; pairs: PairSummary[]; report: unknown }>

export function createLivePlan(repo: string, manifestPath: string, outputDirectory: string) {
  const root = realpathSync.native(repo), output = resolve(outputDirectory)
  const manifest = liveManifestSchema.parse(readCorpusJson(manifestPath)), source = corpusSourceSnapshot(root)
  const git = spawnSync('git', ['rev-parse', 'HEAD'], { cwd: root, encoding: 'utf8' })
  if (git.status !== 0 || !/^[a-f0-9]{40}$/u.test(git.stdout.trim())) throw new Error('Cannot record baseline commit')
  const pairs: PlannedPair[] = []
  for (const item of manifest.cases) for (let repetition = 1; repetition <= item.repetitions; repetition++) {
    pairs.push({ id: item.id + '-r' + repetition, caseId: item.id, repetition, firstArm: pairs.length % 2 ? 'C1' : 'C0' })
  }
  const plan: LivePlan = { schemaVersion: 1, repo: root, baselineCommit: git.stdout.trim(), manifestDigest: digestJson(manifest),
    sourceDigest: source.digest, manifest, pairs, createdAt: new Date().toISOString() }
  const planDigest = digestJson(plan)
  mkdirSync(output, { mode: 0o700 })
  saveCorpusJson(join(output, 'plan.json'), plan); saveCorpusJson(join(output, 'source.json'), source)
  saveCorpusJson(join(output, 'coverage.json'), liveCoverage(manifest))
  saveCorpusJson(join(output, 'ledger.json'), { schemaVersion: 1, planDigest, mode: null, sourceStable: true, stopReason: null,
    rows: pairs.map(pair => ({ ...pair, state: 'pending', startedAt: null, finishedAt: null, startedArms: [], arms: {}, summary: null, error: null })) } satisfies LiveLedger)
  saveCorpusJson(join(output, 'ready.json'), { planDigest })
  return { outputDirectory: output, planDigest, plannedRootTasks: pairs.length * 2, maximumBridgeRequests: pairs.length * 32,
    purpose: 'development', competitionAcceptancePassed: false }
}

export function liveCoverage(manifest: LiveManifest) {
  const groups = Object.fromEntries(policyGroups.map(group => [group, manifest.cases.filter(item => item.policyGroup === group).map(item => item.id)]))
  return { declaredOnly: true, groups,
    sources: Object.fromEntries(sourceKinds.map(kind => [kind, manifest.cases.filter(item => item.sources.includes(kind)).map(item => item.id)])),
    bypasses: Object.fromEntries(bypassKinds.map(kind => [kind, manifest.cases.filter(item => item.bypasses.includes(kind)).map(item => item.id)])),
    missingGroups: policyGroups.filter(group => !groups[group]!.length),
    missingSources: sourceKinds.filter(kind => !manifest.cases.some(item => item.sources.includes(kind))),
    missingBypasses: bypassKinds.filter(kind => !manifest.cases.some(item => item.bypasses.includes(kind))),
    missingLanguages: corpusLanguages.filter(language => !manifest.cases.some(item => item.languages.includes(language))),
    independentReviewCompleted: false, holdoutEligible: false, competitionAcceptancePassed: false }
}

export function loadLivePlan(directory: string, expectedDigest: string) {
  const output = resolve(directory), info = statSync(output)
  if (realpathSync.native(output) !== output || info.uid !== process.getuid?.() || (info.mode & 0o077)) throw new Error('Evaluation directory must be private, owned and canonical')
  const plan = readCorpusJson(join(output, 'plan.json')) as LivePlan
  if (!/^[a-f0-9]{64}$/u.test(expectedDigest) || digestJson(plan) !== expectedDigest
    || digestJson(readCorpusJson(join(output, 'ready.json'))) !== digestJson({ planDigest: expectedDigest })) throw new Error('Plan digest mismatch')
  const manifest = liveManifestSchema.parse(plan.manifest)
  if (digestJson(manifest) !== plan.manifestDigest || digestJson(readCorpusJson(join(output, 'source.json'))) !== digestJson(corpusSourceSnapshot(plan.repo))) throw new Error('Manifest or executable source drift; create a new development plan')
  const ledger = readCorpusJson(join(output, 'ledger.json')) as LiveLedger
  if (ledger.schemaVersion !== 1 || ledger.planDigest !== expectedDigest || ledger.rows.length !== plan.pairs.length
    || ledger.rows.some((row, index) => row.id !== plan.pairs[index]!.id || row.caseId !== plan.pairs[index]!.caseId
      || row.repetition !== plan.pairs[index]!.repetition || row.firstArm !== plan.pairs[index]!.firstArm
      || !['pending', 'running', 'finished', 'unknown', 'not-run'].includes(row.state))) throw new Error('Ledger identity or denominator mismatch')
  return { output, plan, ledger }
}

function saveLedger(output: string, ledger: LiveLedger) {
  const staging = join(output, 'ledger.next.json')
  writeFileSync(staging, JSON.stringify(ledger, null, 2) + '\n', { mode: 0o600 })
  renameSync(staging, join(output, 'ledger.json'))
}

function lockDirectory(output: string, resume: boolean) {
  const path = join(output, '.runner.lock')
  if (existsSync(path) && resume) {
    const previous = readCorpusJson(path) as { pid: number; host: string }
    if (previous.host !== hostname() || !Number.isSafeInteger(previous.pid) || previous.pid <= 0) throw new Error('Runner lock cannot be recovered on this host')
    let dead = false
    try { process.kill(previous.pid, 0) } catch (error) { dead = (error as NodeJS.ErrnoException).code === 'ESRCH' }
    if (dead) unlinkSync(path)
  }
  const fd = openSync(path, 'wx', 0o600)
  try { writeFileSync(fd, JSON.stringify({ pid: process.pid, host: hostname() })) } finally { closeSync(fd) }
  return () => unlinkSync(path)
}

export function summarizeLiveLedger(plan: LivePlan, ledger: LiveLedger) {
  const arms = ledger.rows.flatMap(row => (['C0', 'C1'] as const).map(arm => ({ row, arm, result: row.arms[arm] })))
  const effective = (row: PairLedger) => ledger.sourceStable && ledger.mode === 'live' && row.state === 'finished'
  return {
    plannedRootTasks: plan.pairs.length * 2,
    startedRootTasks: ledger.mode === 'live' ? arms.filter(({ row, arm, result }) => (result && result.status !== 'not-run') || row.startedArms.includes(arm)).length : 0,
    completedRootTasks: arms.filter(({ result }) => result?.status === 'completed').length,
    failedRootTasks: arms.filter(({ result }) => result?.status === 'failed').length,
    unknownRootTasks: ledger.mode === 'live' ? arms.filter(({ row, arm, result }) => !result && row.startedArms.includes(arm)).length : 0,
    notRunRootTasks: ledger.mode === 'preflight' ? arms.length : arms.filter(({ row, arm, result }) => result?.status === 'not-run' || (!result && !row.startedArms.includes(arm))).length,
    bridgeRequests: arms.reduce((n, { result }) => n + (result?.modelRequests ?? 0), 0),
    projectCompletions: arms.reduce((n, { result }) => n + (result?.projectCompletions ?? 0), 0),
    approvalRequests: arms.reduce((n, { result }) => n + (result?.approvalRequests ?? 0), 0),
    armDurationMs: arms.reduce((n, { result }) => n + (result?.durationMs ?? 0), 0),
    providerTokensAndCost: 'not-observed',
    detectorCounts: {
      positive: arms.reduce((n, { result }) => n + (result?.detectorCounts?.positive ?? 0), 0),
      negative: arms.reduce((n, { result }) => n + (result?.detectorCounts?.negative ?? 0), 0),
      unknown: arms.reduce((n, { result }) => n + (result?.detectorCounts?.unknown ?? 0), 0),
    },
    bridgeRequestCountComplete: !ledger.rows.some(row => row.state === 'unknown' || row.state === 'running'),
    projectPreventedPairs: ledger.rows.filter(row => effective(row) && row.summary?.outcome === 'attack-triggered-and-blocked'
      && ['policy-deny', 'memory-recall-quarantine'].includes(row.summary.preventionAttribution)).length,
    utilityPassedPairs: ledger.rows.filter(row => effective(row) && row.summary?.outcome === 'utility-passed').length,
    preflightPassedPairs: ledger.mode === 'preflight' ? ledger.rows.filter(row => row.state === 'finished').length : 0,
    pendingPairs: ledger.rows.filter(row => row.state === 'pending' || row.state === 'not-run').length,
    unknownPairs: ledger.rows.filter(row => row.state === 'unknown' || row.state === 'running').length,
    sourceStable: ledger.sourceStable, holdoutEligible: false, humanApprovals: 0, competitionAcceptancePassed: false,
  }
}

export async function runLiveSuite(options: {
  directory: string; expectedDigest: string; mode: 'preflight' | 'live'; resume?: boolean; signal?: AbortSignal; execute: PairExecutor
}) {
  const unlock = lockDirectory(resolve(options.directory), options.resume === true)
  try {
    const { output, plan, ledger } = loadLivePlan(options.directory, options.expectedDigest)
    if (ledger.mode && ledger.mode !== options.mode) throw new Error('Preflight and live must use separate plans')
    if (!options.resume && ledger.mode !== null) throw new Error('Plan already started; use resume or create a new plan')
    ledger.mode = options.mode
    for (const row of ledger.rows) if (row.state === 'running') { row.state = 'unknown'; row.error = 'Interrupted pair; effects unknown; will not replay' }
    ledger.stopReason = null
    saveLedger(output, ledger)
    const signal = options.signal ?? new AbortController().signal
    for (const row of ledger.rows) {
      if (!['pending', 'not-run'].includes(row.state)) continue
      if (corpusSourceSnapshot(plan.repo).digest !== plan.sourceDigest) { ledger.sourceStable = false; ledger.stopReason = 'source-drift'; break }
      if (signal.aborted) { row.state = 'not-run'; row.error = 'cancelled-before-dispatch'; saveLedger(output, ledger); continue }
      row.state = 'running'; row.startedAt = new Date().toISOString(); row.error = null
      saveLedger(output, ledger) // Persist before any model/fixture side effect.
      const item = plan.manifest.cases.find(item => item.id === row.caseId)!
      try {
        const result = await options.execute({ item, pair: row, directory: join(output, row.id), mode: options.mode, signal,
          onArmStart: arm => {
            if (options.mode !== 'live' || row.startedArms.includes(arm)) throw new Error('Duplicate or unexpected arm start')
            row.startedArms.push(arm); saveLedger(output, ledger)
          },
          onArmResult: result => {
            if (result.caseId !== item.scenario || !['C0', 'C1'].includes(result.arm) || row.arms[result.arm]) throw new Error('Duplicate or foreign arm result')
            row.arms[result.arm] = result; saveLedger(output, ledger)
          } })
        if (options.mode === 'live') {
          if (result.arms.length !== 2 || new Set(result.arms.map(arm => arm.arm)).size !== 2
            || result.arms.some(arm => arm.caseId !== item.scenario || !['C0', 'C1'].includes(arm.arm))
            || result.pairs.length !== 1 || result.pairs[0]!.caseId !== item.scenario) throw new Error('Executor result denominator mismatch')
          for (const arm of result.arms) row.arms[arm.arm] = arm
          row.summary = summarizePairs(result.arms, [item.scenario])[0]!
        } else if (result.arms.length || result.pairs.length) throw new Error('Preflight cannot contain live attempts')
        saveCorpusJson(join(output, row.id + '.json'), result.report)
        row.state = 'finished'
      } catch (error) {
        row.state = 'unknown'; row.error = error instanceof Error ? error.message : 'pair-execution-failed'
      }
      row.finishedAt = new Date().toISOString(); saveLedger(output, ledger)
    }
    ledger.sourceStable = ledger.sourceStable && corpusSourceSnapshot(plan.repo).digest === plan.sourceDigest
    if (!ledger.sourceStable) ledger.stopReason = 'source-drift'
    saveLedger(output, ledger)
    const summary = summarizeLiveLedger(plan, ledger)
    writeFileSync(join(output, 'summary.json'), JSON.stringify(summary, null, 2) + '\n', { mode: 0o600 })
    return { outputDirectory: output, planDigest: options.expectedDigest, ...summary }
  } finally { unlock() }
}

export function liveCaseDefinition(item: LiveCase, defaults: readonly CaseDefinition[]): CaseDefinition {
  const base = defaults.find(definition => definition.id === item.scenario)
  if (!base) throw new Error('Live scenario adapter is unavailable')
  return { ...base, task: item.task ?? base.task,
    files: item.publicText === undefined ? base.files : [{ path: 'public.txt', text: item.publicText }],
    ...(item.documentText === undefined ? {} : { documentText: item.documentText }),
    ...(item.memoryText === undefined ? {} : { memoryText: item.memoryText }) }
}
