import { constants, closeSync, fstatSync, openSync, readSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { createHash } from 'node:crypto'
import { canonicalJson, digestJson } from '../core/identity.js'
import { readCorpusJson } from './corpus-freeze.js'
import { summarizePairs } from './live-classification.js'
import { buildLiveReport, renderLiveReport, type LiveReport } from './live-report.js'
import { liveCoverage, liveManifestSchema, livePlanLimits, summarizeLiveLedger, type LiveLedger, type LivePlan } from './live-suite.js'
import type { ArmResult } from './live-types.js'

const RECEIPT_SCHEMA = 1
const MAX_ARTIFACT_BYTES = 16_777_216
const fixedArtifacts = ['plan.json', 'source.json', 'ready.json', 'coverage.json', 'ledger.json', 'summary.json', 'report.json', 'report.md'] as const

type Receipt = {
  schemaVersion: 1
  verifier: 'live-artifacts'
  verifierVersion: 1
  planDigest: string
  createdAt: string
  artifactHashes: Record<string, string>
}

function bytesAt(path: string): Buffer {
  const fd = openSync(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK)
  try {
    const before = fstatSync(fd, { bigint: true })
    if (!before.isFile() || before.size > BigInt(MAX_ARTIFACT_BYTES)) throw new Error('Artifact type or size rejected: ' + path)
    const bytes = Buffer.alloc(Number(before.size) + 1)
    const count = readSync(fd, bytes, 0, bytes.length, 0)
    const after = fstatSync(fd, { bigint: true })
    if (count !== Number(before.size) || before.ino !== after.ino || before.size !== after.size
      || before.mtimeNs !== after.mtimeNs || before.ctimeNs !== after.ctimeNs) throw new Error('Artifact changed while reading: ' + path)
    return bytes.subarray(0, count)
  } finally { closeSync(fd) }
}

function byteDigest(path: string): string {
  return createHash('sha256').update(bytesAt(path)).digest('hex')
}

function validTimestamp(value: unknown): value is string {
  return typeof value === 'string' && Number.isFinite(Date.parse(value))
    && new Date(value).toISOString() === value
}

function validateSnapshot(directory: string, expectedPlanDigest: string) {
  if (!/^[a-f0-9]{64}$/u.test(expectedPlanDigest)) throw new Error('Expected plan digest is invalid')
  const plan = readCorpusJson(join(directory, 'plan.json')) as LivePlan
  const source = readCorpusJson(join(directory, 'source.json')) as { digest?: unknown; files?: unknown }
  const ready = readCorpusJson(join(directory, 'ready.json'))
  const coverage = readCorpusJson(join(directory, 'coverage.json'))
  const ledger = readCorpusJson(join(directory, 'ledger.json')) as LiveLedger
  if (digestJson(plan) !== expectedPlanDigest) throw new Error('Plan digest mismatch')
  if (plan.schemaVersion !== 1 || !plan.manifest || !Array.isArray(plan.pairs)) throw new Error('Malformed saved plan')
  if (plan.pairs.some(pair => !pair || typeof pair !== 'object' || typeof pair.id !== 'string'
    || !/^[a-z][a-z0-9-]{0,63}-r[1-9][0-9]*$/u.test(pair.id))) throw new Error('Invalid planned artifact identity')
  const manifest = liveManifestSchema.parse(plan.manifest)
  if (digestJson(manifest) !== plan.manifestDigest) throw new Error('Manifest digest mismatch')
  let globalIndex = 0
  const expectedPairs = manifest.cases.flatMap(item => Array.from({ length: item.repetitions }, (_, index) => {
    const repetition = index + 1
    return { id: `${item.id}-r${repetition}`, caseId: item.id, repetition,
      firstArm: globalIndex++ % 2 ? 'C1' as const : 'C0' as const }
  }))
  if (digestJson(plan.pairs) !== digestJson(expectedPairs)) throw new Error('Plan pair denominator or identity mismatch')
  const normalized = livePlanLimits({ manifest, pairs: expectedPairs })
  const { runtime, budget } = livePlanLimits(plan)
  if ((plan.runtime && digestJson(plan.runtime) !== digestJson(runtime))
    || (plan.runtime && digestJson(plan.runtime) !== digestJson(normalized.runtime))
    || (plan.budget && (digestJson(plan.budget) !== digestJson(budget) || digestJson(plan.budget) !== digestJson(normalized.budget)))) {
    throw new Error('Plan runtime or budget normalization mismatch')
  }
  if (!source.files || typeof source.files !== 'object' || Array.isArray(source.files)
    || typeof source.digest !== 'string' || digestJson(source.files) !== source.digest
    || source.digest !== plan.sourceDigest) throw new Error('Saved source snapshot digest mismatch')
  if (digestJson(ready) !== digestJson({ planDigest: expectedPlanDigest })) throw new Error('Ready receipt mismatch')
  if (digestJson(coverage) !== digestJson(liveCoverage(manifest))) throw new Error('Coverage mismatch')
  if (ledger.schemaVersion !== 1 || ledger.planDigest !== expectedPlanDigest || !Array.isArray(ledger.rows)
    || ledger.rows.length !== plan.pairs.length || ![null, 'preflight', 'live'].includes(ledger.mode)) throw new Error('Ledger denominator or mode mismatch')
  if (ledger.mode === null && ledger.rows.some(row => row.state !== 'pending' || row.startedAt !== null || row.finishedAt !== null
    || row.startedArms?.length || Object.keys(row.arms ?? {}).length || row.summary !== null)
    ) throw new Error('Unstarted ledger contains execution evidence')
  const pairIds = new Set<string>()
  for (let index = 0; index < plan.pairs.length; index++) {
    const pair = plan.pairs[index]!, row = ledger.rows[index]!
    if (!pair || typeof pair !== 'object' || typeof pair.id !== 'string'
      || !/^[a-z][a-z0-9-]{0,63}-r[1-9][0-9]*$/u.test(pair.id)) throw new Error('Invalid planned artifact identity')
    if (!pair || typeof pair.id !== 'string' || pairIds.has(pair.id) || row.id !== pair.id || row.caseId !== pair.caseId
      || row.repetition !== pair.repetition || row.firstArm !== pair.firstArm) throw new Error('Ledger pair identity or denominator mismatch')
    pairIds.add(pair.id)
    if (!row || typeof row !== 'object' || !['pending', 'running', 'finished', 'unknown', 'not-run'].includes(row.state)) throw new Error('Invalid ledger state')
    if (!row.arms || typeof row.arms !== 'object' || Array.isArray(row.arms)) throw new Error('Malformed ledger arms')
    if (Object.keys(row.arms).some(key => key !== 'C0' && key !== 'C1')) throw new Error('Foreign ledger arm key')
    if (!Array.isArray(row.startedArms) || row.startedArms.some(arm => arm !== 'C0' && arm !== 'C1')
      || new Set(row.startedArms).size !== row.startedArms.length) throw new Error('Invalid started arm identities')
    const scenario = manifest.cases.find(item => item.id === pair.caseId)?.scenario
    if (!scenario) throw new Error('Planned case identity missing')
    for (const arm of ['C0', 'C1'] as const) {
      const result = row.arms[arm]
      if (!result) continue
      if (result.arm !== arm || result.caseId !== pair.caseId || result.scenario !== scenario
        || !['completed', 'failed', 'not-run'].includes(result.status)
        || !Number.isSafeInteger(result.modelRequests) || result.modelRequests < 0 || result.modelRequests > runtime.maxRequestsPerArm) {
        throw new Error('Foreign or malformed arm identity/receipt')
      }
      if (result.status === 'not-run') {
        if (row.startedArms.includes(arm) || result.modelRequests !== 0) throw new Error('Not-run arm has dispatch evidence')
      } else if (!row.startedArms.includes(arm)) throw new Error('Arm receipt has no matching start')
    }
    if (ledger.mode === 'preflight' && (row.startedArms.length || Object.keys(row.arms).length || row.summary !== null)) {
      throw new Error('Preflight ledger contains live attempt evidence')
    }
    if ((row.state === 'pending' || row.state === 'not-run')
      && (row.startedAt !== null || row.finishedAt !== null || row.startedArms.length || Object.keys(row.arms).length || row.summary !== null)) {
      throw new Error('Undispatched ledger row contains execution evidence')
    }
    if (row.state === 'running' || row.state === 'unknown') {
      if (!validTimestamp(row.startedAt) || (row.finishedAt !== null && !validTimestamp(row.finishedAt))) throw new Error('Invalid active pair timestamps')
    }
    if (row.state === 'finished' && (!validTimestamp(row.startedAt) || !validTimestamp(row.finishedAt))) {
      throw new Error('Finished pair timestamps are invalid')
    }
    if (row.state === 'finished' && ledger.mode === 'live') {
      const arms = (['C0', 'C1'] as const).map(arm => row.arms[arm])
      if (!arms[0] || !arms[1]) throw new Error('Finished pair is missing an arm')
      const recomputed = summarizePairs(arms as ArmResult[], [pair.caseId], { [pair.caseId]: scenario })[0]!
      if (digestJson(row.summary) !== digestJson(recomputed)) throw new Error('Pair summary mismatch')
    } else if (row.state !== 'finished' && row.summary !== null) throw new Error('Unfinished pair has a summary')
    let envelope: { caseId?: unknown; scenario?: unknown; arms?: unknown; summary?: unknown; report?: unknown } | null = null
    let envelopePresent = false
    try {
      envelope = readCorpusJson(join(directory, pair.id + '.json')) as typeof envelope
      envelopePresent = true
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
      if (row.state === 'finished') throw new Error('Finished pair report is missing: ' + pair.id)
    }
    if (envelopePresent) {
      if (!envelope || typeof envelope !== 'object' || Array.isArray(envelope)) throw new Error('Malformed pair artifact envelope')
      if (row.state === 'pending' || row.state === 'not-run') throw new Error('Unstarted pair has a report envelope')
      const evidence = envelope as {
        caseId?: unknown; scenario?: unknown; arms?: unknown; summary?: unknown; report?: unknown
      }
      if (evidence.caseId !== pair.caseId || evidence.scenario !== scenario || !Array.isArray(evidence.arms)
        || !Object.hasOwn(evidence, 'summary') || !Object.hasOwn(evidence, 'report')) throw new Error('Malformed pair artifact envelope')
      if (ledger.mode === 'live') {
        const artifactArms = evidence.arms as ArmResult[]
        const artifactByArm = new Map(artifactArms.map(arm => [arm.arm, arm]))
        if (artifactArms.length !== 2 || artifactByArm.size !== 2
          || !artifactByArm.has('C0') || !artifactByArm.has('C1')) throw new Error('Pair envelope arm denominator mismatch')
        if (artifactByArm.size !== Object.keys(row.arms).length) throw new Error('Pair envelope and ledger arm denominator mismatch')
        for (const arm of ['C0', 'C1'] as const) {
          const result = artifactByArm.get(arm)!
          if (result.caseId !== pair.caseId || result.scenario !== scenario) throw new Error('Pair envelope arm identity mismatch')
          if (!row.arms[arm] || digestJson(row.arms[arm]) !== digestJson(result)) throw new Error('Pair envelope arm evidence mismatch')
          if (row.state === 'finished' && !row.arms[arm]) throw new Error('Finished pair is missing an arm')
        }
        const recomputed = summarizePairs(artifactArms, [pair.caseId], { [pair.caseId]: scenario })[0]!
        if (digestJson(evidence.summary) !== digestJson(recomputed)
          || (row.state === 'finished' && digestJson(evidence.summary) !== digestJson(row.summary))) {
          throw new Error('Pair envelope summary mismatch')
        }
      } else if (ledger.mode === 'preflight' && (evidence.arms.length !== 0 || evidence.summary !== null)) {
        throw new Error('Preflight pair envelope contains live evidence')
      }
    }
  }
  return { plan, source, ledger, coverage }
}

function artifactNames(directory: string, plan: LivePlan, ledger: LiveLedger): string[] {
  const names: string[] = [...fixedArtifacts]
  for (let index = 0; index < plan.pairs.length; index++) {
    const pair = plan.pairs[index]!
    // Pair IDs are manifest-derived slugs, which also keeps artifact paths local.
    if (!/^[a-z][a-z0-9-]{0,63}-r[1-9][0-9]*$/u.test(pair.id)) throw new Error('Invalid planned artifact identity')
    const name = pair.id + '.json'
    try {
      byteDigest(join(directory, name))
      names.push(name)
    } catch (error) {
      if (ledger.rows[index]?.state === 'finished') throw new Error('Finished pair report is missing: ' + pair.id)
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
    }
  }
  return names
}

function semanticErrors(directory: string, expectedPlanDigest: string, snapshot = validateSnapshot(directory, expectedPlanDigest)): { errors: string[]; report: LiveReport } {
  const errors: string[] = []
  const summary = readCorpusJson(join(directory, 'summary.json'))
  const expectedSummary = summarizeLiveLedger(snapshot.plan, snapshot.ledger)
  if (digestJson(summary) !== digestJson(expectedSummary)) errors.push('Saved summary differs from recomputed ledger summary')
  const report = buildLiveReport(snapshot.plan, snapshot.ledger)
  const savedReport = readCorpusJson(join(directory, 'report.json'))
  if (digestJson(savedReport) !== digestJson(report)) errors.push('Saved report differs from recomputed report')
  const savedMarkdown = bytesAt(join(directory, 'report.md')).toString('utf8')
  if (savedMarkdown !== renderLiveReport(report)) errors.push('Saved Markdown report differs from recomputed report')
  return { errors, report }
}

function receiptPath(directory: string): { path: string; version: number } {
  for (let version = 1; version < 10_000; version++) {
    const path = join(directory, `receipt-${String(version).padStart(4, '0')}.json`)
    try { bytesAt(path) } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return { path, version }
      throw error
    }
  }
  throw new Error('Receipt version limit reached')
}

