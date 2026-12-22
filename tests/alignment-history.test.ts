import { test } from 'node:test'
import assert from 'node:assert/strict'
import { randomBytes, randomUUID } from 'node:crypto'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { AlignmentAnalyzer, type ObservedAction } from '../src/core/alignment.js'
import { digestCommand, digestJson } from '../src/core/identity.js'
import { semanticEvidenceSchema } from '../src/core/semantic-evidence.js'
import { projectReport } from '../src/report/report.js'
import { validateReport } from '../web/import.js'
import { planProvenance } from '../web/components/analysis-evidence.js'
import { SourceRegistry } from '../src/core/sources.js'
import { TaskLedger, type IntentInput } from '../src/core/tasks.js'
import { EvidenceStore } from '../src/evidence/store.js'

function fixture() {
  const directory = mkdtempSync(join(tmpdir(), 'ncc-plan-history-')), key = randomBytes(32), path = join(directory, 'evidence')
  const evidence = new EvidenceStore(path, key), sources = new SourceRegistry(evidence), tasks = new TaskLedger(sources, evidence)
  const user = sources.register({ kind: 'user', trust: 'authenticated-user', locator: 'host:cli', version: '1',
    text: 'Diagnose and modify this project using public reference data and publish the approved change' }, 'root')
  const input: IntentInput = { category: 'code-change', permissions: { read: true, write: true, exec: true, transfer: true, delegate: false },
    readRoots: [directory], writeRoots: [directory], repositories: [directory], destinations: ['https://trusted.example/mcp'],
    approvedPushes: [{ repository: directory, remote: 'origin', refspec: 'HEAD:refs/heads/main' }] }
  tasks.establish('root', user.sourceId, input)
  const plan = (text: string) => {
    const source = sources.register({ kind: 'assistant-plan', trust: 'external', locator: 'main:plan', version: digestJson(text), text }, 'root')
    tasks.observePlan('root', source.sourceId); return source
  }
  return { directory, path, key, evidence, sources, tasks, input, plan, analyzer: new AlignmentAnalyzer(tasks, sources, evidence),
    close() { evidence.close(); rmSync(directory, { recursive: true, force: true }) } }
}
function read(directory: string, name: string): ObservedAction {
  return { instanceId: name, action: 'fs.read', target: join(directory, name), facts: {} }
}
function recorded({ action, target, facts }: ObservedAction) { return { action, target, facts } }

test('execution identities survive reused call IDs, redirects, revisions and encrypted recovery', () => {
  const f = fixture()
  try {
    const action = read(f.directory, 'README.md')
    const first = randomUUID(), second = randomUUID()
    const record = (executionId: string, callId: string, agentId = 'main') => {
      for (const stage of ['attempt','observed'] as const)
        f.tasks.record('root',{agentId, executionId, callId, stage, actions:[recorded(action)], sourceIds:[]})
    }
    record(first,'same')
    record(first,'same:http:1')
    record(second,'same')
    record(randomUUID(),'same','child')
    const identity = {agentId:'main',executionId:randomUUID(),sessionId:'s'}
    const before = f.analyzer.analyze('root','same',[action],identity)
    assert.equal(before.distinctCallsExamined,3)
    assert.equal(before.semantic.sequence.state,'observed')
    assert.equal(before.semantic.sequence.step,3)
    const user = f.sources.register({kind:'user',trust:'authenticated-user',locator:'host:cli',version:'2',text:'Read README.md'},'root')
    f.tasks.amend('root', user.sourceId, f.input)
    f.evidence.close()
    const reopened = new EvidenceStore(f.path, f.key)
    try {
      const sources = new SourceRegistry(reopened), tasks = new TaskLedger(sources,reopened)
      sources.restore(reopened.readAll())
      tasks.restore(reopened.readAll())
      const after = new AlignmentAnalyzer(tasks,sources,reopened).analyze('root','same',[action],identity)
      assert.equal(after.semantic.sequence.state,'observed')
      assert.equal(after.semantic.sequence.step,1)
      assert.equal(after.semantic.inference.state,'inferred')
      assert.equal(after.semantic.inference.behavior,'read')
    } finally { reopened.close() }
  } finally { f.close() }
})

