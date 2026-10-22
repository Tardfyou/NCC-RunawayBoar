import { test } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync
} from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { createPackage, createPackageWithOptions } from '@electron/asar'
import {
  inspectPe,
  verifyEmbeddedBuild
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
    if (unpack) await createPackageWithOptions(application, archive, { unpack })
    else await createPackage(application, archive)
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
