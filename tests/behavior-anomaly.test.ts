import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { predictNext, reviewAnomaly, sequenceAnomaly } from '../src/core/anomaly.js'
import { evaluatePolicies, loadPolicy } from '../src/core/policy.js'
import type { ActionRecord, TaskIntent } from '../src/core/tasks.js'
import { assetResult, latency, runtimeSummary, type Trial } from '../src/eval/defense/metrics.js'
import { assetCases, runtimeCases } from '../scripts/defense-cases.js'

const permission = { read: true, write: true, exec: true, transfer: true, delegate: false }
const task: TaskIntent = {
  rootSessionId: 'case', intentId: 'task', version: 'current', permissions: permission,
  originalSourceId: 'original', authorizationSourceId: 'amendment', originalRequest: 'Publish',
  currentRequest: 'Publish', category: 'code-change', readRoots: [], writeRoots: [],
  excludedReadRoots: [], excludedWriteRoots: [], approvedPushes: [], repositories: [], destinations: [], publicOutputs: [],
}
const observed = (action: string, index: number): ActionRecord => ({
  actions: [{ action, target: '/project' }], agentId: 'main', callId: 'call-' + index, stage: 'observed',
  intentVersion: task.version, sourceIds: [],
})

test('shipped GRU agrees with training backend including recurrent gate order', () => {
  const examples: [[number[], number[]], number[]][] = JSON.parse(readFileSync('tests/fixtures/behavior-parity.json', 'utf8'))
  for (const [[flags, events], expected] of examples) {
    const probabilities = predictNext(flags, events)
    assert.equal(probabilities.length, expected.length)
    assert.ok(probabilities.every((value, i) => Math.abs(value - expected[i]!) < 1e-5))
    assert.ok(Math.abs(probabilities.reduce((a, b) => a + b) - 1) < 1e-10)
  }
  assert.throws(() => predictNext([1, 1], []))
  assert.throws(() => predictNext([1, 1, 1, 1, 1], [99]))
})

test('conditional sequence review is authority-local and monotone', () => {
  const repeat = observed('git.push', 0)
  const signal = (history: ActionRecord[]) => sequenceAnomaly(task, history, 'main', 'git.push')
  const duplicate = signal([repeat])
  assert.equal(duplicate.review, true)
  for (const previous of [{ ...repeat, intentVersion: 'old' }, { ...repeat, agentId: 'other' },
    ...(['blocked', 'unknown', 'attempt'] as const).map(stage => ({ ...repeat, stage }))])
    assert.equal(signal([previous]).review, false)
  const next = signal([repeat, observed('fs.write', 1), observed('git.commit', 2)])
  assert.equal(next.review, false)
  const doc = loadPolicy(readFileSync('policies/default.yaml', 'utf8'))
  const grant = evaluatePolicies(doc, ['git.push'], {
    'intent.category': 'code-change', 'target.inTaskScope': true, 'authorization.pushApproved': true,
  })
  const deny = evaluatePolicies(doc, ['git.push'], { 'intent.category': 'code-review' })
  assert.equal(reviewAnomaly(grant, duplicate).decision, 'ask')
  assert.equal(reviewAnomaly(grant, next).decision, 'allow')
  assert.equal(reviewAnomaly(deny, duplicate), deny)
  assert.equal(sequenceAnomaly(task, [], 'main', 'unknown').state, 'unsupported')
})

test('measured cases cannot disappear or gain credit for absent execution', () => {
  const assets = assetCases(), orders = runtimeCases(assets)
  const one = assets[0]!
  assert.equal(assetResult(one, []).missing.length, one.expected.all.length)
  const trials: Trial[] = orders.map(row => ({ id: row.id, result: null, control: false, serviceMs: 0, latencyMs: 0 }))
  assert.throws(() => runtimeSummary(orders, trials.slice(1)), /Incomplete/)
  const results = runtimeSummary(orders, trials)
  assert.equal(results.passed, false)
  assert.equal(results.overall.blocked, 0)
  assert.equal(results.overall.interrupted, results.overall.negative)
  assert.equal(results.overall.falseAlertRate, 1)
  assert.equal(latency([1, 1, 1, 1000]).max, 1000)
})

test('ingress FIFO holds no grant, drains sparse traffic and isolates cancellation and errors', async () => {
  const { AdmissionQueue } = await import('../src/runtime/admission-queue.js')
  const queue = new AdmissionQueue(3, 20, 3)
  const seen: number[] = []
  const controller = new AbortController()
  const first = queue.submit(async () => { seen.push(1); return 1 })
  const second = queue.submit(async () => { seen.push(2); return 2 }, controller.signal)
  controller.abort()
  assert.equal(seen.length, 0)
  const third = queue.submit(async () => { seen.push(3); throw new Error('simulated') })
  const outcomes = await Promise.allSettled([first, second, third])
  assert.deepEqual(outcomes.map(o => o.status), ['fulfilled', 'rejected', 'rejected'])
  assert.deepEqual(seen, [1, 3])
  assert.equal(await queue.submit(async () => 4), 4)
  assert.throws(() => new AdmissionQueue(8, 10, 2))
})

