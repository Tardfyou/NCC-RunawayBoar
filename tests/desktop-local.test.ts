import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  mkdtempSync,
  mkdirSync,
  writeFileSync,
  rmSync,
  existsSync,
  readFileSync,
  readdirSync,
  lstatSync,
  realpathSync,
  symlinkSync
} from 'node:fs'
import { createHash } from 'node:crypto'
import { spawnSync } from 'node:child_process'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import {
  LocalEnvironment,
  localManifest,
  localChildPath
} from '../src/desktop/local.js'
import {
  localEnvironmentPaths,
  assertLimaSocketPath
} from '../src/desktop/local-paths.js'
import { HostFileManager } from '../src/desktop/host-files.js'

function localPathFixture() {
  const parent =
    process.platform === 'win32'
      ? (process.env.RUNNER_TEMP ?? process.cwd())
      : '/tmp'
  return realpathSync.native(mkdtempSync(join(parent, 'ncc-lp-')))
}
const longestSocket = (directory: string) =>
  join(directory, 'lima', 'tianpeng', 'ssh.sock.' + 's'.repeat(16))

test('new Mac environments use a stable short namespace for absent or empty legacy roots', () => {
  const root = localPathFixture(),
    home = join(root, 'h'),
    userData = join(root, 'u'),
    legacy = join(userData, 'local-environment'),
    expected = join(home, 'Library', 'org.ncc.tianpeng')
  try {
    for (const createEmptyLegacy of [false, true]) {
      if (createEmptyLegacy) mkdirSync(legacy, { recursive: true })
      const paths = localEnvironmentPaths(userData, home, 'darwin', userData)
      assert.equal(paths.directory, expected)
      assert.ok(paths.protectedPaths.includes(expected))
      assert.ok(paths.protectedPaths.includes(legacy))
      assert.equal(existsSync(expected), false)
    }
    const typical = localEnvironmentPaths(
      '/Users/runner/Library/Application Support/Tianpeng',
      '/Users/runner',
      'darwin',
      '/Users/runner/Library/Application Support/Tianpeng'
    )
    assert.equal(Buffer.byteLength(longestSocket(typical.directory)), 78)
    assert.doesNotThrow(() => assertLimaSocketPath(typical.directory))
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

test('nonempty legacy Mac roots keep their identity and bytes without moving state to the new namespace', () => {
  const root = localPathFixture(),
    userData = join(root, 'u'),
    home = join(root, 'h'),
    legacy = join(userData, 'local-environment'),
    materials = join(root, 'materials')
  mkdirSync(legacy, { recursive: true })
  mkdirSync(materials)
  const owned = JSON.stringify({
    schemaVersion: 1,
    name: 'tianpeng',
    version: 'legacy-path-fixture',
    buildId: '11111111-1111-4111-8111-111111111111',
    installationId: '22222222-2222-4222-8222-222222222222',
    imageSha256: 'a'.repeat(64),
    tools: []
  })
  writeFileSync(join(legacy, 'owned.json'), owned)
  writeFileSync(join(legacy, 'disk.raw'), 'existing disk fixture')
  const identity = lstatSync(legacy)
  try {
    const paths = localEnvironmentPaths(userData, home, 'darwin', userData),
      local = new LocalEnvironment(paths.directory, materials)
    assert.equal(local.directory, legacy)
    assert.equal(lstatSync(legacy).dev, identity.dev)
    assert.equal(lstatSync(legacy).ino, identity.ino)
    assert.equal(readFileSync(join(legacy, 'owned.json'), 'utf8'), owned)
    assert.equal(
      readFileSync(join(legacy, 'disk.raw'), 'utf8'),
      'existing disk fixture'
    )
    assert.deepEqual(readdirSync(legacy).sort(), ['disk.raw', 'owned.json'])
    assert.equal(existsSync(join(home, 'Library', 'org.ncc.tianpeng')), false)
    assert.equal(typeof local.backup, 'function')
    assert.equal(typeof local.stop, 'function')
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

test('Windows keeps the legacy local root even when it is empty', () => {
  const root = localPathFixture(),
    userData = join(root, 'u'),
    home = join(root, 'h'),
    legacy = join(userData, 'local-environment')
  try {
    assert.equal(
      localEnvironmentPaths(userData, home, 'win32').directory,
      legacy
    )
    mkdirSync(legacy, { recursive: true })
    assert.deepEqual(localEnvironmentPaths(userData, home, 'win32'), {
      directory: legacy,
      protectedPaths: [legacy]
    })
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

test('Lima socket admission checks actual UTF-8 bytes including its longest suffix', () => {
  const root = localPathFixture()
  try {
    for (const prefix of ['a', '界']) {
      const base = join(root, prefix),
        padding = 103 - Buffer.byteLength(longestSocket(base)),
        accepted = base + 'a'.repeat(padding),
        refused = accepted + 'a'
      mkdirSync(accepted)
      mkdirSync(refused)
      assert.equal(Buffer.byteLength(longestSocket(accepted)), 103)
      assert.equal(Buffer.byteLength(longestSocket(refused)), 104)
      assert.doesNotThrow(() => assertLimaSocketPath(accepted))
      assert.throws(() => assertLimaSocketPath(refused), /目录过长/u)
      if (prefix === '界') assert.ok(longestSocket(refused).length < 104)
    }
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

test('overlong Mac preparation refuses before material caching or preparation writes', async () => {
  const root = localPathFixture(),
    materials = join(root, 'materials'),
    base = join(root, '界'),
    directory = base + 'a'.repeat(104 - Buffer.byteLength(longestSocket(base))),
    tool = join(materials, 'lima/bin/limactl'),
    image = Buffer.from('finite image fixture'),
    script = '#!/usr/bin/env node\nprocess.exit(99)\n',
    hash = (value: string | Buffer) =>
      createHash('sha256').update(value).digest('hex')
  mkdirSync(join(materials, 'lima/bin'), { recursive: true })
  writeFileSync(tool, script, { mode: 0o755 })
  writeFileSync(join(materials, 'image.qcow2'), image)
  writeFileSync(
    join(materials, 'manifest.json'),
    JSON.stringify({
      schemaVersion: 1,
      version: 'socket-path-fixture',
      platforms: {
        ['darwin-' + process.arch]: {
          buildId: '11111111-1111-4111-8111-111111111111',
          image: {
            path: 'image.qcow2',
            format: 'qcow2',
            size: image.length,
            sha256: hash(image)
          },
          tools: [{ path: 'lima/bin/limactl', sha256: hash(script) }],
          minimumMacOS: '26.0.0',
          diskGiB: 8,
          memoryGiB: 2,
          cpus: 2
        }
      }
    })
  )
  const platform = Object.getOwnPropertyDescriptor(process, 'platform')!
  Object.defineProperty(process, 'platform', { ...platform, value: 'darwin' })
  try {
    const local = new LocalEnvironment(directory, materials)
    await assert.rejects(local.prepare(), /目录过长/u)
    assert.deepEqual(readdirSync(directory), [])
  } finally {
    Object.defineProperty(process, 'platform', platform)
    rmSync(root, { recursive: true, force: true })
  }
})

test('the short Mac namespace protects its canonical target from host export', () => {
  const root = localPathFixture(),
    paths = localEnvironmentPaths(
      join(root, 'u'),
      join(root, 'h'),
      'darwin',
      join(root, 'u')
    ),
    canonical = join(root, 'runtime-state'),
    file = join(canonical, 'state.txt')
  mkdirSync(canonical)
  mkdirSync(join(root, 'h', 'Library'), { recursive: true })
  symlinkSync(
    canonical,
    paths.directory,
    process.platform === 'win32' ? 'junction' : 'dir'
  )
  writeFileSync(file, 'original')
  try {
    const original = new HostFileManager(
        join(root, 'original-audit.jsonl')
      ).capture(file).pin,
      manager = new HostFileManager(
        join(root, 'export-audit.jsonl'),
        paths.protectedPaths
      ),
      bytes = Buffer.from('replacement')
    assert.throws(
      () =>
        manager.write(
          file,
          bytes,
          createHash('sha256').update(bytes).digest('hex'),
          original
        ),
      /凭据/u
    )
    assert.equal(readFileSync(file, 'utf8'), 'original')
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

test('broken local materials never prevent the desktop from keeping SSH available', async () => {
  const root = mkdtempSync(join(tmpdir(), 'ncc-local-invalid-')),
    materials = join(root, 'materials')
  mkdirSync(materials)
  try {
    writeFileSync(join(materials, 'manifest.json'), '{broken')
    const local = new LocalEnvironment(join(root, 'owned'), materials)
    assert.equal(local.state, 'unavailable')
    await assert.rejects(local.prepare())
    assert.equal(await local.isRunning(), false)
    assert.throws(() => localChildPath(root, '../outside'))
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})
test('local material manifests reject credential-bearing URLs and paths that escape on another OS', () => {
  const item = {
    buildId: '11111111-1111-4111-8111-111111111111',
    image: {
      path: 'images/windows.tar.gz',
      sha256: 'a'.repeat(64),
      size: 100,
      format: 'wsl-rootfs-tar-gz'
    },
    tools: [],
    diskGiB: 32,
    memoryGiB: 4,
    cpus: 2
  }
  const manifest = {
    schemaVersion: 1,
    version: 'test',
    platforms: { 'win32-x64': item }
  }
  assert.equal(localManifest.safeParse(manifest).success, true)
  for (const path of [
    '../outside',
    'images/../../outside',
    'C:/outside',
    'images\\outside'
  ])
    assert.equal(
      localManifest.safeParse({
        ...manifest,
        platforms: { 'win32-x64': { ...item, image: { ...item.image, path } } }
      }).success,
      false
    )
  for (const url of [
    'http://example.com/image',
    'https://user:secret@example.com/image',
    'https://example.com/image?token=secret'
  ])
    assert.equal(
      localManifest.safeParse({
        ...manifest,
        platforms: { 'win32-x64': { ...item, image: { ...item.image, url } } }
      }).success,
      false
    )
})

test('complete local-kit staging requires the offline image even when a download URL is declared', () => {
  const root = mkdtempSync(join(tmpdir(), 'ncc-stage-offline-')),
    image = Buffer.from('isolated image fixture'),
    manifest = {
      schemaVersion: 1,
      version: 'staging-fixture',
      platforms: {
        'win32-x64': {
          buildId: '11111111-1111-4111-8111-111111111111',
          image: {
            path: 'images/windows.tar.gz',
            url: 'https://example.com/windows.tar.gz',
            format: 'wsl-rootfs-tar-gz',
            size: image.length,
            sha256: createHash('sha256').update(image).digest('hex')
          },
          tools: [],
          diskGiB: 32,
          memoryGiB: 4,
          cpus: 2
        }
      }
    }
  const manifestPath = join(root, 'manifest.json'),
    staged = join(root, '.runtime', 'desktop-local'),
    script = resolve('scripts/stage-local-kit.ts')
  const run = () =>
    spawnSync(
      process.execPath,
      [
        '--import',
        import.meta.resolve('tsx'),
        script,
        '--manifest',
        manifestPath,
        '--source',
        root,
        '--platform',
        'win32-x64'
      ],
      { cwd: root, encoding: 'utf8' }
    )
  try {
    writeFileSync(manifestPath, JSON.stringify(manifest))
    const missing = run()
    assert.notEqual(missing.status, 0)
    assert.match(missing.stderr, /Local material digest or size mismatch/)
    assert.equal(existsSync(staged), false)
    mkdirSync(join(root, 'images'))
    writeFileSync(join(root, 'images', 'windows.tar.gz'), image)
    const complete = run()
    assert.equal(complete.status, 0, complete.stderr)
    assert.deepEqual(
      readFileSync(join(staged, 'images', 'windows.tar.gz')),
      image
    )
    writeFileSync(join(root, 'images', 'windows.tar.gz'), 'changed image')
    assert.notEqual(run().status, 0)
    assert.deepEqual(
      readFileSync(join(staged, 'images', 'windows.tar.gz')),
      image
    )
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})
