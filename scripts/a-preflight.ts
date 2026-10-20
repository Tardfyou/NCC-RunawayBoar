import { parseArgs } from 'node:util'
import { inspectStrictEnvironment } from '../src/runtime/preflight.js'
import { loadProfile } from '../src/runtime/profile.js'
const { values } = parseArgs({ options: { config: { type: 'string' } } })
try {
  const report = inspectStrictEnvironment(values.config ? loadProfile(values.config) : undefined)
  console.log(JSON.stringify(report, null, 2))
  if (!report.ready) process.exitCode = 2
} catch (error) {
  console.error(error instanceof Error ? error.message : 'Preflight failed')
  process.exitCode = 1
}
