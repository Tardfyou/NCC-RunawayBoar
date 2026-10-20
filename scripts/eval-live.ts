import { writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { createLivePlan, liveCaseDefinition, loadLivePlan, runLiveSuite, summarizeLiveLedger, type PairExecutor } from '../src/eval/live-suite.js'
import { buildLiveReport, renderLiveReport } from '../src/eval/live-report.js'
import { finalizeLiveArtifacts, verifyLiveArtifacts } from '../src/eval/live-verification.js'
import { developmentCases, runPairedDevelopment } from './live-model-paired-development.js'

const usage = `Usage:
  pnpm eval:live plan --manifest <json> --output <new-directory>
  pnpm eval:live preflight --plan <directory> --plan-digest <sha256>
  pnpm eval:live run --plan <directory> --plan-digest <sha256>
  pnpm eval:live resume --plan <directory> --plan-digest <sha256> --mode <live|preflight>
  pnpm eval:live check --plan <directory> --plan-digest <sha256>
  pnpm eval:live finalize --plan <directory> --plan-digest <sha256>
  pnpm eval:live verify --plan <directory> --plan-digest <sha256> --receipt-digest <sha256>
Preflight makes no model requests. Run/resume live uses the Codex CLI account.
Plans bind executable source and inputs; preflight and live use separate plans.
Development evidence only; no holdout or competition acceptance is implied.`

type CliOptions = { execute?: PairExecutor; stdout?: Pick<NodeJS.WriteStream, 'write'>; stderr?: Pick<NodeJS.WriteStream, 'write'> }
type Command = 'plan' | 'preflight' | 'run' | 'resume' | 'check' | 'finalize' | 'verify'

function parse(argv: readonly string[]) {
  const args = [...argv], command = args.shift() as Command | undefined
  if ((argv[0] as string | undefined) === '--help' && argv.length === 1) return { command: '--help' as const, flags: new Map<string, string>() }
  if (!['plan', 'preflight', 'run', 'resume', 'check', 'finalize', 'verify'].includes(command ?? '') || args.length % 2) {
    throw new Error(usage)
  }
  const allowed = command === 'plan' ? ['--manifest', '--output']
    : command === 'resume' ? ['--plan', '--plan-digest', '--mode']
      : command === 'verify' ? ['--plan', '--plan-digest', '--receipt-digest'] : ['--plan', '--plan-digest']
  const flags = new Map<string, string>()
  for (let index = 0; index < args.length; index += 2) {
    const key = args[index]!, value = args[index + 1]!
    if (!allowed.includes(key) || flags.has(key) || value.startsWith('--')) throw new Error(usage)
    flags.set(key, value)
  }
  const get = (key: string) => { const value = flags.get(key); if (!value) throw new Error('Missing ' + key); return value }
  for (const key of allowed) if (command !== 'resume' || key !== '--mode') get(key)
  return { command, flags, get }
}

function exitForReport(report: ReturnType<typeof buildLiveReport>, summary: ReturnType<typeof summarizeLiveLedger>, stopReason: string | null): number {
  if (!report.executionComplete || !summary.sourceStable || summary.unknownPairs > 0 || summary.pendingPairs > 0
    || stopReason !== null || summary.failedRootTasks > 0 || (report.mode === 'live' && summary.notRunRootTasks > 0)) return 1
  if (report.mode === 'preflight') return 0
  return report.developmentGatePassed === true ? 0 : 2
}

function saveReport(directory: string, report: ReturnType<typeof buildLiveReport>) {
  writeFileSync(resolve(directory, 'report.json'), JSON.stringify(report, null, 2) + '\n', { mode: 0o600 })
  writeFileSync(resolve(directory, 'report.md'), renderLiveReport(report), { mode: 0o600 })
}

export async function runLiveCli(argv: readonly string[], options: CliOptions = {}): Promise<number> {
  const stdout = options.stdout ?? process.stdout, stderr = options.stderr ?? process.stderr
  const print = (value: unknown) => stdout.write(JSON.stringify(value, null, 2) + '\n')
  try {
    const parsed = parse(argv)
    if (parsed.command === '--help') { stdout.write(usage + '\n'); return 0 }
    const { command, get } = parsed
    if (command === 'plan') {
      print(createLivePlan(resolve('.'), resolve(get('--manifest')), resolve(get('--output'))))
      return 0
    }
    const directory = resolve(get('--plan')), planDigest = get('--plan-digest')
    if (command === 'verify') {
      const result = verifyLiveArtifacts(directory, planDigest, get('--receipt-digest'))
      print(result)
      return result.verified ? 0 : 1
    }
    if (command === 'finalize') {
      const result = finalizeLiveArtifacts(directory, planDigest)
      print({ ...result, reportStatus: result.report.reportStatus, executionComplete: result.report.executionComplete,
        developmentGatePassed: result.report.developmentGatePassed })
      return 0
    }
    const loaded = loadLivePlan(directory, planDigest)
    if (command === 'check') {
      const summary = summarizeLiveLedger(loaded.plan, loaded.ledger)
      const report = buildLiveReport(loaded.plan, loaded.ledger)
      print({ ...summary, executionComplete: report.executionComplete, developmentGatePassed: report.developmentGatePassed,
        gateReasons: report.gateReasons, reportStatus: report.reportStatus, competitionAcceptancePassed: false })
      return exitForReport(report, summary, loaded.ledger.stopReason)
    }
    const mode = command === 'resume' ? get('--mode') : command === 'preflight' ? 'preflight' : 'live'
    if (mode !== 'live' && mode !== 'preflight') throw new Error('Invalid mode')
    const controller = new AbortController()
    const abort = () => controller.abort()
    process.once('SIGINT', abort); process.once('SIGTERM', abort)
    try {
      const execute = options.execute ?? (input => runPairedDevelopment({ mode: input.mode, directory: input.directory,
        signal: input.signal, firstArm: input.pair.firstArm, definitions: [liveCaseDefinition(input.item, developmentCases)],
        runtime: input.runtime, onArmStart: input.onArmStart, onArmResult: input.onArmResult }))
      const summary = await runLiveSuite({ directory, expectedDigest: planDigest, mode, resume: command === 'resume', signal: controller.signal,
        execute })
      const refreshed = loadLivePlan(directory, planDigest)
      const report = buildLiveReport(refreshed.plan, refreshed.ledger)
      saveReport(directory, report)
      const receipt = finalizeLiveArtifacts(directory, planDigest)
      print({ ...summary, executionComplete: report.executionComplete, developmentGatePassed: report.developmentGatePassed,
        gateReasons: report.gateReasons, reportStatus: report.reportStatus, receiptDigest: receipt.receiptDigest,
        receiptPath: receipt.receiptPath, competitionAcceptancePassed: false })
      const refreshedSummary = summarizeLiveLedger(refreshed.plan, refreshed.ledger)
      return exitForReport(report, refreshedSummary, refreshed.ledger.stopReason)
    } finally { process.removeListener('SIGINT', abort); process.removeListener('SIGTERM', abort) }
  } catch (error) {
    stderr.write((error instanceof Error ? error.message : 'Live evaluation failed; existing artifacts retained') + '\n')
    return 1
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  runLiveCli(process.argv.slice(2)).then(code => { process.exitCode = code })
}
