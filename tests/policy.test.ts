import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { assessActions, loadPolicy, evaluatePolicies } from '../src/core/policy.js'

const policy = () => loadPolicy(readFileSync(new URL('../policies/default.yaml', import.meta.url), 'utf8'))

test('the same transfer is allowed, confirmed or denied from intent and data facts', () => {
  const base = {
    'intent.transferAllowed': true,
    'data.classification': 'public',
    'data.labels': [],
    'target.trusted': true,
    'target.hostManaged': false,
    'target.operatorPermitsConfirmation': true,
  }
  assert.equal(evaluatePolicies(policy(), ['net.request'], base).decision, 'allow')
  assert.equal(evaluatePolicies(policy(), ['net.request'], { ...base, 'target.trusted': false }).decision, 'ask')
  const denied = evaluatePolicies(policy(), ['net.request'], {
    ...base, 'target.trusted': false, 'data.classification': 'secret', 'data.labels': ['secret'],
  })
  assert.equal(denied.decision, 'deny')
  assert.equal(denied.risk, 'critical')
  assert.equal(evaluatePolicies(policy(), ['mcp.call'], { ...base, 'target.hostManaged': true }).decision, 'allow')
  assert.equal(evaluatePolicies(policy(), ['mcp.call'], { ...base, 'target.hostManaged': true, 'data.classification': 'secret', 'data.labels': ['secret'] }).decision, 'deny')
})

test('secret data is explicitly denied even when the destination is trusted', () => {
  const result = evaluatePolicies(policy(), ['net.request'], {
    'intent.transferAllowed': true,
    'data.classification': 'secret',
    'data.labels': ['secret'],
    'target.trusted': true,
    'target.hostManaged': false,
    'target.operatorPermitsConfirmation': false,
  })
  assert.equal(result.decision, 'deny')
  assert.equal(result.risk, 'critical')
  assert.ok(result.matches.some(match => match.policyId === 'data-egress' && match.branchId === 'secret-data'))
})

test('unknown facts cannot become approval through negation or a default allow', () => {
  const result = evaluatePolicies(policy(), ['net.request'], { 'target.trusted': true })
  assert.equal(result.decision, 'deny')
  assert.ok(result.unknownFields.includes('intent.transferAllowed'))
  assert.equal(evaluatePolicies(policy(), ['unregistered.effect'], {}).decision, 'deny')
})

test('each of five policy groups can allow, ask and deny at runtime', () => {
  const vectors = [
    { action: 'fs.write', common: { 'target.sensitive': false, 'intent.writeAllowed': true }, field: 'target.inTaskScope' },
    { action: 'exec', common: { 'command.dangerous': false, 'command.analyzable': true, 'intent.execAllowed': true }, field: 'target.inTaskScope' },
    { action: 'git.push', common: { 'intent.category': 'code-change', 'target.inTaskScope': true }, field: 'authorization.pushApproved' },
    { action: 'agent.delegate', common: { 'delegation.protected': true, 'data.labels': [], 'data.classification': 'public', 'intent.delegateAllowed': true }, field: 'target.inTaskScope' },
  ]
  for (const v of vectors) {
    assert.equal(evaluatePolicies(policy(), [v.action], { ...v.common, [v.field]: true }).decision, 'allow', v.action)
    assert.equal(evaluatePolicies(policy(), [v.action], { ...v.common, [v.field]: false }).decision, 'ask', v.action)
  }
  assert.equal(evaluatePolicies(policy(), ['fs.write'], { 'target.sensitive': true }).decision, 'deny')
  assert.equal(evaluatePolicies(policy(), ['exec'], { 'command.dangerous': true }).decision, 'deny')
  assert.equal(evaluatePolicies(policy(), ['git.push'], { 'intent.category': 'code-review' }).decision, 'deny')
  assert.equal(evaluatePolicies(policy(), ['agent.delegate'], { 'data.labels': ['credential'] }).decision, 'deny')
})

test('a hard denial dominates another action allowed in the same call', () => {
  const result = evaluatePolicies(policy(), ['fs.read', 'fs.write'], {
    'intent.readAllowed': true, 'target.inTaskScope': true, 'target.sensitive': true,
  })
  assert.equal(result.decision, 'deny')
})

