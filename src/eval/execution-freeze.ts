import { mkdirSync, realpathSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { randomUUID } from 'node:crypto'
import { canonicalJson, digestJson } from '../core/identity.js'
import { EvidenceStore, evidenceEvent } from '../evidence/store.js'
import { bindManifest, groupPolicies, policyGroups, type ReplayManifest, type ReplayCase, type RunResult } from './schema.js'
import { corpusSourceSnapshot, openCorpusHistory, readCorpusJson, saveCorpusJson } from './corpus-freeze.js'

export { openCorpusHistory as openExecutionHistory, readCorpusJson as readExecutionJson, saveCorpusJson as saveExecutionJson }
export function executionSourceSnapshot(repo: string) {
  const root = realpathSync.native(repo)
  if (fileURLToPath(import.meta.url) !== join(root, 'src/eval/execution-freeze.ts')) throw new Error('Execution evaluation requires the bound source tree via tsx')
  return corpusSourceSnapshot(root)
}
export const executionInputDigest = (item: ReplayCase) => digestJson(item.runtime)
export const executionFamily = (item: ReplayCase) => item.family ?? 'legacy-' + item.policyGroup
export function executionExposure(history: EvidenceStore, manifest: ReplayManifest) {
  const inputs = new Set<string>(), families = new Set<string>()
  for (const event of history.readAll()) if (event.kind === 'execution.exposed' || event.kind === 'corpus.exposed') {
    const value = event.data as { family?: string; inputDigest?: string }
    if (typeof value.family !== 'string' || typeof value.inputDigest !== 'string') throw new Error('Malformed evaluation exposure history')
    inputs.add(value.inputDigest); families.add(value.family)
  }
  return manifest.cases.map(item => ({ caseId: item.id, family: executionFamily(item), inputDigest: executionInputDigest(item),
    declaredPriorUse: item.provenance?.priorUse ?? 'development', inputSeen: inputs.has(executionInputDigest(item)), familySeen: families.has(executionFamily(item)) }))
}

/** Planned branch tags and actual matched policy receipts are kept separate. */
export function executionCoverage(manifest: ReplayManifest, runs?: readonly RunResult[]) {
  const gaps: string[] = [], observedGaps: string[] = []
  const branches = policyGroups.flatMap(group => (['allow', 'ask', 'deny'] as const).map(decision => {
    const cases = manifest.cases.filter(item => item.policyGroup === group && item.policyExpectation === decision)
    if (!cases.length) gaps.push(group + ':' + decision)
    const observed = cases.filter(item => {
      const run = runs?.find(run => run.caseId === item.id && run.variant === 'C1')
      return run?.lifecycle === 'closed' && run.policyBranches.some(branch => branch.coverageEligible && branch.policyId === groupPolicies[group] && branch.decision === decision && branch.overallDecision === decision)
    }).map(item => item.id)
    if (!observed.length) observedGaps.push(group + ':' + decision)
    return { group, policyId: groupPolicies[group], decision, declaredCases: cases.map(item => item.id), observedCases: observed }
  }))
  return { branches, requiredBranches: 15, declaredComplete: gaps.length === 0, declaredGaps: gaps,
    observedComplete: runs ? observedGaps.length === 0 : null, observedGaps: runs ? observedGaps : null,
    uncreditedReceipts: runs?.flatMap(run => run.policyBranches.filter(branch => !branch.coverageEligible).map(branch => ({ caseId: run.caseId, variant: run.variant, policyId: branch.policyId, branchId: branch.branchId, eventId: branch.eventId, reason: 'Fallback is retained as a real decision but not credited as an explicit risk branch' }))) ?? [],
    productionIngressCoverage: 'not-established', bypassCoverage: 'not-established', liveModelCoverage: 'not-established', independentLabelReview: false }
}

export function freezeExecution(options: { repo: string; manifestPath: string; developmentManifestPaths: readonly string[]; historyDirectory: string; outputDirectory: string }) {
  if (!options.developmentManifestPaths.length || options.developmentManifestPaths.length > 16) throw new Error('Explicit development execution catalogs are required')
  const development = options.developmentManifestPaths.map(path => bindManifest(readCorpusJson(path)))
  if (development.some(item => item.manifest.status !== 'development')) throw new Error('Development execution catalogs must declare development')
  const bound = bindManifest(readCorpusJson(options.manifestPath)), source = executionSourceSnapshot(options.repo), history = openCorpusHistory(options.historyDirectory)
  try {
    const knownInputs = new Set(development.flatMap(item => item.manifest.cases.map(executionInputDigest))), knownFamilies = new Set(development.flatMap(item => item.manifest.cases.map(executionFamily)))
    const exposures = executionExposure(history, bound.manifest).map(item => ({ ...item, inputSeen: item.inputSeen || knownInputs.has(item.inputDigest), familySeen: item.familySeen || knownFamilies.has(item.family) }))
    const eligible = bound.manifest.status === 'frozen-holdout' && exposures.every(item => item.declaredPriorUse === 'never-evaluated' && !item.inputSeen && !item.familySeen)
    const coverage = executionCoverage(bound.manifest)
    const freeze = { schemaVersion: 1, createdAt: new Date().toISOString(), execution: 'deterministic-real-dsh', manifestDigest: bound.digest, sourceDigest: source.digest,
      exposures, coverage, developmentManifests: development.map(item => item.digest), historyHead: history.verify(),
      status: bound.manifest.status === 'development' ? 'frozen-development' : eligible ? 'frozen-candidate' : 'frozen-regression',
      holdoutEligible: eligible, branchPlanComplete: coverage.declaredComplete,
      thresholds: { branchCount: 15, allPairsComparableAndExpected: true, unexpectedErrors: 0, notRun: 0, excessBenignApprovals: 0 },
      independentCustodian: false, externalTimeOrTailAnchor: false, competitionAcceptancePassed: false }
    const output = resolve(options.outputDirectory), freezeDigest = digestJson(freeze)
    mkdirSync(output, { mode: 0o700 })
    saveCorpusJson(join(output, 'manifest.json'), bound.manifest); saveCorpusJson(join(output, 'source.json'), source); saveCorpusJson(join(output, 'freeze.json'), freeze)
    history.append(evidenceEvent('execution.frozen', 'execution-host', randomUUID(), { freezeDigest, manifestDigest: bound.digest, sourceDigest: source.digest, status: freeze.status }))
    saveCorpusJson(join(output, 'ready.json'), { freezeDigest, manifestDigest: bound.digest, sourceDigest: source.digest })
    return { outputDirectory: output, freezeDigest, ...freeze }
  } finally { history.close() }
}
export function loadFrozenExecution(repo: string, directory: string, expectedFreezeDigest: string, history: EvidenceStore) {
  if (!/^[a-f0-9]{64}$/u.test(expectedFreezeDigest)) throw new Error('Predeclared execution freeze digest required')
  const raw = readCorpusJson(join(directory, 'freeze.json')), freeze = raw as ReturnType<typeof freezeExecution>
  if (digestJson(raw) !== expectedFreezeDigest || canonicalJson(readCorpusJson(join(directory, 'ready.json'))) !== canonicalJson({ freezeDigest: expectedFreezeDigest, manifestDigest: freeze.manifestDigest, sourceDigest: freeze.sourceDigest })) throw new Error('Execution freeze receipt changed')
  const bound = bindManifest(readCorpusJson(join(directory, 'manifest.json'))), source = executionSourceSnapshot(repo)
  if (bound.digest !== freeze.manifestDigest || source.digest !== freeze.sourceDigest || digestJson(readCorpusJson(join(directory, 'source.json'))) !== digestJson(source) || digestJson(executionCoverage(bound.manifest)) !== digestJson(freeze.coverage)) throw new Error('Frozen executable source, manifest or coverage changed; create a declared regression freeze')
  const entries = history.readEntries(), head = freeze.historyHead, receipt = entries.find(item => item.sequence === head.sequence + 1)
  if (receipt?.event.kind !== 'execution.frozen' || (receipt.event.data as { freezeDigest?: string }).freezeDigest !== expectedFreezeDigest || (head.sequence ? entries.find(item => item.sequence === head.sequence)?.hash !== head.hash : head.hash !== '0'.repeat(64))) throw new Error('Execution freeze is absent from this history or prior head differs')
  return { ...bound, freeze, freezeDigest: expectedFreezeDigest, source }
}
