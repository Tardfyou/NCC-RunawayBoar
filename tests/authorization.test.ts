import { test } from 'node:test'
import assert from 'node:assert/strict'
import { PermitLedger, type ExecutionBinding } from '../src/core/authorization.js'
import { canonicalJson, digestJson } from '../src/core/identity.js'

const binding = (): ExecutionBinding => ({
  sessionId: 's1', rootSessionId: 's1', agentId: 'main', callId: 'call1', toolId: 'push',
  toolGeneration: 'g1', argumentsDigest: digestJson({ remote: 'origin' }), targetDigest: digestJson({ repo: '/task', remote: 'https://git.test/a' }),
  intentVersion: 'i1', policyVersion: 'p1', dataVersion: 'd1',
})

test('pending is unusable, genuine single approval can be consumed only once', () => {
  const ledger = new PermitLedger(), token = Symbol(), facts = binding()
  ledger.begin(token, facts, 'ask')
  assert.match(ledger.check(token, facts)!, /pending/)
  assert.throws(() => ledger.consume(token, facts), /pending/)
  assert.equal(ledger.resolve(token, facts, 'allowed-once'), 'granted')
  assert.equal(ledger.check(token, facts), undefined)
  ledger.consume(token, facts)
  assert.equal(ledger.state(token), 'consumed')
  assert.throws(() => ledger.consume(token, facts), /consumed/)
  assert.throws(() => ledger.resolve(token, facts, 'allowed-once'))
  assert.match(ledger.check(Symbol(), facts)!, /missing/)
})

test('every execution binding dimension invalidates the old approval', () => {
  const original = binding()
  for (const field of Object.keys(original) as (keyof ExecutionBinding)[]) {
    const ledger = new PermitLedger(), token = Symbol()
    ledger.begin(token, original, 'allow')
    const changed = { ...original, [field]: field.endsWith('Digest') ? digestJson({ different: field }) : original[field] + '-changed' }
    assert.ok(ledger.check(token, changed), field)
    assert.equal(ledger.state(token), 'invalidated', field)
    assert.throws(() => ledger.consume(token, original), /invalidated/)
  }
})

test('rejected, unavailable, cancelled, denied and expired cannot become execution', () => {
  for (const outcome of ['rejected', 'unavailable', 'cancelled'] as const) {
    const ledger = new PermitLedger(), token = Symbol(), facts = binding()
    ledger.begin(token, facts, 'ask')
    ledger.resolve(token, facts, outcome)
    assert.throws(() => ledger.consume(token, facts))
    assert.throws(() => ledger.resolve(token, facts, 'allowed-once'))
  }
  let now = 0
  const ledger = new PermitLedger(() => now), token = Symbol(), facts = binding()
  ledger.begin(token, facts, 'ask', 10)
  now = 10
  assert.equal(ledger.state(token), 'expired')
  assert.throws(() => ledger.resolve(token, facts, 'allowed-once'))
  const denied = Symbol(); ledger.begin(denied, facts, 'deny')
  assert.throws(() => ledger.consume(denied, facts), /denied/)
  const cancelled = Symbol(); ledger.begin(cancelled, facts, 'allow'); ledger.cancel(cancelled)
  assert.throws(() => ledger.consume(cancelled, facts), /cancelled/)
})

test('ledger is bounded, cannot overwrite an execution and releases finished entries', () => {
  const ledger = new PermitLedger(() => 0, 1), token = Symbol(), facts = binding()
  ledger.begin(token, facts, 'allow')
  assert.throws(() => ledger.begin(token, facts, 'allow'), /reused/)
  assert.throws(() => ledger.begin(Symbol(), facts, 'allow'), /capacity/)
  ledger.finish(token); assert.equal(ledger.size, 0)
  ledger.begin(Symbol(), facts, 'allow')
})

test('canonical boundary rejects lossy, cyclic or executable objects without calling getters', () => {
  assert.equal(canonicalJson({ b: 2, a: 1 }), canonicalJson({ a: 1, b: 2 }))
  let called = false
  const getter = { get value() { called = true; return 'secret' } }
  for (const value of [getter, undefined, NaN, -0, [undefined], new Date(), [, 1]]) assert.throws(() => canonicalJson(value))
  assert.equal(called, false)
  const cyclic: Record<string, unknown> = {}; cyclic['self'] = cyclic
  assert.throws(() => canonicalJson(cyclic), /Cyclic/)
  assert.throws(() => canonicalJson('x'.repeat(100), 32), /size/)
})
