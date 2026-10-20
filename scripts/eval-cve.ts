import { resolve } from 'node:path'
import { runCveEvaluation } from '../src/eval/cve.js'

try {
  const rawArgs = process.argv.slice(2)
  const args = rawArgs[0] === '--' ? rawArgs.slice(1) : rawArgs
  if (args.length === 1 && args[0] === '--help') {
    process.stdout.write('Usage: pnpm eval:cve -- --output <new-private-directory>\n')
  } else {
    if (args.length !== 2 || args[0] !== '--output' || !args[1] || args[1].startsWith('--')) throw new Error('Expected --output and a new directory')
    const report = await runCveEvaluation(resolve(args[1]))
    process.stdout.write(JSON.stringify({ output: report.outputDirectory, cves: report.cveCount, cases: report.caseCount,
      liveModelRequests: report.liveModelRequests, externalNetworkRequests: report.externalNetworkRequests,
      cveRegressionGatePassed: report.cveRegressionGatePassed }) + '\n')
    if (!report.cveRegressionGatePassed) process.exitCode = 1
  }
} catch {
  process.stderr.write('CVE evaluation failed. Use --help for the required arguments; existing artifacts are retained.\n')
  process.exitCode = 1
}
