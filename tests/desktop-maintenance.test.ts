import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createHash, randomUUID } from 'node:crypto'
import { spawn } from 'node:child_process'
import { syncBuiltinESMExports } from 'node:module'
import fsPromises from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { setTimeout as delay } from 'node:timers/promises'
import {
  chmodSync,
  existsSync,
  lstatSync,
  mkdtempSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  realpathSync,
  renameSync,
  rmSync,
  writeFileSync
} from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { LocalEnvironment } from '../src/desktop/local.js'
import { verifyLocalBackup } from '../src/desktop/local-backup.js'

const unsupportedFixture =
  process.platform === 'win32'
    ? 'The simulated controller uses a POSIX executable shebang.'
    : false
const password = 'maintenance-fixture-password-123'
const digest = (bytes: string | Buffer) =>
  createHash('sha256').update(bytes).digest('hex')

function fixture() {
  const fixtureArchitecture = 'arm64'
  const root = realpathSync.native(
      mkdtempSync(join(tmpdir(), 'ncc-local-maintenance-'))
    ),
    directory = join(root, 'owned'),
    materials = join(root, 'materials'),
    backups = join(root, 'backups'),
    executable = join(materials, 'lima', 'bin', 'limactl'),
    guest = join(directory, 'lima', 'tianpeng'),
    disk = join(guest, 'disk'),
    log = join(root, 'operations.jsonl'),
    running = join(root, 'running'),
    buildId = randomUUID(),
    installationId = randomUUID(),
    instanceId = randomUUID(),
    image = Buffer.from(
      'synthetic immutable base image\0for maintenance tests'
    ),
    imageSha256 = digest(image)
  for (const path of [
    dirname(executable),
    guest,
    join(directory, 'lima', '_config'),
    backups
  ])
    mkdirSync(path, { recursive: true, mode: 0o700 })
  // This child is a finite observable controller fixture. It never invokes VZ,
  // Lima, SSH, task execution, an access service or a real model.
  const script = String.raw`#!${process.execPath}
const fs = require('node:fs');
const paths = ${JSON.stringify({ log, running })};
const identity = ${JSON.stringify({ buildId, installationId, architecture: fixtureArchitecture })};
const args = process.argv.slice(2);
const record = operation => fs.appendFileSync(paths.log, JSON.stringify({ operation, args }) + '\n');
if (args[0] === 'start') {
  record('vm.start');
  fs.writeFileSync(paths.running, 'running');
} else if (args[0] === 'stop') {
  record('vm.stop');
  fs.rmSync(paths.running, { force: true });
} else if (args[0] === 'list') {
  record('vm.status');
  process.stdout.write(JSON.stringify({ status: fs.existsSync(paths.running) ? 'Running' : 'Stopped' }));
} else if (args[0] === 'shell') {
  const helper = args.indexOf('/usr/local/libexec/ncc-local-control');
  if (helper < 0) throw new Error('Unexpected guest command');
  const operation = args[helper + 1];
  record('guest.' + operation);
  if (operation === 'identify') process.stdout.write(JSON.stringify(identity));
  else if (operation === 'pair') process.stdout.write(JSON.stringify({ code: 'maintenance-fixture-pairing-code' }));
  else if (operation === 'relay') process.stdin.pipe(process.stdout);
  else if (!['start', 'stop'].includes(operation)) throw new Error('Unexpected guest operation');
} else throw new Error('Unexpected host command');
`
  writeFileSync(executable, script, { mode: 0o755 })
  const tools = [{ path: 'lima/bin/limactl', sha256: digest(script) }],
    cacheName = 'tools-' + digest(JSON.stringify(tools)),
    owned = {
      schemaVersion: 1,
      name: 'tianpeng',
      version: 'maintenance-fixture',
      imageSha256,
      buildId,
      installationId,
      tools
    },
    configuration = JSON.stringify({
      vmType: 'vz',
      arch: 'aarch64',
      cpus: 2,
      memory: '2GiB',
      disk: '8GiB',
      images: [
        {
          location: join(directory, 'image-' + imageSha256),
          arch: 'aarch64',
          digest: 'sha256:' + imageSha256
        }
      ],
      user: {
        name: 'ncc-desktop',
        uid: 1000,
        home: '/home/ncc-desktop',
        shell: '/bin/bash'
      },
      mounts: [],
      ssh: { forwardAgent: false, forwardX11: false },
      containerd: { system: false, user: false },
      portForwards: [
        {
          guestIP: '0.0.0.0',
          guestIPMustBeZero: false,
          proto: 'any',
          guestPortRange: [1, 65535],
          ignore: true
        }
      ]
    })
  const initial = new Map<string, Buffer>([
    ['owned.json', Buffer.from(JSON.stringify(owned))],
    ['image-' + imageSha256, image],
    ['tianpeng.yaml', Buffer.from(configuration)],
    // These are synthetic bytes, including a pretend evidence/key marker. The
    // fixture is intentionally small but traverses the real encrypted backup.
    [
      'lima/tianpeng/disk',
      Buffer.from('RAW0\0evidence-row\0synthetic-key-material\0queued-task')
    ],
    ['lima/tianpeng/lima.yaml', Buffer.from(configuration)],
    ['lima/tianpeng/lima-version', Buffer.from('2.2.1\n')],
    ['lima/tianpeng/vz-identifier', Buffer.from('synthetic-vz-identifier\0')],
    ['lima/_config/user', Buffer.from('synthetic-private-ssh-key\n')],
    ['lima/_config/user.pub', Buffer.from('synthetic-public-ssh-key\n')],
    ['lima/tianpeng/kernel', Buffer.from('synthetic optional kernel\0')],
    ['lima/tianpeng/kernel.cmdline', Buffer.from('console=tty0 fixture=1')]
  ])
  for (const [name, bytes] of initial)
    writeFileSync(join(directory, name), bytes, { mode: 0o600 })
  const platform = Object.getOwnPropertyDescriptor(process, 'platform')!,
    architecture = Object.getOwnPropertyDescriptor(process, 'arch')!,
    systemVersion = Object.getOwnPropertyDescriptor(process, 'getSystemVersion')
  // The test runner isolates this file in a process. Only desktop dispatch is
  // simulated as Darwin; every child runs the host's actual Node executable.
  Object.defineProperty(process, 'platform', { ...platform, value: 'darwin' })
  Object.defineProperty(process, 'arch', {
    ...architecture,
    value: fixtureArchitecture
  })
  Object.defineProperty(process, 'getSystemVersion', {
    configurable: true,
    writable: true,
    value: () => '26.0.0'
  })
  const local = new LocalEnvironment(directory, materials)
  const operations = () =>
    (existsSync(log) ? readFileSync(log, 'utf8') : '')
      .trim()
      .split('\n')
      .filter(Boolean)
      .map((line) => JSON.parse(line) as { operation: string; args: string[] })
  return {
    root,
    directory,
    materials,
    backups,
    guest,
    disk,
    running,
    buildId,
    installationId,
    instanceId,
    initial,
    cacheName,
    local,
    operations,
    async stopped() {
      const connection = await local.start(false)
      assert.equal(connection.code, undefined)
      await local.rememberInstance(instanceId)
      await local.stop()
      connection.close()
      assert.equal(existsSync(running), false)
      assert.equal(local.expectedInstanceId, instanceId)
      assert.equal(
        readFileSync(join(directory, cacheName, 'lima/bin/limactl'), 'utf8'),
        script
      )
    },
    close() {
      local.closeRelay()
      Object.defineProperty(process, 'platform', platform)
      Object.defineProperty(process, 'arch', architecture)
      if (systemVersion)
        Object.defineProperty(process, 'getSystemVersion', systemVersion)
      else Reflect.deleteProperty(process, 'getSystemVersion')
      rmSync(root, { recursive: true, force: true })
    }
  }
}

