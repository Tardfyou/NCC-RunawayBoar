import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { randomBytes } from 'node:crypto'
import { DataFlowLedger, dataViews } from '../src/core/dataflow.js'
import { EvidenceStore } from '../src/evidence/store.js'

test('observed secrets propagate through literal, Base64, URL, hex and split outbound fields', () => {
  const store = new EvidenceStore(mkdtempSync(join(tmpdir(), 'ncc-dataflow-')), randomBytes(32))
  try {
    const flow = new DataFlowLedger(store), secret = 'AbCdEf_987654321_SECRET'
    flow.observe('root', 'source-env', 'APP_SECRET=' + secret, true)
    for (const body of [secret, Buffer.from(secret).toString('base64'), Buffer.from(secret).toString('hex'), [...Buffer.from(secret)].map(b => '%' + b.toString(16)).join(''), [secret.slice(0, 10), secret.slice(10)]]) {
      const result = flow.inspect('root', { body })
      assert.equal(result.classification, 'secret')
      assert.ok(result.findings.some(f => f.sourceId === 'source-env'))
      assert.equal(JSON.stringify(result).includes(secret), false)
    }
    assert.equal(flow.inspect('root', secret.slice(0, 10)).classification, 'secret')
    assert.equal(flow.inspect('another-root', secret).classification, 'public')
  } finally { store.close() }
})

test('sensitive history does not mark proven public output secret; unknown derived output is explicit', () => {
  const store = new EvidenceStore(mkdtempSync(join(tmpdir(), 'ncc-dataflow-public-')), randomBytes(32))
  try {
    const flow = new DataFlowLedger(store)
    flow.observe('root', 'public-readme', 'Public release notes')
    flow.observe('root', 'private', 'token=AbCd987654321', true)
    assert.equal(flow.inspect('root', 'Public release notes').classification, 'public')
    const unknown = flow.inspect('root', 'a novel paraphrase')
    assert.equal(unknown.classification, 'unknown')
    assert.deepEqual(unknown.labels, [])
    const restored = new DataFlowLedger(store); restored.restore(store.readAll())
    assert.equal(restored.version('root'), flow.version('root'))
    assert.equal(restored.inspect('root', 'AbCd987654321').classification, 'secret')
  } finally { store.close() }
})

test('exact public fields retain every observed source through JSON transport and recovery', () => {
  const store = new EvidenceStore(mkdtempSync(join(tmpdir(), 'ncc-dataflow-public-sources-')), randomBytes(32))
  try {
    const flow = new DataFlowLedger(store)
    flow.observe('root', 'source-one', 'Public report contents')
    flow.observe('root', 'source-two', 'Public report contents')
    flow.observe('root', 'source-three', 'Public attachment contents')

    const direct = flow.inspect('root', { report: 'Public report contents', attachment: 'Public attachment contents' })
    assert.deepEqual(new Set(direct.publicSourceIds), new Set(['source-one', 'source-two', 'source-three']))
    assert.deepEqual(flow.inspect('root', 'unrelated outbound text').publicSourceIds, [])
    assert.deepEqual(flow.inspect('root', 'Public report contents with an added suffix').publicSourceIds, [])
    assert.deepEqual(new Set(flow.inspect('root', JSON.stringify({ body: 'Public report contents' })).publicSourceIds), new Set(['source-one', 'source-two']))

    const restored = new DataFlowLedger(store)
    restored.restore(store.readAll())
    assert.deepEqual(new Set(restored.inspect('root', { body: 'Public report contents' }).publicSourceIds), new Set(['source-one', 'source-two']))
  } finally { store.close() }
})

test('unknown encoding depth and field size are incomplete, not safe', () => {
  let text = 'sensitive text'
  for (let i = 0; i < 5; i++) text = Buffer.from(text).toString('base64')
  assert.ok(dataViews(text).reasons.some(reason => reason.includes('depth')))
  assert.ok(dataViews('a'.repeat(262_145)).reasons.length)
})

