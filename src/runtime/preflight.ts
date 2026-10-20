import { spawnSync } from 'node:child_process'
import { readFileSync, realpathSync, existsSync } from 'node:fs'
import { join } from 'node:path'
import { release } from 'node:os'
import {
  assertUnprivilegedCurrentIdentity,
  assertImmovableTaskRoots
} from './immovable-write-roots.js'
import { landlockEnforcement } from './landlock.js'
import { assertProfileIsolation, type Profile } from './profile.js'
import { privateRuntimeDirectory } from './runtime-directory.js'

export interface PreflightCheck {
  readonly id: string
  readonly status: 'pass' | 'fail' | 'not-checked'
  readonly detail: string
}
export interface StrictPreflight {
  readonly schemaVersion: 1
  readonly generatedAt: string
  readonly kernel: string
  readonly node: string
  readonly ready: boolean
  readonly checks: readonly PreflightCheck[]
}
export const processTreeLimits = {
  cpuQuotaPercent: 400,
  memoryMaxBytes: 20 * 1024 ** 3,
  memorySwapMaxBytes: 0,
  tasksMax: 256
} as const

/** Checks the actual cgroup, never an environment flag claiming a limit was installed. */
export function hasProcessTreeLimits(): boolean {
  try {
    const cgroup = readFileSync('/proc/self/cgroup', 'utf8')
      .split('\n')
      .find((line) => line.startsWith('0::'))
    if (!cgroup) return false
    const parts = cgroup.slice(3).split('/').filter(Boolean)
    if (!parts.length || parts.some((part) => part === '.' || part === '..')) return false
    const root = realpathSync.native('/sys/fs/cgroup'),
      directory = realpathSync.native(join(root, ...parts))
    if (!directory.startsWith(root + '/')) return false
    const read = (name: string) => readFileSync(join(directory, name), 'utf8').trim()
    const [quotaText, periodText] = read('cpu.max').split(/\s+/u),
      quota = Number(quotaText),
      period = Number(periodText)
    const memory = Number(read('memory.max')),
      swap = Number(read('memory.swap.max')),
      tasks = Number(read('pids.max'))
    return (
      quotaText !== 'max' &&
      Number.isSafeInteger(quota) &&
      quota > 0 &&
      Number.isSafeInteger(period) &&
      period > 0 &&
      (quota / period) * 100 <= processTreeLimits.cpuQuotaPercent &&
      Number.isSafeInteger(memory) &&
      memory > 0 &&
      memory <= processTreeLimits.memoryMaxBytes &&
      Number.isSafeInteger(swap) &&
      swap >= 0 &&
      swap <= processTreeLimits.memorySwapMaxBytes &&
      Number.isSafeInteger(tasks) &&
      tasks > 0 &&
      tasks <= processTreeLimits.tasksMax
    )
  } catch {
    return false
  }
}

/** Read-only host probes. No credentials are opened and no task/model/tool is dispatched. */
export function inspectStrictEnvironment(profile?: Profile): StrictPreflight {
  const checks: PreflightCheck[] = []
  const check = (id: string, fn: () => string) => {
    try {
      checks.push({ id, status: 'pass', detail: fn() })
    } catch (error) {
      checks.push({
        id,
        status: 'fail',
        detail: error instanceof Error ? error.message : 'Probe failed'
      })
    }
  }
  check('node', () => {
    if (Number(process.versions.node.split('.')[0]) < 24) throw new Error('Node 24+ is required')
    return process.version
  })
  check('linux-identity', () => {
    if (process.platform !== 'linux') throw new Error('Linux is required')
    assertUnprivilegedCurrentIdentity(readFileSync('/proc/self/status', 'utf8'))
    return 'Unprivileged identity; all UID/GID slots match and capability sets are empty'
  })
  check('landlock', () => {
    const level = landlockEnforcement()
    assertProfileIsolation({ isolationMode: 'strict', requireImmovableWriteRoots: true }, level)
    return 'full'
  })
  check('namespace-isolation', () => {
    const result = spawnSync(
      '/usr/bin/bwrap',
      [
        '--unshare-all',
        '--die-with-parent',
        '--new-session',
        '--cap-drop',
        'ALL',
        '--ro-bind',
        '/usr',
        '/usr',
        '--symlink',
        'usr/bin',
        '/bin',
        '--symlink',
        'usr/lib',
        '/lib',
        '--symlink',
        'usr/lib64',
        '/lib64',
        '--proc',
        '/proc',
        '--dev',
        '/dev',
        '--',
        '/usr/bin/true'
      ],
      { timeout: 5000, maxBuffer: 4096, env: { PATH: '/usr/bin:/bin' } }
    )
    if (result.error || result.status !== 0)
      throw new Error(
        'Bubblewrap namespace probe failed: ' +
          (result.stderr?.toString().trim().slice(0, 320) ?? 'unavailable')
      )
    return 'User, mount, PID and network namespace probe succeeded'
  })
  check('cgroup', () => {
    if (!hasProcessTreeLimits())
      throw new Error(
        'Run inside the final delegated cgroup: CPU ≤ 400%, memory ≤ 20 GiB, swap 0, tasks ≤ 256'
      )
    return 'Actual process-tree resource limits are installed'
  })
  check('resource-helper', () => {
    if (!existsSync('/usr/bin/prlimit')) throw new Error('prlimit is unavailable')
    return '/usr/bin/prlimit'
  })
  if (profile) {
    check('profile', () => {
      if (profile.isolationMode !== 'strict' || !profile.requireImmovableWriteRoots)
        throw new Error('The selected profile does not request strict isolation')
      return 'Strict profile; control paths checked by loadProfile'
    })
    check('task-roots', () => {
      assertImmovableTaskRoots([
        ...profile.grant.readRoots,
        ...profile.grant.writeRoots,
        ...profile.grant.repositories,
        ...(profile.git?.repositories.flatMap((r) => [
          r.path,
          ...r.remotes.map((m) => m.directory)
        ]) ?? [])
      ])
      return 'Read/write/Git ancestor chains cannot be renamed or chmodded by the task identity'
    })
  } else
    checks.push({
      id: 'profile-and-task-roots',
      status: 'not-checked',
      detail:
        'Supply --config with the target host profile; no deployment readiness can be inferred without it'
    })
  check('scratch-tmpfs', () => 'Private runtime tmpfs verified: ' + privateRuntimeDirectory())

  return {
    schemaVersion: 1,
    generatedAt: new Date().toISOString(),
    kernel: release(),
    node: process.version,
    ready: checks.every((c) => c.status === 'pass'),
    checks
  }
}