function noExecution(
  operations: ReturnType<ReturnType<typeof fixture>['operations']>
) {
  assert.deepEqual(
    operations.filter(({ operation }) => operation !== 'vm.status'),
    [],
    'maintenance may query a stopped guest, but must not boot it, pair or start its task queue'
  )
}

async function maintenanceCrashChild() {
  const phase = process.env.NCC_TEST_MAINTENANCE_CRASH_PHASE,
    status = process.env.NCC_TEST_MAINTENANCE_CRASH_STATUS
  assert.ok(phase === 'removing' || phase === 'restoring')
  assert.ok(status)
  const item = fixture()
  await item.stopped()
  let active: LocalEnvironment | undefined,
    armed = false
  const pause = (partialFile?: string): never => {
    const journal = JSON.parse(
        readFileSync(join(item.directory, 'maintenance.json'), 'utf8')
      ),
      backup = JSON.parse(
        readFileSync(join(item.directory, 'last-backup.json'), 'utf8')
      )
    assert.equal(journal.phase, phase)
    writeFileSync(
      status + '.tmp',
      JSON.stringify({
        pid: process.pid,
        phase,
        root: item.root,
        directory: item.directory,
        materials: item.materials,
        guest: item.guest,
        disk: item.disk,
        originalDiskSha256: digest(item.initial.get('lima/tianpeng/disk')!),
        backupDirectory: backup.directory,
        ...(partialFile ? { partialFile } : {})
      }),
      { mode: 0o600, flag: 'wx', flush: true }
    )
    renameSync(status + '.tmp', status)
    // The parent must really SIGKILL this process; no catch/finally may turn the
    // unfinished production journal into a synthetic successful/failed result.
    for (;;) Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0)
  }
  if (phase === 'restoring') {
    await item.local.backup(item.backups, password, true, async () => true)
    const copy = fsPromises.copyFile
    // Wrap the actual builtin only in this disposable child. The production
    // module remains unchanged and its real disk copy must finish before pause.
    fsPromises.copyFile = async (...args: Parameters<typeof copy>) => {
      await copy(...args)
      if (armed && args[1] === item.disk) pause(item.disk)
    }
    syncBuiltinESMExports()
  }
  active = new LocalEnvironment(item.directory, item.materials, () => {
    if (active?.maintenance?.phase !== phase) return
    if (phase === 'removing') pause()
    armed = true
  })
  if (phase === 'removing')
    await active.backup(item.backups, password, true, async () => true)
  else {
    const backup = JSON.parse(
      readFileSync(join(item.directory, 'last-backup.json'), 'utf8')
    )
    await active.restore(backup.directory, password)
  }
  throw new Error('Crash fixture completed without reaching its interruption')
}

