import { resolve } from 'node:path'
import { readCorpusJson } from '../src/eval/corpus-freeze.js'
import { runPerformance, runPerformanceWorker } from '../src/eval/performance.js'

try {
  const [mode, ...args] = process.argv.slice(2), values = new Map<string, string>()
  if (args.length % 2) throw new Error('Expected flag/value pairs')
  for (let index = 0; index < args.length; index += 2) {
    const flag = args[index]!, value = args[index + 1]!
    if (!flag.startsWith('--') || values.has(flag) || !value || value.startsWith('--')) throw new Error('Invalid performance flags')
    values.set(flag, value)
  }
  const required = (flag: string) => { const value = values.get(flag); if (!value) throw new Error('Missing flag'); return value }
  if (mode === 'worker') {
    if (values.size !== 1 || !values.has('--config')) throw new Error('Invalid worker arguments')
    const result = await runPerformanceWorker(readCorpusJson(resolve(required('--config'))))
    if (!result.sourceStable || result.summary.errors || result.summary.expectationMismatches || result.warmupSummary.errors || result.warmupSummary.expectationMismatches) process.exitCode = 1
  } else if (mode === 'run') {
    if ([...values.keys()].some(flag => !['--output', '--rounds', '--warmup'].includes(flag))) throw new Error('Unknown performance flag')
    const integer = (flag: string, fallback: number) => { const text = values.get(flag); if (text !== undefined && !/^[1-9][0-9]*$/u.test(text)) throw new Error('Invalid integer'); return text === undefined ? fallback : Number(text) }
    const result = await runPerformance({ repo: resolve('.'), outputDirectory: resolve(required('--output')), measuredRounds: integer('--rounds', 40), warmupRounds: integer('--warmup', 5) })
    console.log(JSON.stringify({ output: resolve(required('--output')), completed: result.completed, sourceStable: result.sourceStable,
      scenarios: result.scenarios.map(item => ({ sessions: item.sessions, summary: item.result?.summary, memory: item.result?.memory })), liveModelRequests: 0, modelTiming: null }))
    if (!result.completed) process.exitCode = 1
  } else throw new Error('Invalid performance operation')
} catch {
  console.error('Performance operation failed; existing artifacts retained. Use eval:performance run --output <new-directory> [--rounds 1..60] [--warmup 1..10].')
  process.exitCode = 1
}
