import { test } from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import {
  linkSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  renameSync,
  rmSync,
  symlinkSync,
  writeFileSync
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  assertHostDirectory,
  assertLocalExecutionConfiguration,
  inspectLocalHost,
  localHostFiles,
  parseWslRegistration,
  sameLocalHost,
  type HostIdentity
} from '../src/desktop/local-host.js'

function fixture() {
  const root = mkdtempSync(
      join(realpathSync.native(tmpdir()), 'ncc-local-host-')
    ),
    directory = join(root, 'lima', 'tianpeng'),
    config = join(root, 'lima', '_config'),
    digest = 'a'.repeat(64),
    architecture = process.arch === 'arm64' ? 'aarch64' : 'x86_64'
  mkdirSync(directory, { recursive: true })
  mkdirSync(config)
  const configuration = {
    vmType: 'vz',
    arch: architecture,
    cpus: 2,
    memory: '4GiB',
    disk: '24GiB',
    images: [
      {
        location: join(root, 'image-' + digest),
        arch: architecture,
        digest: 'sha256:' + digest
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
  }
  writeFileSync(join(directory, 'lima.yaml'), JSON.stringify(configuration))
  for (const name of ['disk', 'lima-version', 'vz-identifier'])
    writeFileSync(join(directory, name), 'fixture persistent state')
  for (const name of ['user', 'user.pub'])
    writeFileSync(join(config, name), 'fixture key, not a credential', {
      mode: 0o600
    })
  return {
    root,
    directory,
    config,
    configuration,
    close: () => rmSync(root, { recursive: true, force: true })
  }
}

async function darwin<T>(operation: () => Promise<T>) {
  const platform = Object.getOwnPropertyDescriptor(process, 'platform')!
  Object.defineProperty(process, 'platform', { ...platform, value: 'darwin' })
  try {
    return await operation()
  } finally {
    Object.defineProperty(process, 'platform', platform)
  }
}

const noRun = async () => {
  throw new Error(
    'Host inspection must not launch a VM or execute a command on Mac'
  )
}
const posixFixture =
  process.platform === 'win32'
    ? 'POSIX symlink fixtures run on Linux/macOS.'
    : false

test('WSL registration binds the unique version-2 GUID and normalized BasePath, preserving its disk filename', () => {
  const id = randomUUID(),
    expected = 'C:\\Users\\Owner\\Tianpeng\\wsl'
  const entry = {
    id: '{' + id.toUpperCase() + '}',
    BasePath: '\\\\?\\c:\\users\\owner\\tianpeng\\wsl\\',
    Version: 2,
    VhdFileName: 'custom.vhdx'
  }
  assert.deepEqual(parseWslRegistration(JSON.stringify([entry]), expected), {
    id,
    basePath: expected,
    diskName: 'custom.vhdx',
    version: 2
  })
  assert.equal(
    parseWslRegistration(
      JSON.stringify([{ ...entry, VhdFileName: null }]),
      expected
    ).diskName,
    'ext4.vhdx'
  )
  for (const invalid of [
    [],
    [entry, entry],
    [{ ...entry, id: 'not-a-guid' }],
    [{ ...entry, Version: 1 }],
    [{ ...entry, BasePath: 'C:\\Other\\wsl' }],
    [{ ...entry, VhdFileName: '..\\other.vhdx' }],
    [{ ...entry, VhdFileName: 'disk.vhdx:stream' }],
    [{ ...entry, VhdFileName: 'CON.vhdx' }],
    [{ ...entry, VhdFileName: 'disk.qcow2' }],
    [{ ...entry, VhdFileName: '' }]
  ])
    assert.throws(() => parseWslRegistration(JSON.stringify(invalid), expected))
  assert.throws(() => parseWslRegistration('{broken', expected))
  assert.throws(() => parseWslRegistration(' '.repeat(65_537), expected))
})

test(
  'Mac host inspection lists complete persistent state and omits all generated transport state',
  { skip: posixFixture },
  async () => {
    const state = fixture()
    try {
      for (const name of [
        'vz-efi',
        'kernel',
        'kernel.cmdline',
        'initrd',
        'ssh.config',
        'cidata.iso',
        'cloud-config.yaml',
        'ha.pid',
        'ha.stdout.log'
      ])
        writeFileSync(join(state.directory, name), 'fixture')
      await darwin(async () => {
        const host = await inspectLocalHost(state.root, noRun)
        assert.equal(host.platform, 'darwin')
        assert.equal(host.directory, state.directory)
        assert.equal(host.diskName, 'disk')
        const files = localHostFiles(state.root, host)
        assert.deepEqual(
          files.map((file) => file.name),
          [
            'lima/tianpeng/disk',
            'lima/tianpeng/lima.yaml',
            'lima/tianpeng/lima-version',
            'lima/tianpeng/vz-identifier',
            'lima/_config/user',
            'lima/_config/user.pub',
            'lima/tianpeng/vz-efi',
            'lima/tianpeng/kernel',
            'lima/tianpeng/kernel.cmdline',
            'lima/tianpeng/initrd'
          ]
        )
        assert.ok(
          files.every((file) => file.path === join(state.root, file.name))
        )
        assert.equal(
          files.find((file) => file.name === 'lima/_config/user')!.mode,
          0o600
        )
        assert.equal(sameLocalHost(host, { ...host }), true)
        for (const changed of [
          { ino: host.ino + '1' },
          { dev: host.dev + '1' },
          { directory: host.directory + '-other' },
          { diskName: 'another' },
          { registrationId: randomUUID() },
          { platform: 'win32' as const }
        ])
          assert.equal(sameLocalHost(host, { ...host, ...changed }), false)
      })
    } finally {
      state.close()
    }
  }
)

test(
  'only the current all-interface TCP/UDP ignore rule admits execution while exact legacy files remain readable for maintenance',
  { skip: posixFixture },
  async () => {
    const state = fixture()
    try {
      await darwin(async () => {
        assert.doesNotThrow(() => assertLocalExecutionConfiguration(state.root))
        const path = join(state.directory, 'lima.yaml'),
          legacy = JSON.stringify({
            ...state.configuration,
            portForwards: [{ guestPortRange: [1, 65535], ignore: true }]
          })
        writeFileSync(path, legacy)
        const host = await inspectLocalHost(state.root, noRun)
        assert(
          localHostFiles(state.root, host).some(
            (file) => file.name === 'lima/tianpeng/disk'
          )
        )
        assert.throws(
          () => assertLocalExecutionConfiguration(state.root),
          /旧版端口隔离/u
        )
        assert.equal(
          readFileSync(path, 'utf8'),
          legacy,
          'inspection must not silently rewrite an old environment'
        )
        const { guestIPMustBeZero: _defaultedMatch, ...wildcardOnly } =
          state.configuration.portForwards[0]!
        for (const portForwards of [
          [wildcardOnly],
          [{ ...state.configuration.portForwards[0], guestIPMustBeZero: true }],
          [{ guestPortRange: [1, 65535], proto: 'tcp', ignore: true }],
          [{ guestPortRange: [1, 65535], proto: 'any', ignore: true }],
          [
            {
              guestIP: '127.0.0.1',
              guestPortRange: [1, 65535],
              proto: 'any',
              ignore: true
            }
          ],
          [
            {
              guestIP: '0.0.0.0',
              guestIPMustBeZero: false,
              guestPortRange: [1, 65535],
              proto: 'udp',
              ignore: true
            }
          ],
          [
            {
              guestIP: '0.0.0.0',
              guestIPMustBeZero: false,
              guestPortRange: [1, 65535],
              proto: 'any',
              ignore: false
            }
          ],
          [
            ...state.configuration.portForwards,
            { guestPort: 5353, proto: 'udp' }
          ]
        ]) {
          writeFileSync(
            path,
            JSON.stringify({ ...state.configuration, portForwards })
          )
          await assert.rejects(inspectLocalHost(state.root, noRun))
          assert.throws(() => assertLocalExecutionConfiguration(state.root))
        }
      })
    } finally {
      state.close()
    }
  }
)

test(
  'Mac inspection refuses unsafe configuration, overrides, missing state and legacy backing files',
  { skip: posixFixture },
  async () => {
    const state = fixture()
    try {
      await darwin(async () => {
        const configurationPath = join(state.directory, 'lima.yaml'),
          original = readFileSync(configurationPath)
        for (const changed of [
          { vmType: 'qemu' },
          { mounts: [{ location: '~' }] },
          { additionalDisks: ['other'] },
          { ssh: { forwardAgent: true, forwardX11: false } },
          { containerd: { system: true, user: false } },
          { portForwards: [] },
          { provision: [{ script: 'unexpected' }] },
          {
            images: [
              {
                ...state.configuration.images[0],
                location: '/tmp/foreign.qcow2'
              }
            ]
          },
          {
            arch: state.configuration.arch === 'aarch64' ? 'x86_64' : 'aarch64'
          }
        ]) {
          writeFileSync(
            configurationPath,
            JSON.stringify({ ...state.configuration, ...changed })
          )
          await assert.rejects(inspectLocalHost(state.root, noRun))
        }
        const { mounts: _mounts, ...missingPolicy } = state.configuration
        writeFileSync(configurationPath, JSON.stringify(missingPolicy))
        await assert.rejects(inspectLocalHost(state.root, noRun))
        writeFileSync(configurationPath, 'vmType: vz\nvmType: vz\n')
        await assert.rejects(inspectLocalHost(state.root, noRun))
        writeFileSync(configurationPath, original)
        for (const name of ['default.yaml', 'override.yaml', 'base.yaml']) {
          const path = join(state.config, name)
          writeFileSync(path, '{}')
          await assert.rejects(inspectLocalHost(state.root, noRun))
          rmSync(path)
        }
        for (const name of ['basedisk', 'diffdisk', 'iso', 'image']) {
          const path = join(state.directory, name)
          writeFileSync(path, 'legacy')
          await assert.rejects(inspectLocalHost(state.root, noRun))
          rmSync(path)
        }
        const key = join(state.config, 'user'),
          savedKey = join(state.config, 'saved-key')
        renameSync(key, savedKey)
        await assert.rejects(inspectLocalHost(state.root, noRun))
        renameSync(savedKey, key)
        writeFileSync(
          join(state.directory, 'disk'),
          Buffer.from([0x51, 0x46, 0x49, 0xfb, 0, 0, 0, 2])
        )
        await assert.rejects(inspectLocalHost(state.root, noRun))
      })
    } finally {
      state.close()
    }
  }
)

test(
  'host identity and backup files reject replaced directories, symlink ancestors and file aliases',
  { skip: posixFixture },
  async () => {
    const state = fixture()
    try {
      await darwin(async () => {
        const host = await inspectLocalHost(state.root, noRun),
          disk = join(state.directory, 'disk')
        linkSync(disk, join(state.directory, 'hard-link'))
        assert.throws(() => localHostFiles(state.root, host))
        rmSync(join(state.directory, 'hard-link'))
        renameSync(disk, join(state.directory, 'saved-disk'))
        symlinkSync(join(state.directory, 'saved-disk'), disk)
        assert.throws(() => localHostFiles(state.root, host))
        rmSync(disk)
        renameSync(join(state.directory, 'saved-disk'), disk)
        const alias = state.root + '-alias'
        symlinkSync(state.root, alias)
        try {
          assert.throws(() =>
            assertHostDirectory(join(alias, 'lima', 'tianpeng'))
          )
        } finally {
          rmSync(alias)
        }
        renameSync(state.directory, state.directory + '-old')
        mkdirSync(state.directory)
        assert.throws(() => localHostFiles(state.root, host))
      })
    } finally {
      state.close()
    }
  }
)

test('Windows file inventory is restricted to the recorded VHDX and rejects host identity changes', () => {
  const root = mkdtempSync(
      join(realpathSync.native(tmpdir()), 'ncc-wsl-files-')
    ),
    directory = join(root, 'wsl')
  mkdirSync(directory)
  writeFileSync(join(directory, 'ext4.vhdx'), 'fixture virtual disk')
  writeFileSync(join(directory, 'unrelated.txt'), 'do not include')
  const host: HostIdentity = {
    platform: 'win32',
    ...assertHostDirectory(directory),
    registrationId: randomUUID(),
    diskName: 'ext4.vhdx'
  }
  try {
    assert.deepEqual(
      localHostFiles(root, host).map((file) => file.name),
      ['wsl/ext4.vhdx']
    )
    assert.throws(() =>
      localHostFiles(root, { ...host, diskName: '../unrelated.txt' })
    )
    assert.throws(() =>
      localHostFiles(root, { ...host, registrationId: 'foreign' })
    )
    assert.throws(() => localHostFiles(root, { ...host, ino: '0' }))
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})
