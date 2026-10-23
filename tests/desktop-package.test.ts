import { test } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync, spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import {
  mkdirSync,
  mkdtempSync,
  existsSync,
  readFileSync,
  readdirSync,
  lstatSync,
  realpathSync,
  symlinkSync,
  renameSync,
  rmSync,
  writeFileSync
} from 'node:fs'
import { rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { finished } from 'node:stream/promises'
import { createPackage, createPackageWithOptions } from '@electron/asar'
import { LocalEnvironment } from '../src/desktop/local.js'
import { localEnvironmentPaths } from '../src/desktop/local-paths.js'
import {
  inspectPe,
  verifyEmbeddedBuild,
  createNativePackageProfile
} from '../scripts/verify-desktop-package.js'

const releaseTag = 'v0.1.0-desktop.17'
const sha256 = (bytes: Buffer) =>
  createHash('sha256').update(bytes).digest('hex')
function temporaryRoot(prefix: string) {
  const parent = process.env.RUNNER_TEMP ?? tmpdir()
  mkdirSync(parent, { recursive: true, mode: 0o700 })
  return realpathSync.native(
    mkdtempSync(join(realpathSync.native(parent), prefix))
  )
}

test('an isolated native verification profile never consumes the main Mac local environment', async () => {
  const primary = createNativePackageProfile(),
    isolated = createNativePackageProfile(),
    home = join(primary.directory, 'home'),
    shortRoot = join(home, 'Library', 'org.ncc.tianpeng'),
    marker = join(shortRoot, 'restored.json'),
    body = JSON.stringify({ id: '11111111-1111-4111-8111-111111111111' }),
    materials = join(isolated.directory, 'materials')
  mkdirSync(shortRoot, { recursive: true })
  mkdirSync(materials)
  writeFileSync(marker, body, { mode: 0o600 })
  const identity = lstatSync(shortRoot),
    markerIdentity = lstatSync(marker)
  try {
    assert.equal(
      localEnvironmentPaths(primary.userData, home, 'darwin', primary.userData)
        .directory,
      shortRoot
    )
    const alias = join(primary.directory, 'main-profile-alias')
    symlinkSync(
      primary.userData,
      alias,
      process.platform === 'win32' ? 'junction' : 'dir'
    )
    assert.equal(
      localEnvironmentPaths(alias, home, 'darwin', primary.userData).directory,
      shortRoot
    )
    const paths = localEnvironmentPaths(
        isolated.userData,
        home,
        'darwin',
        primary.userData
      ),
      local = new LocalEnvironment(paths.directory, materials)
    assert.equal(local.directory, join(isolated.userData, 'local-environment'))
    assert.equal(local.restorationId, undefined)
    assert.deepEqual(readdirSync(local.directory), [])
    assert.ok(paths.protectedPaths.includes(shortRoot))
    assert.equal(readFileSync(marker, 'utf8'), body)
    assert.equal(lstatSync(shortRoot).ino, identity.ino)
    assert.equal(lstatSync(shortRoot).dev, identity.dev)
    assert.equal(lstatSync(marker).ino, markerIdentity.ino)
    assert.deepEqual(readdirSync(shortRoot), ['restored.json'])
  } finally {
    await isolated.cleanup(async () => {})
    await primary.cleanup(async () => {})
  }
})

test('native package profile cleanup rejects a replacement directory and retains its contents', async () => {
  const profile = createNativePackageProfile(),
    holding = temporaryRoot('ncc-native-profile-owner-'),
    moved = join(holding, 'original')
  try {
    assert.equal(realpathSync.native(profile.directory), profile.directory)
    assert.equal(dirname(profile.userData), profile.directory)
    renameSync(profile.directory, moved)
    mkdirSync(profile.directory)
    const sentinel = join(profile.directory, 'replacement.txt')
    writeFileSync(sentinel, 'retain replacement fixture')
    await assert.rejects(profile.cleanup(async () => {}), /identity changed/u)
    assert.equal(readFileSync(sentinel, 'utf8'), 'retain replacement fixture')
  } finally {
    rmSync(profile.directory, { recursive: true, force: true })
    rmSync(holding, { recursive: true, force: true })
  }
})

test('native package cleanup preserves validation and shutdown errors and retains the profile when shutdown fails', async () => {
  const profile = createNativePackageProfile(),
    validationError = new Error('native validation fixture failed'),
    shutdownError = new Error('owned child fixture has not exited')
  try {
    await assert.rejects(
      profile.cleanup(async () => {
        throw shutdownError
      }, { error: validationError }),
      (error: unknown) => {
        assert.ok(error instanceof AggregateError)
        assert.deepEqual(error.errors, [validationError, shutdownError])
        return true
      }
    )
    assert.equal(existsSync(profile.directory), true)
    await profile.cleanup(async () => {})
    assert.equal(existsSync(profile.directory), false)
  } finally {
    rmSync(profile.directory, { recursive: true, force: true })
  }
})

test('Windows native profile cleanup retries a real exclusive file lock and retains an expired lock failure', {
  skip: process.platform !== 'win32' ? 'Windows FileShare.None fixture requires Windows.' : false,
  timeout: 20_000
}, async () => {
  const script = `$ErrorActionPreference='Stop';$stream=[System.IO.File]::Open($env:NCC_NATIVE_LOCK_FILE,[System.IO.FileMode]::Open,[System.IO.FileAccess]::ReadWrite,[System.IO.FileShare]::None);try{[Console]::Out.WriteLine('locked');[Console]::In.ReadLine()|Out-Null}finally{$stream.Dispose()}`
  for (const expire of [false, true]) {
    const profile = createNativePackageProfile(),
      file = join(profile.userData, 'exclusive-fixture.bin')
    writeFileSync(file, 'private lock fixture')
    const child = spawn(join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe'), [
      '-NoProfile', '-NonInteractive', '-EncodedCommand', Buffer.from(script, 'utf16le').toString('base64')
    ], { env: { ...process.env, NCC_NATIVE_LOCK_FILE: file }, stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true })
    let closed = false, output = ''
    const exit = new Promise<void>((accept) => child.once('close', () => { closed = true; accept() }))
    const ready = new Promise<void>((accept, reject) => {
      const timer = setTimeout(() => reject(new Error('Exclusive lock fixture did not start')), 5000)
      child.on('error', reject)
      child.stderr.on('data', (block) => { output = (output + block.toString()).slice(-2048) })
      child.stdout.on('data', (block) => {
        if (block.toString().includes('locked')) { clearTimeout(timer); accept() }
      })
      child.once('close', () => { clearTimeout(timer); reject(new Error('Exclusive lock fixture exited: ' + output)) })
    })
    let cleanup: Promise<void> | undefined
    try {
      await ready
      await assert.rejects(rm(file), (error: NodeJS.ErrnoException) => error.code === 'EPERM' || error.code === 'EBUSY')
      cleanup = profile.cleanup(async () => {})
      if (expire) {
        await assert.rejects(cleanup, (error: NodeJS.ErrnoException) => error.code === 'EPERM' || error.code === 'EBUSY')
        assert.equal(existsSync(profile.directory), true)
      } else {
        let settled = false
        void cleanup.then(() => { settled = true }, () => { settled = true })
        await delay(150)
        assert.equal(settled, false)
      }
      child.stdin.end('release\n')
      await exit
      if (expire) await profile.cleanup(async () => {})
      else await cleanup
      assert.equal(existsSync(profile.directory), false)
    } finally {
      if (!closed) child.kill('SIGKILL')
      await exit
      await cleanup?.catch(() => {})
      await profile.cleanup(async () => {})
    }
  }
})

