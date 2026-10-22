import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import {
  mkdtempSync,
  realpathSync,
  writeFileSync,
  readFileSync,
  mkdirSync,
  rmSync,
  symlinkSync,
  linkSync,
  renameSync
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { HostFileManager } from '../src/desktop/host-files.js'
import { materialName } from '../src/service/files-schema.js'

const sha = (bytes: Buffer | string) =>
  createHash('sha256').update(bytes).digest('hex')
function temporaryRoot() {
  // AppData and hidden directories remain forbidden by the actual export policy.
  const parent =
    process.platform === 'win32'
      ? (process.env.RUNNER_TEMP ?? process.cwd())
      : tmpdir()
  mkdirSync(parent, { recursive: true, mode: 0o700 })
  return realpathSync.native(
    mkdtempSync(join(realpathSync.native(parent), 'ncc-host-file-fixture-'))
  )
}
test('native host export checks the imported base and only writes explicitly selected paths', () => {
  const root = temporaryRoot(),
    workspace = join(root, 'project')
  mkdirSync(workspace)
  const path = join(workspace, 'report.txt'),
    manager = new HostFileManager(join(root, 'audit.jsonl'))
  try {
    writeFileSync(path, 'original')
    const staged = manager.stage([path])
    staged.bind('connection:instance:batch')
    const pin = manager.original('connection:instance:batch', 'report.txt')!
    assert.equal(staged.files[0]!.sha256, sha('original'))
    writeFileSync(path, 'human change')
    assert.throws(
      () =>
        manager.write(
          path,
          Buffer.from('agent result'),
          sha('agent result'),
          pin
        ),
      /已修改/u
    )
    assert.equal(readFileSync(path, 'utf8'), 'human change')
    const current = manager.capture(path).pin
    assert.equal(
      manager.write(
        path,
        Buffer.from('agent result'),
        sha('agent result'),
        current
      ).status,
      'written'
    )
    assert.equal(readFileSync(path, 'utf8'), 'agent result')
    assert.equal(current.sha256, sha('agent result'))
    assert.throws(
      () => manager.write(path, Buffer.from('wrong'), sha('expected'), current),
      /摘要/u
    )
    const saved = join(workspace, 'new.txt')
    assert.equal(
      manager.write(saved, Buffer.from('new'), sha('new'), null).status,
      'written'
    )
    assert.throws(
      () => manager.write(saved, Buffer.from('replace'), sha('replace'), null),
      /EEXIST/u
    )
    assert.equal(readFileSync(saved, 'utf8'), 'new')
    assert.match(
      readFileSync(join(root, 'audit.jsonl'), 'utf8'),
      /export.written/u
    )
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})
test('host export rejects links, replaced directories, sensitive names and startup locations', () => {
  const root = temporaryRoot(),
    directory = join(root, 'selected')
  mkdirSync(directory)
  const path = join(directory, 'input.txt'),
    manager = new HostFileManager(join(root, 'audit.jsonl'))
  try {
    writeFileSync(path, 'base')
    const pin = manager.capture(path).pin
    const linked = join(directory, 'alias.txt')
    linkSync(path, linked)
    assert.throws(
      () => manager.write(path, Buffer.from('modified'), sha('modified'), pin),
      /链接/u
    )
    rmSync(linked)
    symlinkSync(path, linked)
    assert.throws(() => manager.capture(linked))
    const keyAlias = join(root, 'key-reference')
    symlinkSync(path, keyAlias)
    const protectedManager = new HostFileManager(
      join(root, 'key-audit.jsonl'),
      [keyAlias]
    )
    assert.throws(() => protectedManager.capture(path), /凭据/u)
    renameSync(directory, directory + '-moved')
    mkdirSync(directory)
    writeFileSync(path, 'replacement')
    assert.throws(
      () => manager.write(path, Buffer.from('modified'), sha('modified'), pin),
      /目录身份/u
    )
    assert.equal(readFileSync(path, 'utf8'), 'replacement')
    mkdirSync(join(root, '.ssh'))
    assert.throws(
      () => manager.validate(join(root, '.ssh', 'config')),
      /敏感|配置/u
    )
    mkdirSync(join(root, '.config', 'fish', 'conf.d'), { recursive: true })
    assert.throws(
      () =>
        manager.validate(
          join(root, '.config', 'fish', 'conf.d', 'export.fish')
        ),
      /配置/u
    )
    mkdirSync(join(root, 'Library', 'LaunchAgents'), { recursive: true })
    assert.throws(
      () =>
        manager.validate(join(root, 'Library', 'LaunchAgents', 'update.txt')),
      /自启动/u
    )
    for (const name of [
      '../escape.txt',
      '.env',
      'file.txt:stream',
      'NUL.txt',
      'key.pem',
      'run.desktop',
      'startup.ps1',
      'file.'
    ])
      assert.equal(materialName.safeParse(name).success, false)
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})