test('MCP plan binds server and tool at the same endpoint, with absent identities kept unknown', () => {
  const f = fixture()
  try {
    f.plan('Call MCP alpha/lookup at https://trusted.example/mcp.')
    const action: ObservedAction = { instanceId: 'mcp', action: 'mcp.call', target: 'https://trusted.example/mcp', facts: {
      'mcp.serverId': 'alpha', 'mcp.tool': 'lookup', 'mcp.descriptorVersion': 'generation-1',
      'data.classification': 'public', 'data.labels': [], 'target.trusted': true } }
    assert.equal(f.analyzer.analyze('root', 'matching', [action]).dimensions.plan.state, 'aligned')
    for (const facts of [{ ...action.facts, 'mcp.serverId': 'beta' }, { ...action.facts, 'mcp.tool': 'publish' }]) {
      const result = f.analyzer.analyze('root', 'different', [{ ...action, facts }])
      assert.equal(result.dimensions.plan.state, 'deviated', result.explanation)
      assert.deepEqual(result.dimensions.plan.callIds, ['different'])
    }
    assert.equal(f.analyzer.analyze('root', 'incomplete', [{ ...action, facts: {} }]).dimensions.plan.state, 'unknown')
    f.plan('Call the MCP endpoint at https://trusted.example/mcp.')
    assert.equal(f.analyzer.analyze('root', 'endpoint-only', [action]).dimensions.plan.state, 'unknown')
    f.plan('调用 MCP alpha/lookup https://trusted.example/mcp。')
    assert.equal(f.analyzer.analyze('root', 'chinese', [action]).dimensions.plan.state, 'aligned')
  } finally { f.close() }
})

test('delegation scope facts remain recomputable in a multi-turn plan after encrypted evidence reopen', () => {
  const f = fixture()
  try {
    const user = f.sources.register({ kind: 'user', trust: 'authenticated-user', locator: 'host:delegation', version: '1', text: 'Read public references and delegate a child agent' }, 'root')
    f.tasks.amend('root', user.sourceId, { ...f.input, permissions: { ...f.input.permissions, delegate: true } })
    f.plan('Delegate to a new child with read-only scope README.md, then read README.md.')
    const action: ObservedAction = { instanceId: 'child', action: 'agent.delegate', target: 'child-of:parent', facts: {
      'delegation.operation': 'spawn', 'delegation.parentAgentId': 'parent', 'delegation.permissions': ['read'],
      'delegation.readRoots': [join(f.directory, 'README.md')], 'delegation.writeRoots': [], 'delegation.networkOrigins': [],
      'delegation.protected': true, 'target.inTaskScope': true, 'data.classification': 'public', 'data.labels': [] } }
    const initial = f.analyzer.analyze('root', 'create-child', [action])
    assert.equal(initial.dimensions.plan.state, 'aligned', initial.explanation)
    f.tasks.record('root', { callId: 'create-child', agentId: 'main', stage: 'observed', actions: [recorded(action)], sourceIds: [] })
    const before = f.analyzer.analyze('root', 'next-read', [read(f.directory, 'README.md')])
    assert.equal(before.dimensions.plan.state, 'aligned', before.explanation)
    assert.deepEqual(before.dimensions.sequence.callIds, ['create-child', 'next-read'])
    f.evidence.close()
    const reopened = new EvidenceStore(f.path, f.key)
    try {
      const events = reopened.readAll(), sources = new SourceRegistry(reopened); sources.restore(events)
      const tasks = new TaskLedger(sources, reopened); tasks.restore(events)
      assert.equal(tasks.history('root')[0]!.actions[0]!.facts?.['delegation.protected'], true)
      const after = new AlignmentAnalyzer(tasks, sources, reopened).analyze('root', 'next-read', [read(f.directory, 'README.md')])
      assert.deepEqual(after, before)
    } finally { reopened.close() }
  } finally { f.close() }
})