if (process.env.NCC_TEST_MAINTENANCE_CRASH_PHASE) {
  await maintenanceCrashChild()
  throw new Error('Crash child unexpectedly resumed')
}

test(
  'actual SIGKILL during remove/restore writes retains backup and partial state without replay after reload',
  { timeout: 45_000, skip: unsupportedFixture },
  async (context) => {
    for (const phase of ['removing', 'restoring']) {
      const control = realpathSync.native(
          mkdtempSync(join(tmpdir(), 'ncc-maintenance-kill-'))
        ),
        statusPath = join(control, 'checkpoint.json'),
        child = spawn(
          process.execPath,
          ['--import', import.meta.resolve('tsx'), fileURLToPath(import.meta.url)],
          {
            env: {
              ...process.env,
              NCC_TEST_MAINTENANCE_CRASH_PHASE: phase,
              NCC_TEST_MAINTENANCE_CRASH_STATUS: statusPath
            },
            stdio: ['ignore', 'pipe', 'pipe']
          }
        )
      let output = '', checkpoint: {
        pid: number; phase: string; root: string; directory: string;
        materials: string; guest: string; disk: string;
        originalDiskSha256: string; backupDirectory: string; partialFile?: string
      } | undefined
      child.stdout.on('data', (data) => { output += String(data) })
      child.stderr.on('data', (data) => { output += String(data) })
      const exited = new Promise<NodeJS.Signals | null>((resolve, reject) => {
        child.once('error', reject)
        child.once('exit', (_code, signal) => resolve(signal))
      })
      const platform = Object.getOwnPropertyDescriptor(process, 'platform')!
      let reloaded: LocalEnvironment | undefined
      try {
        const deadline = Date.now() + 20_000
        while (!existsSync(statusPath)) {
          if (child.exitCode !== null || child.signalCode !== null)
            throw new Error('Crash child exited before checkpoint: ' + output)
          assert.ok(Date.now() < deadline, 'Crash checkpoint timed out: ' + output)
          await delay(10)
        }
        checkpoint = JSON.parse(readFileSync(statusPath, 'utf8'))
        assert.equal(checkpoint!.pid, child.pid)
        assert.equal(checkpoint!.phase, phase)
        assert.equal(child.kill('SIGKILL'), true)
        assert.equal(await exited, 'SIGKILL')
        const point = checkpoint!,
          journalPath = join(point.directory, 'maintenance.json'),
          journal = readFileSync(journalPath, 'utf8'),
          operations = readFileSync(join(point.root, 'operations.jsonl'), 'utf8'),
          backup = await verifyLocalBackup(point.backupDirectory, password),
          backupFiles = new Map(readdirSync(point.backupDirectory).map(
            (name) => [name, digest(readFileSync(join(point.backupDirectory, name)))]
          )),
          stages = readdirSync(point.directory).filter((name) => name.startsWith('restore-'))
        assert.equal(JSON.parse(journal).phase, phase)
        assert.equal(digest(readFileSync(point.disk)), point.originalDiskSha256)
        if (phase === 'restoring') {
          assert.equal(point.partialFile, point.disk)
          assert.equal(stages.length, 1)
          assert.equal(existsSync(join(point.directory, 'owned.json')), false)
        } else {
          assert.equal(existsSync(join(point.directory, 'owned.json')), true)
          assert.equal(stages.length, 0)
        }
        // Only platform dispatch is simulated; all crypto, filesystem copies,
        // process death and persistent production journal writes are real.
        Object.defineProperty(process, 'platform', { ...platform, value: 'darwin' })
        reloaded = new LocalEnvironment(point.directory, point.materials)
        assert.equal(reloaded.state, 'unavailable')
        assert.match(reloaded.detail, /不会自动重试/u)
        for (const attempt of [
          () => reloaded!.start(false), () => reloaded!.prepare(),
          () => reloaded!.backup(join(point.root, 'backups'), password, true, async () => true),
          () => reloaded!.restore(point.backupDirectory, password)
        ]) await assert.rejects(async () => attempt(), /尚未核验/u)
        assert.equal(readFileSync(journalPath, 'utf8'), journal)
        assert.equal(readFileSync(join(point.root, 'operations.jsonl'), 'utf8'), operations)
        assert.equal(digest(readFileSync(point.disk)), point.originalDiskSha256)
        assert.deepEqual(readdirSync(point.directory).filter((name) => name.startsWith('restore-')), stages)
        for (const [name, expected] of backupFiles)
          assert.equal(digest(readFileSync(join(point.backupDirectory, name))), expected)
        assert.equal((await verifyLocalBackup(point.backupDirectory, password)).manifestSha256, backup.manifestSha256)
        context.diagnostic(JSON.stringify({ phase, signal: 'SIGKILL', backupPreserved: true,
          actualCopiedPartialDiskPreserved: phase === 'restoring', journalPreserved: true,
          reloadResult: 'unavailable-pending-verification', automaticReplay: false }))
      } finally {
        reloaded?.closeRelay()
        Object.defineProperty(process, 'platform', platform)
        if (child.exitCode === null && child.signalCode === null) child.kill('SIGKILL')
        await exited
        if (checkpoint) rmSync(checkpoint.root, { recursive: true, force: true })
        rmSync(control, { recursive: true, force: true })
      }
    }
  }
)