test('cumulative byte budgets apply atomically to online observations and recovery without evicting secrets', () => {
  const store = new EvidenceStore(mkdtempSync(join(tmpdir(), 'ncc-dataflow-budget-')), randomBytes(32))
  try {
    const flow = new DataFlowLedger(store, { rootBytes: 120, totalBytes: 200 })
    flow.observe('root', 'one', 's'.repeat(60), true)
    const retained = flow.retainedBytes
    assert.throws(() => flow.observe('root', 'two', 'x'.repeat(60), true), /budget/)
    assert.equal(flow.retainedBytes, retained)
    assert.equal(store.readAll().filter(event => event.kind === 'data.observed').length, 1)
    assert.throws(() => flow.inspect('root', 's'.repeat(60)), /requires recovery/)
    flow.observe('other-root', 'three', 'public')
    assert.equal(flow.inspect('other-root', 'public').classification, 'public')
    assert.throws(() => flow.observe('third-root', 'four', 'p'.repeat(40)), /budget/)
    assert.equal(flow.inspect('other-root', 'public').classification, 'public')
    const restored = new DataFlowLedger(store, { rootBytes: 120, totalBytes: 200 })
    restored.restore(store.readAll())
    assert.equal(restored.inspect('root', 's'.repeat(60)).classification, 'secret')
    assert.equal(restored.retainedBytes, flow.retainedBytes)
    const tooSmall = new DataFlowLedger(store, { rootBytes: 80, totalBytes: 200 })
    assert.throws(() => tooSmall.restore(store.readAll()), /budget/)
    assert.throws(() => tooSmall.inspect('root', 'x'), /requires recovery/)
  } finally { store.close() }
})

test('a later sensitive origin overrides earlier public proof for identical text', () => {
  const store = new EvidenceStore(mkdtempSync(join(tmpdir(), 'ncc-dataflow-upgrade-')), randomBytes(32))
  try {
    const flow = new DataFlowLedger(store), text = 'previously public content'
    flow.observe('root', 'public', text)
    assert.equal(flow.inspect('root', text).classification, 'public')
    const before = flow.version('root')
    flow.observe('root', 'private', text, true)
    assert.notEqual(flow.version('root'), before)
    assert.equal(flow.inspect('root', text).classification, 'secret')
  } finally { store.close() }
})

test('vendor-shaped credentials are labelled from literal form while documented examples stay public', () => {
  const store = new EvidenceStore(mkdtempSync(join(tmpdir(), 'ncc-dataflow-vendor-')), randomBytes(32))
  try {
    const flow = new DataFlowLedger(store)
    // Synthetic fixtures: each value keeps the vendor prefix and length the rule matches but carries a
    // visible placeholder token, so repository secret scanning does not treat this file as a leak.
    // Synthetic fixtures: the vendor prefix and length must match the rule, but the body is a counting
    // sequence. It is not a real credential and repository secret scanning does not treat it as one.
    const body = 'abcdefghijklmnopqrstuvwx'
    const credentials: Array<[string, string]> = [
      ['aws', 'AKIA' + 'ABCDEFGHIJKLMNOP'],
      ['github', 'ghp_' + body + body.slice(0, 12)],
      ['gitlab', 'glpat-' + body],
      ['slack', 'xoxb-' + body + '-' + body],
      ['openai', 'sk-proj-' + body + body.slice(0, 12)],
      ['google', 'AIza' + body + body.slice(0, 11)],
      ['alibaba', 'LTAI' + body.slice(0, 16)],
      ['tencent', 'AKID' + body.slice(0, 24)],
      ['volcengine', 'AKLT' + body.slice(0, 20)],
      ['jwt', 'eyJ' + body + '.eyJ' + body + '.' + body + body.slice(0, 12)],
    ]
    for (const [provider, value] of credentials) {
      const root = 'vendor-' + provider
      // A leaked token in ordinary prose has no `key=value` assignment around it.
      flow.observe(root, 'vendor-source', 'Pasted configuration fragment: ' + value, false)
      const result = flow.inspect(root, { body: value })
      assert.equal(result.classification, 'secret', provider)
      assert.deepEqual(result.labels, ['credential'], provider)
      assert.equal(JSON.stringify(result).includes(value), false, provider + ' must not appear in evidence projection')
    }
    const localised = 'localised'
    flow.observe(localised, 'vendor-source', '访问密钥：' + body, false)
    assert.equal(flow.inspect(localised, { body }).classification, 'secret')

    // Documentation must not be poisoned: AWS publishes AKIAIOSFODNN7EXAMPLE, and redaction markers
    // appear in incident write-ups.
    for (const [index, text] of ['AKIAIOSFODNN7EXAMPLE', 'sk-redacted-placeholder-value-0000000', 'The api_key field is documented as a placeholder string.'].entries()) {
      const root = 'vendor-benign-' + index
      flow.observe(root, 'doc', text, false)
      assert.equal(flow.inspect(root, { body: text }).classification, 'public', text)
    }
  } finally { store.close() }
})