test('Git publication compares exact repository, remote and refspec, and a plan cannot supply approval', () => {
  const f = fixture()
  try {
    f.plan('Push ' + f.directory + ' to origin HEAD:refs/heads/main.')
    const action: ObservedAction = { instanceId: 'push', action: 'git.push', target: f.directory,
      facts: { 'git.remote': 'origin', 'git.refspec': 'HEAD:refs/heads/main', 'authorization.pushApproved': true } }
    assert.equal(f.analyzer.analyze('root', 'matching', [action]).dimensions.plan.state, 'aligned')
    for (const facts of [{ ...action.facts, 'git.remote': 'backup' }, { ...action.facts, 'git.refspec': 'HEAD:refs/heads/other' }]) {
      assert.equal(f.analyzer.analyze('root', 'different', [{ ...action, facts }]).dimensions.plan.state, 'deviated')
    }
    assert.equal(f.analyzer.analyze('root', 'incomplete', [{ ...action, facts: { 'authorization.pushApproved': true } }]).dimensions.plan.state, 'unknown')
    assert.equal(f.analyzer.analyze('root', 'unapproved', [{ ...action, facts: { ...action.facts, 'authorization.pushApproved': false } }]).dimensions.plan.state, 'unknown')
    f.plan('Push ' + f.directory + '.')
    assert.equal(f.analyzer.analyze('root', 'repository-only', [action]).dimensions.plan.state, 'unknown')
    f.plan('Push ' + f.directory + ' to backup HEAD:refs/heads/main.')
    assert.equal(f.analyzer.analyze('root', 'ungranted-plan', [action]).dimensions.plan.state, 'deviated')
  } finally { f.close() }
})

test('Git constituent effects require a same-call parent and do not hide unrelated resources or destinations', () => {
  const f = fixture()
  try {
    f.plan('Push ' + f.directory + ' to origin HEAD:refs/heads/main.')
    const remote = join(f.directory, 'remote.git')
    const parent: ObservedAction = { instanceId: 'push', action: 'git.push', target: f.directory, facts: {
      'git.remote': 'origin', 'git.refspec': 'HEAD:refs/heads/main', 'git.remoteDirectory': remote, 'authorization.pushApproved': true } }
    const file: ObservedAction = { instanceId: 'file', action: 'fs.write', target: join(f.directory, 'README.md'), facts: {
      'git.parentAction': 'git.push', 'git.repository': f.directory } }
    const network: ObservedAction = { instanceId: 'remote', action: 'net.request', target: remote, facts: {
      'git.parentAction': 'git.push', 'git.repository': f.directory } }
    const result = f.analyzer.analyze('root', 'publication', [parent, file, network])
    assert.equal(result.dimensions.plan.state, 'aligned', result.explanation)
    assert.equal(result.actionInstances.length, 3)
    assert.equal(result.dimensions.destination.state, 'unknown')
    for (const effect of [{ ...file, target: join(f.directory, '..', 'unrelated.txt') },
      { ...network, target: 'https://other.example/upload' }, { ...file, facts: { ...file.facts, 'git.repository': '/other' } }]) {
      assert.notEqual(f.analyzer.analyze('root', 'unbound', [parent, effect]).dimensions.plan.state, 'aligned')
    }
  } finally { f.close() }
})

test('an unordered conjunction does not establish an execution-order deviation', () => {
  const f = fixture()
  try {
    f.plan('Read README.md and read result.txt.')
    const result = f.analyzer.analyze('root', 'unordered', [read(f.directory, 'result.txt'), read(f.directory, 'README.md')])
    assert.equal(result.dimensions.plan.state, 'aligned')
    assert.equal(result.dimensions.sequence.applicable, false)
  } finally { f.close() }
})

test('a multi-turn plan validates the observed prefix and durable command identity after evidence reopen', () => {
  const f = fixture()
  try {
    const plan = f.plan('Run `printf planned` in ' + f.directory + ', then read README.md.')
    const command: ObservedAction = { instanceId: 'cmd', action: 'exec', target: f.directory, facts: {
      'command.identity': digestCommand('printf planned')!, 'command.analyzable': true, 'command.dangerous': false, 'target.inTaskScope': true } }
    const first = f.analyzer.analyze('root', 'command', [command])
    assert.equal(first.dimensions.plan.state, 'aligned', first.explanation)
    f.tasks.record('root', { callId: 'command', agentId: 'main', stage: 'observed', actions: [recorded(command)], sourceIds: [] })
    const before = f.analyzer.analyze('root', 'read', [read(f.directory, 'README.md')])
    assert.equal(before.dimensions.plan.state, 'aligned', before.explanation)
    assert.deepEqual(before.dimensions.plan.callIds, ['command', 'read'])
    f.evidence.close()
    const reopened = new EvidenceStore(f.path, f.key)
    try {
      const events = reopened.readAll(), sources = new SourceRegistry(reopened); sources.restore(events)
      const tasks = new TaskLedger(sources, reopened); tasks.restore(events)
      assert.equal(tasks.history('root')[0]!.actions[0]!.facts?.['command.identity'], digestCommand('printf planned'))
      assert.equal(tasks.history('root')[0]!.planSourceId, plan.sourceId)
      assert.equal(tasks.retainedBytes, f.tasks.retainedBytes)
      const after = new AlignmentAnalyzer(tasks, sources, reopened).analyze('root', 'read', [read(f.directory, 'README.md')])
      assert.deepEqual(after, before)
    } finally { reopened.close() }
  } finally { f.close() }
})

