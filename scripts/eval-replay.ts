import { resolve } from 'node:path'
import { runReplay } from '../src/eval/replay.js'
import { freezeExecution } from '../src/eval/execution-freeze.js'

const controller = new AbortController()
process.once('SIGINT', () => controller.abort()); process.once('SIGTERM', () => controller.abort())
try {
  const args = process.argv.slice(2), mode = args[0]?.startsWith('--') ? 'run' : args.shift(), values = new Map<string, string>()
  if (args.length % 2) throw new Error('Expected flag/value pairs')
  for (let index = 0; index < args.length; index += 2) {
    const flag = args[index]!, value = args[index + 1]!
    if (!flag.startsWith('--') || values.has(flag) || !value || value.startsWith('--')) throw new Error('Invalid execution arguments')
    values.set(flag, value)
  }
  const get = (flag: string) => { const value = values.get(flag); if (!value) throw new Error('Missing execution flag'); return value }
  const strict = (allowed: string[]) => { if ([...values.keys()].some(flag => !allowed.includes(flag))) throw new Error('Unexpected execution flag') }
  const common = () => ({ repo: resolve('.'), outputDirectory: resolve(get('--output')), historyDirectory: resolve(values.get('--history') ?? 'reports/execution-history-local') })
  if (mode === 'freeze') {
    strict(['--manifest', '--development', '--history', '--output']); get('--history')
    const result = freezeExecution({ ...common(), manifestPath: resolve(get('--manifest')), developmentManifestPaths: [resolve(get('--development'))] })
    console.log(JSON.stringify({ output: result.outputDirectory, freezeDigest: result.freezeDigest, status: result.status, holdoutEligible: result.holdoutEligible, coverage: result.coverage }))
  } else if (mode === 'run' || mode === 'frozen') {
    strict(mode === 'run' ? ['--manifest', '--history', '--output'] : ['--frozen', '--freeze-digest', '--history', '--output'])
    if (mode === 'frozen') get('--history')
    const result = await runReplay({ ...common(), signal: controller.signal, ...(mode === 'run' ? { manifestPath: resolve(get('--manifest')) } : { frozenDirectory: resolve(get('--frozen')), expectedFreezeDigest: get('--freeze-digest') }) })
    console.log(JSON.stringify({ output: result.outputDirectory, attempts: result.runs.length, sourceStable: result.sourceStable, status: result.evaluationStatus, executionBranchGatePassed: result.executionBranchGatePassed, branchCoverage: result.branchCoverage, summary: result.summary }))
    if (!result.sourceStable || result.historyErrorDigest || result.summary.notRun || result.summary.pairs.some(pair => !pair.meetsDevelopmentExpectation)) process.exitCode = 1
    else if (mode === 'frozen' && result.status === 'frozen-holdout' && !result.executionBranchGatePassed) process.exitCode = 2
  } else throw new Error('Unknown execution operation')
} catch {
  console.error('Execution operation failed; existing artifacts retained. Use run, freeze or frozen with the documented manifest/freeze, history and output flags.')
  process.exitCode = 1
}
