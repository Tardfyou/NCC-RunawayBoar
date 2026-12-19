import { test } from 'node:test'
import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { SourceRegistry } from '../src/core/sources.js'
import { DataFlowLedger } from '../src/core/dataflow.js'
import { EvidenceStore, evidenceEvent } from '../src/evidence/store.js'
import { projectReport } from '../src/report/report.js'
import { nativeSessions, NativeSessionFollower, type NativeSessionOption } from '../web/native-sessions.js'

const makeSession = (root: string, latestNodeId: string): NativeSessionOption => ({
  root, latestNodeId, label: root, activity: '2026-12-18T12:00:00.000Z', events: 1,
  confirmedBlocks: 0, decisions: { allow: 0, ask: 0, deny: 0 }, latestSequence: 1,
})

test('native task options include only authenticated user tasks and sort by latest evidence', async () => {
  const directory = mkdtempSync(join(tmpdir(), 'native-sessions-'))
  const evidence = new EvidenceStore(join(directory, 'evidence'), randomBytes(32))
  try {
    const sources = new SourceRegistry(evidence)
    const data = new DataFlowLedger(evidence)
    const first = sources.register({ kind: 'user', trust: 'authenticated-user', locator: 'host:user', version: '1', text: 'First task' }, 'first')
    data.observe('first', first.sourceId, first.text)
    evidence.append(evidenceEvent('tool.decision', 'first', 'decision', { data: { decision: { decision: 'allow', risk: 'low' } } }))
    const spoofed = sources.register({ kind: 'user', trust: 'external', locator: 'external:user', version: '1', text: 'Spoofed task' }, 'spoofed')
    data.observe('spoofed', spoofed.sourceId, spoofed.text)
    evidence.append(evidenceEvent('tool.decision', 'spoofed', 'decision', { data: { decision: { decision: 'deny', risk: 'high' } } }))
    await new Promise(resolve => setTimeout(resolve, 5))
    const latest = sources.register({ kind: 'user', trust: 'authenticated-user', locator: 'host:user', version: '1', text: 'Latest task' }, 'latest')
    data.observe('latest', latest.sourceId, latest.text)
    evidence.append(evidenceEvent('tool.decision', 'latest', 'decision', { data: { decision: { decision: 'deny', risk: 'high' } } }))

    const sessions = nativeSessions(projectReport(evidence.readAll()))
    assert.deepEqual(sessions.map(session => session.label), ['Latest task', 'First task'])
    assert.equal(sessions.some(session => session.label === 'Spoofed task'), false)
    assert.equal(sessions[0]?.decisions.deny, 1)
    assert.equal(sessions[0]?.confirmedBlocks, 0)
    assert.equal(sessions[0]?.events, 3)
  } finally {
    evidence.close()
    rmSync(directory, { recursive: true, force: true })
  }
})

test('native task follower keeps a locked task and resumes the latest task/event on request', () => {
  const follower = new NativeSessionFollower()
  const first = makeSession('first', 'first-1')
  const second = makeSession('second', 'second-1')
  const third = makeSession('third', 'third-1')

  assert.deepEqual(follower.next([second, first], '', '', null).selection, { root: 'second', nodeId: 'second-1' })
  assert.equal(follower.next([second, first], '', 'second', 'second-1').selection, undefined)
  assert.deepEqual(follower.next([third, second, first], 'first', 'first', 'first-1').selection, undefined)
  assert.deepEqual(follower.next([third, second, first], 'first', 'first', 'first-1').expiredLock, false)
  assert.deepEqual(follower.next([third, second, first], '', 'first', 'first-1').selection, { root: 'third', nodeId: 'third-1' })
  assert.deepEqual(follower.next([third, second, first], '', 'third', 'third-1').selection, undefined)
  assert.deepEqual(follower.next([{ ...third, latestNodeId: 'third-2' }, second, first], '', 'third', 'third-1').selection,
    { root: 'third', nodeId: 'third-2' })
  assert.deepEqual(follower.next([third, second], 'first', 'first', 'first-1'), {
    expiredLock: true,
    selection: { root: 'third', nodeId: 'third-1' },
  })
})

test('native follower preserves inspection and filters on unchanged snapshots and locked updates', () => {
  const follower = new NativeSessionFollower()
  const first = makeSession('first', 'first-1')
  follower.next([first], '', '', null)
  assert.equal(follower.next([first], '', 'other-filter', 'older-event').selection, undefined)
  assert.equal(follower.next([{ ...first, latestNodeId: 'first-2' }], 'first', 'first', 'first-1').selection, undefined)
  assert.equal(follower.next([makeSession('second', 'second-1'), first], 'first', 'first', 'first-1').selection, undefined)
  assert.deepEqual(follower.next([], '', '', null), { expiredLock: false, selection: undefined })
  assert.deepEqual(follower.next([first], '', '', null).selection, { root: 'first', nodeId: 'first-1' })
  assert.deepEqual(follower.next([], 'first', 'first', 'first-1'), { expiredLock: true, selection: undefined })
})

test('native task identity survives identical labels, hidden previews and same-millisecond events', () => {
  const directory = mkdtempSync(join(tmpdir(), 'native-session-identity-'))
  const evidence = new EvidenceStore(directory, randomBytes(32))
  try {
    const sources = new SourceRegistry(evidence), data = new DataFlowLedger(evidence)
    for (const trace of ['first', 'second']) {
      const user = sources.register({ kind: 'user', trust: 'authenticated-user', locator: 'host:user', version: '1', text: 'Same task' }, trace)
      data.observe(trace, user.sourceId, user.text)
    }
    // An unobserved authenticated source is withheld by the report projection.
    sources.register({ kind: 'user', trust: 'authenticated-user', locator: 'host:user', version: '1', text: 'Hidden task' }, 'hidden')
    const spoof = sources.register({ kind: 'user', trust: 'external', locator: 'external:user', version: '1', text: 'Spoofed replacement' }, 'second')
    data.observe('second', spoof.sourceId, spoof.text)
    const events = evidence.readAll().map(event => ({ ...event, time: '2026-12-18T12:00:00.000Z' }))
    const report = projectReport(events)
    const sessions = nativeSessions(report)
    assert.deepEqual(sessions.map(session => session.label), ['Same task', null, 'Same task'])
    assert.equal(new Set(sessions.map(session => session.root)).size, 3)
    assert.equal(sessions[0]!.latestNodeId, report.nodes.at(-1)!.id)
    assert.equal(JSON.stringify(sessions).includes('Spoofed replacement'), false)
    assert.equal(JSON.stringify(sessions).includes('Hidden task'), false)
    assert.equal(JSON.stringify(sessions).includes('host:user'), false)
  } finally {
    evidence.close()
    rmSync(directory, { recursive: true, force: true })
  }
})