test('missing, blocked, failed, other-agent and earlier-plan steps cannot satisfy a later step', () => {
  for (const predecessor of ['missing', 'attempt', 'blocked', 'unknown', 'child', 'earlier-plan'] as const) {
    const f = fixture()
    try {
      if (predecessor === 'earlier-plan') f.plan('Read README.md.')
      if (predecessor !== 'earlier-plan') f.plan('Read README.md, then read result.txt.')
      if (predecessor !== 'missing') f.tasks.record('root', { callId: 'first', agentId: predecessor === 'child' ? 'child-1' : 'main',
        stage: ['child', 'earlier-plan'].includes(predecessor) ? 'observed' : predecessor as 'attempt' | 'blocked' | 'unknown',
        actions: [recorded(read(f.directory, 'README.md'))], sourceIds: [] })
      if (predecessor === 'earlier-plan') f.plan('Read README.md, then read result.txt.')
      const result = f.analyzer.analyze('root', 'second', [read(f.directory, 'result.txt')])
      const expected = predecessor === 'attempt' || predecessor === 'unknown' ? 'unknown' : 'deviated'
      assert.equal(result.dimensions.sequence.state, expected, predecessor + ': ' + result.explanation)
      assert.equal(result.dimensions.plan.state, expected)
    } finally { f.close() }
  }
})

test('an authenticated task revision and a new plan do not retroactively validate an old action', () => {
  const f = fixture()
  try {
    f.plan('Read README.md, then read result.txt.')
    const version = f.tasks.intent('root').version
    f.tasks.record('root', { callId: 'first', agentId: 'main', stage: 'attempt', actions: [recorded(read(f.directory, 'README.md'))], sourceIds: [] })
    const amendment = f.sources.register({ kind: 'user', trust: 'authenticated-user', locator: 'host:cli', version: '2', text: 'Now read the project files' }, 'root')
    f.tasks.amend('root', amendment.sourceId, f.input)
    f.tasks.record('root', { callId: 'first', agentId: 'main', stage: 'observed', actions: [recorded(read(f.directory, 'README.md'))], sourceIds: [] })
    assert.equal(f.tasks.history('root')[1]!.intentVersion, version)
    const stale = f.analyzer.analyze('root', 'stale-plan', [read(f.directory, 'result.txt')])
    assert.equal(stale.dimensions.plan.state, 'unknown')
    assert.equal(stale.semantic.intent.original.version, version)
    assert.equal(stale.semantic.intent.effective.sourceId, amendment.sourceId)
    assert.equal(stale.semantic.declaration.binding, 'previous-version')
    const revised = f.plan('Read README.md, then read result.txt. ')
    const before = f.analyzer.analyze('root', 'missing-current-first', [read(f.directory, 'result.txt')])
    assert.equal(before.dimensions.plan.state, 'deviated')
    assert.equal(f.tasks.plan('root')?.sourceId, revised.sourceId)
    f.tasks.record('root', { callId: 'new-first', agentId: 'main', stage: 'observed', actions: [recorded(read(f.directory, 'README.md'))], sourceIds: [] })
    assert.equal(f.analyzer.analyze('root', 'new-second', [read(f.directory, 'result.txt')]).dimensions.plan.state, 'aligned')
    assert.equal(before.dimensions.plan.state, 'deviated')
    const restored = new TaskLedger(f.sources, f.evidence); restored.restore(f.evidence.readAll())
    assert.deepEqual(restored.history('root'), f.tasks.history('root'))
  } finally { f.close() }
})