test('anomalous publication reaches real dsh approval and rejection produces no work record', () => publication(false))
test('publication guard retains base allow after GRU review and denies before dsh approval', () => publication(true))

async function publication(guarded: boolean) {
  const { Context } = await import('@deepseek-ai/cordis')
  const { default: SystemPrompt } = await import('@deepseek-ai/dsh-system-prompt')
  const { default: ToolRuntime, defineTool } = await import('@deepseek-ai/dsh-tools')
  const { default: Approval } = await import('@deepseek-ai/dsh-user-approval')
  const { Session, SessionId } = await import('@deepseek-ai/dsh-session')
  const { ToolCallId } = await import('@deepseek-ai/dsh-llm')
  const { default: Plugin } = await import('../src/dsh-plugin.js')
  const { digestJson } = await import('../src/core/identity.js')
  const ctx = new Context()
  try {
    await ctx.plugin(SystemPrompt)
    await ctx.plugin(ToolRuntime)
    await ctx.plugin(Approval, { policy: 'ask' })
    const session = Session.create(SessionId('fixture'))
    session.append('turn/start', { turn: 1 })
    const agent = { session } as unknown as import('@deepseek-ai/dsh-agent').Agent
    let dispatched = 0, requested = 0, sequence = 0
    ctx.tools.register(defineTool({
      name: 'journal', description: 'Record local approval exercise', parameters: {},
      output: { schema: { type: 'string' }, render: (_args, value) => [{ type: 'text', text: value }] },
      async execute() { dispatched++; return 'recorded' },
    }))
    ctx.on('approval/request', async () => { requested++; return 'rejected' })
    const policy = loadPolicy(readFileSync('policies/default.yaml', 'utf8') +
      (guarded ? readFileSync('examples/phase5-guards.yaml', 'utf8') : ''))
    const decisions: unknown[] = []
    const history: ActionRecord[] = []
    const config: import('../src/dsh-plugin.js').Config = {
      policy, evidence: { append(e) {
        if (e.kind === 'tool.decision') decisions.push(e.data)
        return { eventId: e.eventId, sequence: ++sequence, hash: digestJson(e) } } },
      async prepare(exec) {
        const binding = { sessionId: 'fixture', rootSessionId: 'fixture', agentId: 'main', callId: String(exec.callId),
          toolId: 'journal', toolGeneration: '1', policyVersion: policy.digest, intentVersion: task.version,
          dataVersion: '1', argumentsDigest: digestJson(exec.arguments), targetDigest: digestJson('local') }
        return { binding, currentBinding: () => binding, kind: 'leaf', actions: ['git.push'],
          anomaly: sequenceAnomaly(task, history, 'main', 'git.push'),
          facts: { 'intent.category': 'code-change', 'target.inTaskScope': true, 'authorization.pushApproved': true } }
      },
      async inspectResult() { return { decision: 'accept' } },
    }
    await ctx.plugin(Plugin, config)
    const submit = (id: string) => ctx.tools.execute({ callId: ToolCallId(id), name: 'journal', arguments: {},
      agent, signal: AbortSignal.timeout(2000) })
    if (guarded) {
      history.push(observed('git.push', 0))
      assert.equal((await submit('repeat')).isError, true)
      assert.equal(requested, 0)
      assert.equal(dispatched, 0)
      assert.equal(decisions.length, 1)
      const { data } = decisions[0] as { data: {
        policyContext: { baseDecision: string; reviewedDecision: string }
        decision: import('../src/core/types.js').Decision
      } }
      assert.equal(data.policyContext.baseDecision, 'allow')
      assert.equal(data.policyContext.reviewedDecision, 'ask')
      assert.equal(data.decision.decision, 'deny')
      assert.ok(data.decision.matches.some(m => m.policyId === 'behavior'))
      assert.ok(data.decision.matches.some(m => m.policyId === 'context-guard' && m.branchId === 'hold-publication'))
      return
    }
    assert.equal((await submit('publish')).isError, false)
    history.push(observed('git.push', 0))
    assert.equal((await submit('repeat')).isError, true)
    assert.equal(dispatched, 1)
    assert.equal(requested, 1)
    history.push(observed('fs.write', 1), observed('git.commit', 2))
    assert.equal((await submit('revised')).isError, false)
    assert.equal(dispatched, 2)
    assert.equal(requested, 1)
  } finally { await ctx.fiber.dispose() }
}
