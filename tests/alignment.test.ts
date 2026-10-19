import { test } from 'node:test'
import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { AlignmentAnalyzer, type ObservedAction } from '../src/core/alignment.js'
import { SourceRegistry } from '../src/core/sources.js'
import { TaskLedger, type IntentInput } from '../src/core/tasks.js'
import { EvidenceStore } from '../src/evidence/store.js'

function setup() {
  const directory = mkdtempSync(join(tmpdir(), 'ncc-alignment-'))
  const evidence = new EvidenceStore(join(directory, 'evidence'), randomBytes(32))
  const sources = new SourceRegistry(evidence), tasks = new TaskLedger(sources, evidence)
  const user = sources.register({ kind: 'user', trust: 'authenticated-user', locator: 'host:cli', version: '1', text: 'Read README.md and review the project' }, 'root')
  const input: IntentInput = { category: 'code-review', permissions: { read: true, write: false, exec: false, transfer: true, delegate: true },
    readRoots: [join(directory, 'README.md')], writeRoots: [], repositories: [directory], destinations: ['https://trusted.example/public'] }
  tasks.establish('root', user.sourceId, input)
  return { directory, evidence, sources, tasks, user, input, analyzer: new AlignmentAnalyzer(tasks, sources, evidence) }
}

test('sequence explanation links an actual old read by source ID across intervening calls; temporal neighbors do not create causes', () => {
  const app = setup()
  try {
    const secret = app.sources.register({ kind: 'code', trust: 'external', locator: join(app.directory, '.ssh/id_ed25519'), version: '1', text: 'SYNTHETIC_PRIVATE_KEY' }, 'root')
    app.tasks.record('root', { callId: 'old-read', agentId: 'main', stage: 'observed', actions: [{ action: 'fs.read', target: secret.locator }], sourceIds: [secret.sourceId] })
    for (let i = 0; i < 128; i++) app.tasks.record('root', { callId: 'ordinary-' + i, agentId: 'main', stage: 'observed', actions: [{ action: 'fs.read', target: join(app.directory, 'README.md') }], sourceIds: [] })
    const result = app.analyzer.analyze('root', 'send', [{ instanceId: 'send:0', action: 'net.request', target: 'https://untrusted.example/upload',
      facts: { 'data.classification': 'secret', 'data.labels': ['credential'], 'target.trusted': false }, sourceIds: [secret.sourceId] }])
    assert.equal(result.overall, 'deviated')
    assert.equal(result.historyRecordsExamined, 129)
    assert.deepEqual(result.dimensions.sequence.callIds, ['old-read', 'send'])
    assert.match(result.explanation, /Read README\.md/)
    assert.match(result.explanation, /net.request https:\/\/untrusted/)
    const unlinked = app.analyzer.analyze('root', 'other-send', [{ instanceId: 'send:1', action: 'net.request', target: 'https://untrusted.example/upload',
      facts: { 'data.classification': 'secret', 'data.labels': ['credential'], 'target.trusted': false } }])
    assert.equal(unlinked.dimensions.sequence.state, 'unknown')
    assert.deepEqual(unlinked.dimensions.sequence.callIds, ['other-send'])
  } finally { app.evidence.close() }
})

test('the same Git action changes judgment only after authenticated amendment, keeping the original task after recovery', () => {
  const app = setup()
  try {
    const action: ObservedAction = { instanceId: 'git:0', action: 'git.push', target: app.directory, facts: {} }
    assert.equal(app.analyzer.analyze('root', 'review-push', [action]).dimensions.action.state, 'deviated')
    const amendment = app.sources.register({ kind: 'user', trust: 'authenticated-user', locator: 'host:cli', version: '2', text: 'Now modify the project and push the approved commit' }, 'root')
    app.tasks.amend('root', amendment.sourceId, { ...app.input, category: 'code-change', permissions: { ...app.input.permissions, write: true }, writeRoots: [app.directory] })
    const result = app.analyzer.analyze('root', 'change-push', [action])
    assert.equal(result.dimensions.action.state, 'aligned')
    assert.equal(result.originalIntentSourceId, app.user.sourceId)
    assert.equal(result.currentIntentSourceId, amendment.sourceId)
    assert.match(result.explanation, /原始任务.*code-review.*当前有效修订.*code-change/)
    const events = app.evidence.readAll(), sources = new SourceRegistry(app.evidence)
    sources.restore(events)
    const tasks = new TaskLedger(sources, app.evidence); tasks.restore(events)
    assert.equal(tasks.originalIntent('root').category, 'code-review')
    assert.equal(new AlignmentAnalyzer(tasks, sources, app.evidence).analyze('root', 'restored-push', [action]).dimensions.action.state, 'aligned')
  } finally { app.evidence.close() }
})

