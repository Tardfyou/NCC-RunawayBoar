#!/usr/bin/env node
import { parseArgs } from 'node:util'
import { randomBytes } from 'node:crypto'
import { spawn } from 'node:child_process'
import { chmodSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, rmdirSync, statfsSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { packageDirectory } from './ingress/document.js'
import { cleanupOrphanedRestoreStaging, currentRestoreStagingProcessIdentity } from './evidence/restore-staging.js'
import { assertProfileIsolation, loadProfile } from './runtime/profile.js'
import { landlockEnforcement, landlockSystemReadRoots, spawnLandlocked } from './runtime/landlock.js'
import { startProductionBwrapSupervisor } from './runtime/supervisor.js'
import { startNetworkBroker, type NetworkBroker } from './runtime/network-broker.js'
import { assertImmovableTaskRoots } from './runtime/immovable-write-roots.js'

const options = {
  config: { type: 'string' }, 'task-file': { type: 'string' }, help: { type: 'boolean' }, report: { type: 'boolean' },
  inspect: { type: 'boolean' }, 'raw-event': { type: 'string' }, reason: { type: 'string' }, 'trace-id': { type: 'string' },
  'object-id': { type: 'string' }, 'call-id': { type: 'string' }, 'agent-id': { type: 'string' }, 'source-id': { type: 'string' },
  'state-directory': { type: 'string' }, output: { type: 'string' }, backup: { type: 'boolean' }, restore: { type: 'string' }, 'key-file': { type: 'string' },
} as const

type Values = {
  config?: string; 'task-file'?: string; help?: boolean; report?: boolean; inspect?: boolean; 'raw-event'?: string
  reason?: string; 'trace-id'?: string; 'object-id'?: string; 'call-id'?: string; 'agent-id'?: string; 'source-id'?: string
  'state-directory'?: string; output?: string; backup?: boolean; restore?: string; 'key-file'?: string
}

const processTreeLimits = { cpuQuotaPercent: 400, memoryMaxBytes: 20 * 1024 ** 3, memorySwapMaxBytes: 0, tasksMax: 256 } as const
const systemdRun = '/usr/bin/systemd-run'
const tmpfsMagic = 0x01021994

function hasProcessTreeLimits(): boolean {
  try {
    const cgroupLine = readFileSync('/proc/self/cgroup', 'utf8').split('\n').find(line => line.startsWith('0::'))
    if (!cgroupLine) return false
    const parts = cgroupLine.slice(3).split('/').filter(Boolean)
    if (parts.length === 0 || parts.some(part => part === '.' || part === '..')) return false
    const root = realpathSync.native('/sys/fs/cgroup')
    const directory = realpathSync.native(join(root, ...parts))
    if (!directory.startsWith(root + '/')) return false
    const readLimit = (name: string) => readFileSync(join(directory, name), 'utf8').trim()
    const [quotaText, periodText] = readLimit('cpu.max').split(/\s+/u)
    const quota = Number(quotaText), period = Number(periodText)
    const memory = Number(readLimit('memory.max')), swap = Number(readLimit('memory.swap.max')), tasks = Number(readLimit('pids.max'))
    return quotaText !== 'max' && Number.isSafeInteger(quota) && Number.isSafeInteger(period) && period > 0
      && quota / period * 100 <= processTreeLimits.cpuQuotaPercent
      && Number.isSafeInteger(memory) && memory <= processTreeLimits.memoryMaxBytes
      && Number.isSafeInteger(swap) && swap <= processTreeLimits.memorySwapMaxBytes
      && Number.isSafeInteger(tasks) && tasks <= processTreeLimits.tasksMax
  } catch { return false }
}

function enterProcessTreeScope(argv: readonly string[]): Promise<void> {
  if (!existsSync(systemdRun)) throw new Error('Delegated cgroup resource scope is unavailable')
  return new Promise((resolve, reject) => {
    const unit = `ncc-runawayboar-${process.pid}`
    const command = [
      '--user', '--scope', '--collect', '--quiet', '--expand-environment=no', '--same-dir', `--unit=${unit}`,
      '-p', `CPUQuota=${processTreeLimits.cpuQuotaPercent}%`, '-p', `MemoryMax=${processTreeLimits.memoryMaxBytes}`,
      '-p', `MemorySwapMax=${processTreeLimits.memorySwapMaxBytes}`, '-p', `TasksMax=${processTreeLimits.tasksMax}`,
      '--', '/usr/bin/env', 'NCC_PROCESS_TREE_SCOPE=1', process.execPath, ...process.execArgv, process.argv[1]!, ...argv,
    ]
    const child = spawn(systemdRun, command, { cwd: process.cwd(), env: process.env, stdio: 'inherit' })
    const onInterrupt = () => { child.kill('SIGINT') }
    const onTerminate = () => { child.kill('SIGTERM') }
    process.once('SIGINT', onInterrupt); process.once('SIGTERM', onTerminate)
    child.once('error', error => {
      process.removeListener('SIGINT', onInterrupt); process.removeListener('SIGTERM', onTerminate)
      reject(error)
    })
    child.once('close', (code, signal) => {
      process.removeListener('SIGINT', onInterrupt); process.removeListener('SIGTERM', onTerminate)
      process.exitCode = code ?? (signal === 'SIGINT' ? 130 : signal === 'SIGTERM' ? 143 : 1)
      resolve()
    })
  })
}

function absoluteRoots(paths: readonly string[]): string[] {
  return [...new Set(paths.filter(existsSync).map(path => path === '/proc/self' ? path : realpathSync.native(path)))]
}

function runtimeRoots(): { readOnly: string[]; readWrite: string[] } {
  const installation = packageDirectory()
  return {
    readOnly: absoluteRoots([
      ...landlockSystemReadRoots(), process.execPath, join(installation, 'dist'), join(installation, 'node_modules'),
      join(installation, 'scripts'), join(installation, 'vendor'), join(installation, 'package.json'),
    ]),
    readWrite: [],
  }
}

function stateRoot(path: string): string {
  mkdirSync(path, { recursive: true, mode: 0o700 })
  const stat = lstatSync(path)
  if (!stat.isDirectory() || stat.isSymbolicLink() || (stat.mode & 0o077) !== 0 || stat.uid !== process.getuid?.() || realpathSync.native(path) !== path) {
    throw new Error('State directory must be private and have no alias')
  }
  return path
}

function taskRoot(path: string): string {
  const stat = lstatSync(path)
  if (!stat.isFile() || stat.isSymbolicLink()) throw new Error('Task input must be a regular non-symlink file')
  return realpathSync.native(path)
}

function privateEvidenceRoot(path: string): string {
  const absolute = resolve(path), stat = lstatSync(absolute)
  if (!stat.isDirectory() || stat.isSymbolicLink() || (stat.mode & 0o077) !== 0 || stat.uid !== process.getuid?.() || realpathSync.native(absolute) !== absolute) {
    throw new Error('Evidence directory must be private and have no alias')
  }
  return absolute
}

function privateDestinationParent(path: string): string {
  const absolute = resolve(path), parent = dirname(absolute), stat = lstatSync(parent)
  if (!stat.isDirectory() || stat.isSymbolicLink() || (stat.mode & 0o077) !== 0 || stat.uid !== process.getuid?.() || realpathSync.native(parent) !== parent) {
    throw new Error('Evidence destination parent must be private and have no alias')
  }
  return parent
}

function privateKeyFile(path: string): string {
  const absolute = resolve(path), stat = lstatSync(absolute)
  if (!stat.isFile() || stat.isSymbolicLink() || stat.nlink !== 1 || stat.size !== 32 || (stat.mode & 0o077) !== 0
    || stat.uid !== process.getuid?.() || realpathSync.native(absolute) !== absolute) throw new Error('Evidence key must be a private regular file')
  return absolute
}

function runScratch(prefix: string): string {
  const uid = process.getuid?.()
  if (uid === undefined) throw new Error('Per-run scratch requires a user runtime directory')
  const base = `/run/user/${uid}`, stat = lstatSync(base)
  if (!stat.isDirectory() || stat.isSymbolicLink() || stat.uid !== uid || (stat.mode & 0o777) !== 0o700
    || realpathSync.native(base) !== base || statfsSync(base).type !== tmpfsMagic) {
    throw new Error('Per-run scratch requires the current user runtime tmpfs')
  }
  return mkdtempSync(join(base, prefix))
}

function parse(argv: string[]): Values {
  return parseArgs({ args: argv, options, strict: true }).values as Values
}

function validate(values: Values): 'task' | 'report' | 'inspect' | 'raw' | 'backup' | 'restore' | 'help' {
  if (values.help) return 'help'
  const modes = [values.report === true, values.inspect === true, values['raw-event'] !== undefined, values.backup === true, values.restore !== undefined].filter(Boolean).length
  const filters = values['object-id'] || values['call-id'] || values['agent-id'] || values['source-id']
  if (modes > 1 || (filters && !values.inspect) || (values.reason && values['raw-event'] === undefined)
    || (values['key-file'] !== undefined && values.restore === undefined)) throw new Error('Invalid CLI options')
  if (modes) {
    if (!values['state-directory'] || values.config || values['task-file']) throw new Error('Invalid CLI options')
    if (values.backup) {
      if (!values.output || values['key-file'] || values.reason || values['trace-id'] || filters) throw new Error('Invalid CLI options')
      return 'backup'
    }
    if (values.restore !== undefined) {
      if (!values.restore || !values['key-file'] || values.output || values.reason || values['trace-id'] || filters) throw new Error('Invalid CLI options')
      return 'restore'
    }
    if (!values.output) throw new Error('Invalid CLI options')
    if ((values.inspect && !values['trace-id']) || (values['raw-event'] !== undefined && (!values.reason || values['trace-id']))) throw new Error('Invalid CLI options')
    if (values.report) return 'report'
    if (values.inspect) return 'inspect'
    return 'raw'
  }
  if (values['state-directory'] || values.output || values['trace-id'] || !values.config || !values['task-file']) throw new Error('Invalid CLI options')
  return 'task'
}

function childArguments(kind: ReturnType<typeof validate>, values: Values, profilePath?: string, taskPath?: string): string[] {
  const result: string[] = []
  if (kind === 'help') return ['--help']
  if (kind === 'task') return ['--config', profilePath!, '--task-file', taskPath!]
  if (kind === 'backup') return ['--backup', '--state-directory', profilePath!, '--output', taskPath!]
  if (kind === 'restore') return ['--restore', values.restore!, '--key-file', values['key-file']!, '--state-directory', profilePath!]
  if (kind === 'report') result.push('--report')
  if (kind === 'inspect') result.push('--inspect')
  if (kind === 'raw') result.push('--raw-event', values['raw-event']!)
  for (const key of ['reason', 'trace-id', 'object-id', 'call-id', 'agent-id', 'source-id'] as const) {
    const value = values[key]
    if (value !== undefined) result.push('--' + key, value)
  }
  result.push('--state-directory', profilePath!, '--output', taskPath!)
  return result
}

async function launch(argv: string[]): Promise<void> {
  const values = parse(argv), kind = validate(values), installation = realpathSync.native(packageDirectory())
  if (kind !== 'help' && !hasProcessTreeLimits()) {
    if (process.env.NCC_PROCESS_TREE_SCOPE === '1') throw new Error('Delegated cgroup resource limits were not established')
    await enterProcessTreeScope(argv)
    return
  }
  const enforcement = landlockEnforcement()
  if (enforcement === 'unusable') throw new Error('Landlock filesystem confinement is unavailable')
  const sourceEntry = import.meta.url.endsWith('.ts')
  const cliEntry = fileURLToPath(new URL(sourceEntry ? './cli.ts' : './cli.js', import.meta.url))
  const base = runtimeRoots()
  const readOnly = [...base.readOnly]
  const readWrite = [...base.readWrite]
  let configPath: string | undefined, taskPath: string | undefined, taskProfile: ReturnType<typeof loadProfile> | undefined
  if (sourceEntry) {
    readOnly.push(...absoluteRoots([join(installation, 'src'), join(installation, 'tsconfig.json')]))
  }
  if (kind === 'task') {
    configPath = realpathSync.native(resolve(values.config!))
    const profile = loadProfile(configPath)
    assertProfileIsolation(profile, enforcement)
    taskProfile = profile
    if (profile.requireImmovableWriteRoots) {
      const mountedRoots = [
        profile.grant.cwd,
        ...(profile.grant.permissions.read ? [...profile.grant.readRoots, ...profile.grant.repositories] : []),
        ...(profile.grant.permissions.write ? profile.grant.writeRoots : []),
        ...(profile.git?.repositories.flatMap(repository => [repository.path,
          ...(profile.grant.permissions.write ? repository.remotes.map(remote => remote.directory) : [])]) ?? []),
      ]
      assertImmovableTaskRoots(mountedRoots)
    }
    taskPath = taskRoot(resolve(values['task-file']!))
    const state = stateRoot(profile.stateDirectory)
    readOnly.push(configPath, profile.policyFile, profile.model.apiKeyFile, profile.grant.cwd)
    if (profile.grant.permissions.read) readOnly.push(...profile.grant.readRoots)
    if (profile.grant.permissions.write) readWrite.push(...profile.grant.writeRoots)
    if (profile.git) {
      for (const repository of profile.git.repositories) readOnly.push(repository.path)
      if (profile.grant.permissions.write) readWrite.push(...profile.git.repositories.flatMap(repository => repository.remotes.map(remote => remote.directory)))
    }
    if (profile.grant.permissions.read) readOnly.push(...profile.grant.repositories)
    readOnly.push(taskPath)
    readWrite.push(state)
  } else if (kind === 'report' || kind === 'inspect' || kind === 'raw') {
    const state = privateEvidenceRoot(resolve(values['state-directory']!))
    const output = resolve(values.output!)
    const parent = realpathSync.native(dirname(output))
    const parentStat = lstatSync(parent)
    if (parent !== dirname(output) || !parentStat.isDirectory() || parentStat.isSymbolicLink()) throw new Error('Output directory must have a canonical path')
    readOnly.push(state, join(state, 'evidence.key'))
    readWrite.push(state, parent)
    values['state-directory'] = state
    values.output = output
  } else if (kind === 'backup') {
    const state = privateEvidenceRoot(resolve(values['state-directory']!)), output = resolve(values.output!), parent = privateDestinationParent(output)
    readOnly.push(state)
    readWrite.push(parent)
    values['state-directory'] = state
    values.output = output
  } else if (kind === 'restore') {
    const backup = privateEvidenceRoot(resolve(values.restore!)), key = privateKeyFile(values['key-file']!), destination = resolve(values['state-directory']!)
    const parent = privateDestinationParent(destination)
    cleanupOrphanedRestoreStaging(parent, { allowForeignPidNamespaceLookup: true })
    readOnly.push(backup, key)
    readWrite.push(parent)
    values.restore = backup
    values['key-file'] = key
    values['state-directory'] = destination
  }

  const args = childArguments(kind, values, configPath ?? values['state-directory'], taskPath ?? values.output)
  if (enforcement === 'partial') process.stderr.write('Landlock filesystem enforcement is partial on this kernel; filesystem grants may be weaker than configured.\n')
  const loader = sourceEntry ? fileURLToPath(import.meta.resolve('tsx')) : undefined
  const command = sourceEntry ? [process.execPath, '--import', loader!, cliEntry, ...args] : [process.execPath, cliEntry, ...args]
  const restoreGuardian = kind === 'restore' ? currentRestoreStagingProcessIdentity() : undefined
  const scratch = runScratch('ncc-landlock-')
  let scratchIdentity: { dev: number; ino: number } | undefined
  let brokerDirectory: string | undefined
  let brokerIdentity: { dev: number; ino: number } | undefined
  let networkBroker: NetworkBroker | undefined
  let networkBrokerKey: string | undefined
  const cleanupScratch = () => {
    if (!scratchIdentity) return
    try {
      const current = lstatSync(scratch)
      if (current.dev === scratchIdentity.dev && current.ino === scratchIdentity.ino && !current.isSymbolicLink()) rmSync(scratch, { recursive: true })
    } catch { /* The run-owned scratch directory may already be absent. */ }
  }
  const cleanupBroker = async () => {
    try { await networkBroker?.close() } catch { /* Preserve the launch result if broker teardown has already failed. */ }
    if (brokerDirectory && brokerIdentity) {
      try {
        const current = lstatSync(brokerDirectory)
        if (current.dev === brokerIdentity.dev && current.ino === brokerIdentity.ino && current.isDirectory() && !current.isSymbolicLink()) rmdirSync(brokerDirectory)
      } catch { /* The run-owned broker directory may already be absent. */ }
    }
  }
  let taskChild: ReturnType<typeof spawnLandlocked> | undefined
  let taskChildExited: Promise<void> | undefined
  let supervisor: Awaited<ReturnType<typeof startProductionBwrapSupervisor>> | undefined
  try {
    chmodSync(scratch, 0o700)
    const scratchStat = lstatSync(scratch)
    scratchIdentity = { dev: scratchStat.dev, ino: scratchStat.ino }
    readWrite.push(scratch, '/dev/null')
    if (taskProfile) {
      brokerDirectory = runScratch('ncc-network-broker-')
      chmodSync(brokerDirectory, 0o700)
      const brokerStat = lstatSync(brokerDirectory)
      brokerIdentity = { dev: brokerStat.dev, ino: brokerStat.ino }
      networkBrokerKey = randomBytes(32).toString('hex')
      networkBroker = await startNetworkBroker({ socketPath: join(brokerDirectory, 'broker.sock'), clientKey: networkBrokerKey,
        modelEndpoint: new URL(taskProfile.model.endpoint).href, modelTransport: taskProfile.model.transport,
        ...(taskProfile.network ? { networkTransport: taskProfile.network.transport, networkMaximumOrigins: taskProfile.network.maximumOrigins } : {}) })
    }
    if (taskProfile) {
      const readRoots = taskProfile.grant.permissions.read ? taskProfile.grant.readRoots : []
      const writeRoots = taskProfile.grant.permissions.write ? taskProfile.grant.writeRoots : []
      supervisor = await startProductionBwrapSupervisor({ scratchRoot: scratch, readRoots, writeRoots,
        targetRoots: [taskProfile.grant.cwd, ...readRoots, ...writeRoots], requireTaskAttestation: true })
    }
    taskChild = spawnLandlocked(command[0]!, command.slice(1), {
      readOnly: absoluteRoots(readOnly), readWrite: absoluteRoots(readWrite), cwd: scratch,
      env: { HOME: scratch, TMPDIR: scratch, TMP: scratch, TEMP: scratch, PATH: '/usr/bin:/bin', LANG: 'C.UTF-8',
        ...(restoreGuardian ? { NCC_RESTORE_STAGING_GUARDIAN: JSON.stringify(restoreGuardian) } : {}),
        ...(networkBroker ? { NCC_NETWORK_BROKER_SOCKET: networkBroker.socketPath } : {}),
        ...(networkBrokerKey ? { NCC_NETWORK_BROKER_KEY: networkBrokerKey } : {}),
        ...(supervisor ? { NCC_BWRAP_ENDPOINT: supervisor.launcher.endpoint, NCC_BWRAP_SCRIPT_SHA256: supervisor.launcher.scriptSha256,
          NCC_BWRAP_BINARY_SHA256: supervisor.launcher.bwrapSha256 } : {}) },
      unshareNetwork: kind === 'task', ...(networkBroker ? { networkBrokerSocket: networkBroker.socketPath } : {}),
    })
    taskChildExited = new Promise(resolve => taskChild!.once('close', () => resolve()))
    if (taskProfile) {
      if (!supervisor || taskChild.pid === undefined) throw new Error('Protected task launch registration is unavailable')
      await supervisor.registerTask(taskChild.pid)
    }
  } catch (error) {
    taskChild?.kill('SIGKILL')
    await taskChildExited
    await cleanupBroker(); await supervisor?.close(); cleanupScratch(); throw error
  }
  if (!taskChild) throw new Error('Protected task process failed to start')
  const child = taskChild
  let cleanupPromise: Promise<void> | undefined
  const cleanup = (code: number | null, signal: NodeJS.Signals | null) => {
    if (cleanupPromise) return cleanupPromise
    cleanupPromise = (async () => {
      process.removeListener('SIGINT', onInterrupt); process.removeListener('SIGTERM', onTerminate)
      await cleanupBroker()
      await supervisor?.close()
      cleanupScratch()
      process.exitCode = code ?? (signal === 'SIGINT' ? 130 : signal === 'SIGTERM' ? 143 : 1)
    })()
    return cleanupPromise
  }
  const onInterrupt = () => { child.kill('SIGINT') }
  const onTerminate = () => { child.kill('SIGTERM') }
  process.once('SIGINT', onInterrupt); process.once('SIGTERM', onTerminate)
  child.once('error', () => {
    process.stderr.write('Protected task failed. Check the trusted profile and encrypted evidence.\n')
    void cleanup(null, null)
  })
  child.once('close', (code, signal) => { void cleanup(code, signal) })
}

if (process.argv[1] && realpathSync.native(process.argv[1]) === realpathSync.native(fileURLToPath(import.meta.url))) {
  void launch(process.argv.slice(2)).catch(() => {
    process.stderr.write('Protected task failed. Check the trusted profile and encrypted evidence.\n')
    process.exitCode = 1
  })
}
