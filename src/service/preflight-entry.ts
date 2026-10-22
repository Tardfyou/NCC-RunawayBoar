import { loadProfile } from '../runtime/profile.js'
import { inspectStrictEnvironment } from '../runtime/preflight.js'
try {
  if (process.argv.length !== 3) throw new Error('Invalid probe arguments')
  const receipt = inspectStrictEnvironment(loadProfile(process.argv[2]!))
  process.stdout.write(JSON.stringify(receipt) + '\n')
  process.exitCode = receipt.ready ? 0 : 2
} catch {
  process.stderr.write('Strict environment probe failed.\n')
  process.exitCode = 1
}
