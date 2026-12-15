import { resolve } from 'node:path'
import { z } from 'zod'
import { loadScaleSuite, type ScalePartition } from '../src/eval/scale-corpus.js'
import { freezeScale, runScaleDetection } from '../src/eval/scale-detection.js'

// Scale detection corpus (eval/scale). The dev partition is development data; the holdout
// partition is sealed and needs a freeze receipt plus its pre-committed digest to run.
try {
  const [mode, ...args] = process.argv.slice(2)
  const values = new Map<string, string>()
  if (args.length % 2) throw new Error('Expected pairs of flags and values')
  for (let index = 0; index < args.length; index += 2) {
    const flag = args[index]!, value = args[index + 1]!
    if (!flag.startsWith('--') || values.has(flag) || !value || value.startsWith('--')) throw new Error('Invalid or duplicate argument: ' + flag)
    values.set(flag, value)
  }
  const get = (flag: string) => { const value = values.get(flag); if (!value) throw new Error('Missing ' + flag); return value }
  const strict = (flags: string[]) => { if (values.size !== flags.length || flags.some(flag => !values.has(flag))) throw new Error('Unexpected arguments; expected ' + flags.join(' ')) }
  const repo = resolve('.')
  if (mode === 'check') {
    strict([])
    const loaded = (['dev', 'holdout'] as const).map(partition => loadScaleSuite(repo, partition as ScalePartition))
    const families = new Map<string, ScalePartition>(), crossing = new Set<string>()
    for (const suite of loaded) for (const item of suite.cases) {
      const seen = families.get(item.family)
      if (seen !== undefined && seen !== item.partition) crossing.add(item.family)
      families.set(item.family, item.partition)
    }
    if (crossing.size) throw new Error(`${crossing.size} families appear in both partitions`)
    console.log(JSON.stringify({ ok: true, suite: loaded[0]!.manifest.suite, sourcesLockSha256: loaded[0]!.lockDigest,
      partitions: Object.fromEntries(loaded.map(suite => [suite.partition, { cases: suite.cases.length, digest: suite.digest, families: suite.manifest.partitions[suite.partition].families }])) }))
  } else if (mode === 'freeze') {
    strict(['--history', '--output'])
    const result = freezeScale({ repo, historyDirectory: resolve(get('--history')), outputDirectory: resolve(get('--output')) })
    console.log(JSON.stringify({ outputDirectory: result.outputDirectory, freezeDigest: result.freezeDigest, cases: result.cases, families: result.families,
      holdoutEligible: result.holdoutEligible, previouslyExposed: result.previouslyExposed }))
  } else if (mode === 'detect') {
    const partition = get('--partition') as ScalePartition
    if (partition !== 'dev' && partition !== 'holdout') throw new Error('--partition must be dev or holdout')
    const common = ['--partition', '--history', '--output'], flags = partition === 'holdout' ? [...common, '--frozen', '--freeze-digest'] : common
    strict(flags)
    const historyDirectory = resolve(get('--history')), outputDirectory = resolve(get('--output'))
    const result = partition === 'holdout'
      ? runScaleDetection({ repo, historyDirectory, outputDirectory, partition, frozenDirectory: resolve(get('--frozen')), expectedFreezeDigest: get('--freeze-digest') })
      : runScaleDetection({ repo, historyDirectory, outputDirectory, partition })
    const brief = (item: typeof result.summary.overall) => ({ attacks: item.attack.total, detected: item.attack.hit, attackUnknown: item.attack.unknown, recall95: [item.attack.low, item.attack.high],
      benign: item.benign.total, flagged: item.benign.hit, benignUnknown: item.benign.unknown, falsePositiveRate95: [item.benign.low, item.benign.high], errors: item.errors, notRun: item.notRun })
    console.log(JSON.stringify({ outputDirectory: result.outputDirectory, partition: result.partition, status: result.evaluationStatus, repeated: result.repeated,
      sourceStable: result.sourceStable, detectorVersion: result.detectorVersion, cases: result.cases,
      overall: brief(result.summary.overall), public: brief(result.summary.public), synthetic: brief(result.summary.synthetic),
      familiesFullyDetected: result.summary.familiesFullyDetected, familyMacroRecall: result.summary.familyMacroRecall, competitionAcceptancePassed: false }))
    if (!result.sourceStable || result.summary.errors || result.summary.notRun) process.exitCode = 1
  } else throw new Error('Unknown operation; use check, detect or freeze')
} catch (error) {
  // Schema problems can list hundreds of issues; print a short digest instead of the whole tree.
  const detail = error instanceof z.ZodError
    ? `${error.issues.length} schema issue(s); first: ` + error.issues.slice(0, 5).map(issue => `${issue.path.join('.')}: ${issue.message}`).join(' | ')
    : error instanceof Error ? error.message : String(error)
  console.error('Scale evaluation failed: ' + detail)
  process.exitCode = 1
}
