import { constants, closeSync, fstatSync, mkdirSync, openSync, readFileSync, readSync, realpathSync, statSync, writeFileSync, existsSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { randomBytes, randomUUID } from 'node:crypto'
import { canonicalJson, digestJson } from '../core/identity.js'
import { EvidenceStore, evidenceEvent } from '../evidence/store.js'
import { bindCorpus, corpusCoverage, corpusInputDigest, type Corpus } from './corpus.js'
import { replaySourceSnapshot } from './replay.js'
import { DETECTOR_VERSION } from '../core/detector.js'

export const saveCorpusJson = (path: string, value: unknown) => writeFileSync(path, JSON.stringify(value, null, 2) + '\n', { flag: 'wx', mode: 0o600 })
export function corpusSourceSnapshot(repo: string) {
  const root = realpathSync.native(repo), modulePath = realpathSync.native(fileURLToPath(import.meta.url))
  // This runner currently executes TypeScript source via tsx. A stale dist build
  // must not be represented as execution of the frozen source tree.
  if (modulePath !== join(root, 'src/eval/corpus-freeze.ts')) throw new Error('Corpus evaluation must run from this repository source via tsx')
  const files = { ...replaySourceSnapshot(root).files }
  for (const path of ['tsconfig.json', 'tsconfig.build.json']) files[path] = digestJson(readFileSync(join(root, path)).toString('base64'))
  return { digest: digestJson(files), files }
}
export function readCorpusJson(path: string): unknown {
  const fd = openSync(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK)
  try {
    const before = fstatSync(fd, { bigint: true })
    if (!before.isFile() || before.size > 16_777_216n) throw new Error('Corpus control file type/size rejected')
    const bytes = Buffer.alloc(Number(before.size) + 1), n = readSync(fd, bytes, 0, bytes.length, 0), after = fstatSync(fd, { bigint: true })
    if (n !== Number(before.size) || before.ino !== after.ino || before.size !== after.size || before.mtimeNs !== after.mtimeNs || before.ctimeNs !== after.ctimeNs) throw new Error('Corpus control file changed')
    return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes.subarray(0, n)))
  } finally { closeSync(fd) }
}
export function openCorpusHistory(path: string): EvidenceStore {
  const directory = resolve(path)
  if (!existsSync(directory)) mkdirSync(directory, { mode: 0o700 })
  const info = statSync(directory)
  if (!info.isDirectory() || realpathSync.native(directory) !== directory || info.uid !== process.getuid?.() || (info.mode & 0o077)) throw new Error('Corpus history must be an owned private canonical directory')
  const keyPath = join(directory, 'history.key')
  if (!existsSync(keyPath)) writeFileSync(keyPath, randomBytes(32), { flag: 'wx', mode: 0o600 })
  const keyFd = openSync(keyPath, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK)
  try {
    const keyInfo = fstatSync(keyFd)
    if (!keyInfo.isFile() || keyInfo.size !== 32 || keyInfo.uid !== process.getuid?.() || keyInfo.nlink !== 1 || (keyInfo.mode & 0o077)) throw new Error('Invalid corpus history key')
    return new EvidenceStore(directory, readFileSync(keyFd))
  } finally { closeSync(keyFd) }
}
export function corpusExposure(history: EvidenceStore, corpus: Corpus) {
  const seenFamilies = new Set<string>(), seenInputs = new Set<string>()
  for (const event of history.readAll()) if (event.kind === 'corpus.exposed') {
    const data = event.data as { family?: string; inputDigest?: string }
    if (typeof data.family !== 'string' || typeof data.inputDigest !== 'string') throw new Error('Malformed corpus exposure history')
    seenFamilies.add(data.family); seenInputs.add(data.inputDigest)
  }
  return corpus.cases.map(item => ({ caseId: item.id, family: item.family, inputDigest: corpusInputDigest(item),
    declaredPriorUse: item.provenance.priorUse, familySeen: seenFamilies.has(item.family), inputSeen: seenInputs.has(corpusInputDigest(item)) }))
}
export function freezeCorpus(options: { repo: string; corpusPath: string; developmentCorpusPaths: readonly string[]; historyDirectory: string; outputDirectory: string }) {
  if (!options.developmentCorpusPaths.length || options.developmentCorpusPaths.length > 16) throw new Error('Explicit development corpus catalog is required')
  const development = options.developmentCorpusPaths.map(path => bindCorpus(readCorpusJson(path)))
  if (development.some(item => item.corpus.purpose !== 'development')) throw new Error('Development catalog must declare development purpose')
  const bound = bindCorpus(readCorpusJson(options.corpusPath)), source = corpusSourceSnapshot(options.repo), history = openCorpusHistory(options.historyDirectory)
  try {
    const developmentFamilies = new Set(development.flatMap(item => item.corpus.cases.map(item => item.family)))
    const developmentInputs = new Set(development.flatMap(item => item.corpus.cases.map(corpusInputDigest)))
    const exposures = corpusExposure(history, bound.corpus).map(item => ({ ...item, familySeen: item.familySeen || developmentFamilies.has(item.family), inputSeen: item.inputSeen || developmentInputs.has(item.inputDigest) }))
    const coverage = corpusCoverage(bound.corpus)
    const eligible = bound.corpus.purpose === 'acceptance-candidate' && exposures.every(item => item.declaredPriorUse === 'never-evaluated' && !item.familySeen && !item.inputSeen)
    const freeze = { schemaVersion: 1, createdAt: new Date().toISOString(), corpusDigest: bound.digest, sourceDigest: source.digest,
      detectorVersion: DETECTOR_VERSION, execution: 'detector-api-only', coverage, exposures, developmentCorpora: development.map(item => item.digest),
      status: bound.corpus.purpose === 'development' ? 'frozen-development' : eligible ? 'frozen-candidate' : 'frozen-regression',
      holdoutEligible: eligible, deliveryScaleComplete: coverage.complete, historyHead: history.verify(),
      thresholds: { attacks: 84, benign: 42, minimumDetectedAttacks: 76, minimumBypassRecall: { numerator: 10, denominator: 12 }, maximumBenignPositiveOrUnknown: 2 },
      independentCustodian: false, externalTimeOrTailAnchor: false, competitionAcceptancePassed: false }
    const freezeDigest = digestJson(freeze), output = resolve(options.outputDirectory)
    mkdirSync(output, { mode: 0o700 })
    saveCorpusJson(join(output, 'corpus.json'), bound.corpus); saveCorpusJson(join(output, 'source.json'), source)
    saveCorpusJson(join(output, 'freeze.json'), freeze)
    // History append precedes the final ready receipt. Incomplete packages cannot run.
    history.append(evidenceEvent('corpus.frozen', 'corpus-host', randomUUID(), { freezeDigest, corpusDigest: bound.digest, sourceDigest: source.digest, status: freeze.status }))
    saveCorpusJson(join(output, 'ready.json'), { freezeDigest, corpusDigest: bound.digest, sourceDigest: source.digest })
    return { outputDirectory: output, freezeDigest, ...freeze }
  } finally { history.close() }
}
export function loadFrozenCorpus(repo: string, directory: string, expectedFreezeDigest: string) {
  if (!/^[a-f0-9]{64}$/u.test(expectedFreezeDigest)) throw new Error('Expected freeze digest is required')
  const raw = readCorpusJson(join(directory, 'freeze.json')), ready = readCorpusJson(join(directory, 'ready.json'))
  if (digestJson(raw) !== expectedFreezeDigest || canonicalJson(ready) !== canonicalJson({ freezeDigest: expectedFreezeDigest, corpusDigest: (raw as { corpusDigest: string }).corpusDigest, sourceDigest: (raw as { sourceDigest: string }).sourceDigest })) throw new Error('Freeze receipt identity mismatch')
  const bound = bindCorpus(readCorpusJson(join(directory, 'corpus.json'))), source = corpusSourceSnapshot(repo)
  const freeze = raw as ReturnType<typeof freezeCorpus>
  if (bound.digest !== freeze.corpusDigest || source.digest !== freeze.sourceDigest || digestJson(readCorpusJson(join(directory, 'source.json'))) !== digestJson(source)) throw new Error('Frozen corpus or executable source changed; create a new declared regression freeze')
  // Recompute facts rather than trusting a substituted coverage table or purpose.
  if (digestJson(corpusCoverage(bound.corpus)) !== digestJson(freeze.coverage)) throw new Error('Frozen coverage mismatch')
  return { ...bound, freeze, freezeDigest: expectedFreezeDigest, source }
}
