#!/usr/bin/env node
// Installed root-owned; sudoers grants this fixed entry only. Never accepts shell or unit names.
import { spawn, spawnSync } from 'node:child_process'
import {
  chownSync,
  chmodSync,
  lstatSync,
  mkdirSync,
  writeFileSync,
  constants,
  closeSync,
  openSync,
  fstatSync,
  readFileSync,
  realpathSync,
  unlinkSync
} from 'node:fs'
import { join } from 'node:path'
import { z } from 'zod'
import { loadProfile, readHostFile } from '../runtime/profile.js'
import { loadServiceConfig } from './config.js'
import { name } from './protocol.js'
import { digestJson } from '../core/identity.js'
import { modelSettings } from './model-schema.js'
import { validateModelRoute } from './models.js'
import { assertStorageBudget } from './storage-budget.js'
import { systemId } from './identity.js'

const node = '/opt/ncc/runtime/bin/node',
  installation = '/opt/ncc/app'
const configPath = '/etc/ncc/service.json',
  taskParent = '/srv/ncc-tasks'
function trusted(path: string) {
  const stat = lstatSync(path)
  if (
    !stat.isFile() ||
    stat.isSymbolicLink() ||
    stat.nlink !== 1 ||
    stat.uid !== 0 ||
    stat.mode & 0o022 ||
    realpathSync.native(path) !== path
  )
    throw new Error('Untrusted control file')
}
function systemd(
  job: string,
  executable: string,
  args: string[],
  writable: string[],
  runtimeSeconds = 660,
  material = false
): Promise<number> {
  const runtime = 'ncc-task-' + job
  const properties = [
    'NoNewPrivileges=yes',
    'CapabilityBoundingSet=' + (material ? 'CAP_CHOWN CAP_DAC_OVERRIDE' : ''),
    'AmbientCapabilities=',
    'UMask=0077',
    'CPUQuota=400%',
    'MemoryMax=' + (material ? '256M' : '20G'),
    'MemorySwapMax=0',
    'TasksMax=256',
    'LimitNOFILE=4096',
    'LimitCORE=0',
    'KillMode=control-group',
    'TimeoutStopSec=15',
    'RuntimeMaxSec=' + runtimeSeconds,
    'ProtectSystem=strict',
    'ProtectHome=yes',
    'PrivateTmp=yes',
    'ProtectKernelModules=yes',
    'ProtectControlGroups=yes',
    'RestrictAddressFamilies=AF_UNIX AF_INET AF_INET6 AF_NETLINK',
    'RuntimeDirectory=' + runtime,
    'RuntimeDirectoryMode=0700',
    'Environment=XDG_RUNTIME_DIR=/run/' + runtime,
    ...(material ? ['PrivateNetwork=yes'] : []),
    ...(writable.length
      ? [
          'ReadWritePaths=' +
            writable.map((path) => JSON.stringify(path)).join(' ')
        ]
      : [])
  ]
  return new Promise((resolve, reject) => {
    const child = spawn(
      '/usr/bin/systemd-run',
      [
        '--quiet',
        '--wait',
        '--pipe',
        '--collect',
        '--service-type=exec',
        '--uid=' + (material ? 'root' : 'ncc-agent'),
        '--gid=' + (material ? 'root' : 'ncc-agent'),
        '--unit=' + runtime,
        '--working-directory=' + installation,
        ...properties.flatMap((property) => ['--property', property]),
        '--',
        executable,
        ...args
      ],
      { stdio: 'inherit', env: { PATH: '/usr/bin:/bin', LANG: 'C.UTF-8' } }
    )
    child.once('error', reject)
    child.once('close', (code) => resolve(code ?? 1))
  })
}
async function main(): Promise<number> {
  if (process.getuid?.() !== 0)
    throw new Error('Task controller requires administrator installation')
  const [operation, first, second, ...extra] = process.argv.slice(2)
  if (extra.length || !first) throw new Error('Invalid controller arguments')
  if (operation === 'stop') {
    if (second) throw new Error('Invalid controller arguments')
    const id = z.uuid().parse(first),
      unit = 'ncc-task-' + id + '.service'
    const active = spawnSync(
      '/usr/bin/systemctl',
      ['show', '--property=LoadState', '--value', unit],
      { encoding: 'utf8', env: { PATH: '/usr/bin:/bin' } }
    )
    if (active.status === 0 && active.stdout.trim() === 'not-found') return 0
    return (
      spawnSync('/usr/bin/systemctl', ['stop', unit], {
        stdio: 'ignore',
        env: { PATH: '/usr/bin:/bin' },
        timeout: 30_000
      }).status ?? 1
    )
  }
  trusted(configPath)
  const config = loadServiceConfig(configPath)
  if (operation === 'materials') {
    if (second) throw new Error('Invalid material arguments')
    z.uuid().parse(first)
    const selection = z
      .object({ workspaceId: name, modelId: name })
      .parse(
        JSON.parse(
          readHostFile(
            join(config.dataDirectory, 'jobs', first + '.json'),
            6_000_000
          ).toString('utf8')
        )
      )
    const workspace = config.workspaces.find(
        (item) => item.id === selection.workspaceId
      ),
      model = workspace?.models.find((item) => item.id === selection.modelId)
    if (!model) throw new Error('Unknown material workspace')
    trusted(model.profileFile)
    const root = loadProfile(model.profileFile).grant.cwd
    return systemd(
      'material-' + first,
      node,
      [join(installation, 'dist/src/service/material-entry.js'), first],
      [taskParent, join(config.dataDirectory, 'jobs'), root],
      25,
      true
    )
  }
  if (operation === 'probe') {
    const workspace = config.workspaces.find((w) => w.id === name.parse(first)),
      model = workspace?.models.find((m) => m.id === name.parse(second))
    if (!workspace || !model) throw new Error('Unknown workspace/model')
    trusted(model.profileFile)
    return systemd(
      'probe-' + workspace.id + '-' + model.id,
      node,
      [
        join(installation, 'dist/src/service/preflight-entry.js'),
        model.profileFile
      ],
      [],
      25
    )
  }
  if (operation !== 'run' || second)
    throw new Error('Unknown controller operation')
  const jobId = z.uuid().parse(first),
    jobFile = join(config.dataDirectory, 'jobs', jobId + '.json')
  const descriptor = openSync(
    jobFile,
    constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK
  )
  let input: unknown
  try {
    const stat = fstatSync(descriptor)
    if (
      !stat.isFile() ||
      stat.nlink !== 1 ||
      stat.mode & 0o077 ||
      stat.uid !== systemId('user', 'ncc-access') ||
      stat.size > 150_000
    )
      throw new Error('Invalid task spool')
    input = JSON.parse(readFileSync(descriptor, 'utf8'))
  } finally {
    closeSync(descriptor)
  }
  const job = z
    .strictObject({
      jobId: z.uuid(),
      taskId: z.uuid(),
      workspaceId: name,
      modelId: name,
      text: z.string().min(1).max(32_768),
      resumeSessionId: z.string().min(1).max(256).nullable(),
      model: modelSettings
        .safeExtend({
          apiKey: z.string().regex(/^[\x21-\x7e]{16,512}$/u),
          revision: z.uuid()
        })
        .optional()
    })
    .parse(input)
  if (job.jobId !== jobId) throw new Error('Spool identity mismatch')
  const workspace = config.workspaces.find((w) => w.id === job.workspaceId),
    model = workspace?.models.find((m) => m.id === job.modelId)
  if (!workspace || !model) throw new Error('Unknown workspace/model')
  trusted(model.profileFile)
  const profile = loadProfile(model.profileFile)
  if (model.requireConfiguration && !job.model)
    throw new Error('User model configuration required')
  if (job.model) {
    if (!model.configuration)
      throw new Error('Model configuration is not allowed')
    validateModelRoute(job.model.endpoint, model.configuration)
  }
  const modelDigest = digestJson(job.model ?? null)
  if (profile.isolationMode !== 'strict' || !profile.requireImmovableWriteRoots)
    throw new Error('Strict profile required')
  const parent = lstatSync(taskParent)
  if (
    !parent.isDirectory() ||
    parent.uid !== 0 ||
    parent.mode & 0o022 ||
    realpathSync.native(taskParent) !== taskParent
  )
    throw new Error('Unprotected task parent')
  const directory = join(taskParent, job.taskId),
    state = join(directory, 'state'),
    keyFile = join(directory, 'model.key'),
    generatedProfile = join(directory, 'profile.json')
  const identity = systemId('user', 'ncc-agent'),
    taskGroup = systemId('group', 'ncc-agent')
  assertStorageBudget(taskParent, 4 * 1024 ** 3, 256 * 1024 ** 2)
  if (job.resumeSessionId === null) {
    mkdirSync(directory, { mode: 0o750 })
    chownSync(directory, 0, taskGroup)
    chmodSync(directory, 0o750)
    mkdirSync(state, { mode: 0o700 })
    chownSync(state, identity, taskGroup)
    const originalKey = job.model ? null : lstatSync(profile.model.apiKeyFile)
    if (
      originalKey &&
      (originalKey.nlink !== 1 ||
        originalKey.mode & 0o077 ||
        ![0, identity].includes(originalKey.uid))
    )
      throw new Error('Invalid configured model credential')
    writeFileSync(
      keyFile,
      job.model?.apiKey ?? readHostFile(profile.model.apiKeyFile, 1024),
      {
        mode: 0o600,
        flag: 'wx'
      }
    )
    chownSync(keyFile, identity, taskGroup)
    writeFileSync(
      generatedProfile,
      JSON.stringify({
        ...profile,
        stateDirectory: state,
        model: {
          ...profile.model,
          ...(job.model
            ? {
                endpoint: job.model.endpoint,
                provider: job.model.provider,
                model: job.model.model,
                maxOutputTokens: job.model.maxOutputTokens,
                allowInsecureLoopback:
                  new URL(job.model.endpoint).protocol === 'http:',
                transport: {
                  ...profile.model.transport,
                  privateAddresses: [
                    'localhost',
                    '127.0.0.1',
                    '[::1]'
                  ].includes(new URL(job.model.endpoint).hostname)
                    ? [
                        {
                          origin: new URL(job.model.endpoint).origin,
                          address:
                            new URL(job.model.endpoint).hostname === '[::1]'
                              ? '::1'
                              : '127.0.0.1'
                        }
                      ]
                    : []
                }
              }
            : {}),
          apiKeyFile: keyFile
        }
      }),
      { mode: 0o640, flag: 'wx' }
    )
    chownSync(generatedProfile, 0, taskGroup)
    chmodSync(generatedProfile, 0o640)
    const bindingPath = join(directory, 'binding.json')
    writeFileSync(
      bindingPath,
      JSON.stringify({ profileDigest: digestJson(profile), modelDigest }),
      { mode: 0o640, flag: 'wx' }
    )
    chownSync(bindingPath, 0, taskGroup)
    chmodSync(bindingPath, 0o640)
  } else {
    trusted(generatedProfile)
    const bindingPath = join(directory, 'binding.json')
    trusted(bindingPath)
    const binding = z
      .strictObject({ profileDigest: z.string(), modelDigest: z.string() })
      .parse(JSON.parse(readHostFile(bindingPath, 512).toString('utf8')))
    if (
      binding.profileDigest !== digestJson(profile) ||
      binding.modelDigest !== modelDigest
    )
      throw new Error('Resumed task configuration changed')
  }
  const textPath = join(directory, jobId + '.txt')
  writeFileSync(textPath, job.text, { mode: 0o640, flag: 'wx' })
  chownSync(textPath, 0, taskGroup)
  chmodSync(textPath, 0o640)
  try {
    return await systemd(
      jobId,
      node,
      [
        join(installation, 'dist/src/production-launcher.js'),
        '--config',
        generatedProfile,
        '--task-file',
        textPath,
        '--service-protocol',
        ...(job.resumeSessionId
          ? ['--resume-session', job.resumeSessionId]
          : [])
      ],
      [
        state,
        ...profile.grant.writeRoots,
        ...(profile.git?.repositories.flatMap((repository) =>
          repository.remotes.map((remote) => remote.directory)
        ) ?? [])
      ]
    )
  } finally {
    try {
      unlinkSync(textPath)
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
    }
  }
}
main().then(
  (code) => {
    process.exitCode = code
  },
  () => {
    process.stderr.write('Protected task controller failed.\n')
    process.exitCode = 1
  }
)