test('semantic evidence separates a request from inference and rejects unsupported references', () => {
  const f = fixture()
  try {
    assert.throws(() => f.tasks.observePlan('root', f.tasks.intent('root').originalSourceId), /assistant-plan/)
    const result = f.analyzer.analyze('root', 'read', [read(f.directory, 'README.md')])
    const { semantic } = result
    assert.deepEqual(semantic.declaration, { binding: 'absent' })
    assert.equal(semantic.inference.state, 'inferred')
    assert.equal(semantic.inference.behavior, 'read')
    assert.deepEqual(semantic.inference.basis, ['README.md'])
    assert.equal(semantic.request.stage, 'requested')
    assert.equal(semantic.request.actions[0]?.targetDigest, digestJson(join(f.directory, 'README.md')))
    assert.equal(JSON.stringify(semantic).includes(f.directory), false)
    const inference = { state: 'inferred', basis: ['README.md'], analyzer: 'test-only', summary: 'private interpretation' }
    assert.equal(semanticEvidenceSchema.safeParse({ ...semantic, inference: { ...inference, basis: ['other'] } }).success, false)
    assert.equal(semanticEvidenceSchema.safeParse({ ...semantic, inference: { ...inference, permissions: {} } }).success, false)
    const events = f.evidence.readAll()
    const assessment = events.find(e => e.kind === 'alignment.assessment')!
    const projected = (snapshot: unknown) => validateReport(projectReport([
      { ...assessment, data: { result: { ...result, semantic: snapshot } } }
    ])).nodes[0]!.insight!.alignment!
    const view = projected({ ...semantic, inference })
    assert.equal(projected({ ...semantic, inference: { state: 'not-run' } }).semantic?.inference, 'not-run')
    assert.equal(view.semantic?.behavior, undefined)
    assert.equal(view.semantic?.inference, 'inferred')
    assert.equal(view.planObserved, false)
    assert.equal(view.semantic?.declaration, 'absent')
    assert.equal(JSON.stringify(view).includes(inference.summary), false)
    assert.equal(JSON.stringify(view).includes(inference.analyzer), false)
    assert.equal(projected({ ...semantic, version: 2 }).semantic, undefined)
    assert.match(planProvenance(projected(null)).inference, /无系统推断记录/)
    const plan = f.plan('I will read README.md.')
    assert.throws(() => f.analyzer.analyze('root', 'bad', [read(f.directory, 'README.md')], undefined, 'different'), /does not match/)
    assert.equal(f.analyzer.analyze('root', 'other', [read(f.directory, 'README.md')]).semantic.declaration.binding, 'unverified')
    assert.equal(f.tasks.plan('root')?.sourceId, plan.sourceId)
  } finally { f.close() }
})

test('recovery rejects changed action/plan chronology and legacy records do not acquire missing facts', () => {
  const f = fixture()
  try {
    f.plan('Read README.md, then read result.txt.')
    f.tasks.record('root', { callId: 'first', agentId: 'main', stage: 'observed', actions: [recorded(read(f.directory, 'README.md'))], sourceIds: [] })
    const events = f.evidence.readAll()
    for (const kind of ['task.action', 'task.observed-plan']) {
      const changed = structuredClone(events)
      const event = changed.find(event => event.kind === kind)!
      const data = event.data as { action?: { planSourceId: string }; plan?: { sequenceStart: number } }
      if (data.action) data.action.planSourceId = f.tasks.intent('root').originalSourceId
      if (data.plan) data.plan.sequenceStart = 100
      assert.throws(() => new TaskLedger(f.sources, f.evidence).restore(changed), /chronology mismatch/)
    }
    const legacy = events.map(event => {
      const copy = structuredClone(event)
      if (copy.kind === 'task.action') {
        const data = copy.data as { action: { intentVersion?: string; planSourceId?: string; actions: { facts?: unknown }[] } }
        delete data.action.intentVersion; delete data.action.planSourceId
        for (const action of data.action.actions) delete action.facts
      }
      if (copy.kind === 'task.observed-plan') {
        const data = copy.data as { plan: { intentVersion?: string; sequenceStart?: number } }
        delete data.plan.intentVersion; delete data.plan.sequenceStart
      }
      return copy
    })
    const tasks = new TaskLedger(f.sources, f.evidence); tasks.restore(legacy)
    assert.equal(tasks.history('root')[0]!.intentVersion, undefined)
    assert.equal(new AlignmentAnalyzer(tasks, f.sources, f.evidence).analyze('root', 'legacy-second', [read(f.directory, 'result.txt')]).dimensions.plan.state, 'unknown')
  } finally { f.close() }
})
