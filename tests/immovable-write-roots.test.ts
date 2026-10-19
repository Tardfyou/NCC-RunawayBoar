import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { assertImmovableWriteRoots, assertUnprivilegedCurrentIdentity } from '../src/runtime/immovable-write-roots.js'

function identityStatus(overrides: Readonly<Record<string, string>> = {}): string {
  const fields: Record<string, string> = {
    Uid: '1004 1004 1004 1004', Gid: '1004 1004 1004 1004',
    CapInh: '0000000000000000', CapPrm: '0000000000000000',
    CapEff: '0000000000000000', CapAmb: '0000000000000000',
  }
  Object.assign(fields, overrides)
  return Object.entries(fields).map(([name, value]) => name + ':\t' + value).join('\n')
}

test('strict write-root identity check requires all UID/GID slots and raisable capability sets to be empty', () => {
  assert.doesNotThrow(() => assertUnprivilegedCurrentIdentity(identityStatus(), 1004, 1004))
  for (const field of ['CapInh', 'CapPrm', 'CapEff', 'CapAmb']) {
    assert.throws(() => assertUnprivilegedCurrentIdentity(identityStatus({ [field]: '0000000000000001' }), 1004, 1004), /capabilities/u)
  }
  assert.throws(() => assertUnprivilegedCurrentIdentity(identityStatus({ Uid: '1004 1004 0 1004' }), 1004, 1004), /identity/u)
  assert.throws(() => assertUnprivilegedCurrentIdentity(identityStatus({ Gid: '1004 1004 0 1004' }), 1004, 1004), /identity/u)
})

test('strict write-root guard rejects a workspace beneath a task-owned ancestor', () => {
  const parent = mkdtempSync(join(tmpdir(), 'ncc-movable-root-'))
  const workspace = join(parent, 'workspace')
  mkdirSync(workspace)
  try {
    assert.throws(() => assertImmovableWriteRoots([workspace]), /task identity|capabilities/u)
  } finally {
    rmSync(parent, { recursive: true, force: true })
  }
})

test('strict write-root guard accepts a standard protected system tree for an unprivileged host identity', { skip: process.getuid?.() === 0 }, () => {
  assert.doesNotThrow(() => assertImmovableWriteRoots(['/usr/bin']))
})
