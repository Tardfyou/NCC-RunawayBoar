import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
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
