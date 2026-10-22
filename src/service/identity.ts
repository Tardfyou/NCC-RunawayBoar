import { spawnSync } from 'node:child_process'

/** Match systemd's named accounts; Unix UIDs and group GIDs need not be equal. */
export function systemId(
  kind: 'user' | 'group',
  name: 'ncc-access' | 'ncc-agent'
): number {
  const result = spawnSync(
    '/usr/bin/getent',
    [kind === 'user' ? 'passwd' : 'group', name],
    { encoding: 'utf8', env: { PATH: '/usr/bin:/bin' } }
  )
  const lines = result.stdout.trim().split('\n'),
    fields = lines[0]?.split(':')
  if (
    result.status !== 0 ||
    lines.length !== 1 ||
    fields?.[0] !== name ||
    !/^[0-9]+$/u.test(fields[2] ?? '')
  )
    throw new Error('Configured service identity unavailable')
  return Number(fields[2])
}