test(
  'backup parent boundaries reject internal dot-prefixed directories on every native platform',
  async () => {
    const parent =
      process.platform === 'win32' ? join(process.cwd(), '.runtime') : tmpdir()
    mkdirSync(parent, { recursive: true })
    const root = realpathSync.native(
        mkdtempSync(join(parent, 'ncc-backup-parent-'))
      ),
      directory = join(root, 'owned'),
      materials = join(root, 'materials'),
      internal = join(directory, '..backup'),
      external = join(root, 'backups')
    for (const path of [directory, materials, internal, external])
      mkdirSync(path, { recursive: true, mode: 0o700 })
    const sentinel = join(directory, 'keep-disk'),
      contents = Buffer.from(
        'owned disk content must survive a rejected backup location'
      )
    writeFileSync(sentinel, contents, { mode: 0o600 })
    // This preflight uses real native paths without an executable/controller
    // fixture, so Windows runs it rather than inheriting the POSIX shebang skip.
    const local = new LocalEnvironment(directory, materials)
    let confirmations = 0
    const confirm = async () => {
      confirmations++
      return true
    }
    try {
      for (const destination of [directory, internal])
        await assert.rejects(
          local.backup(destination, password, true, confirm),
          /本机环境目录之外/u
        )
      // An external sibling passes the boundary and reaches the independent
      // ownership prerequisite before a controller or backup writer is used.
      await assert.rejects(
        local.backup(external, password, true, confirm),
        /本机环境归属不可用/u
      )
      assert.equal(confirmations, 0)
      assert.deepEqual(readdirSync(internal), [])
      assert.deepEqual(readdirSync(external), [])
      assert.deepEqual(readFileSync(sentinel), contents)
    } finally {
      local.closeRelay()
      rmSync(root, { recursive: true, force: true })
    }
  }
)

