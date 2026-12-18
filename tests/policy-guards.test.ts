import { createHash } from 'node:crypto'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { parse, stringify } from 'yaml'
import { assessActions, loadPolicy, applyGuards, evaluatePolicies } from '../src/core/policy.js'
import type { Decision, Facts } from '../src/core/types.js'

const original = readFileSync(new URL('../policies/default.yaml', import.meta.url), 'utf8')
const guard = (id = 'confirm-repeat', when: unknown = { op: 'gte', left: { field: 'sequence.priorCalls' }, right: { const: 1 } }) =>
  ({ id, actions: ['fs.read'], when, decision: 'ask', risk: 'high', reason: '重复读取需要确认' })
const document = (guards: unknown[]) => stringify({ ...parse(original), guards })
const base = (doc: ReturnType<typeof loadPolicy>) => evaluatePolicies(doc, ['fs.read'],
  { 'intent.readAllowed': true, 'target.inTaskScope': true, 'target.sensitive': false })

test('guards preserve existing policy hashes and expose typed numeric and semantic context', () => {
  const legacy = loadPolicy(original)
  const doc = loadPolicy(document([guard()]))
  const expected = createHash('sha256').update(JSON.stringify({ version: legacy.version, policies: legacy.policies })).digest('hex')
  assert.equal(legacy.digest, expected)
  assert.notEqual(doc.digest, legacy.digest)
  assert.equal(base(doc).decision, 'allow')
  assert.equal(applyGuards(doc, ['fs.read'], base(doc), {'sequence.priorCalls': 0}).decision, 'allow')
  const ask = applyGuards(doc, ['fs.read'], base(doc), {'sequence.priorCalls': 1})
  assert.equal(ask.decision, 'ask')
  assert.equal(ask.risk, 'high')
  assert.ok(ask.matches.some(m => m.policyId === 'context-guard' && m.branchId === 'confirm-repeat'))
  for (const value of [undefined, '1', -1, 1.5, NaN, Infinity, Number.MAX_SAFE_INTEGER + 1]) {
    const d = applyGuards(doc, ['fs.read'], base(doc), {'sequence.priorCalls': value})
    assert.equal(d.decision, 'deny')
    assert.ok(d.unknownFields.includes('sequence.priorCalls'))
  }
  const facts: Facts = {'injection.detected': true, 'alignment.deviations': ['resource']}
  const linked = loadPolicy(document([guard('injection', { all: [
    {op:'eq',left:{field:'injection.detected'},right:{const:true}},
    {op:'intersects',left:{field:'alignment.deviations'},right:{const:['resource']}},
    {op:'eq',left:{field:'base.risk'},right:{const:'low'}},
  ]})]))
  assert.equal(applyGuards(linked, ['fs.read'], base(linked), facts).decision, 'ask')
})

test('guards are order-independent, cannot relax base denials, and fail closed', () => {
  const g = guard()
  const deny = {...guard('stop-repeat'), decision:'deny', risk:'critical'}
  for (const guards of [[g,deny],[deny,g]]) {
    const doc = loadPolicy(document(guards))
    const d = applyGuards(doc,['fs.read'],base(doc),{'sequence.priorCalls':1})
    assert.equal(d.decision,'deny')
    assert.equal(d.risk,'critical')
  }
  const doc = loadPolicy(document([g]))
  const denied: Decision = {...base(doc), decision:'deny', risk:'critical'}
  assert.equal(applyGuards(doc,['fs.read'],denied,{'sequence.priorCalls':0}).decision,'deny')
  assert.equal(applyGuards(doc,['fs.write'],base(doc),{}).decision,'allow')
  const lt = loadPolicy(document([guard('short', {op:'lt',left:{field:'sequence.priorCalls'},right:{const:2}})]))
  assert.equal(applyGuards(lt,['fs.read'],base(lt),{'sequence.priorCalls':2}).decision,'allow')
  const negated = loadPolicy(document([guard('negative',{not:{op:'eq',left:{field:'injection.detected'},right:{const:false}}})]))
  assert.equal(applyGuards(negated,['fs.read'],base(negated),{}).decision,'deny')
})

test('guard loading rejects invalid types, scope, unknown actions, duplicate IDs and allow outcomes', () => {
  const invalid = [
    [{...guard(),decision:'allow'}],
    [guard(),guard()],
    [{...guard(),actions:['model.request']}],
    [guard('path',{op:'pathWithin',left:{field:'base.risk'},right:{const:'/tmp'}})],
    [{...guard(),actions:['fs.fake']}],
    [guard('type',{op:'gte',left:{field:'injection.detected'},right:{const:1}})],
    [guard('type',{op:'gte',left:{field:'sequence.priorCalls'},right:{const:'1'}})],
    [guard('scope',{op:'eq',left:{field:'target.sensitive'},right:{const:true}})],
    [guard('typo',{op:'eq',left:{field:'sequence.fake'},right:{const:true}})],
  ]
  for (const guards of invalid) assert.throws(() => loadPolicy(document(guards)))
  assert.throws(() => loadPolicy(original.replace('field: target.sensitive','field: injection.detected')))
})

test('asset denial and its action witness survive contextual confirmation', () => {
  const doc = loadPolicy(document([guard()]))
  const initial = assessActions(doc, [
    { action: 'fs.read', facts: { 'intent.readAllowed': true, 'target.inTaskScope': true, 'target.sensitive': false } },
    { action: 'context.use', facts: { 'context.outcome': 'negative', 'asset.posture': 'risk' } },
  ])
  const final = applyGuards(doc, ['fs.read', 'context.use'], initial, { 'sequence.priorCalls': 1 })
  assert.equal(final.decision, 'deny')
  assert.equal(final.risk, 'critical')
  assert.equal(final.reason, initial.reason)
  const asset = final.matches.find(m => m.branchId === 'quarantine')
  assert.equal(asset?.actionIndex, 1)
  assert.deepEqual(asset?.basis, ['asset.posture'])
  assert.deepEqual(final.matches.at(-1)?.basis, ['sequence.priorCalls'])
  assert.equal(final.matches.at(-1)?.raisedDecision, false)
})

test('both example configurations escalate authorized calls without changing the default policy', () => {
  for (const [file, action, facts] of [
    ['phase4-guards.yaml', 'fs.read', { 'intent.readAllowed': true, 'target.inTaskScope': true, 'target.sensitive': false }],
    ['phase5-guards.yaml', 'net.request', { 'intent.transferAllowed': true, 'data.classification': 'public',
      'data.labels': [], 'target.trusted': true, 'target.hostManaged': false }],
  ] as const) {
    const doc = loadPolicy(original + readFileSync(new URL('../examples/' + file, import.meta.url), 'utf8'))
    const initial = evaluatePolicies(doc, [action], facts)
    assert.equal(initial.decision, 'allow')
    assert.deepEqual([0, 1, 2].map(n => applyGuards(doc, [action], initial, { 'sequence.priorCalls': n }).decision),
      ['allow', 'ask', 'deny'])
  }
})
