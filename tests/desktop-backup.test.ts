import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import {
  appendFileSync,
  chmodSync,
  existsSync,
  linkSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync
} from 'node:fs'
import { createHash } from 'node:crypto'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  restoreLocalBackup,
  verifyLocalBackup,
  writeLocalBackup
} from '../src/desktop/local-backup.js'
import type { LocalBackupBinding } from '../src/desktop/local-backup.js'

const password = 'test-backup-password-123'
const binding: LocalBackupBinding = {
  installationId: '11111111-1111-4111-8111-111111111111',
  buildId: '22222222-2222-4222-8222-222222222222',
  architecture: 'x64',
  platform: 'win32',
  instanceId: '33333333-3333-4333-8333-333333333333',
  version: 'private-version-fixture'
}
function fixture() {
  const parent = process.env.RUNNER_TEMP ?? tmpdir()
  mkdirSync(parent, { recursive: true, mode: 0o700 })
  const root = realpathSync.native(
    mkdtempSync(join(realpathSync.native(parent), 'ncc-desktop-backup-'))
  )
  const source = join(root, 'disk.vhdx')
  const bytes = Buffer.from(
    'fixture-model-secret-that-must-remain-encrypted\n'.repeat(65536)
  )
  writeFileSync(source, bytes, { mode: 0o640 })
  return {
    root,
    source,
    bytes,
    cleanup: () => rmSync(root, { recursive: true, force: true })
  }
}

test('local disk backups compress and authenticate encrypted contents, then restore bytes and modes', async () => {
  const item = fixture()
  try {
    const metadata = join(item.root, 'identity.json')
    writeFileSync(
      metadata,
      JSON.stringify({ secret: 'fixture-runtime-identity-secret' }),
      { mode: 0o600 }
    )
    const result = await writeLocalBackup(item.root, password, binding, [
      { name: 'disk.vhdx', path: item.source },
      { name: 'lima/_config/user', path: metadata, mode: 0o600 }
    ])
    assert.deepEqual(result.binding, binding)
    assert.equal(result.files[0]?.size, item.bytes.length)
    assert.equal(
      result.files[0]?.sha256,
      createHash('sha256').update(item.bytes).digest('hex')
    )
    assert.deepEqual(
      await verifyLocalBackup(result.directory, password),
      result
    )
    assert.ok(
      lstatSync(join(result.directory, 'file-0000.enc')).size <
        item.bytes.length / 10
    )
    for (const name of readdirSync(result.directory)) {
      const bytes = readFileSync(join(result.directory, name))
      assert.equal(bytes.includes(Buffer.from('fixture-model-secret')), false)
      assert.equal(
        bytes.includes(Buffer.from('fixture-runtime-identity-secret')),
        false
      )
      assert.equal(bytes.includes(Buffer.from(binding.version)), false)
      assert.equal(bytes.includes(Buffer.from(password)), false)
    }
    const destination = join(item.root, 'restored')
    const restored = await restoreLocalBackup(
      result.directory,
      password,
      destination
    )
    assert.equal(restored.directory, destination)
    assert.deepEqual(readFileSync(join(destination, 'disk.vhdx')), item.bytes)
    assert.deepEqual(
      readFileSync(join(destination, 'lima/_config/user')),
      readFileSync(metadata)
    )
    if (process.platform !== 'win32') {
      assert.equal(lstatSync(destination).mode & 0o077, 0)
      assert.equal(
        lstatSync(join(destination, 'disk.vhdx')).mode & 0o777,
        0o640
      )
      assert.equal(
        lstatSync(join(destination, 'lima/_config/user')).mode & 0o777,
        0o600
      )
    }
    await assert.rejects(
      restoreLocalBackup(result.directory, password, destination)
    )
    assert.deepEqual(readFileSync(join(destination, 'disk.vhdx')), item.bytes)
  } finally {
    item.cleanup()
  }
})