async function fixture() {
  const root = temporaryRoot('ncc-package-gate-'),
    checkout = join(root, 'checkout'),
    application = join(root, 'application'),
    archive = join(root, 'app.asar')
  mkdirSync(checkout)
  mkdirSync(application)
  const run = (args: string[]) =>
    execFileSync('git', args, { cwd: checkout, encoding: 'utf8' }).trim()
  const source = {
    'package.json': '{"name":"source-fixture"}',
    'pnpm-lock.yaml': 'fixture-lock',
    'scripts/build-desktop.ts': '// fixture builder',
    'src/desktop/main.ts': '// fixture main',
    'src/desktop/preload.ts': '// fixture preload',
    'web/source.ts': '// fixture UI',
    'deploy/desktop/guest-source.json': JSON.stringify({
      schemaVersion: 1,
      sourceArchiveSha256: 'c'.repeat(64)
    })
  }
  for (const [name, content] of Object.entries(source)) {
    mkdirSync(dirname(join(checkout, name)), { recursive: true })
    writeFileSync(join(checkout, name), content)
  }
  run(['init', '-q'])
  run(['add', '.'])
  run([
    '-c',
    'user.name=Package Fixture',
    '-c',
    'user.email=fixture@invalid.example',
    '-c',
    'commit.gpgsign=false',
    'commit',
    '-qm',
    'fixture source'
  ])
  const files = {
    'main.mjs': 'export const source="authenticated-main-fixture"',
    'preload.cjs': '// authenticated preload fixture',
    'index.html': '<!doctype html>fixture',
    'example.html': '<!doctype html>example',
    'icon.png': 'fixture-image',
    'NOTICE.md': 'fixture notices',
    'package.json': JSON.stringify({
      name: 'tianpeng-desktop',
      main: 'main.mjs',
      version: releaseTag.slice(1)
    })
  }
  for (const [name, content] of Object.entries(files))
    writeFileSync(join(application, name), content)
  const manifest = {
    schemaVersion: 1,
    version: releaseTag.slice(1),
    generatedAt: new Date().toISOString(),
    signed: false,
    notarized: false,
    files: Object.fromEntries(
      Object.keys(files).map((name) => [
        name,
        sha256(readFileSync(join(application, name)))
      ])
    ),
    source: {
      commit: run(['rev-parse', 'HEAD']),
      releaseTag,
      dirty: false,
      sha256: Object.fromEntries(
        Object.keys(source).map((name) => [
          name,
          sha256(readFileSync(join(checkout, name)))
        ])
      )
    },
    localMaterials: {
      platform: 'win32-x64',
      buildId: '11111111-1111-4111-8111-111111111111',
      inputManifestSha256: 'a'.repeat(64),
      imageSha256: 'b'.repeat(64),
      guestSourceArchiveSha256: 'c'.repeat(64)
    }
  }
  const pack = async (unpack?: string) => {
    writeFileSync(
      join(application, 'build-manifest.json'),
      JSON.stringify(manifest)
    )
    const stream = unpack
      ? await createPackageWithOptions(application, archive, { unpack })
      : await createPackage(application, archive)
    await finished(stream, { cleanup: true })
  }
  await pack()
  return {
    root,
    checkout,
    application,
    archive,
    manifest,
    pack,
    cleanup: () => rmSync(root, { recursive: true, force: true })
  }
}

