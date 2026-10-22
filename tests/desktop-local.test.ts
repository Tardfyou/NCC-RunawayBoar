import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  mkdtempSync,
  mkdirSync,
  writeFileSync,
  rmSync,
  existsSync,
  readFileSync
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
