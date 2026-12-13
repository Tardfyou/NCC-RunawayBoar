import { test } from 'node:test'
import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { NativeObservatory } from '../scripts/native-observatory.js'
import { EvidenceStore, evidenceEvent } from '../src/evidence/store.js'

test('remembered browser requires private link approval and expires without renewal', t => {
  const folder = mkdtempSync(join(tmpdir(), 'observatory-browser-'))
  t.after(() => rmSync(folder, {recursive:true, force:true}))
  t.mock.timers.enable({ apis: ['Date'] })
  const live = new NativeObservatory(folder, folder)
  assert.equal(live.authorized(undefined), false)
  assert.equal(live.remember(undefined), null)
  const auth = 'Bearer ' + live.token
  const ticket = 'Bearer ' + live.remember(auth)
  assert.notEqual(ticket, auth)
  assert.equal(live.authorized(ticket), true)
  assert.equal(live.remember(ticket), null)
  live.forget(ticket)
  assert.equal(live.authorized(ticket), false)
  const fresh = 'Bearer ' + live.remember(auth)
  assert.equal(live.authorized(fresh), true)
  t.mock.timers.tick(8 * 3600_000)
  assert.equal(live.authorized(fresh), false)
})

test('native view follows committed events without appending to dsh or exporting raw data', () => {
  const folder = mkdtempSync(join(tmpdir(), 'observatory-'))
  const key = randomBytes(32)
  const path = join(folder, 'evidence.key')
  writeFileSync(path, key, {mode: 0o600})
  const writer = new EvidenceStore(folder, key)
  try {
    const live = new NativeObservatory(folder, folder)
    const before = live.snapshot()
    assert.equal(JSON.parse(before.json).report.nodes.length, 0)
    const snapshot = new EvidenceStore(folder, key, {}, 'snapshot')
    try {
      writer.append(evidenceEvent('tool.decision', 'test', 'read', {
        data: { decision: { decision: 'deny', risk: 'critical' }, private: 'raw-only-sample' }
      }))
      assert.equal(snapshot.readAll().length, 0)
    } finally { snapshot.close() }
    const after = live.snapshot()
    assert.notEqual(before.etag, after.etag)
    assert.equal(JSON.parse(after.json).report.nodes[0].decision, 'deny')
    assert.ok(!after.json.includes('raw-only-sample'))
    assert.equal(live.snapshot().etag, after.etag)
    assert.equal(writer.verify().sequence, 1)
    assert.equal(readFileSync(join(folder, 'native-access.jsonl'), 'utf8').trim().split('\n').length, 2)
    writeFileSync(path, randomBytes(32))
    assert.throws(() => live.snapshot())
  } finally {
    writer.close()
    rmSync(folder, {recursive:true, force:true})
  }
})
