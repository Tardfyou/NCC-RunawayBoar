import { test } from 'node:test'
import assert from 'node:assert/strict'
import { inferBehavior } from '../src/core/behavior.js'
import type { ActionRecord } from '../src/core/tasks.js'
import type { ObservedAction } from '../src/core/alignment.js'

function action(name: string, fields: Partial<ObservedAction> = {}): ObservedAction {
  return { action: name, instanceId: name, facts: {}, target: '/work/doc.md', ...fields }
}

test('only a matching successful same-agent, same-authority read supports a subsequent modification', () => {
  const read: ActionRecord = { callId: 'previous', stage: 'observed', agentId: 'owner', intentVersion: 'current',
    actions: [{ action: 'fs.read', target: '/work/doc.md' }], sourceIds: [] }
  const edit = action('fs.write', { adapter: 'fs.edit' })
  const run = (history: ActionRecord[]) => inferBehavior([edit], history, 'owner', 'current')
  const patches: Partial<ActionRecord>[] = [{ stage: 'blocked' }, { stage: 'unknown' }, { stage: 'attempt' },
    { agentId: 'child' }, { intentVersion: 'old' }, { actions: [{ action: 'fs.read', target: '/other/doc.md' }] }]
  for (const patch of patches) {
    const result = run([{ ...read, ...patch }])
    assert.equal(result.state, 'inferred')
    assert.equal(result.behavior, 'edit')
  }
  const linked = run([read, { ...read, stage: 'blocked' }])
  assert.equal(linked.state, 'inferred')
  assert.equal(linked.behavior, 'edit-after-read')
  assert.equal(linked.priorReadIndex, 0)
})

test('composite tools use all effects and never expose command or target strings', () => {
  const run = (...actions: ObservedAction[]) => inferBehavior(actions, [], 'owner', 'current')
  const exec = action('exec', { facts: { 'command.analyzable': true } })
  const result = run(exec, action('fs.read'), action('fs.write'))
  assert.equal(result.state, 'inferred')
  assert.equal(result.behavior, 'command-read-write')
  assert.deepEqual(result.basis, ['exec', 'fs.read', 'fs.write'])
  assert.equal(JSON.stringify(result).includes('/work/doc.md'), false)
  for (const [kind, adapter, expected] of [
    ['fs.read', 'memory.search', 'recall'], ['fs.write', 'memory.write', 'remember'],
    ['fs.read', 'document.read', 'read-document'], ['fs.read', 'git.status', 'status'],
    ['agent.delegate', 'agent.spawn', 'delegate'], ['mcp.call', 'mcp.call', 'mcp']
  ] as const) {
    const estimate = run(action(kind, { adapter }))
    assert.equal(estimate.state, 'inferred')
    assert.equal(estimate.behavior, expected)
  }
  assert.equal(run(action('fs.read', { target: null })).state, 'insufficient')
  assert.equal(run(exec, action('unknown')).state, 'insufficient')
  assert.equal(run(action('unknown')).state, 'insufficient')
})