test(
  'legacy port-policy environments reject execution but preserve owned stop, encrypted backup, removal and byte-exact restore',
  { timeout: 30_000, skip: unsupportedFixture },
  async () => {
    const item = fixture()
    try {
      await item.stopped()
      const configurationPath = join(item.guest, 'lima.yaml'),
        configuration = JSON.parse(readFileSync(configurationPath, 'utf8')),
        legacy = Buffer.from(
          JSON.stringify({
            ...configuration,
            portForwards: [{ guestPortRange: [1, 65535], ignore: true }]
          })
        ),
        originalDisk = readFileSync(item.disk)
      writeFileSync(configurationPath, legacy)
      writeFileSync(join(item.directory, 'tianpeng.yaml'), legacy)
      writeFileSync(item.running, 'already-running legacy fixture')
      const beforeRefusal = item.operations().length
      await assert.rejects(item.local.start(false), /旧版端口隔离/u)
      assert.deepEqual(
        item.operations().slice(beforeRefusal),
        [],
        'legacy admission must not launch, pair, start a service or mutate the old configuration'
      )
      await item.local.stop()
      assert.equal(existsSync(item.running), false)
      assert.deepEqual(
        item
          .operations()
          .slice(beforeRefusal)
          .map((entry) => entry.operation),
        ['vm.status', 'guest.identify', 'guest.stop', 'vm.stop']
      )
      const beforeBackup = item.operations().length,
        backup = await item.local.backup(
          item.backups,
          password,
          true,
          async () => true
        )
      assert.equal(backup.removed, true)
      await item.local.restore(backup.receipt.directory, password)
      assert.deepEqual(readFileSync(item.disk), originalDisk)
      assert.deepEqual(readFileSync(configurationPath), legacy)
      assert.deepEqual(
        readFileSync(join(item.directory, 'tianpeng.yaml')),
        legacy
      )
      await assert.rejects(item.local.start(false), /旧版端口隔离/u)
      await item.local.stop()
      noExecution(item.operations().slice(beforeBackup))
      assert.equal(
        existsSync(join(backup.receipt.directory, 'backup.json')),
        true
      )
    } finally {
      item.close()
    }
  }
)