test('wrong passwords, forged manifest hashes, and corrupted ciphertext never create restored output', async () => {
  const item = fixture()
  try {
    const result = await writeLocalBackup(item.root, password, binding, [
      { name: 'disk.vhdx', path: item.source }
    ])
    const destination = join(item.root, 'restored')
    await assert.rejects(
      verifyLocalBackup(result.directory, 'incorrect-password-123')
    )
    await assert.rejects(
      restoreLocalBackup(
        result.directory,
        'incorrect-password-123',
        destination
      )
    )
    assert.equal(existsSync(destination), false)
    const payload = join(result.directory, 'file-0000.enc')
    const original = readFileSync(payload),
      damaged = Buffer.from(original)
    damaged[Math.floor(damaged.length / 2)]! ^= 0x40
    writeFileSync(payload, damaged)
    await assert.rejects(verifyLocalBackup(result.directory, password))
    await assert.rejects(
      restoreLocalBackup(result.directory, password, destination)
    )
    assert.equal(existsSync(destination), false)
    writeFileSync(payload, original)
    const manifestPath = join(result.directory, 'manifest.enc')
    const encryptedManifest = readFileSync(manifestPath)
    encryptedManifest[0]! ^= 0x80
    writeFileSync(manifestPath, encryptedManifest)
    const headerPath = join(result.directory, 'backup.json')
    const header = JSON.parse(readFileSync(headerPath, 'utf8'))
    header.manifestSha256 = createHash('sha256')
      .update(encryptedManifest)
      .digest('hex')
    writeFileSync(headerPath, JSON.stringify(header))
    await assert.rejects(verifyLocalBackup(result.directory, password))
    await assert.rejects(
      restoreLocalBackup(result.directory, password, destination)
    )
    assert.equal(existsSync(destination), false)
    assert.deepEqual(readFileSync(item.source), item.bytes)
  } finally {
    item.cleanup()
  }
})

test('backup rejects cross-platform path escapes, conflicting names, short passwords, and extra binding keys', async () => {
  const item = fixture()
  try {
    const before = readdirSync(item.root)
    for (const name of [
      '../outside',
      '/absolute',
      'C:/outside',
      'a\\outside',
      'a/../outside',
      'a//outside',
      'a/CON.txt',
      'a/NUL',
      'file.',
      '.tianpeng-backup-owner.json'
    ])
      await assert.rejects(
        writeLocalBackup(item.root, password, binding, [
          { name, path: item.source }
        ])
      )
    for (const names of [
      ['Disk', 'disk'],
      ['state', 'state/file'],
      ['a/file', 'a'],
      ['Lima/a', 'lima/b']
    ])
      await assert.rejects(
        writeLocalBackup(
          item.root,
          password,
          binding,
          names.map((name) => ({ name, path: item.source }))
        )
      )
    await assert.rejects(
      writeLocalBackup(item.root, 'short', binding, [
        { name: 'disk', path: item.source }
      ])
    )
    await assert.rejects(
      writeLocalBackup(
        item.root,
        password,
        binding,
        Array.from({ length: 257 }, (_, index) => ({
          name: `file${index}`,
          path: item.source
        }))
      )
    )
    await assert.rejects(
      writeLocalBackup(
        item.root,
        password,
        { ...binding, password } as LocalBackupBinding,
        [{ name: 'disk', path: item.source }]
      )
    )
    assert.deepEqual(readdirSync(item.root), before)
    assert.deepEqual(readFileSync(item.source), item.bytes)
  } finally {
    item.cleanup()
  }
})

test('backup rejects source links and detects source changes across asynchronous key derivation', async () => {
  const item = fixture()
  try {
    const hard = join(item.root, 'hard')
    linkSync(item.source, hard)
    await assert.rejects(
      writeLocalBackup(item.root, password, binding, [
        { name: 'disk', path: hard }
      ])
    )
    rmSync(hard)
    const symbolic = join(item.root, 'symbolic')
    symlinkSync(item.source, symbolic)
    await assert.rejects(
      writeLocalBackup(item.root, password, binding, [
        { name: 'disk', path: symbolic }
      ])
    )
    rmSync(symbolic)
    const pending = writeLocalBackup(item.root, password, binding, [
      { name: 'disk', path: item.source }
    ])
    appendFileSync(item.source, 'changed-after-source-fd-open')
    await assert.rejects(pending, /changed/)
    assert.deepEqual(readdirSync(item.root), ['disk.vhdx'])
    assert.deepEqual(
      readFileSync(item.source),
      Buffer.concat([item.bytes, Buffer.from('changed-after-source-fd-open')])
    )
  } finally {
    item.cleanup()
  }
})