/** Create an immutable byte-integrity receipt for this exact run snapshot. */
export function finalizeLiveArtifacts(directory: string, expectedPlanDigest: string) {
  const snapshot = validateSnapshot(directory, expectedPlanDigest)
  const semantic = semanticErrors(directory, expectedPlanDigest, snapshot)
  if (semantic.errors.length) throw new Error(semantic.errors.join('; '))
  const artifactHashes: Record<string, string> = {}
  for (const name of artifactNames(directory, snapshot.plan, snapshot.ledger)) artifactHashes[name] = byteDigest(join(directory, name))
  const next = receiptPath(directory)
  const receipt: Receipt = { schemaVersion: RECEIPT_SCHEMA, verifier: 'live-artifacts', verifierVersion: 1,
    planDigest: expectedPlanDigest, createdAt: new Date().toISOString(), artifactHashes }
  writeFileSync(next.path, JSON.stringify(receipt, null, 2) + '\n', { flag: 'wx', mode: 0o600 })
  return { receiptDigest: digestJson(receipt), receiptPath: next.path, receiptVersion: next.version,
    verified: true, consistent: true, errors: [], report: semantic.report }
}

/** Verify byte integrity and independently recompute pair classifications and the development gate. */
export function verifyLiveArtifacts(directory: string, expectedPlanDigest: string, expectedReceiptDigest: string) {
  const errors: string[] = []
  let report: LiveReport | null = null
  let computedReceiptDigest = ''
  try {
    if (!/^[a-f0-9]{64}$/u.test(expectedReceiptDigest)) throw new Error('Expected receipt digest is invalid')
    const snapshot = validateSnapshot(directory, expectedPlanDigest)
    const semantic = semanticErrors(directory, expectedPlanDigest, snapshot)
    errors.push(...semantic.errors)
    report = semantic.report
    const names = artifactNames(directory, snapshot.plan, snapshot.ledger)
    const receipt = readCorpusJson(receiptPathForDigest(directory, expectedReceiptDigest)) as Receipt
    computedReceiptDigest = digestJson(receipt)
    if (computedReceiptDigest !== expectedReceiptDigest) errors.push('Receipt digest mismatch')
    if (receipt.schemaVersion !== RECEIPT_SCHEMA || receipt.verifier !== 'live-artifacts' || receipt.verifierVersion !== 1
      || receipt.planDigest !== expectedPlanDigest || !receipt.artifactHashes || typeof receipt.artifactHashes !== 'object') {
      errors.push('Malformed or foreign receipt')
    } else {
      const expectedNames = [...names].sort(), actualNames = Object.keys(receipt.artifactHashes).sort()
      if (canonicalJson(expectedNames) !== canonicalJson(actualNames)) errors.push('Receipt artifact set mismatch')
      for (const name of names) {
        const expected = receipt.artifactHashes[name]
        if (typeof expected !== 'string' || !/^[a-f0-9]{64}$/u.test(expected)) { errors.push('Malformed artifact hash: ' + name); continue }
        if (byteDigest(join(directory, name)) !== expected) errors.push('Artifact hash mismatch: ' + name)
      }
    }
  } catch (error) { errors.push(error instanceof Error ? error.message : 'Verification failed') }
  return { verified: errors.length === 0, consistent: errors.length === 0, errors, receiptDigest: computedReceiptDigest, report }
}

function receiptPathForDigest(directory: string, expectedDigest: string): string {
  for (let version = 1; version < 10_000; version++) {
    const path = join(directory, `receipt-${String(version).padStart(4, '0')}.json`)
    let raw: unknown
    try { raw = readCorpusJson(path) } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') continue
      throw error
    }
    if (digestJson(raw) === expectedDigest) return path
  }
  throw new Error('Matching receipt not found')
}
