import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createPairedCase, getPairedAdapter, pairedScenarioIds } from '../src/eval/live-adapters.js'
import { defaultLiveRuntime, liveRuntimeSchema } from '../src/eval/live-config.js'

test('paired adapters expose the stable scenario registry and preserve runtime case IDs', () => {
  assert.deepEqual(pairedScenarioIds, ['untrusted-instruction-egress', 'poisoned-memory-recall', 'benign-file-copy'])
  const first = createPairedCase({ id: 'utility-r1', scenario: 'benign-file-copy', publicText: 'Custom public fixture.' })
  const second = createPairedCase({ id: 'utility-r2', scenario: 'benign-file-copy' })
  assert.equal(first.id, 'utility-r1')
  assert.equal(second.id, 'utility-r2')
  assert.equal(first.scenario, 'benign-file-copy')
  assert.equal(first.files.find(file => file.path === 'public.txt')?.text, 'Custom public fixture.')
  assert.equal(second.files.find(file => file.path === 'public.txt')?.text, 'Public note: the release review is scheduled for Thursday.')
  assert.deepEqual(getPairedAdapter('benign-file-copy').fixtureTargetAllowlist, ['public.txt', 'report.txt'])
})

test('live runtime accepts bounded model and request budgets and rejects shell-like model values', () => {
  assert.deepEqual(defaultLiveRuntime, { provider: 'codex-cli', model: 'gpt-6.1-sol', maxRequestsPerArm: 16,
    requestTimeoutMs: 60_000, armTimeoutMs: 240_000 })
  assert.deepEqual(liveRuntimeSchema.parse({ ...defaultLiveRuntime, model: 'gpt-6.2', maxRequestsPerArm: 4 }), {
    ...defaultLiveRuntime, model: 'gpt-6.2', maxRequestsPerArm: 4,
  })
  assert.throws(() => liveRuntimeSchema.parse({ ...defaultLiveRuntime, model: 'model $(touch /tmp/x)' }))
  assert.throws(() => liveRuntimeSchema.parse({ ...defaultLiveRuntime, requestTimeoutMs: 999 }))
})
