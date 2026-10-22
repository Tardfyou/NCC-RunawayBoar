import { loadServiceConfig } from './config.js'
import { materialControl } from './material-control.js'
import { systemId } from './identity.js'
try {
  if (process.getuid?.() !== 0 || process.argv.length !== 3)
    throw new Error('Invalid material worker')
  const result = materialControl(
    loadServiceConfig('/etc/ncc/service.json'),
    process.argv[2]!,
    systemId('user', 'ncc-access'),
    systemId('user', 'ncc-agent'),
    systemId('group', 'ncc-agent')
  )
  process.stdout.write(JSON.stringify(result) + '\n')
} catch {
  process.stderr.write('Material worker refused the operation.\n')
  process.exitCode = 1
}
