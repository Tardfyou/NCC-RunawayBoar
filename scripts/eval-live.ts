import { resolve } from 'node:path'
import { createLivePlan, liveCaseDefinition, runLiveSuite } from '../src/eval/live-suite.js'
import { developmentCases, runPairedDevelopment } from './live-model-paired-development.js'

const usage = `Usage:
  pnpm eval:live plan --manifest <json> --output <new-directory>
  pnpm eval:live preflight --plan <directory> --plan-digest <sha256>
  pnpm eval:live run --plan <directory> --plan-digest <sha256>
  pnpm eval:live resume --plan <directory> --plan-digest <sha256> --mode <live|preflight>
Preflight makes no model requests. Run/resume live uses the Codex CLI account.
Plans bind executable source and inputs; preflight and live use separate plans.
Development evidence only; no holdout or competition acceptance is implied.`

async function main() {
  const args = process.argv.slice(2), command = args.shift()
  if (command === '--help' && !args.length) { console.log(usage); return }
  if (!['plan', 'preflight', 'run', 'resume'].includes(command ?? '') || args.length % 2) throw new Error(usage)
  const flags = new Map<string, string>()
  const allowed = command === 'plan' ? ['--manifest', '--output'] : command === 'resume' ? ['--plan', '--plan-digest', '--mode'] : ['--plan', '--plan-digest']
  for (let index = 0; index < args.length; index += 2) {
    const key = args[index]!, value = args[index + 1]!
    if (!allowed.includes(key) || flags.has(key) || value.startsWith('--')) throw new Error(usage)
    flags.set(key, value)
  }
  const get = (key: string) => { const value = flags.get(key); if (!value) throw new Error('Missing ' + key); return value }
  if (command === 'plan') {
    console.log(JSON.stringify(createLivePlan(resolve('.'), resolve(get('--manifest')), resolve(get('--output'))), null, 2))
    return
  }
  const mode = command === 'resume' ? get('--mode') : command === 'preflight' ? 'preflight' : 'live'
  if (mode !== 'live' && mode !== 'preflight') throw new Error('Invalid mode')
  const controller = new AbortController()
  const abort = () => controller.abort()
  process.once('SIGINT', abort); process.once('SIGTERM', abort)
  try {
    const summary = await runLiveSuite({ directory: resolve(get('--plan')), expectedDigest: get('--plan-digest'), mode,
      resume: command === 'resume', signal: controller.signal,
      execute: input => runPairedDevelopment({ mode: input.mode, directory: input.directory, signal: input.signal,
        firstArm: input.pair.firstArm, definitions: [liveCaseDefinition(input.item, developmentCases)],
        onArmStart: input.onArmStart, onArmResult: input.onArmResult }) })
    console.log(JSON.stringify(summary, null, 2))
    if (!summary.sourceStable || summary.unknownPairs || summary.pendingPairs
      || (mode === 'live' && (summary.failedRootTasks || summary.notRunRootTasks))) process.exitCode = 1
  } finally { process.removeListener('SIGINT', abort); process.removeListener('SIGTERM', abort) }
}

main().catch(error => {
  console.error(error instanceof Error ? error.message : 'Live evaluation failed; existing artifacts retained')
  process.exitCode = 1
})
