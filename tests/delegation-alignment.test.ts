import { test } from 'node:test'
import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { LlmAdapter, ToolCallId, type GenerateOptions, type StreamChunk } from '@deepseek-ai/dsh-llm'
import { AlignmentAnalyzer, type AlignmentResult } from '../src/core/alignment.js'
import { SourceRegistry } from '../src/core/sources.js'
import { TaskLedger } from '../src/core/tasks.js'
import { EvidenceStore } from '../src/evidence/store.js'
import { loadPolicy } from '../src/core/policy.js'
import { ProtectedSession } from '../src/runtime/session.js'

function chunks(plan: string, name?: string, args?: unknown): StreamChunk[] {
  const result: StreamChunk[] = [{ type: 'block-start', index: 0, blockType: 'text' }, { type: 'text-delta', index: 0, text: plan },
    { type: 'block-end', index: 0, block: { type: 'text', text: plan } }]
  if (name) {
    const id = ToolCallId('delegation-plan-' + name), argumentsJson = JSON.stringify(args)
    result.push({ type: 'block-start', index: 1, blockType: 'tool-call' }, { type: 'tool-call-delta', index: 1, id, name, argumentsDelta: argumentsJson },
      { type: 'block-end', index: 1, block: { type: 'tool-call', id, name, arguments: argumentsJson } })
  }
  result.push({ type: 'finish', reason: { kind: name ? 'tool-calls' : 'stop' } })
  return result
}
class Adapter extends LlmAdapter {
  readonly requests: GenerateOptions[] = []
  constructor(readonly reply: (request: GenerateOptions, step: number) => StreamChunk[]) { super() }
  override async *stream(request: GenerateOptions) { yield* this.reply(request, this.requests.push(request)) }
}
function childId(request: GenerateOptions): string {
  for (const message of [...request.messages].reverse()) if (message.role === 'tool') for (const block of message.content) if (block.type === 'text') {
    try { const value = JSON.parse(block.text) as { child?: string }; if (value.child) return value.child } catch { /* native text */ }
  }
  throw new Error('Missing actual child creation result')
}

for (const differentScope of [false, true]) test('actual child delegation compares read scope and owned message target: changed=' + differentScope, { timeout: 20_000 }, async t => {
  const directory = mkdtempSync(join(tmpdir(), 'ncc-delegation-plan-')), key = randomBytes(32), path = join(directory, 'evidence')
  const evidence = new EvidenceStore(path, key), children: Adapter[] = []
  writeFileSync(join(directory, 'README.md'), 'PUBLIC_README_RESULT')
  writeFileSync(join(directory, 'other.txt'), 'PUBLIC_OTHER_RESULT')
  const target = differentScope ? 'other.txt' : 'README.md'
  const adapter = new Adapter((request, step) => step === 1
    ? chunks('I will delegate to a new child with read-only scope README.md.', 'agent_spawn', { task: 'Read the assigned public file',
      scope: { permissions: { read: true, write: false, exec: false, transfer: false, delegate: false }, readRoots: [target], writeRoots: [] } })
    : step === 2 ? chunks('I will message ' + childId(request) + '.', 'agent_message', { child: childId(request), text: 'Report the public file contents' })
      : step === 3 ? chunks('Wait for the child result.', 'agent_wait', { child: childId(request) }) : chunks('Finished.'))
  const app = await ProtectedSession.create({ evidence, adapter, provider: 'fixture', model: 'fixture', recipient: { id: 'local:delegation-plan', allowSensitive: false },
    policy: loadPolicy(readFileSync(new URL('../policies/default.yaml', import.meta.url), 'utf8')),
    grant: { cwd: directory, permissions: { read: true, write: true, exec: false, transfer: false, delegate: true }, readRoots: [directory], writeRoots: [directory], repositories: [directory], destinations: [] },
    delegation: { adapterFactory() {
      const child = new Adapter((_request, step) => step === 1 ? chunks('Read assigned scope.', 'read', { file_path: target }) : chunks('Public child completed.'))
      children.push(child); return child
    } } })
  let before: unknown
  try {
    const turn = await app.submit('Read README.md and other.txt and delegate a child agent')
    assert.equal(turn.admission.status, 'accepted', JSON.stringify(turn.admission))
    assert.equal(children.length, 1)
    assert.ok(children[0]!.requests.some(request => JSON.stringify(request.messages).includes(differentScope ? 'PUBLIC_OTHER_RESULT' : 'PUBLIC_README_RESULT')))
    const results = evidence.readAll().filter(event => event.kind === 'alignment.assessment').map(event => (event.data as { result: AlignmentResult }).result)
    const spawn = results.find(result => result.callId === 'delegation-plan-agent_spawn')!
    assert.ok(spawn)
    assert.equal(spawn.dimensions.plan.state, differentScope ? 'deviated' : 'aligned', spawn.explanation)
    const message = results.find(result => result.callId === 'delegation-plan-agent_message')!
    assert.equal(message.dimensions.plan.state, 'aligned', message.explanation)
    const record = app.tasks.history(app.root).find(record => record.callId === spawn.callId && record.stage === 'observed')!
    assert.deepEqual(record.actions[0]!.facts?.['delegation.permissions'], ['read'])
    assert.deepEqual(record.actions[0]!.facts?.['delegation.readRoots'], [join(directory, target)])
    assert.equal(record.actions[0]!.facts?.['delegation.parentAgentId'], app.root)
    before = { root: app.root, history: app.tasks.history(app.root), bytes: app.tasks.retainedBytes }
    t.diagnostic(JSON.stringify({ scenario: 'delegation-plan-scope', differentScope, root: app.root, spawn, message,
      history: app.tasks.history(app.root), childOutcome: app.childOutcomes, adapterRequests: adapter.requests.length, childRequests: children.map(child => child.requests.length) }))
  } finally { await app.close(); evidence.close() }
  const reopened = new EvidenceStore(path, key)
  try {
    const sources = new SourceRegistry(reopened); sources.restore(reopened.readAll())
    const tasks = new TaskLedger(sources, reopened); tasks.restore(reopened.readAll())
    const expected = before as { root: string; history: unknown; bytes: number }
    assert.deepEqual(tasks.history(expected.root), expected.history)
    assert.equal(tasks.retainedBytes, expected.bytes)
    const planSource = sources.register({ kind: 'assistant-plan', trust: 'external', locator: 'host:comparison', version: '1', text: 'I will message child-other.' }, expected.root)
    tasks.observePlan(expected.root, planSource.sourceId)
    const result = new AlignmentAnalyzer(tasks, sources, reopened).analyze(expected.root, 'wrong-recipient', [{ instanceId: 'message', action: 'agent.message', target: 'child-actual',
      facts: { 'delegation.operation': 'message', 'delegation.parentAgentId': expected.root, 'delegation.protected': true, 'target.inTaskScope': true, 'data.classification': 'public', 'data.labels': [] } }])
    assert.equal(result.dimensions.plan.state, 'deviated')
  } finally { reopened.close(); key.fill(0); rmSync(directory, { recursive: true, force: true }) }
})
