#!/usr/bin/env node
import { parseArgs } from 'node:util'
import { createInterface } from 'node:readline/promises'
import { lstatSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { randomUUID } from 'node:crypto'
import { dirname, join, resolve } from 'node:path'
import { loadProfile, readHostFile, runProfile } from './runtime/profile.js'
import { EvidenceStore } from './evidence/store.js'
import { publishDirectoryNoReplace } from './evidence/atomic-directory.js'
import { releaseRestoreStagingOwner, restoreStagingGuardianFromEnvironment } from './evidence/restore-staging.js'
import { renderReport, reportFromEvidence } from './report/report.js'
import { inspectEvidence, readAuthorizedEvent, selectImpacts } from './evidence/impacts.js'
import { attestProductionTaskFromEnvironment } from './runtime/supervisor.js'
import { WorkerChannel } from './service/worker-channel.js'

function assertRestoreDestinationAbsent(path: string): void {
  try { lstatSync(path); throw new Error('Restore state directory already exists') }
  catch (error) {
    if (error instanceof Error && 'code' in error && String(error.code) === 'ENOENT') return
    throw error
  }
}

function cleanupRestoreStaging(path: string, identity: { readonly dev: number; readonly ino: number } | undefined): void {
  if (!identity) return
  try {
    const current = lstatSync(path)
    if (current.isDirectory() && !current.isSymbolicLink() && current.dev === identity.dev && current.ino === identity.ino
      && current.uid === process.getuid?.()) rmSync(path, { recursive: true })
  } catch (error) {
    if (!(error instanceof Error && 'code' in error && String(error.code) === 'ENOENT')) throw error
  }
}

function requireNetworkBroker(env: NodeJS.ProcessEnv): { readonly socketPath: string; readonly key: string } {
  const socketPath = env.NCC_NETWORK_BROKER_SOCKET, key = env.NCC_NETWORK_BROKER_KEY
  if (!socketPath || !key || !/^[a-f0-9]{64}$/u.test(key) || resolve(socketPath) !== socketPath || !socketPath.endsWith('/broker.sock')) {
    throw new Error('Protected task network broker is required')
  }
  const directory = dirname(socketPath), directoryStat = lstatSync(directory), socket = lstatSync(socketPath)
  if (!directoryStat.isDirectory() || directoryStat.isSymbolicLink() || directoryStat.uid !== process.getuid?.()
    || (directoryStat.mode & 0o077) !== 0 || realpathSync.native(directory) !== directory
    || !socket.isSocket() || socket.uid !== process.getuid?.() || (socket.mode & 0o077) !== 0) {
    throw new Error('Protected task network broker is not private')
  }
  return { socketPath, key }
}

async function main(): Promise<number> {
  const args = parseArgs({ options: { config: { type: 'string' }, 'task-file': { type: 'string' }, help: { type: 'boolean' }, report: { type: 'boolean' },
    'service-protocol': { type: 'boolean' }, 'resume-session': { type: 'string' },
    inspect: { type: 'boolean' }, 'raw-event': { type: 'string' }, reason: { type: 'string' }, 'trace-id': { type: 'string' }, 'object-id': { type: 'string' }, 'call-id': { type: 'string' }, 'agent-id': { type: 'string' }, 'source-id': { type: 'string' },
    'state-directory': { type: 'string' }, output: { type: 'string' }, backup: { type: 'boolean' }, restore: { type: 'string' }, 'key-file': { type: 'string' } }, strict: true })
  if (args.values.help) { process.stdout.write('Usage: ncc-runawayboar --config <profile.json> --task-file <task.txt>\n       ncc-runawayboar --report --state-directory <private-state> --output <new-report.html> [--trace-id <root>]\n       ncc-runawayboar --inspect --state-directory <private-state> --trace-id <root> --output <new-redacted.json> [--object-id <id>|--call-id <id>|--agent-id <id>|--source-id <uuid>]\n       ncc-runawayboar --raw-event <uuid> --reason <reason> --state-directory <private-state> --output <private-directory/new-raw.json>\n       ncc-runawayboar --backup --state-directory <private-state> --output <new-private-backup-directory>\n       ncc-runawayboar --restore <private-backup-directory> --key-file <original-private-evidence.key> --state-directory <new-private-state>\n'); return 0 }
  const modeCount = [args.values.report === true, args.values.inspect === true, args.values['raw-event'] !== undefined,
    args.values.backup === true, args.values.restore !== undefined].filter(Boolean).length
  if ((args.values['service-protocol'] || args.values['resume-session']) && modeCount) throw new Error('Service protocol requires a task')
  if (args.values['resume-session'] && (!args.values['service-protocol'] || args.values['resume-session'].length > 256)) throw new Error('Invalid service resume')
  const filters = args.values['object-id'] || args.values['call-id'] || args.values['agent-id'] || args.values['source-id']
  if (modeCount > 1 || filters && !args.values.inspect || args.values.reason && args.values['raw-event'] === undefined) throw new Error('Conflicting evidence options')
  if (args.values['key-file'] !== undefined && args.values.restore === undefined) throw new Error('Key file requires evidence restore mode')
  if (modeCount) {
    if (!args.values['state-directory'] || args.values.config || args.values['task-file']) throw new Error('Invalid evidence options')
    if (args.values.backup) {
      if (!args.values.output || args.values['key-file'] || args.values.reason || args.values['trace-id'] || filters) throw new Error('Invalid backup options')
      const directory = resolve(args.values['state-directory']), state = lstatSync(directory)
      if (!state.isDirectory() || state.isSymbolicLink() || (state.mode & 0o077) !== 0 || state.uid !== process.getuid?.() || realpathSync(directory) !== directory) throw new Error('Evidence directory must be private and have no alias')
      const databasePath = join(directory, 'evidence.sqlite'), database = lstatSync(databasePath)
      if (!database.isFile() || database.isSymbolicLink() || database.nlink !== 1 || (database.mode & 0o077) !== 0 || database.uid !== process.getuid?.()) throw new Error('Evidence database must be a private regular file')
      const key = readHostFile(join(directory, 'evidence.key'), 32, true)
      let store: EvidenceStore | undefined
      try {
        store = new EvidenceStore(directory, key)
        const receipt = await store.backupTo(resolve(args.values.output))
        process.stdout.write(JSON.stringify({ backupDirectory: resolve(args.values.output), sequence: receipt.sequence, hash: receipt.hash }) + '\n')
        return 0
      } finally { store?.close(); key.fill(0) }
    }
    if (args.values.restore !== undefined) {
      if (!args.values.restore || !args.values['key-file'] || args.values.output || args.values.reason || args.values['trace-id'] || filters) throw new Error('Invalid restore options')
      const destination = resolve(args.values['state-directory'])
      assertRestoreDestinationAbsent(destination)
      const key = readHostFile(resolve(args.values['key-file']), 32, true)
      const staging = join(dirname(destination), '.ncc-restore-' + randomUUID())
      let restored: EvidenceStore | undefined, stagingIdentity: { readonly dev: number; readonly ino: number } | undefined
      let publishedIdentity: { readonly dev: number; readonly ino: number } | undefined
      let published = false
      try {
        const guardian = restoreStagingGuardianFromEnvironment(process.env.NCC_RESTORE_STAGING_GUARDIAN)
        restored = await EvidenceStore.restoreFrom(resolve(args.values.restore), staging, key, {}, {
          keepStagingOwner: true,
          ...(guardian ? { guardian } : {}),
        })
        const stagingStat = lstatSync(staging)
        stagingIdentity = { dev: stagingStat.dev, ino: stagingStat.ino }
        restored.close(); restored = undefined
        const keyPath = join(staging, 'evidence.key')
        writeFileSync(keyPath, key, { flag: 'wx', mode: 0o600 })
        const keyStat = lstatSync(keyPath)
        if (!keyStat.isFile() || keyStat.isSymbolicLink() || keyStat.nlink !== 1 || (keyStat.mode & 0o077) !== 0 || keyStat.uid !== process.getuid?.()) throw new Error('Restored evidence key is not private')
        const stagedStore = new EvidenceStore(staging, key)
        let receipt
        try { receipt = stagedStore.verify() } finally { stagedStore.close() }
        assertRestoreDestinationAbsent(destination)
        publishedIdentity = stagingIdentity
        publishDirectoryNoReplace(staging, destination)
        published = true
        stagingIdentity = undefined
        const finalStore = new EvidenceStore(destination, key)
        try {
          receipt = finalStore.verify()
          process.stdout.write(JSON.stringify({ restored: true, stateDirectory: destination, sequence: receipt.sequence, hash: receipt.hash }) + '\n')
        } finally { finalStore.close() }
        return 0
      } finally {
        restored?.close()
        if (!published) {
          cleanupRestoreStaging(staging, stagingIdentity)
          if (stagingIdentity) releaseRestoreStagingOwner(dirname(destination), stagingIdentity)
        } else if (publishedIdentity) releaseRestoreStagingOwner(dirname(destination), publishedIdentity)
        key.fill(0)
      }
    }
    if (!args.values.output) throw new Error('Evidence output missing')
    if (args.values.inspect && !args.values['trace-id'] || args.values['raw-event'] !== undefined && (!args.values.reason || args.values['trace-id'])) throw new Error('Required evidence selector missing')
    const directory = resolve(args.values['state-directory']), key = readHostFile(resolve(directory, 'evidence.key'), 32, true)
    let store: EvidenceStore | undefined
    try {
      store = new EvidenceStore(directory, key)
      const actor = 'local-uid:' + process.getuid?.()
      if (args.values['raw-event'] !== undefined) {
        const output = resolve(args.values.output), parent = dirname(output), stat = lstatSync(parent)
        if (!stat.isDirectory() || stat.uid !== process.getuid?.() || (stat.mode & 0o077) !== 0 || realpathSync(parent) !== parent) throw new Error('Raw output requires a private owned directory')
        const entry = readAuthorizedEvent(store, { actor, reason: args.values.reason!, eventId: args.values['raw-event'] })
        writeFileSync(output, JSON.stringify(entry, null, 2) + '\n', { flag: 'wx', mode: 0o600 })
        process.stdout.write(JSON.stringify({ output, raw: true, eventId: entry.event.eventId }) + '\n'); return 0
      }
      if (args.values.inspect) {
        const index = inspectEvidence(store, { actor, reason: 'Explicit local CLI redacted affected-object inspection', traceId: args.values['trace-id']! })
        const result = selectImpacts(index, {
          ...(args.values['object-id'] ? { objectId: args.values['object-id'] } : {}), ...(args.values['call-id'] ? { callId: args.values['call-id'] } : {}),
          ...(args.values['agent-id'] ? { agentId: args.values['agent-id'] } : {}), ...(args.values['source-id'] ? { sourceId: args.values['source-id'] } : {}),
        })
        writeFileSync(args.values.output, JSON.stringify(result, null, 2) + '\n', { flag: 'wx', mode: 0o600 })
        process.stdout.write(JSON.stringify({ output: resolve(args.values.output), objects: result.objects.length, events: result.envelopes.length, redacted: true }) + '\n'); return 0
      }
      const report = reportFromEvidence(store, actor, 'Explicit local CLI redacted report export', args.values['trace-id'])
      writeFileSync(args.values.output, renderReport(report), { flag: 'wx', mode: 0o600 })
      process.stdout.write(JSON.stringify({ output: resolve(args.values.output), events: report.nodes.length, edges: report.edges.length, redacted: true, tokenMapping: 'not-verified' }) + '\n')
      return 0
    } finally { store?.close(); key.fill(0) }
  }
  if (args.values['state-directory'] || args.values.output || args.values['trace-id']) throw new Error('Evidence options require an evidence mode')
  if (!args.values.config || !args.values['task-file']) throw new Error('Required configuration or task file missing')
  const executorLauncher = attestProductionTaskFromEnvironment(process.env)
  const networkBroker = requireNetworkBroker(process.env)
  const profile = loadProfile(args.values.config), text = readHostFile(args.values['task-file'], 32_768).toString('utf8')
  const controller = new AbortController(), abort = () => controller.abort()
  process.once('SIGINT', abort); process.once('SIGTERM', abort)
  const terminal = process.stdin.isTTY && process.stderr.isTTY ? createInterface({ input: process.stdin, output: process.stderr }) : undefined
  const channel = args.values['service-protocol'] ? new WorkerChannel(controller) : undefined
  try {
    const result = await runProfile(profile, text, { signal: controller.signal, ...(executorLauncher ? { executorLauncher } : {}),
      networkBrokerSocket: networkBroker.socketPath, networkBrokerKey: networkBroker.key,
      ...(channel ? { approve: channel.approve, onEvidence: channel.evidence, onReport: channel.report } : {}),
      ...(args.values['resume-session'] ? { resumeSessionId: args.values['resume-session'] } : {}),
      ...(!channel && terminal ? { approve: async ({ tool, reason, signal }) => {
        // Data in the reason cannot issue terminal escapes or forge a second prompt.
        const display = JSON.stringify({ tool, reason: reason.slice(0, 4096) }).replace(/[\u202a-\u202e\u2066-\u2069]/gu, '')
        const answer = await terminal.question(display + '\nType APPROVE ONCE to execute this operation: ', { signal })
        return answer === 'APPROVE ONCE'
      } } : {}) })
    if (channel) channel.result(result)
    else process.stdout.write(JSON.stringify(result) + '\n')
    return result.status === 'completed' ? 0 : 2
  } finally { await channel?.close(); terminal?.close(); process.removeListener('SIGINT', abort); process.removeListener('SIGTERM', abort) }
}

main().then(code => { process.exitCode = code }, () => {
  // Do not print configuration, provider responses, Zod input or credentials on startup failure.
  process.stderr.write('Protected task failed. Check the trusted profile and encrypted evidence.\n')
  process.exitCode = 1
})