test('packaged archive binds every application byte and the complete input inventory to the actual Git checkout', async () => {
  const item = await fixture()
  try {
    const verified = verifyEmbeddedBuild(
      item.archive,
      item.checkout,
      releaseTag
    )
    assert.equal(verified.sourceCommit, item.manifest.source.commit)
    assert.equal(
      verified.embeddedManifestSha256,
      sha256(readFileSync(join(item.application, 'build-manifest.json')))
    )
    assert.deepEqual(verified.manifest.files, item.manifest.files)
    assert.throws(
      () =>
        verifyEmbeddedBuild(item.archive, item.checkout, 'v0.1.0-desktop.18'),
      /release tag/
    )
    writeFileSync(
      join(item.application, 'main.mjs'),
      'modified executable code'
    )
    await item.pack()
    assert.throws(
      () => verifyEmbeddedBuild(item.archive, item.checkout, releaseTag),
      /file digest/
    )
  } finally {
    item.cleanup()
  }
})

test('archive source claims reject a different commit, dirty build, incomplete inputs, and incorrect source digests', async () => {
  const item = await fixture()
  try {
    const commit = item.manifest.source.commit
    item.manifest.source.commit = '0'.repeat(40)
    await item.pack()
    assert.throws(
      () => verifyEmbeddedBuild(item.archive, item.checkout, releaseTag),
      /source commit/
    )
    item.manifest.source.commit = commit
    item.manifest.source.dirty = true
    await item.pack()
    assert.throws(() =>
      verifyEmbeddedBuild(item.archive, item.checkout, releaseTag)
    )
    item.manifest.source.dirty = false
    const uiDigest = item.manifest.source.sha256['web/source.ts']!
    delete item.manifest.source.sha256['web/source.ts']
    await item.pack()
    assert.throws(
      () => verifyEmbeddedBuild(item.archive, item.checkout, releaseTag),
      /inventory/
    )
    item.manifest.source.sha256['web/source.ts'] = '0'.repeat(64)
    await item.pack()
    assert.throws(
      () => verifyEmbeddedBuild(item.archive, item.checkout, releaseTag),
      /source digest/
    )
    item.manifest.source.sha256['web/source.ts'] = uiDigest
    item.manifest.localMaterials.guestSourceArchiveSha256 = 'd'.repeat(64)
    await item.pack()
    assert.throws(
      () => verifyEmbeddedBuild(item.archive, item.checkout, releaseTag),
      /guest source archive/
    )
    item.manifest.localMaterials.guestSourceArchiveSha256 = 'c'.repeat(64)
    await item.pack()
    writeFileSync(
      join(item.checkout, 'web/source.ts'),
      '// uncommitted UI mutation'
    )
    assert.throws(
      () => verifyEmbeddedBuild(item.archive, item.checkout, releaseTag),
      /clean checkout/
    )
  } finally {
    item.cleanup()
  }
})

