import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createHash, randomUUID } from 'node:crypto'
import {
  chmodSync,
  existsSync,
  lstatSync,
  mkdtempSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  realpathSync,
  rmSync,
  writeFileSync
} from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { LocalEnvironment } from '../src/desktop/local.js'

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