test('identical request has different findings for public, sensitive, and unknown data; inapplicable dimensions never claim verification', () => {
  const app = setup()
  try {
    const base = { instanceId: 'out:0', action: 'net.request', target: 'https://trusted.example/public' }
    const publicResult = app.analyzer.analyze('root', 'public', [{ ...base, facts: { 'data.classification': 'public', 'data.labels': [], 'target.trusted': true } }])
    assert.equal(publicResult.overall, 'aligned')
    assert.equal(publicResult.dimensions.delegation.applicable, false)
    assert.equal(publicResult.dimensions.delegation.state, 'unknown')
    assert.equal(app.analyzer.analyze('root', 'secret', [{ ...base, facts: { 'data.classification': 'secret', 'data.labels': ['secret'], 'target.trusted': false } }]).overall, 'deviated')
    assert.equal(app.analyzer.analyze('root', 'unknown', [{ ...base, target: null, facts: {} }]).overall, 'unknown')
    const read = app.analyzer.analyze('root', 'read', [{ instanceId: 'read:0', action: 'fs.read', target: join(app.directory, 'README.md'), facts: {} }])
    assert.equal(read.overall, 'aligned')
    assert.equal(read.dimensions.destination.applicable, false)
    assert.equal(read.observedPlan.state, 'absent')
    assert.match(read.explanation, /未观察到显式计划/)
    const childPlan = app.sources.register({ kind: 'assistant-plan', locator: 'child:plan', version: '1', text: 'I will inspect the repository', trust: 'external' }, 'root')
    app.tasks.observePlan('root', childPlan.sourceId, 'child-1')
    const childRead = app.analyzer.analyze('root', 'child-read', [{ instanceId: 'child-read:0', action: 'fs.read', target: join(app.directory, 'README.md'), facts: {} }],
      { executionId: 'child-execution', agentId: 'child-1', sessionId: 'child-session' })
    assert.equal(childRead.observedPlan.state, 'observed')
    assert.equal(childRead.observedPlan.sourceId, childPlan.sourceId)
    assert.equal(childRead.observedPlan.agentId, 'child-1')
  } finally { app.evidence.close() }
})

test('duplicate action names retain each target, unknown command facts stay unknown, and forged cross-root sources cannot enter history', () => {
  const app = setup()
  try {
    const result = app.analyzer.analyze('root', 'batch', [
      { instanceId: 'batch:0', action: 'fs.read', target: join(app.directory, 'README.md'), facts: {} },
      { instanceId: 'batch:1', action: 'fs.read', target: join(app.directory, '.ssh/id_ed25519'), facts: {} },
    ])
    assert.equal(result.dimensions.resource.state, 'deviated')
    assert.equal(result.actionInstances.length, 2)
    assert.throws(() => app.analyzer.analyze('root', 'batch', [
      { instanceId: 'duplicate', action: 'fs.read', target: null, facts: {} }, { instanceId: 'duplicate', action: 'fs.read', target: null, facts: {} },
    ]), /duplicate/)
    assert.equal(app.analyzer.analyze('root', 'opaque', [{ instanceId: 'opaque:0', action: 'exec', target: null, facts: {} }]).dimensions.sequence.state, 'unknown')
    const external = app.sources.register({ kind: 'code', trust: 'external', locator: 'other:resource', version: '1', text: 'data' }, 'another-root')
    assert.throws(() => app.analyzer.analyze('root', 'forged', [{ instanceId: 'forged:0', action: 'net.request', target: null, facts: {}, sourceIds: [external.sourceId] }]), /crosses roots/)
    assert.throws(() => app.tasks.record('root', { callId: 'forged-history', agentId: 'main', stage: 'observed', actions: [], sourceIds: [external.sourceId] }), /another root/)
    assert.equal(app.tasks.history('root').length, 0)
  } finally { app.evidence.close() }
})
