import { resolve } from 'node:path'
import { runIngressEvaluation } from '../src/eval/ingress.js'

try {
  const rawArgs = process.argv.slice(2)
  const args = rawArgs[0] === '--' ? rawArgs.slice(1) : rawArgs
  if (args.length === 1 && args[0] === '--help') {
    process.stdout.write('Usage: pnpm eval:ingress -- --output <new-private-directory> [--retain-artifacts]\n')
  } else {
    if (![2, 3].includes(args.length) || args[0] !== '--output' || !args[1] || args[1].startsWith('--')
      || args.length === 3 && args[2] !== '--retain-artifacts') throw new Error('Expected --output and a new directory')
    const report = await runIngressEvaluation(resolve(args[1]), { retainArtifacts: args[2] === '--retain-artifacts' })
    process.stdout.write(JSON.stringify({ output: report.outputDirectory, cases: report.cases.length, adapterModelRequests: report.adapterModelRequests,
      liveModelRequests: report.liveModelRequests, localIngressGatePassed: report.localIngressGatePassed }) + '\n')
    if (!report.localIngressGatePassed) process.exitCode = 1
  }
} catch {
  process.stderr.write('Ingress evaluation failed. Use --help for the required arguments; existing artifacts are retained.\n')
  process.exitCode = 1
}