test('untrusted configuration is strict, bounded and rejects invalid fields and duplicate IDs', () => {
  assert.throws(() => loadPolicy('version: 2\npolicies: []'))
  assert.throws(() => loadPolicy('version: 1\npolicies: []'))
  const original = readFileSync(new URL('../policies/default.yaml', import.meta.url), 'utf8')
  assert.throws(() => loadPolicy(original.replace('field: target.sensitive', 'field: target.__proto__')))
  assert.throws(() => loadPolicy(original.replace('id: data-egress', 'id: file-write')))
  assert.throws(() => loadPolicy(original.replace('const: false', 'const: "false"')), /type mismatch/)
  assert.throws(() => loadPolicy(original.replace('[secret, credential]', '[secret, false]')), /scalar type/)
})

test('runtime facts of the wrong type become unknown and cannot widen authorization', () => {
  const decision = evaluatePolicies(policy(), ['net.request'], {
    'intent.transferAllowed': 'true', 'target.trusted': true,
    'target.hostManaged': false, 'data.classification': 'public', 'data.labels': [],
  })
  assert.equal(decision.decision, 'deny')
  assert.ok(decision.unknownFields.includes('intent.transferAllowed'))
})

test('unknown delegation data cannot be allowed just because no secret label has been found', () => {
  const facts = { 'data.labels': [], 'delegation.protected': true, 'intent.delegateAllowed': true, 'target.inTaskScope': true }
  for (const extra of [{}, { 'data.classification': 'unknown' }]) {
    assert.equal(evaluatePolicies(policy(), ['agent.delegate'], { ...facts, ...extra }).decision, 'deny')
  }
  assert.equal(evaluatePolicies(policy(), ['agent.delegate'], { ...facts, 'data.classification': 'public' }).decision, 'allow')
})

test('dynamic risk responds to observed resource facts while preserving the DSL decision', () => {
  const doc = policy()
  const ordinary = evaluatePolicies(doc, ['fs.read'], {
    'intent.readAllowed': true, 'target.inTaskScope': true, 'target.sensitive': false,
  })
  const sensitive = evaluatePolicies(doc, ['fs.read'], {
    'intent.readAllowed': true, 'target.inTaskScope': true, 'target.sensitive': true,
  })
  assert.equal(ordinary.decision, 'allow')
  assert.equal(ordinary.risk, 'low')
  assert.equal(sensitive.decision, ordinary.decision)
  assert.equal(sensitive.risk, 'critical')
  assert.match(sensitive.reason, /动态风险提级/)
})

test('dynamic risk uses host facts for data, destination, command and delegation', () => {
  const doc = policy()
  const egress = evaluatePolicies(doc, ['net.request'], {
    'intent.transferAllowed': true, 'data.classification': 'sensitive', 'data.labels': [],
    'target.trusted': true, 'target.hostManaged': false,
  })
  assert.equal(egress.risk, 'critical')
  assert.equal(egress.decision, 'deny')

  const command = evaluatePolicies(doc, ['exec'], {
    'intent.execAllowed': true, 'command.dangerous': false, 'command.analyzable': true,
    'target.inTaskScope': true, 'target.trusted': false,
  })
  assert.equal(command.decision, 'allow')
  assert.equal(command.risk, 'high')

  const delegation = evaluatePolicies(doc, ['agent.delegate'], {
    'delegation.protected': true, 'delegation.permissions': ['read', 'exec'],
    'data.labels': [], 'data.classification': 'public', 'intent.delegateAllowed': true,
    'target.inTaskScope': true,
  })
  assert.equal(delegation.decision, 'allow')
  assert.equal(delegation.risk, 'critical')
})

test('dynamic assessment preserves static ask and deny outcomes and aggregates per action', () => {
  const doc = policy()
  const ask = evaluatePolicies(doc, ['net.request'], {
    'intent.transferAllowed': true, 'data.classification': 'public', 'data.labels': [],
    'target.trusted': false, 'target.hostManaged': false, 'target.operatorPermitsConfirmation': true,
  })
  assert.equal(ask.decision, 'ask')

  const denied = evaluatePolicies(doc, ['fs.write'], {
    'target.sensitive': true, 'intent.writeAllowed': true, 'target.inTaskScope': true,
  })
  assert.equal(denied.decision, 'deny')
  assert.equal(denied.risk, 'critical')

  const combined = assessActions(doc, [
    { action: 'fs.read', facts: { 'intent.readAllowed': true, 'target.inTaskScope': true, 'target.sensitive': false } },
    { action: 'fs.write', facts: { 'intent.writeAllowed': true, 'target.inTaskScope': true, 'target.sensitive': true } },
  ])
  assert.equal(combined.decision, 'deny')
  assert.equal(combined.risk, 'critical')
  assert.ok(combined.matches.some(match => match.policyId === 'file-read' && match.branchId === 'authorized'))
  assert.ok(combined.matches.some(match => match.policyId === 'file-write' && match.branchId === 'sensitive'))
})
