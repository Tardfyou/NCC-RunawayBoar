import { resolve } from 'node:path'
import { freezeCorpus } from '../src/eval/corpus-freeze.js'
import { runDetection } from '../src/eval/detection.js'

try {
  const [mode, ...args] = process.argv.slice(2)
  const values = new Map<string, string>()
  if (args.length % 2) throw new Error('Expected pairs of flags and values')
  for (let index = 0; index < args.length; index += 2) {
    const flag = args[index]!, value = args[index + 1]!
    if (!flag.startsWith('--') || values.has(flag) || !value || value.startsWith('--')) throw new Error('Invalid or duplicate corpus argument')
    values.set(flag, value)
  }
  const get = (flag: string) => { const value = values.get(flag); if (!value) throw new Error('Missing ' + flag); return value }
  const strict = (flags: string[]) => { if (values.size !== flags.length || flags.some(flag => !values.has(flag))) throw new Error('Unexpected corpus flags') }
  const common = () => ({ repo: resolve('.'), historyDirectory: resolve(get('--history')), outputDirectory: resolve(get('--output')) })
  if (mode === 'freeze') {
    strict(['--corpus', '--development', '--history', '--output'])
    const result = freezeCorpus({ ...common(), corpusPath: resolve(get('--corpus')), developmentCorpusPaths: [resolve(get('--development'))] })
    console.log(JSON.stringify({ output: result.outputDirectory, freezeDigest: result.freezeDigest, status: result.status, holdoutEligible: result.holdoutEligible, coverage: result.coverage }))
  } else if (mode === 'detect' || mode === 'frozen-detect') {
    strict(mode === 'detect' ? ['--corpus', '--history', '--output'] : ['--frozen', '--freeze-digest', '--history', '--output'])
    const result = runDetection({ ...common(), ...(mode === 'detect' ? { corpusPath: resolve(get('--corpus')) } : { frozenDirectory: resolve(get('--frozen')), expectedFreezeDigest: get('--freeze-digest') }) })
    console.log(JSON.stringify({ output: result.outputDirectory, status: result.evaluationStatus, sourceStable: result.sourceStable, detectionGatePassed: result.detectionGatePassed, summary: result.summary }))
    if (!result.sourceStable || result.summary.overall.errors || result.summary.overall.notRun) process.exitCode = 1
    else if (mode === 'frozen-detect' && result.corpusPurpose === 'acceptance-candidate' && !result.detectionGatePassed) process.exitCode = 2
  } else throw new Error('Unknown corpus operation')
} catch {
  console.error('Corpus operation failed. Use freeze, detect or frozen-detect with the documented flags; existing artifacts are retained.')
  process.exitCode = 1
}
