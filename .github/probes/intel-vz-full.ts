import assert from 'node:assert/strict'
import { execFileSync, spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import {
  existsSync,
  lstatSync,
  readFileSync,
  realpathSync,
  readdirSync,
  writeFileSync
} from 'node:fs'
import { join } from 'node:path'
import { LocalEnvironment } from '../../src/desktop/local.js'
import {
  inspectLocalHost,
  sameLocalHost,
  assertLocalExecutionConfiguration
} from '../../src/desktop/local-host.js'
import { parse as parseYaml } from 'yaml'
import { currentLimaPortEvidence, probeUdpIsolation } from './udp-isolation.js'
import {
  diagnosticText,
  observePrepareCommands,
  preparationFileShapes
} from './prepare-diagnostics.js'

declare global {
  namespace NodeJS {
    interface Process {
      getSystemVersion?: () => string
    }
  }
}

const root = realpathSync.native(process.env.NCC_INTEL_VZ_ROOT!),
  localRoot = join(root, 'local'),
  materials = join(root, 'materials'),
  markerPath = join(root, 'host-owner.json'),
  marker = JSON.parse(readFileSync(markerPath, 'utf8')),
  rootIdentity = lstatSync(root, { bigint: true }),
  material = JSON.parse(
    readFileSync(join(root, 'intel-vz-material.json'), 'utf8')
  )
assert.equal(process.platform, 'darwin')
assert.equal(process.arch, 'x64')
const nativeOsVersion = execFileSync('/usr/bin/sw_vers', ['-productVersion'], {
  encoding: 'utf8',
  timeout: 5000
}).trim()
assert.match(nativeOsVersion, /^\d+\.\d+(?:\.\d+)?$/u)
// Electron supplies this API in the product. The Node harness preserves the
// same gate by returning the actual native OS version, without changing source.
Object.defineProperty(process, 'getSystemVersion', {
  value: () => nativeOsVersion
})
assert.equal(material.materialsVerified, true)
assert.equal(material.inputKitVerified, true)
assert.equal(marker.sourceCommit, material.controllerSourceCommit)
assert.equal(material.sourceCommit, '7413bda4820ac3904710f59beb07237b3520669d')
assert.equal(material.controllerSourceCommit, marker.sourceCommit)
assert.equal(existsSync(join(localRoot, 'lima')), false)
assert.equal(rootIdentity.isDirectory() && !rootIdentity.isSymbolicLink(), true)
const report: Record<string, any> = {
  schemaVersion: 1,
  recordedAt: new Date().toISOString(),
  sourceCommit: marker.sourceCommit,
  materialSourceCommit: material.sourceCommit,
  probeCommit: process.env.GITHUB_SHA,
  platform: process.platform,
  architecture: process.arch,
  osVersion: process.getSystemVersion?.(),
  hostOsVersionAdapter: 'native-sw_vers-for-standard-Node-component-harness',
  nodeVersion: process.version,
  scope:
    'native-refreshed-guest-intel-vz-source-ui-and-port-isolation-without-models-or-pairing',
  bootstrapAbsoluteNode: process.execPath,
  bootstrapAbsolutePnpm: process.env.NCC_PROBE_PNPM,
  bootstrapAbsolutePython: process.env.NCC_PROBE_PYTHON,
  bootstrapAbsoluteGitHub: process.env.NCC_PROBE_GH,
  prepareInvocations: 0,
  pairInvocations: 0,
  realModelRequests: 0,
  humanApprovalRuns: 0,
  nativeVzAcceptancePassed: false,
  installerExecutionVerified: false,
  cleanup: 'not-started',
  materialReceipt: 'intel-vz-material.json'
}
const removedOverrideNames: string[] = []
for (const name of Object.keys(process.env))
  if (
    /TOKEN|SECRET|PASSWORD|API_KEY/u.test(name) ||
    name.startsWith('LIMA_') ||
    name.startsWith('DYLD_') ||
    ['SSH_AUTH_SOCK', 'SSH_AGENT_PID', 'NODE_OPTIONS'].includes(name)
  ) {
    removedOverrideNames.push(name)
    delete process.env[name]
  }
process.env.PATH = [
  '/usr/bin',
  '/bin',
  '/usr/sbin',
  '/sbin',
  join(materials, 'lima/bin')
].join(':')
report.hostPath = process.env.PATH
report.guiSystemAndBundlePathOnly = true
report.removedInheritedOverrideNames = removedOverrideNames
report.hostExecutables = Object.fromEntries(
  [
    'qemu-img',
    'qemu-system-x86_64',
    'ssh',
    'ssh-keygen',
    'scp',
    'rsync',
    'gzip',
    'gunzip',
    'tar',
    'curl',
    'hdiutil',
    'sw_vers',
    'uname',
    'mkisofs',
    'genisoimage',
    'xorriso',
    'limactl'
  ].map((name) => {
    try {
      const path = execFileSync('/usr/bin/which', [name], {
        encoding: 'utf8',
        timeout: 5000,
        stdio: ['ignore', 'pipe', 'pipe']
      }).trim()
      return [
        name,
        { available: true, path, canonicalPath: realpathSync.native(path) }
      ]
    } catch {
      return [name, { available: false }]
    }
  })
)
const manifest = JSON.parse(
    readFileSync(join(materials, 'manifest.json'), 'utf8')
  ),
  item = manifest.platforms['darwin-x64'],
  lima = join(materials, 'lima/bin/limactl'),
  env = { ...process.env, LIMA_HOME: join(localRoot, 'lima') }
let expectedInstallation: string | undefined,
  currentState: (() => { state: string; detail: string }) | undefined
const preparationStates: Record<string, unknown>[] = []
const local = new LocalEnvironment(localRoot, materials, () => {
  if (preparationStates.length < 64)
    preparationStates.push({
      at: new Date().toISOString(),
      state: currentState?.().state ?? 'constructing',
      detail: diagnosticText(currentState?.().detail ?? ''),
      files: preparationFileShapes(localRoot, item.image.sha256, item.buildId)
    })
  const path = join(localRoot, 'preparing.json')
  if (!expectedInstallation && existsSync(path)) {
    const pending = JSON.parse(readFileSync(path, 'utf8'))
    assert.match(pending.installationId, /^[a-f0-9-]{36}$/u)
    expectedInstallation = pending.installationId
    marker.installationId = expectedInstallation
    writeFileSync(markerPath, JSON.stringify(marker), {
      mode: 0o600,
      flush: true
    })
  }
})
currentState = () => ({ state: local.state, detail: local.detail })

function redact(text: string) {
  return text
    .replace(
      /(?:ssh-ed25519|ssh-rsa|ecdsa-sha2-nistp\d+)\s+\S+/gu,
      '[public-key-redacted]'
    )
    .replace(/Bearer\s+\S+/giu, 'Bearer [redacted]')
    .replace(/-----BEGIN[\s\S]*?-----END[^\n]*/gu, '[key-block-redacted]')
}
function collectDiagnostics() {
  const directory = join(localRoot, 'lima', 'tianpeng')
  if (!existsSync(directory)) return
  const parent = lstatSync(directory)
  if (
    !parent.isDirectory() ||
    parent.isSymbolicLink() ||
    realpathSync.native(directory) !== directory
  )
    return
  const diagnostics: Record<string, string> = {}
  for (const name of ['ha.stderr.log', 'ha.stdout.log']) {
    const path = join(directory, name)
    if (!existsSync(path)) continue
    const status = lstatSync(path)
    if (
      status.isFile() &&
      !status.isSymbolicLink() &&
      status.nlink === 1 &&
      status.size < 4 * 1024 * 1024
    )
      diagnostics[name] = redact(readFileSync(path, 'utf8').slice(-8192))
        .split('\n')
        .filter((line) => !/key|token|secret|password|credential/iu.test(line))
        .join('\n')
  }
  report.preCleanupLimaDiagnostics = diagnostics
  report.diagnosticsCapturedBeforeCleanup = true
}
function command(executable: string, args: string[], timeout = 120_000) {
  return new Promise<string>((accept, reject) => {
    const child = spawn(executable, args, {
      env,
      stdio: ['ignore', 'pipe', 'pipe']
    })
    let stdout = '',
      stderr = '',
      overflow = false
    const timer = setTimeout(() => child.kill(), timeout)
    child.stdout.on('data', (block) => {
      stdout += block.toString()
      if (stdout.length > 131072) {
        overflow = true
        child.kill()
      }
    })
    child.stderr.on('data', (block) => {
      stderr = (stderr + block.toString()).slice(-16384)
    })
    child.once('error', (error) => {
      clearTimeout(timer)
      reject(error)
    })
    child.once('close', (code, signal) => {
      clearTimeout(timer)
      if (code === 0 && !overflow) accept(stdout)
      else
        reject(
          new Error(
            JSON.stringify({
              executable,
              arguments: args.filter((_, i) => args[i - 1] !== 'own'),
              code,
              signal,
              stderr: redact(stderr),
              stdout: redact(stdout.slice(-8192)),
              overflow
            })
          )
        )
    })
  })
}
const guest = (operation: 'identify' | 'start', admin = false) =>
  command(lima, [
    'shell',
    '--workdir=/',
    'tianpeng',
    ...(admin ? ['sudo', '-n'] : []),
    '/usr/local/libexec/ncc-local-control',
    operation
  ])
const fileIdentity = (path: string) => {
  const value = lstatSync(path, { bigint: true })
  assert(value.isFile() && !value.isSymbolicLink() && value.nlink === 1n)
  return { dev: String(value.dev), ino: String(value.ino) }
}
let host: Awaited<ReturnType<typeof inspectLocalHost>> | undefined,
  disk: ReturnType<typeof fileIdentity> | undefined,
  failure: unknown
const assertOwner = async () => {
  assert.equal(realpathSync.native(root), root)
  const current = lstatSync(root, { bigint: true })
  assert.equal(current.dev, rootIdentity.dev)
  assert.equal(current.ino, rootIdentity.ino)
  assert.deepEqual(JSON.parse(readFileSync(markerPath, 'utf8')), marker)
  assert(expectedInstallation && marker.installationId === expectedInstallation)
  const owned = JSON.parse(readFileSync(join(localRoot, 'owned.json'), 'utf8'))
  assert.equal(owned.installationId, expectedInstallation)
  assert.equal(owned.buildId, item.buildId)
  const actualHost = await inspectLocalHost(localRoot, command)
  assert(host && sameLocalHost(actualHost, host))
  assert.deepEqual(
    fileIdentity(join(actualHost.directory, actualHost.diskName)),
    disk
  )
  const identity = JSON.parse(await guest('identify'))
  assert.equal(identity.installationId, expectedInstallation)
  assert.equal(identity.buildId, item.buildId)
  assert.equal(identity.architecture, 'x64')
}
try {
  const signature = await command('/usr/bin/codesign', [
    '--verify',
    '--strict',
    lima
  ])
  assert.equal(signature, '')
  const entitlements = await command('/usr/bin/codesign', [
    '-d',
    '--entitlements',
    ':-',
    lima
  ])
  assert.match(entitlements, /com\.apple\.security\.virtualization/u)
  const signed = item.tools.find(
    (entry: { path: string }) => entry.path === 'lima/bin/limactl'
  )
  assert.equal(
    createHash('sha256').update(readFileSync(lima)).digest('hex'),
    signed.sha256
  )
  report.limaDevelopmentSignatureAndStagedBytesVerified = true
  const sshDirectory = join(process.env.HOME!, '.ssh')
  if (existsSync(sshDirectory))
    assert.equal(
      readdirSync(sshDirectory).filter((name) => name.endsWith('.pub')).length,
      0,
      'Refuse loading any pre-existing host public SSH keys'
    )
  report.prepareInvocations++
  report.cleanup = 'unknown-retained-until-ephemeral-runner-exits'
  const observation = observePrepareCommands()
  report.prepareCommandDiagnostics = observation.diagnostics
  try {
    await local.prepare()
    report.prepareReturned = true
  } finally {
    observation.restore()
    report.preparationStates = preparationStates
    report.finalPreparationShape = {
      state: local.state,
      detail: diagnosticText(local.detail),
      files: preparationFileShapes(localRoot, item.image.sha256, item.buildId)
    }
  }
  host = await inspectLocalHost(localRoot, command)
  disk = fileIdentity(join(host.directory, host.diskName))
  await assertOwner()
  assertLocalExecutionConfiguration(localRoot)
  const actualConfiguration = parseYaml(
    readFileSync(join(host.directory, 'lima.yaml'), 'utf8')
  )
  assert.deepEqual(actualConfiguration.portForwards, [
    {
      guestIP: '0.0.0.0',
      guestIPMustBeZero: false,
      proto: 'any',
      guestPortRange: [1, 65535],
      ignore: true
    }
  ])
  report.actualPortPolicy = actualConfiguration.portForwards
  report.ownedGuestPrepared = true
  report.hostDiskIdentityVerified = true
  report.guestInstallationIdentityVerified = true
  report.productionConfigurationVerified = true
  await guest('start', true)
  const strict = JSON.parse(
    await command(lima, [
      'shell',
      '--workdir=/',
      'tianpeng',
      'sudo',
      '-n',
      '-u',
      'ncc-access',
      '/usr/bin/sudo',
      '-n',
      '/opt/ncc/app/deploy/service/task-control',
      'probe',
      'default',
      'default'
    ])
  )
  report.strict = strict
  report.strictNineChecksPassed =
    strict.ready === true &&
    strict.checks?.length === 9 &&
    strict.checks.every((check: { status: string }) => check.status === 'pass')
  assert.equal(
    report.strictNineChecksPassed,
    true,
    'Actual protected guest strict preflight did not pass all nine checks'
  )
  const guestSource = JSON.parse(
    readFileSync('deploy/desktop/guest-source.json', 'utf8')
  )
  const verifiedFiles = JSON.parse(
    await command(lima, [
      'shell',
      '--workdir=/',
      'tianpeng',
      'sudo',
      '-n',
      '/usr/bin/python3',
      '-c',
      readFileSync('.github/probes/refreshed-guest-files.py', 'utf8'),
      JSON.stringify(guestSource)
    ])
  )
  assert.equal(verifiedFiles.installedFilesChecked, 531)
  assert.deepEqual(verifiedFiles.mismatchedFiles, [])
  report.refreshedGuest = verifiedFiles
  report.udpIsolation = []
  for (const family of ['udp4', 'udp6'] as const)
    report.udpIsolation.push(
      await probeUdpIsolation({ lima, env, localRoot, command }, family)
    )
  assert.equal(report.udpIsolation[0].tested, true)
  assert.equal(report.udpIsolation[1].tested, true)
  const portContext = { lima, env, localRoot, command }
  const serviceTcpEvidence = currentLimaPortEvidence(portContext, 4180, 'tcp')
  assert(
    serviceTcpEvidence.discoveries.length > 0,
    'The live guest service TCP port must have been discovered'
  )
  report.serviceTcpDiscovery = serviceTcpEvidence.discoveries[0]
  report.allTcpForwardingAttempts = currentLimaPortEvidence(
    portContext,
    undefined,
    'tcp'
  ).attempts
  report.allUdpForwardingAttempts = currentLimaPortEvidence(
    portContext,
    undefined,
    'udp'
  ).attempts
  assert.deepEqual(report.allTcpForwardingAttempts, [])
  assert.deepEqual(report.allUdpForwardingAttempts, [])
  report.globalTcpAndUdpForwardingAbsent = true
  report.udpIsolationPassed = true
} catch (error) {
  failure = error
  report.error = {
    type: error instanceof Error ? error.name : typeof error,
    message: redact(String(error)).slice(-16384)
  }
} finally {
  try {
    collectDiagnostics()
  } catch (error) {
    report.diagnosticCaptureError = {
      type: error instanceof Error ? error.name : typeof error,
      message: redact(String(error)).slice(-4096)
    }
    failure ??= error
  }
  if (host && disk) {
    try {
      await assertOwner()
      await local.stop()
      const stoppedHost = await inspectLocalHost(localRoot, command)
      assert(sameLocalHost(stoppedHost, host))
      assert.deepEqual(
        fileIdentity(join(stoppedHost.directory, stoppedHost.diskName)),
        disk
      )
      assert.deepEqual(JSON.parse(readFileSync(markerPath, 'utf8')), marker)
      await command(lima, ['delete', '--force', 'tianpeng'])
      assert.equal(existsSync(host.directory), false)
      report.cleanup = 'verified-owned-guest-stopped-and-deleted'
    } catch (error) {
      report.cleanupError = {
        type: error instanceof Error ? error.name : typeof error,
        message: redact(String(error)).slice(-16384)
      }
      failure ??= error
    }
  }
  report.componentProbePassed =
    !failure &&
    report.strictNineChecksPassed === true &&
    report.udpIsolationPassed === true
  writeFileSync(
    join(root, 'intel-vz-component.json'),
    JSON.stringify(report, null, 2) + '\n',
    { mode: 0o600 }
  )
  console.log('NCC_INTEL_VZ_COMPONENT ' + JSON.stringify(report))
}
if (failure) process.exitCode = 1