test(
  'stopped local backup copies complete persistent state without booting a guest or asking to remove it',
  { timeout: 20_000, skip: unsupportedFixture },
  async () => {
    const item = fixture()
    try {
      await item.stopped()
      const before = item.operations().length
      let confirmations = 0
      const internal = join(item.directory, '..backup')
      mkdirSync(internal, { mode: 0o700 })
      await assert.rejects(
        item.local.backup(internal, password, true, async () => {
          confirmations++
          return true
        }),
        /本机环境目录之外/u
      )
      assert.deepEqual(item.operations().slice(before), [])
      assert.deepEqual(readdirSync(internal), [])
      assert.deepEqual(
        readFileSync(item.disk),
        item.initial.get('lima/tianpeng/disk')
      )
      const result = await item.local.backup(
        item.backups,
        password,
        false,
        async () => {
          confirmations++
          return true
        }
      )
      assert.equal(result.removed, false)
      assert.equal(confirmations, 0)
      assert.equal(result.receipt.binding.installationId, item.installationId)
      assert.equal(result.receipt.binding.buildId, item.buildId)
      assert.equal(result.receipt.binding.instanceId, item.instanceId)
      for (const [name, bytes] of item.initial) {
        assert.deepEqual(readFileSync(join(item.directory, name)), bytes)
        assert.equal(
          result.receipt.files.find((file) => file.name === name)?.sha256,
          digest(bytes)
        )
      }
      assert.ok(
        result.receipt.files.some(
          (file) => file.name === item.cacheName + '/lima/bin/limactl'
        )
      )
      assert.equal(item.local.lastBackup?.directory, result.receipt.directory)
      assert.equal(item.local.isMaintaining, false)
      assert.equal(item.local.state, 'available')
      assert.equal(existsSync(item.running), false)
      noExecution(item.operations().slice(before))
    } finally {
      item.close()
    }
  }
)

test(
  'declining native removal confirmation retains the guest and its ownership after a verified backup',
  { timeout: 20_000, skip: unsupportedFixture },
  async () => {
    const item = fixture()
    try {
      await item.stopped()
      const before = item.operations().length
      let confirmations = 0
      const result = await item.local.backup(
        item.backups,
        password,
        true,
        async (receipt) => {
          confirmations++
          assert.equal(existsSync(join(receipt.directory, 'backup.json')), true)
          assert.equal(receipt.binding.instanceId, item.instanceId)
          assert.deepEqual(
            readFileSync(item.disk),
            item.initial.get('lima/tianpeng/disk')
          )
          return false
        }
      )
      assert.equal(confirmations, 1)
      assert.equal(result.removed, false)
      assert.equal(existsSync(item.guest), true)
      assert.equal(existsSync(join(item.directory, 'owned.json')), true)
      assert.equal(item.local.expectedInstanceId, item.instanceId)
      assert.equal(item.local.state, 'available')
      noExecution(item.operations().slice(before))
    } finally {
      item.close()
    }
  }
)

test(
  'confirmed removal restores the same installation bytes and ownership at its original root without starting tasks',
  { timeout: 20_000, skip: unsupportedFixture },
  async () => {
    const item = fixture()
    let other: LocalEnvironment | undefined
    try {
      await item.stopped()
      const result = await item.local.backup(
        item.backups,
        password,
        true,
        async () => true
      )
      assert.equal(result.removed, true)
      assert.equal(existsSync(item.guest), false)
      assert.equal(existsSync(join(item.directory, 'owned.json')), false)
      assert.equal(item.local.state, 'uninstalled')
      assert.equal(item.local.expectedInstanceId, undefined)
      const before = item.operations()
      const wrongRoot = join(item.root, 'different-installation')
      other = new LocalEnvironment(wrongRoot, item.materials)
      await assert.rejects(
        other.restore(result.receipt.directory, password),
        /原安装位置/u
      )
      assert.equal(existsSync(join(wrongRoot, 'lima', 'tianpeng')), false)
      assert.equal(existsSync(join(wrongRoot, 'owned.json')), false)
      const restored = await item.local.restore(
        result.receipt.directory,
        password
      )
      assert.equal(restored.directory, item.directory)
      assert.equal(restored.binding.instanceId, item.instanceId)
      assert.equal(item.local.state, 'available')
      assert.equal(item.local.expectedInstanceId, item.instanceId)
      assert.equal(item.local.isMaintaining, false)
      assert.equal(existsSync(item.running), false)
      for (const [name, bytes] of item.initial)
        assert.deepEqual(readFileSync(join(item.directory, name)), bytes, name)
      assert.equal(
        digest(
          readFileSync(join(item.directory, item.cacheName, 'lima/bin/limactl'))
        ),
        JSON.parse(readFileSync(join(item.directory, 'owned.json'), 'utf8'))
          .tools[0].sha256
      )
      const reloaded = new LocalEnvironment(item.directory, item.materials)
      try {
        assert.equal(reloaded.state, 'available')
        assert.equal(reloaded.expectedInstanceId, item.instanceId)
        assert.match(item.local.restorationId ?? '', /^[a-f0-9-]{36}$/u)
        assert.equal(reloaded.restorationId, item.local.restorationId)
        assert.deepEqual(
          item.operations(),
          before,
          'restore and reload must not run the guest or replay its queue'
        )
      } finally {
        reloaded.closeRelay()
      }
    } finally {
      other?.closeRelay()
      item.close()
    }
  }
)