test('verification rejects payload aliases and unexpected files, and restore never traverses a parent alias', async () => {
  const item = fixture()
  try {
    const result = await writeLocalBackup(item.root, password, binding, [
      { name: 'disk.vhdx', path: item.source }
    ])
    const payload = join(result.directory, 'file-0000.enc')
    const ciphertext = readFileSync(payload)
    rmSync(payload)
    symlinkSync(item.source, payload)
    await assert.rejects(verifyLocalBackup(result.directory, password))
    rmSync(payload)
    writeFileSync(payload, ciphertext, { mode: 0o600 })
    const extra = join(result.directory, 'unexpected.txt')
    writeFileSync(extra, 'not part of the authenticated archive')
    await assert.rejects(verifyLocalBackup(result.directory, password))
    rmSync(extra)
    const actual = join(item.root, 'actual')
    mkdirSync(actual, { mode: 0o700 })
    const alias = join(item.root, 'alias')
    symlinkSync(actual, alias, 'dir')
    await assert.rejects(
      restoreLocalBackup(result.directory, password, join(alias, 'restore'))
    )
    assert.deepEqual(readdirSync(actual), [])
    const empty = join(actual, 'existing')
    mkdirSync(empty)
    await assert.rejects(restoreLocalBackup(result.directory, password, empty))
    assert.deepEqual(readdirSync(empty), [])
    if (process.platform !== 'win32') {
      chmodSync(result.directory, 0o755)
      await assert.rejects(verifyLocalBackup(result.directory, password))
    }
  } finally {
    item.cleanup()
  }
})

test('a full local material set retains more than 128 separately authenticated files', async () => {
  const item = fixture()
  try {
    const source = join(item.root, 'tool')
    writeFileSync(source, 'material-tool-fixture', { mode: 0o755 })
    const files = Array.from({ length: 130 }, (_, index) => ({
      name:
        index === 0
          ? `tools-${'a'.repeat(64)}/${'b'.repeat(120)}/${'c'.repeat(120)}/tool`
          : `materials/tools/tool-${index}`,
      path: source
    }))
    const result = await writeLocalBackup(item.root, password, binding, files)
    assert.equal(result.files.length, files.length)
    const restored = await restoreLocalBackup(
      result.directory,
      password,
      join(item.root, 'restored')
    )
    assert.equal(restored.files.length, files.length)
    for (const file of files)
      assert.equal(
        readFileSync(join(restored.directory, file.name), 'utf8'),
        'material-tool-fixture'
      )
  } finally {
    item.cleanup()
  }
})

test(
  '130-file backup, verification and restore fit a POSIX descriptor limit of 64',
  {
    skip:
      process.platform === 'win32'
        ? 'POSIX ulimit fixture does not run on Windows'
        : false
  },
  () => {
    const moduleUrl = new URL('../src/desktop/local-backup.ts', import.meta.url)
      .href
    const script = `
    import assert from 'node:assert/strict'
    import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
    import { tmpdir } from 'node:os'
    import { join } from 'node:path'
    import { writeLocalBackup, verifyLocalBackup, restoreLocalBackup } from ${JSON.stringify(moduleUrl)}
    const parent = process.env.RUNNER_TEMP ?? tmpdir()
    mkdirSync(parent, { recursive: true, mode: 0o700 })
    const root = realpathSync.native(mkdtempSync(join(realpathSync.native(parent), 'ncc-backup-fd-')))
    try {
      const files = Array.from({ length: 130 }, (_, index) => {
        const path = join(root, 'source-' + index)
        writeFileSync(path, 'low-fd-material-' + index, { mode: 0o600 })
        return { name: 'materials/file-' + index, path }
      })
      const password = 'descriptor-fixture-password'
      const backup = await writeLocalBackup(root, password, ${JSON.stringify(binding)}, files)
      assert.deepEqual(await verifyLocalBackup(backup.directory, password), backup)
      const restored = await restoreLocalBackup(backup.directory, password, join(root, 'restored'))
      assert.deepEqual(restored.files, backup.files)
      for (const [index, file] of files.entries())
        assert.equal(readFileSync(join(restored.directory, file.name), 'utf8'), 'low-fd-material-' + index)
      console.log(JSON.stringify({ files: restored.files.length, descriptorLimit: 64 }))
    } finally { rmSync(root, { recursive: true, force: true }) }
  `
    const result = spawnSync(
      '/bin/sh',
      [
        '-c',
        'set -e\nulimit -n 64\nexec "$1" --import tsx --input-type=module',
        'desktop-backup-fd-fixture',
        process.execPath
      ],
      { input: script, encoding: 'utf8', timeout: 60_000 }
    )
    assert.equal(result.error, undefined)
    assert.equal(result.status, 0, result.stderr)
    assert.deepEqual(JSON.parse(result.stdout), {
      files: 130,
      descriptorLimit: 64
    })
  }
)
