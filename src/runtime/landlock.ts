import { spawn, type ChildProcess, type SpawnOptions } from 'node:child_process'
import { existsSync, lstatSync, realpathSync } from 'node:fs'
import { isAbsolute } from 'node:path'
import { grantArgs, launcherPath, probe, type LandlockEnforcement } from '@deepseek-ai/node-addon-system/landlock-run'
import { bwrapExecutable } from './launcher.js'

const resourceLimitExecutable = '/usr/bin/prlimit'
const resourceLimitArgs = [
  '--cpu=600:600',
  '--as=21474836480:21474836480',
  '--nproc=256:256',
  '--fsize=268435456:268435456',
  '--nofile=4096:4096',
  '--core=0:0',
]

let cachedEnforcement: LandlockEnforcement | undefined

export function landlockEnforcement(): LandlockEnforcement {
  return cachedEnforcement ??= probe(launcherPath())
}

export function landlockSystemReadRoots(): string[] {
  return ['/usr', '/lib', '/lib64', '/bin', '/proc/self', '/dev/null', '/dev/zero', '/dev/random', '/dev/urandom', '/etc/ssl', '/etc/hosts', '/etc/resolv.conf', '/etc/nsswitch.conf', '/etc/gai.conf', '/etc/passwd', '/etc/group', '/etc/ld.so.cache', '/etc/localtime']
    .filter(path => existsSync(path))
}

export interface LandlockedCommand {
  readonly readOnly: readonly string[]
  readonly readWrite: readonly string[]
  readonly cwd: string
  readonly env: Readonly<Record<string, string>>
  readonly unshareNetwork?: boolean
  readonly networkBrokerSocket?: string
  readonly stdio?: SpawnOptions['stdio']
}

export function spawnLandlocked(command: string, args: readonly string[], options: LandlockedCommand): ChildProcess {
  if (landlockEnforcement() === 'unusable') throw new Error('Landlock filesystem confinement is unavailable')
  if (!existsSync(resourceLimitExecutable)) throw new Error('Process resource limit helper is unavailable')
  if (!isAbsolute(command) || !isAbsolute(options.cwd) || [...options.readOnly, ...options.readWrite].some(path => !isAbsolute(path))) {
    throw new Error('Landlock commands and grants must use absolute paths')
  }
  if (options.networkBrokerSocket && !options.unshareNetwork) throw new Error('A network broker requires an unshared network namespace')
  if (options.networkBrokerSocket) {
    const stat = lstatSync(options.networkBrokerSocket)
    if (!stat.isSocket() || realpathSync.native(options.networkBrokerSocket) !== options.networkBrokerSocket) throw new Error('Network broker socket must be a canonical Unix socket')
  }
  const readOnly = [...new Set(options.readOnly)]
  const readWrite = [...new Set(options.readWrite)].map(path => {
    if (path === '/') {
      throw new Error('Writable roots must be canonical and may not include the filesystem root')
    }
    try {
      const stat = lstatSync(path)
      if (stat.isSymbolicLink() || realpathSync.native(path) !== path) {
        throw new Error('Writable roots must be canonical and may not include the filesystem root')
      }
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
    }
    return path
  }).sort((left, right) => left.length - right.length || left.localeCompare(right))
  const bubblewrapArgs = [
    '--unshare-user', '--unshare-pid', '--die-with-parent', '--new-session', '--disable-userns', '--cap-drop', 'ALL',
    options.unshareNetwork ? '--unshare-net' : '--share-net',
    '--ro-bind', '/', '/', '--proc', '/proc', '--dev', '/dev',
    ...readWrite.filter(path => path !== '/dev/null').flatMap(path => ['--bind', path, path]),
    '--chdir', options.cwd,
    '--', launcherPath(), ...grantArgs({ readOnly, readWrite: options.networkBrokerSocket ? [...readWrite, options.networkBrokerSocket] : readWrite }),
    '--', resourceLimitExecutable, ...resourceLimitArgs, '--', command, ...args,
  ]
  return spawn(bwrapExecutable(), bubblewrapArgs, {
    cwd: options.cwd,
    env: { ...options.env },
    stdio: options.stdio ?? 'inherit',
  })
}