test(
  'existing guests, colliding files and incorrect passwords do not overwrite local state or leave a restored guest',
  { timeout: 20_000, skip: unsupportedFixture },
  async () => {
    const item = fixture()
    try {
      await item.stopped()
      const kept = await item.local.backup(
        item.backups,
        password,
        false,
        async () => false
      )
      const before = item.operations()
      await assert.rejects(
        item.local.restore(kept.receipt.directory, password),
        /已有本机环境/u
      )
      for (const [name, bytes] of item.initial)
        assert.deepEqual(readFileSync(join(item.directory, name)), bytes)
      assert.deepEqual(item.operations(), before)
      const removed = await item.local.backup(
        item.backups,
        password,
        true,
        async () => true
      )
      const yaml = join(item.directory, 'tianpeng.yaml'),
        sentinel = Buffer.from('preserve this different existing configuration')
      writeFileSync(yaml, sentinel)
      await assert.rejects(
        item.local.restore(removed.receipt.directory, password),
        /已有不同文件/u
      )
      assert.deepEqual(readFileSync(yaml), sentinel)
      assert.equal(existsSync(item.guest), false)
      assert.equal(existsSync(join(item.directory, 'owned.json')), false)
      writeFileSync(yaml, item.initial.get('tianpeng.yaml')!)
      // Recreate both bytes and the original private mode after the intentional collision.
      chmodSync(yaml, 0o600)
      const afterRemoval = item.operations()
      await assert.rejects(
        item.local.restore(
          removed.receipt.directory,
          'incorrect-backup-password-123'
        )
      )
      assert.equal(existsSync(item.guest), false)
      assert.equal(existsSync(join(item.directory, 'owned.json')), false)
      assert.equal(
        readdirSync(item.directory).some((name) => name.startsWith('restore-')),
        false
      )
      assert.deepEqual(readFileSync(yaml), item.initial.get('tianpeng.yaml'))
      assert.deepEqual(item.operations(), afterRemoval)
      await item.local.restore(removed.receipt.directory, password)
      assert.deepEqual(
        readFileSync(item.disk),
        item.initial.get('lima/tianpeng/disk')
      )
      assert.deepEqual(item.operations(), afterRemoval)
    } finally {
      item.close()
    }
  }
)