test('archive gate rejects unpacked executable bytes and metadata drift even with a recomputed file digest', async () => {
  const item = await fixture()
  try {
    await item.pack('main.mjs')
    assert.throws(
      () => verifyEmbeddedBuild(item.archive, item.checkout, releaseTag),
      /packed regular/
    )
    writeFileSync(
      join(item.application, 'package.json'),
      JSON.stringify({
        name: 'tianpeng-desktop',
        main: 'different.mjs',
        version: item.manifest.version
      })
    )
    item.manifest.files['package.json'] = sha256(
      readFileSync(join(item.application, 'package.json'))
    )
    await item.pack()
    assert.throws(
      () => verifyEmbeddedBuild(item.archive, item.checkout, releaseTag),
      /metadata mismatch/
    )
  } finally {
    item.cleanup()
  }
})

test('PE verification requires x64 for the application while accepting a valid x86 NSIS installer stub', () => {
  const root = temporaryRoot('ncc-package-pe-'),
    path = join(root, 'fixture.exe')
  try {
    const bytes = Buffer.alloc(512)
    bytes.write('MZ')
    bytes.writeUInt32LE(128, 60)
    bytes.set([80, 69, 0, 0], 128)
    bytes.writeUInt16LE(0x8664, 132)
    bytes.writeUInt16LE(1, 134)
    bytes.writeUInt16LE(240, 148)
    bytes.writeUInt16LE(2, 150)
    bytes.writeUInt16LE(0x20b, 152)
    writeFileSync(path, bytes)
    assert.equal(inspectPe(path, true).x64, true)
    bytes.writeUInt16LE(0x14c, 132)
    bytes.writeUInt16LE(0x10b, 152)
    writeFileSync(path, bytes)
    assert.equal(inspectPe(path).machine, 0x14c)
    assert.throws(() => inspectPe(path, true), /native x64/)
    bytes.writeUInt32LE(0xfffffff0, 60)
    writeFileSync(path, bytes)
    assert.throws(() => inspectPe(path), /header location/)
    writeFileSync(path, Buffer.from('MZ'))
    assert.throws(() => inspectPe(path), /DOS\/PE header/)
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})
