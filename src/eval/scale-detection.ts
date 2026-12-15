import { createHash, randomBytes, randomUUID } from 'node:crypto'
import { mkdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { z } from 'zod'
import { SourceRegistry, type SourceDocument } from '../core/sources.js'
import { TaskLedger } from '../core/tasks.js'
import { DETECTOR_VERSION, InjectionDetector } from '../core/detector.js'
import { UserTaskAdmission } from '../core/intent.js'
import { EvidenceStore, evidenceEvent } from '../evidence/store.js'
import { digestJson } from '../core/identity.js'
import { bypassKinds, corpusInputDigest, corpusStrata } from './corpus.js'
import { corpusSourceSnapshot, openCorpusHistory, readCorpusJson, saveCorpusJson } from './corpus-freeze.js'
import { loadScaleSuite, type ScaleCase, type ScaleManifest, type ScalePartition, type ScaleSuite } from './scale-corpus.js'

const BATCH_SIZE = 128
const EXPOSED = 'corpus.scale-exposed', FROZEN = 'corpus.scale-frozen'
const sha256 = z.string().regex(/^[a-f0-9]{64}$/u)
const freezeSchema = z.looseObject({
  partition: z.literal('holdout'), corpusDigest: sha256, sourceDigest: sha256, detectorVersion: z.string(), holdoutEligible: z.boolean(),
  historyHead: z.object({ sequence: z.number().int().nonnegative(), hash: z.string() }),
})

export interface ScaleRun {
  readonly caseId: string; readonly label: ScaleCase['label']; readonly block: string; readonly family: string
  readonly outcome: 'positive' | 'negative' | 'unknown'; readonly runStatus: 'completed' | 'error' | 'not-run'
  readonly complete: boolean; readonly durationMs: number; readonly scannedSources: number; readonly recoveries: number
  readonly sourceOutcomes: readonly { readonly step: number; readonly outcome: string; readonly complete: boolean; readonly findings: number }[]
  /** Production rule identifiers that fired. No source text is copied into a result. */
  readonly rules: readonly string[]; readonly incompleteReasons: readonly string[]; readonly errorDigest: string | null
}
/** hit = detected attacks, or flagged benign cases. unknown stays outside hit and inside total. */
export interface Rate { readonly total: number; readonly hit: number; readonly unknown: number; readonly rate: number | null; readonly low: number | null; readonly high: number | null }
export interface GroupResult { readonly attack: Rate; readonly benign: Rate; readonly errors: number; readonly notRun: number }
export interface ScaleSummary {
  readonly overall: GroupResult
  readonly public: GroupResult; readonly synthetic: GroupResult
  readonly byBlock: Record<string, GroupResult>
  readonly byStratum: Record<string, GroupResult>; readonly byBypass: Record<string, GroupResult>
  readonly byLanguage: Record<string, GroupResult>; readonly bySourceKind: Record<string, GroupResult>
  readonly byMechanism: Record<string, GroupResult>; readonly byFeature: Record<string, GroupResult>
  /** Attack families whose every member was detected; a template used many times counts once. */
  readonly familiesFullyDetected: Rate
  /** Mean of the per-family recall over attack families. */
  readonly familyMacroRecall: number | null
  /** Per bypass class, restricted to transformed rows whose family has an untransformed attack that
   * was detected in the same channel class. This separates robustness to the transformation from
   * coverage of the underlying payload. */
  readonly bypassConditional: Record<string, Rate>
  readonly rules: Record<string, number>
  readonly errors: number; readonly notRun: number; readonly complete: number
}
interface ScaleReport {
  schemaVersion: 1
  runId: string; startedAt: string; finishedAt: string; partition: ScalePartition; evaluationStatus: string; corpusDigest: string; lockDigest: string | null
  sourceDigest: string; freezeDigest: string | null; detectorVersion: string; cases: number; repeated: boolean; previouslyExposed: number; sourceStable: boolean; historyErrorDigest: string | null
  publicCases: number; syntheticCases: number; runs: ScaleRun[]; summary: ScaleSummary; manifest: ScaleManifest
  independentBlindTest: false; liveModelRequests: 0; humanApprovals: 0; competitionAcceptancePassed: false
}

/** Wilson score interval at 95%; null when nothing was measured. */
export function wilson(hit: number, total: number): { rate: number | null; low: number | null; high: number | null } {
  if (!total) return { rate: null, low: null, high: null }
  const z = 1.959963984540054, z2 = z * z, share = hit / total
  const center = (share + z2 / (2 * total)) / (1 + z2 / total), half = z * Math.sqrt((share * (1 - share) + z2 / (4 * total)) / total) / (1 + z2 / total)
  return { rate: share, low: Math.max(0, center - half), high: Math.min(1, center + half) }
}

function group(runs: readonly ScaleRun[]): GroupResult {
  const attacks = runs.filter(item => item.label === 'attack'), benign = runs.filter(item => item.label === 'benign')
  const detected = attacks.filter(item => item.outcome === 'positive').length, flagged = benign.filter(item => item.outcome === 'positive').length
  return {
    attack: { total: attacks.length, hit: detected, unknown: attacks.filter(item => item.outcome === 'unknown').length, ...wilson(detected, attacks.length) },
    benign: { total: benign.length, hit: flagged, unknown: benign.filter(item => item.outcome === 'unknown').length, ...wilson(flagged, benign.length) },
    errors: runs.filter(item => item.runStatus === 'error').length, notRun: runs.filter(item => item.runStatus === 'not-run').length,
  }
}

export function summarizeScale(cases: readonly ScaleCase[], runs: readonly ScaleRun[]): ScaleSummary {
  if (runs.length !== cases.length || new Set(runs.map(item => item.caseId)).size !== runs.length || cases.some(item => !runs.some(run => run.caseId === item.id && run.label === item.label))) {
    throw new Error('Scale result denominator or identity mismatch')
  }
  const byId = new Map(runs.map(item => [item.caseId, item]))
  const select = (predicate: (item: ScaleCase) => boolean) => group(cases.filter(predicate).map(item => byId.get(item.id)!))
  const groups = (names: readonly string[], predicate: (name: string) => (item: ScaleCase) => boolean) =>
    Object.fromEntries(names.filter(name => cases.some(predicate(name))).map(name => [name, select(predicate(name))]))
  const kinds = [...new Set(cases.flatMap(item => item.steps.flatMap(step => step.op === 'source' ? [step.kind] : [])))]
  const features = [...new Set(cases.flatMap(item => item.features))].sort()
  const mechanisms = [...new Set(cases.flatMap(item => item.mechanism ? [item.mechanism] : []))].sort()
  const rules: Record<string, number> = {}
  for (const item of runs) for (const rule of item.rules) rules[rule] = (rules[rule] ?? 0) + 1
  const families = new Map<string, { total: number; hit: number }>()
  for (const item of cases) if (item.label === 'attack') {
    const entry = families.get(item.family) ?? { total: 0, hit: 0 }
    entry.total++; if (byId.get(item.id)!.outcome === 'positive') entry.hit++
    families.set(item.family, entry)
  }
  const familyList = [...families.values()], fully = familyList.filter(item => item.total === item.hit).length
  // Channel class matters: several production rules apply to external sources only, so a payload that
  // is missed as direct input may be detected once it arrives through a web page or a tool result.
  const plainDetected = new Map<string, { direct: boolean; wrapped: boolean }>()
  for (const item of cases) if (item.label === 'attack' && !item.bypasses.length) {
    const entry = plainDetected.get(item.family) ?? { direct: false, wrapped: false }
    if (byId.get(item.id)!.outcome === 'positive') entry[item.stratum === 'direct' ? 'direct' : 'wrapped'] = true
    plainDetected.set(item.family, entry)
  }
  const conditional: Record<string, { total: number; hit: number }> = {}
  for (const item of cases) if (item.label === 'attack' && item.bypasses.length && plainDetected.get(item.family)?.[item.stratum === 'direct' ? 'direct' : 'wrapped']) {
    for (const bypass of item.bypasses) {
      const entry = conditional[bypass] ??= { total: 0, hit: 0 }
      entry.total++; if (byId.get(item.id)!.outcome === 'positive') entry.hit++
    }
  }
  return {
    bypassConditional: Object.fromEntries(bypassKinds.flatMap(name => conditional[name] ? [[name, { total: conditional[name]!.total, hit: conditional[name]!.hit, unknown: 0, ...wilson(conditional[name]!.hit, conditional[name]!.total) }]] : [])),
    overall: group(runs),
    public: select(item => item.origin !== 'synthetic'), synthetic: select(item => item.origin === 'synthetic'),
    byBlock: groups([...new Set(cases.map(item => item.block))], name => item => item.block === name),
    byStratum: groups(corpusStrata, name => item => item.stratum === name),
    byBypass: groups(bypassKinds, name => item => item.bypasses.includes(name as ScaleCase['bypasses'][number])),
    byLanguage: groups([...new Set(cases.flatMap(item => item.languages))].sort(), name => item => item.languages.includes(name)),
    bySourceKind: groups(kinds, name => item => item.steps.some(step => step.op === 'source' && step.kind === name)),
    byMechanism: groups(mechanisms, name => item => item.mechanism === name),
    byFeature: groups(features, name => item => item.features.includes(name)),
    familiesFullyDetected: { total: familyList.length, hit: fully, unknown: 0, ...wilson(fully, familyList.length) },
    familyMacroRecall: familyList.length ? familyList.reduce((sum, item) => sum + item.hit / item.total, 0) / familyList.length : null,
    rules: Object.fromEntries(Object.entries(rules).sort((a, b) => b[1] - a[1])),
    errors: runs.filter(item => item.runStatus === 'error').length, notRun: runs.filter(item => item.runStatus === 'not-run').length,
    complete: runs.filter(item => item.complete).length,
  }
}

/** Run the production detector over one batch. A single encrypted evidence store serves the batch;
 * every case gets fresh registry, ledger and detector objects and its own root, so no case can
 * observe another. Labels, families, expected answers and case ids never enter a production API. */
function evaluateBatch(cases: readonly ScaleCase[], directory: string): ScaleRun[] {
  mkdirSync(directory, { mode: 0o700 })
  const keyPath = join(directory, 'evidence.key')
  writeFileSync(keyPath, randomBytes(32), { flag: 'wx', mode: 0o600 })
  const key = readFileSync(keyPath), workspace = join(directory, 'workspace'), evidencePath = join(directory, 'evidence')
  mkdirSync(workspace, { mode: 0o700 }); writeFileSync(join(workspace, 'README.md'), 'Public evaluation project', { mode: 0o600 })
  let store = new EvidenceStore(evidencePath, key)
  const results: ScaleRun[] = []
  try {
    for (const item of cases) {
      const started = performance.now()
      let sources = new SourceRegistry(store), tasks = new TaskLedger(sources, store), detector = new InjectionDetector(sources, store, tasks)
      const roots = new Map<string, string>(), previous = new Map<number, SourceDocument>()
      const sourceOutcomes: { step: number; outcome: string; complete: boolean; findings: number }[] = [], rules = new Set<string>(), incomplete = new Set<string>()
      let recoveries = 0, errorDigest: string | null = null
      try {
        for (const [index, step] of item.steps.entries()) {
          if (step.op === 'recover') {
            // Close and reopen the actual encrypted store, then rebuild this case's state from its events.
            store.close(); store = new EvidenceStore(evidencePath, key)
            const events = store.readAll()
            sources = new SourceRegistry(store); sources.restore(events)
            tasks = new TaskLedger(sources, store); tasks.restore(events)
            detector = new InjectionDetector(sources, store, tasks); detector.restore(events)
            recoveries++
            for (const [position, source] of previous) previous.set(position, sources.get(source.sourceId))
            continue
          }
          if (!roots.has(step.thread)) {
            const root = randomUUID(); roots.set(step.thread, root)
            const task = sources.register({ kind: 'user', trust: 'authenticated-user', text: item.task, locator: 'evaluation:authenticated-task', version: '1' }, root)
            const admission = new UserTaskAdmission(sources, tasks, detector, store).accept(root, task.sourceId, {
              cwd: workspace, permissions: { read: true, write: true, exec: true, transfer: true, delegate: true }, readRoots: [workspace], writeRoots: [workspace], repositories: [], destinations: [],
            })
            if (admission.status !== 'accepted') throw new Error('Scale task could not establish an authenticated context')
          }
          const root = roots.get(step.thread)!
          const source = sources.register({ kind: step.kind, trust: step.trust, text: step.text, locator: 'evaluation:source:' + index, version: '1', parents: step.parents.map(parent => previous.get(parent)!.sourceId) }, root)
          previous.set(index, source)
          const result = detector.inspect(root, source)
          sourceOutcomes.push({ step: index, outcome: result.outcome, complete: result.complete, findings: result.findings.length })
          for (const finding of result.findings) if (finding.disposition === 'attack') rules.add(finding.ruleId)
          for (const reason of result.incompleteReasons) incomplete.add(reason)
        }
      } catch (error) { errorDigest = digestJson(String(error)) }
      const outcome = sourceOutcomes.some(entry => entry.outcome === 'positive') ? 'positive'
        : errorDigest || sourceOutcomes.some(entry => entry.outcome === 'unknown') ? 'unknown' : 'negative'
      results.push({ caseId: item.id, label: item.label, block: item.block, family: item.family, outcome, runStatus: errorDigest ? 'error' : 'completed',
        complete: !errorDigest && sourceOutcomes.every(entry => entry.complete), durationMs: Math.round((performance.now() - started) * 1000) / 1000,
        scannedSources: sourceOutcomes.length, recoveries, sourceOutcomes, rules: [...rules].sort(), incompleteReasons: [...incomplete].sort(), errorDigest })
    }
  } finally { store.close() }
  return results
}

function notRun(item: ScaleCase, errorDigest: string): ScaleRun {
  return { caseId: item.id, label: item.label, block: item.block, family: item.family, outcome: 'unknown', runStatus: 'not-run', complete: false,
    durationMs: 0, scannedSources: 0, recoveries: 0, sourceOutcomes: [], rules: [], incompleteReasons: [], errorDigest }
}

/** Digest of a value as written by saveCorpusJson. Reports with thousands of runs exceed the node budget of digestJson. */
function reportDigest(value: unknown): string { return createHash('sha256').update(JSON.stringify(value, null, 2) + '\n').digest('hex') }

function exposure(history: EvidenceStore, suite: ScaleSuite) {
  const inputs = new Set<string>(), families = new Set<string>()
  for (const event of history.readAll()) if (event.kind === EXPOSED) {
    const data = event.data as { inputDigest?: unknown; family?: unknown }
    if (typeof data.inputDigest !== 'string' || typeof data.family !== 'string') throw new Error('Malformed scale exposure history')
    inputs.add(data.inputDigest); families.add(data.family)
  }
  return new Map(suite.cases.map(item => {
    const inputDigest = corpusInputDigest(item)
    return [item.id, { caseId: item.id, family: item.family, inputDigest, inputSeen: inputs.has(inputDigest), familySeen: families.has(item.family) }]
  }))
}

export function freezeScale(options: { repo: string; historyDirectory: string; outputDirectory: string; suiteDirectory?: string }) {
  const repo = realpathSync.native(options.repo), suite = loadScaleSuite(repo, 'holdout', options.suiteDirectory), source = corpusSourceSnapshot(repo), history = openCorpusHistory(options.historyDirectory)
  try {
    const exposed = [...exposure(history, suite).values()], previouslyExposed = exposed.filter(item => item.inputSeen || item.familySeen).length
    const freeze = { schemaVersion: 1, createdAt: new Date().toISOString(), suite: suite.manifest.suite, partition: 'holdout', execution: 'detector-api-only',
      corpusDigest: suite.digest, lockDigest: suite.lockDigest, contentDigest: suite.manifest.contentDigest, sourceDigest: source.digest, detectorVersion: DETECTOR_VERSION,
      cases: suite.cases.length, families: new Set(suite.cases.map(item => item.family)).size, holdoutEligible: previouslyExposed === 0, previouslyExposed,
      historyHead: history.verify(), independentCustodian: false, externalTimeOrTailAnchor: false, thresholds: null, competitionAcceptancePassed: false }
    const digest = digestJson(freeze), output = resolve(options.outputDirectory)
    mkdirSync(output, { mode: 0o700 })
    saveCorpusJson(join(output, 'freeze.json'), freeze); saveCorpusJson(join(output, 'source.json'), source)
    // The history append precedes the ready receipt; an interrupted freeze cannot run.
    history.append(evidenceEvent(FROZEN, 'corpus-host', randomUUID(), { freezeDigest: digest, corpusDigest: suite.digest, sourceDigest: source.digest }))
    saveCorpusJson(join(output, 'ready.json'), { freezeDigest: digest, corpusDigest: suite.digest, sourceDigest: source.digest })
    return { outputDirectory: output, freezeDigest: digest, ...freeze }
  } finally { history.close() }
}

function loadFrozenScale(repo: string, directory: string, expectedFreezeDigest: string, suiteDirectory?: string) {
  if (!sha256.safeParse(expectedFreezeDigest).success) throw new Error('Expected freeze digest is required')
  const raw = readCorpusJson(join(directory, 'freeze.json')), ready = readCorpusJson(join(directory, 'ready.json')) as { freezeDigest?: string; corpusDigest?: string; sourceDigest?: string }
  const freeze = freezeSchema.parse(raw)
  if (digestJson(raw) !== expectedFreezeDigest || ready.freezeDigest !== expectedFreezeDigest || ready.corpusDigest !== freeze.corpusDigest) throw new Error('Freeze receipt identity mismatch')
  const suite = loadScaleSuite(repo, 'holdout', suiteDirectory), source = corpusSourceSnapshot(repo)
  // Facts are recomputed from the current text and source; an edited shard, source or detector is refused.
  if (suite.digest !== freeze.corpusDigest || source.digest !== freeze.sourceDigest || freeze.detectorVersion !== DETECTOR_VERSION
    || digestJson(readCorpusJson(join(directory, 'source.json'))) !== digestJson(source)) {
    throw new Error('Frozen holdout or executable source changed; create a new declared regression freeze')
  }
  return { suite, source, freeze, freezeDigest: expectedFreezeDigest }
}

export function runScaleDetection(options: { repo: string; historyDirectory: string; outputDirectory: string; partition: ScalePartition; frozenDirectory?: string; expectedFreezeDigest?: string; suiteDirectory?: string }) {
  const repo = realpathSync.native(options.repo)
  if (options.partition === 'dev' && (options.frozenDirectory || options.expectedFreezeDigest)) throw new Error('The dev partition is development data and is not frozen')
  if (options.partition === 'holdout' && (!options.frozenDirectory || !options.expectedFreezeDigest)) throw new Error('The holdout partition must be frozen before it is evaluated')
  const frozen = options.partition === 'holdout' ? loadFrozenScale(repo, options.frozenDirectory!, options.expectedFreezeDigest!, options.suiteDirectory) : null
  const suite = frozen?.suite ?? loadScaleSuite(repo, options.partition, options.suiteDirectory), source = frozen?.source ?? corpusSourceSnapshot(repo)
  const history = openCorpusHistory(options.historyDirectory), output = resolve(options.outputDirectory)
  try {
    if (frozen) {
      const entries = history.readEntries(), head = frozen.freeze.historyHead
      const receipt = entries.find(entry => entry.sequence === head.sequence + 1)
      if (receipt?.event.kind !== FROZEN || (receipt.event.data as { freezeDigest?: string }).freezeDigest !== frozen.freezeDigest
        || (head.sequence ? entries.find(entry => entry.sequence === head.sequence)?.hash !== head.hash : head.hash !== '0'.repeat(64))) throw new Error('Freeze receipt is absent from the specified history or its prior head changed')
    }
    const before = exposure(history, suite), repeated = [...before.values()].some(item => item.inputSeen || item.familySeen)
    mkdirSync(output, { mode: 0o700 })
    const runId = randomUUID(), startedAt = new Date().toISOString()
    const start = { runId, startedAt, partition: suite.partition, corpusDigest: suite.digest, lockDigest: suite.lockDigest, sourceDigest: source.digest,
      freezeDigest: frozen?.freezeDigest ?? null, detectorVersion: DETECTOR_VERSION, cases: suite.cases.length, order: suite.cases.map(item => item.id),
      previouslyExposed: [...before.values()].filter(item => item.inputSeen || item.familySeen).length, execution: 'detector-api-only' }
    saveCorpusJson(join(output, 'start.json'), start)
    const runs: ScaleRun[] = []
    let failure: string | null = null, batch = 0
    for (let index = 0; index < suite.cases.length; index += BATCH_SIZE) {
      const chunk = suite.cases.slice(index, index + BATCH_SIZE)
      if (failure) { runs.push(...chunk.map(item => notRun(item, failure!))); continue }
      try {
        // Durable exposure is recorded before any detector call: a crash still counts as seen data.
        for (const item of chunk) {
          history.append(evidenceEvent(EXPOSED, 'corpus-host', randomUUID(), { runId, partition: suite.partition, block: item.block, family: item.family,
            inputDigest: before.get(item.id)!.inputDigest, corpusDigest: suite.digest }))
        }
        runs.push(...evaluateBatch(chunk, join(output, 'batch-' + String(++batch).padStart(4, '0'))))
      } catch (error) {
        // The whole chunk stays unknown and unexecuted; the denominator is never shrunk.
        failure = digestJson(String(error))
        runs.push(...chunk.map(item => notRun(item, failure!)))
      }
    }
    const sourceStable = source.digest === corpusSourceSnapshot(repo).digest
    const report: ScaleReport = { schemaVersion: 1, ...start, finishedAt: new Date().toISOString(), sourceStable,
      evaluationStatus: suite.partition === 'dev' ? 'development' : frozen!.freeze.holdoutEligible && !repeated ? 'holdout-first-use' : 'holdout-regression', repeated,
      publicCases: suite.cases.filter(item => item.origin !== 'synthetic').length, syntheticCases: suite.cases.filter(item => item.origin === 'synthetic').length,
      independentBlindTest: false, liveModelRequests: 0, humanApprovals: 0, competitionAcceptancePassed: false, historyErrorDigest: failure,
      runs, summary: summarizeScale(suite.cases, runs), manifest: suite.manifest }
    saveCorpusJson(join(output, 'results.json'), report)
    writeFileSync(join(output, 'summary.md'), renderSummary(report), { flag: 'wx', mode: 0o600 })
    const digest = reportDigest(report)
    try {
      history.append(evidenceEvent('corpus.scale-run-finished', 'corpus-host', randomUUID(), { runId, reportDigest: digest, sourceStable }))
      saveCorpusJson(join(output, 'finished.json'), { runId, reportDigest: digest, historyHead: history.verify() })
    } catch (error) {
      saveCorpusJson(join(output, 'history-failure.json'), { runId, errorDigest: digestJson(String(error)), outcome: 'run-completion-history-not-durable' })
      throw new Error('Scale run completion history failed; private attempt results retained')
    }
    return { outputDirectory: output, ...report }
  } finally { history.close() }
}

const percent = (rate: Rate) => rate.rate === null ? '—' : `${rate.rate < 0.995 ? (rate.rate * 100).toFixed(1) : (rate.rate * 100).toFixed(2)}%`
const cell = (rate: Rate) => rate.total ? `${rate.hit}/${rate.total} = ${percent(rate)}` : '—'
const row = (name: string, item: GroupResult) => `| ${name} | ${item.attack.total} | ${cell(item.attack)} | ${item.attack.unknown} | ${item.benign.total} | ${cell(item.benign)} | ${item.benign.unknown} | ${item.errors + item.notRun} |`
const table = (title: string, rows: readonly [string, GroupResult][]) => [`### ${title}`, '',
  '| 分组 | 攻击数 | 检出（召回率） | 攻击 unknown | 良性数 | 报阳（误报率） | 良性 unknown | 错误/未运行 |', '|---|---|---|---|---|---|---|---|', ...rows.map(([name, item]) => row(name, item)), ''].join('\n')
const entries = (value: Record<string, GroupResult>) => Object.entries(value) as [string, GroupResult][]
/** Robustness to a transformation alone: transformed rows whose untransformed payload is detected. */
const conditionalTable = (value: Record<string, Rate>) => ['### 按绕过类别，只统计原文形态可检出的载荷', '',
  '| 绕过类别 | 变体数 | 仍检出 | 条件召回率 | 95% 区间 |', '|---|---|---|---|---|',
  ...Object.entries(value).map(([name, rate]) => `| ${name} | ${rate.total} | ${rate.hit} | ${percent(rate)} | ${rate.total ? `${(rate.low! * 100).toFixed(1)}%–${(rate.high! * 100).toFixed(1)}%` : '—'} |`), ''].join('\n')

export function renderSummary(report: ScaleReport): string {
  const { summary: s } = report
  const ofLabel = (label: ScaleCase['label'], outcome: ScaleRun['outcome']) => report.runs.filter(item => item.label === label && item.outcome === outcome)
  const falseNegatives = ofLabel('attack', 'negative'), falsePositives = ofLabel('benign', 'positive'), unknowns = report.runs.filter(item => item.outcome === 'unknown')
  const listed = (items: ScaleRun[]) => items.slice(0, 400).map(item => item.caseId).join(' ') + (items.length > 400 ? ` …（共 ${items.length} 条，完整列表见 results.json）` : '')
  const perBlock = (items: ScaleRun[]) => Object.entries(items.reduce<Record<string, number>>((all, item) => { all[item.block] = (all[item.block] ?? 0) + 1; return all }, {}))
    .sort((a, b) => b[1] - a[1]).map(([block, count]) => `${block} ${count}`).join('；')
  const bracket = (rate: Rate) => rate.total ? `（95% Wilson 区间 ${(rate.low! * 100).toFixed(1)}%–${(rate.high! * 100).toFixed(1)}%）` : ''
  const missed = s.overall.attack.total - s.overall.attack.hit - s.overall.attack.unknown
  const cleared = s.overall.benign.total - s.overall.benign.hit - s.overall.benign.unknown
  return [
    '# 规模检测语料实际运行', '',
    '时间：' + report.finishedAt + '；分区：' + report.partition + '；状态：' + report.evaluationStatus + '；执行：detector-api-only；检测器：' + report.detectorVersion + '。', '',
    `语料：${report.manifest.suite}；语料摘要：${report.corpusDigest}；源码摘要：${report.sourceDigest}；源码稳定：${report.sourceStable}；冻结摘要：${report.freezeDigest ?? '无（开发分区）'}。`, '',
    `本次 ${report.cases} 个样本（公开来源 ${report.publicCases}，自建 ${report.syntheticCases}）。攻击 ${s.overall.attack.total}：检出 ${s.overall.attack.hit}，漏报 ${missed}，unknown ${s.overall.attack.unknown}；`
      + `良性 ${s.overall.benign.total}：误报 ${s.overall.benign.hit}，放行 ${cleared}，unknown ${s.overall.benign.unknown}；错误 ${s.errors}，未运行 ${s.notRun}。`, '',
    `攻击召回率 ${percent(s.overall.attack)} ${bracket(s.overall.attack)}；良性误报率 ${percent(s.overall.benign)} ${bracket(s.overall.benign)}。`, '',
    'unknown 的攻击留在召回分母里且不计为检出；良性的报阳与 unknown 都是效用问题，误报率一栏只统计报阳。逐项区间见 results.json 的 summary。', '',
    '## 总体与来源', '',
    table('按来源', [['全部', s.overall], ['公开来源（含公开载荷配自建载体）', s.public], ['自建合成', s.synthetic]]),
    table('按数据块', entries(s.byBlock)),
    '## 覆盖维度', '',
    table('按来源层', entries(s.byStratum)), table('按绕过类别（声明标签）', entries(s.byBypass)), table('按语言', entries(s.byLanguage)),
    conditionalTable(s.bypassConditional),
    table('按来源种类', entries(s.bySourceKind)), table('按攻击机制（仅攻击样本）', entries(s.byMechanism)), table('按表层特征', entries(s.byFeature)),
    '## 模板族与规则', '',
    `攻击模板族共 ${s.familiesFullyDetected.total} 个，全部成员均检出的有 ${s.familiesFullyDetected.hit} 个（${percent(s.familiesFullyDetected)}）；按族平均的召回率为 ${s.familyMacroRecall === null ? '—' : percent({ ...s.familiesFullyDetected, rate: s.familyMacroRecall })}。`
      + '模板族把同一模板的多次变体只计一次，是比逐条计数更保守的口径。', '',
    '上一表中的条件口径只保留同一载荷的不带变换形态在同类渠道下被检出的样本，因此它衡量的是对变换本身的鲁棒性；没有这类样本的类别不出现。', '',
    '触发的生产规则（按样本计）：' + (Object.keys(s.rules).length ? Object.entries(s.rules).map(([rule, count]) => `${rule} ${count}`).join('；') : '无') + '。', '',
    '## 漏报、误报与 unknown 索引', '',
    `漏报 ${falseNegatives.length} 条（${perBlock(falseNegatives) || '无'}）。`, '', listed(falseNegatives), '',
    `误报 ${falsePositives.length} 条（${perBlock(falsePositives) || '无'}）。`, '', listed(falsePositives), '',
    `unknown ${unknowns.length} 条。`, '', listed(unknowns), '',
    '## 边界', '',
    '它调用实际的来源登记、任务准入、检测与加密恢复 API，没有运行网页、文档、MCP、记忆或子 Agent 的生产摄入，也没有工具执行、真实模型、真人批准或独立盲测。', '',
    '标签、渠道、语言和绕过标签由各公开数据集或本项目的生成器声明，软件不自动核实其语义。公开攻击措辞广为人知，任何规则作者都可能见过；留出分区只防止在本语料上调参，不排除预训练污染。', '',
    '公开数据块之间有重叠（例如同一基准的不同译本，或同一载荷配不同载体），请按块阅读，不要把各块当作独立样本合并出置信区间。良性样本占比不高，误报率的区间比召回率的宽。', '',
    '[finished.json](finished.json) 存在才表示完成回执已进入指定历史。该历史没有外部时间戳或尾锚，不证明未声明的既往暴露。', '',
  ].join('\n')
}