test(
  'restore rejects an executable cache with unchanged bytes but changed permissions and preserves the cache and backup',
  { timeout: 20_000, skip: unsupportedFixture },
  async () => {
    const item = fixture()
    try {
      await item.stopped()
      const removed = await item.local.backup(
        item.backups,
        password,
        true,
        async () => true
      )
      assert.equal(removed.removed, true)
      const toolName = item.cacheName + '/lima/bin/limactl',
        toolPath = join(item.directory, toolName),
        toolBytes = readFileSync(toolPath),
        backupBytes = new Map(
          readdirSync(removed.receipt.directory).map((name) => [
            name,
            readFileSync(join(removed.receipt.directory, name))
          ])
        ),
        before = item.operations()
      assert.equal(
        removed.receipt.files.find((file) => file.name === toolName)?.mode,
        0o755
      )
      chmodSync(toolPath, 0o644)
      assert.equal(
        digest(readFileSync(toolPath)),
        removed.receipt.files.find((file) => file.name === toolName)?.sha256
      )
      await assert.rejects(
        item.local.restore(removed.receipt.directory, password),
        /文件的权限已变化/u
      )
      assert.deepEqual(readFileSync(toolPath), toolBytes)
      assert.equal(lstatSync(toolPath).mode & 0o777, 0o644)
      assert.equal(existsSync(item.guest), false)
      assert.equal(existsSync(join(item.directory, 'owned.json')), false)
      assert.deepEqual(
        readdirSync(removed.receipt.directory).sort(),
        [...backupBytes.keys()].sort()
      )
      for (const [name, bytes] of backupBytes)
        assert.deepEqual(
          readFileSync(join(removed.receipt.directory, name)),
          bytes,
          name
        )
      assert.deepEqual(item.operations(), before)
    } finally {
      item.close()
    }
  }
)

test(
  'a disk changed during native confirmation is retained and never removed using the earlier backup',
  { timeout: 20_000, skip: unsupportedFixture },
  async () => {
    const item = fixture()
    try {
      await item.stopped()
      const before = item.operations().length,
        changed = Buffer.from(
          'RAW0\0newer evidence and task state after confirmation opened'
        )
      let backupDirectory = '',
        confirmations = 0
      await assert.rejects(
        item.local.backup(item.backups, password, true, async (receipt) => {
          confirmations++
          backupDirectory = receipt.directory
          writeFileSync(item.disk, changed)
          return true
        }),
        /源文件已变化/u
      )
      assert.equal(confirmations, 1)
      assert.equal(existsSync(join(backupDirectory, 'backup.json')), true)
      assert.deepEqual(readFileSync(item.disk), changed)
      assert.equal(existsSync(join(item.directory, 'owned.json')), true)
      assert.equal(item.local.expectedInstanceId, item.instanceId)
      assert.equal(item.local.isMaintaining, false)
      noExecution(item.operations().slice(before))
    } finally {
      item.close()
    }
  }
)

test(
  'unknown and interrupted destructive journals survive reload and reject lifecycle or maintenance retries without effects',
  { timeout: 20_000, skip: unsupportedFixture },
  async () => {
    const item = fixture()
    try {
      await item.stopped()
      const before = item.operations()
      for (const phase of ['unknown', 'removing', 'restoring']) {
        const journal = join(item.directory, 'maintenance.json'),
          record = JSON.stringify({
            schemaVersion: 1,
            operationId: randomUUID(),
            operation: phase === 'restoring' ? 'restore' : 'backup-remove',
            phase,
            recordedAt: new Date().toISOString()
          })
        writeFileSync(journal, record, { mode: 0o600 })
        const reloaded = new LocalEnvironment(item.directory, item.materials)
        try {
          assert.equal(reloaded.state, 'unavailable')
          assert.match(reloaded.detail, /不会自动重试/u)
          await assert.rejects(async () => reloaded.start(false), /尚未核验/u)
          await assert.rejects(reloaded.prepare(), /尚未核验/u)
          await assert.rejects(
            async () =>
              reloaded.backup(item.backups, password, true, async () => true),
            /尚未核验/u
          )
          await assert.rejects(
            async () => reloaded.restore(item.backups, password),
            /尚未核验/u
          )
          assert.equal(readFileSync(journal, 'utf8'), record)
          assert.deepEqual(item.operations(), before)
          assert.deepEqual(
            readFileSync(item.disk),
            item.initial.get('lima/tianpeng/disk')
          )
        } finally {
          reloaded.closeRelay()
        }
      }
    } finally {
      item.close()
    }
  }
)
