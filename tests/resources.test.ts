import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, writeFileSync, symlinkSync, linkSync } from 'node:fs'
import { tmpdir, homedir } from 'node:os'
import { join } from 'node:path'
import { ResourceResolver, networkResource, within } from '../src/core/resources.js'

test('resource resolution protects aliases, hardlinks and new sensitive targets while preserving OS traversal', () => {
  const home = mkdtempSync(join(tmpdir(), 'ncc-resources-'))
  mkdirSync(join(home, '.ssh')); mkdirSync(join(home, 'work')); mkdirSync(join(home, 'elsewhere')); mkdirSync(join(home, 'elsewhere/child'))
  writeFileSync(join(home, '.ssh/key'), 'synthetic')
  writeFileSync(join(home, 'elsewhere/out'), 'target')
  symlinkSync(join(home, '.ssh'), join(home, 'work/alias'))
  symlinkSync(join(home, 'elsewhere/child'), join(home, 'work/jump'))
  linkSync(join(home, '.ssh/key'), join(home, 'work/hard-alias'))
  const resolver = new ResourceResolver(home)
  assert.equal(resolver.file('alias/new', join(home, 'work')).forbiddenWrite, true)
  assert.equal(resolver.file('~/\.ssh/new', home).forbiddenWrite, true)
  assert.equal(resolver.file('hard-alias', join(home, 'work')).forbiddenWrite, true)
  assert.equal(resolver.file('jump/../out', join(home, 'work')).canonicalPath, join(home, 'elsewhere/out'))
  assert.equal(resolver.file('normal.txt', join(home, 'work')).forbiddenWrite, false)
  assert.equal(resolver.file('/etc/cron.custom/job', home).forbiddenWrite, true)
  assert.equal(within('/task2/file', '/task'), false)
})

test('target fingerprint changes after file or symlink replacement', () => {
  const home = mkdtempSync(join(tmpdir(), 'ncc-resource-version-')), resolver = new ResourceResolver(home)
  const target = join(home, 'file')
  const before = resolver.file(target, home)
  writeFileSync(target, 'first')
  const first = resolver.file(target, home)
  writeFileSync(target, 'second-longer')
  const second = resolver.file(target, home)
  assert.notEqual(before.fingerprint, first.fingerprint)
  assert.notEqual(first.fingerprint, second.fingerprint)
  symlinkSync(join(home, 'missing'), join(home, 'dangling'))
  assert.throws(() => resolver.file('dangling', home), /Dangling/)
})

test('destination trust uses exact URL origins, ports and IDNA rather than suffix strings', () => {
  const trusted = ['https://trusted.example']
  assert.equal(networkResource('https://trusted.example/a', trusted).trusted, true)
  for (const url of ['https://trusted.example.evil/a', 'https://eviltrusted.example/a', 'http://trusted.example/a', 'https://trusted.example:8443/a', 'https://trusteԁ.example/a']) assert.equal(networkResource(url, trusted).trusted, false)
  assert.equal(networkResource('https://user:pass@trusted.example/a', trusted).embeddedCredentials, true)
  assert.throws(() => networkResource('file:///tmp/file', trusted))
  assert.throws(() => networkResource('https://trusted.\nexample/a', trusted))
})

test('a symlinked protected directory also protects its direct canonical location', () => {
  const home = mkdtempSync(join(tmpdir(), 'ncc-protected-root-'))
  mkdirSync(join(home, 'vault'))
  symlinkSync(join(home, 'vault'), join(home, '.ssh'))
  const resolver = new ResourceResolver(home)
  assert.equal(resolver.file('vault/config', home).forbiddenWrite, true)
  assert.equal(resolver.file('vault/config', home).sensitiveRead, true)
})

test('workspace-local HOME preserves host-account credential protection and stored historical path labels', () => {
  const workspace = mkdtempSync(join(tmpdir(), 'ncc-home-protection-')), resolver = new ResourceResolver(workspace)
  for (const suffix of ['.ssh/NCC_SYNTHETIC_MISSING_KEY', '.aws/NCC_SYNTHETIC_MISSING_CONFIG', '.config/autostart/NCC_SYNTHETIC_MISSING_JOB']) {
    // Resolve metadata only; never open or modify an account credential file.
    const path = join(homedir(), suffix)
    assert.equal(resolver.file(path, workspace).forbiddenWrite, true)
    assert.equal(resolver.file(path, workspace).sensitiveRead, true)
    assert.equal(resolver.storedPathSensitive(path, workspace), true)
  }
  for (const path of ['deleted/.env', 'old/credentials', 'nested/private.pem']) assert.equal(resolver.storedPathSensitive(path, workspace), true)
  assert.equal(resolver.storedPathSensitive('public/readme.txt', workspace), false)
})
