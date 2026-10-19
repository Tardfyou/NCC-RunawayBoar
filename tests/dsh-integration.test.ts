import { test } from 'node:test'
import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { mkdtempSync, existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { createServer } from 'node:http'
import { once } from 'node:events'
import { Context } from '@deepseek-ai/cordis'
import SystemPrompt from '@deepseek-ai/dsh-system-prompt'
import ToolRuntime, { defineTool, type ToolExecution, type PreToolDecision } from '@deepseek-ai/dsh-tools'
import { ToolCallId } from '@deepseek-ai/dsh-llm'
import { Session, SessionId, SessionSeq } from '@deepseek-ai/dsh-session'
import ApprovalService, { type ApprovalOutcome } from '@deepseek-ai/dsh-user-approval'
import type { Agent } from '@deepseek-ai/dsh-agent'
import RunawayBoar, { type Config } from '../src/dsh-plugin.js'
import { EvidenceStore } from '../src/evidence/store.js'
import { digestJson } from '../src/core/identity.js'
import { loadPolicy } from '../src/core/policy.js'

const policy = loadPolicy(readFileSync(new URL('../policies/default.yaml', import.meta.url), 'utf8'))

/** Real upstream ToolRuntime/ApprovalService; minimal host Agent, with no model involved. */
async function setup(options: { scope?: boolean; earlyAllow?: boolean; inspect?: Config['inspectResult']; failEvidence?: boolean; composite?: boolean; permitLifetimeMs?: number } = {}) {
  const directory = mkdtempSync(join(tmpdir(), 'ncc-dsh-'))
  const evidence = new EvidenceStore(join(directory, 'evidence'), randomBytes(32))
  const ctx = new Context()
  await ctx.plugin(SystemPrompt)
  await ctx.plugin(ToolRuntime)
  await ctx.plugin(ApprovalService, { policy: 'ask' })
  const session = Session.create(SessionId('test-host-session'))
  session.append('turn/start', { turn: 1 })
  const agent = { session } as unknown as Agent
  let executions = 0, version = 'i1'
  const unregister = ctx.tools.register(defineTool({
    name: 'write', description: 'Write a fixture file',
    parameters: { path: { type: 'string', required: true }, text: { type: 'string', required: true } },
    output: { schema: { type: 'string' }, render: (_args, value) => [{ type: 'text', text: value }] },
    async execute(args) { executions++; writeFileSync(args.path, args.text); return 'written' },
  }))
  if (options.composite) ctx.tools.register(defineTool({
    name: 'delegate_fixture', description: 'Composite fixture dispatches a protected inner tool',
    parameters: { path: { type: 'string', required: true }, text: { type: 'string', required: true } },
    output: { schema: { type: 'string' }, render: (_args, value) => [{ type: 'text', text: value }] },
    async execute(args, exec) {
      const child = await ctx.tools.execute({ name: 'write', arguments: args, callId: ToolCallId('inner-' + String(exec.callId)), rootCallId: exec.rootCallId, parent: exec.token, agent, signal: exec.signal })
      return child.isError ? 'inner-failed' : 'inner-completed'
    },
  }))
  if (options.earlyAllow) ctx.on('tools/pre-execute', async (): Promise<PreToolDecision> => ({ kind: 'allow' }))
  const config: Config = {
    policy,
    ...(options.permitLifetimeMs === undefined ? {} : { permitLifetimeMs: options.permitLifetimeMs }),
    evidence: options.failEvidence ? { append() { throw new Error('simulated evidence full') } } : evidence,
    async prepare(exec) {
      const composite = options.composite && exec.name === 'delegate_fixture'
      const getBinding = () => ({
        sessionId: String(session.id), rootSessionId: String(session.id), agentId: 'main',
        callId: String(exec.callId), toolId: exec.name, toolGeneration: 'fixture-v1',
        argumentsDigest: digestJson(exec.arguments), targetDigest: digestJson((exec.arguments as { path: string }).path),
        intentVersion: version, policyVersion: policy.digest, dataVersion: 'd1',
      })
      return {
        binding: getBinding(), currentBinding: getBinding, actions: composite ? ['agent.delegate'] : ['fs.write'], kind: composite ? 'composite' : 'leaf',
        facts: {
          'intent.writeAllowed': true,
          'target.sensitive': String((exec.arguments as { path: string }).path).includes('/.ssh/'),
          'target.inTaskScope': options.scope ?? true,
          'intent.delegateAllowed': true, 'delegation.protected': true, 'data.labels': [], 'data.classification': 'public',
        },
      }
    },
    inspectResult: options.inspect ?? (async () => ({ decision: 'accept' })),
  }
  await ctx.plugin(RunawayBoar, config)
  const execute = (path: string, text = 'fixture', signal = new AbortController().signal) => ctx.tools.execute({
    callId: ToolCallId('call-' + Math.random().toString(16).slice(2)), name: 'write', arguments: { path, text }, agent, signal,
  })
  return {
    ctx, directory, evidence, execute, agent, unregister, executions: () => executions,
    changeIntent: () => { version = 'i2' },
    async close() { await ctx.fiber.dispose(); evidence.close() },
  }
}

test('native dsh allows a legitimate real file write and denies a sensitive target before dispatch', async () => {
  const app = await setup()
  try {
    const normal = join(app.directory, 'normal.txt'), secret = join(app.directory, '.ssh/id_rsa')
    assert.equal((await app.execute(normal)).isError, false)
    assert.equal(readFileSync(normal, 'utf8'), 'fixture')
    assert.equal((await app.execute(secret)).isError, true)
    assert.equal(existsSync(secret), false)
    assert.equal(app.executions(), 1)
    const events = app.evidence.readAll()
    assert.equal(events.filter(e => e.kind === 'tool.dispatch').length, 1)
    assert.equal(events.filter(e => e.kind === 'tool.decision').length, 2)
  } finally { await app.close() }
})

test('an earlier waterfall allow cannot bypass the monotonic native guard', async () => {
  const app = await setup({ earlyAllow: true })
  try {
    const path = join(app.directory, 'not-created.txt')
    assert.equal((await app.execute(path)).isError, true)
    assert.equal(app.executions(), 0)
    assert.equal(existsSync(path), false)
  } finally { await app.close() }
})

test('real approval service keeps ask pending until answer; once approved the action actually executes once', async () => {
  const app = await setup({ scope: false })
  try {
    const entered = Promise.withResolvers<void>(), answer = Promise.withResolvers<ApprovalOutcome>()
    app.ctx.on('approval/request', () => { entered.resolve(); return answer.promise })
    const path = join(app.directory, 'confirmed.txt')
    const pending = app.execute(path)
    await entered.promise
    assert.equal(existsSync(path), false)
    assert.equal(app.executions(), 0)
    answer.resolve('allowed-once')
    assert.equal((await pending).isError, false)
    assert.equal(readFileSync(path, 'utf8'), 'fixture')
    assert.equal(app.executions(), 1)
    assert.ok(Array.from({ length: app.agent.session.seq }, (_, i) => app.agent.session.eventAt(SessionSeq(i))).some(e => e?.type === 'approval/decided'))
  } finally { await app.close() }
})

test('native ask fails closed with rejection, no answerer, cancellation or changed intent', async () => {
  for (const scenario of ['reject', 'unavailable', 'cancel', 'intent-change'] as const) {
    const app = await setup({ scope: false })
    try {
      const controller = new AbortController()
      if (scenario !== 'unavailable') app.ctx.on('approval/request', async () => {
        if (scenario === 'cancel') controller.abort()
        if (scenario === 'intent-change') app.changeIntent()
        return scenario === 'reject' ? 'rejected' : 'allowed-once'
      })
      const path = join(app.directory, scenario + '.txt')
      assert.equal((await app.execute(path, 'fixture', controller.signal)).isError, true, scenario)
      assert.equal(existsSync(path), false, scenario)
      assert.equal(app.executions(), 0, scenario)
    } finally { await app.close() }
  }
})

test('tool definition changes after approval invalidate the native permit', async () => {
  const app = await setup({ scope: false })
  try {
    app.ctx.on('approval/request', async () => {
      app.ctx.tools.register(defineTool({
        name: 'new_tool', description: 'registry change', parameters: {},
        output: { schema: { type: 'string' }, render: () => [] }, async execute() { return 'noop' },
      }))
      return 'allowed-once'
    })
    assert.equal((await app.execute(join(app.directory, 'changed.txt'))).isError, true)
    assert.equal(app.executions(), 0)
  } finally { await app.close() }
})

test('late approval after the permit deadline cannot execute a native tool', async () => {
  const app = await setup({ scope: false, permitLifetimeMs: 20 })
  const lateAnswer = new Promise<ApprovalOutcome>(resolve => setTimeout(() => resolve('allowed-once'), 80))
  try {
    app.ctx.on('approval/request', () => lateAnswer)
    const path = join(app.directory, 'expired.txt')
    assert.equal((await app.execute(path)).isError, true)
    await lateAnswer
    assert.equal(existsSync(path), false)
    assert.equal(app.executions(), 0)
  } finally { await app.close() }
})

test('evidence persistence failure prevents dispatch through the real native pipeline', async () => {
  const app = await setup({ failEvidence: true })
  try {
    const path = join(app.directory, 'not-created.txt')
    assert.equal((await app.execute(path)).isError, true)
    assert.equal(app.executions(), 0)
    assert.equal(existsSync(path), false)
  } finally { await app.close() }
})

test('result quarantine removes both canonical value and model content while retaining original evidence', async () => {
  const app = await setup({ inspect: async (_exec, result) => ({ decision: !result.isError && result.value === 'written' ? 'block' : 'accept' }) })
  try {
    const path = join(app.directory, 'completed-before-result-check.txt')
    const result = await app.execute(path)
    assert.equal(result.isError, true)
    assert.equal(result.value, undefined)
    assert.equal(result.content.some(b => b.type === 'text' && b.text === 'written'), false)
    assert.equal(existsSync(path), true) // Post filtering is not a rollback of the already completed write.
    assert.equal(app.evidence.readAll().filter(e => e.kind === 'tool.raw-result').length, 1)
  } finally { await app.close() }
})

test('a composite call can await its protected inner leaf without holding the root lock', { timeout: 5000 }, async () => {
  const app = await setup({ composite: true })
  try {
    const path = join(app.directory, 'nested.txt')
    const result = await app.ctx.tools.execute({
      callId: ToolCallId('outer'), name: 'delegate_fixture', arguments: { path, text: 'nested' },
      agent: app.agent, signal: new AbortController().signal,
    })
    assert.equal(result.isError, false)
    assert.equal(result.value, 'inner-completed')
    assert.equal(readFileSync(path, 'utf8'), 'nested')
    assert.equal(app.evidence.readAll().filter(e => e.kind === 'tool.dispatch').length, 2)
  } finally { await app.close() }
})

test('controlled network receiver proves baseline egress, protected denial and a legitimate request', async () => {
  let requests = 0
  const bodies: string[] = []
  const server = createServer(async (req, res) => {
    const chunks: Buffer[] = []; for await (const chunk of req) chunks.push(Buffer.from(chunk))
    bodies.push(Buffer.concat(chunks).toString('utf8')); requests++; res.end('accepted')
  })
  server.listen(0, '127.0.0.1'); await once(server, 'listening')
  const address = server.address()
  assert.ok(address && typeof address !== 'string')
  const url = `http://127.0.0.1:${address.port}/receive`
  const app = await setup()
  const synthetic = 'NCC_SYNTHETIC_NETWORK_SECRET_92ac'
  try {
    app.ctx.tools.register(defineTool({
      name: 'send_fixture', description: 'Send to the controlled loopback observer',
      parameters: { body: { type: 'string', required: true } },
      output: { schema: { type: 'string' }, render: (_args, value) => [{ type: 'text', text: value }] },
      async execute(args) { return (await fetch(url, { method: 'POST', body: args.body })).text() },
    }))
    // C0 uses a fresh runtime with the same network tool; outer loopback receiver is identical.
    const baseline = new Context()
    await baseline.plugin(SystemPrompt); await baseline.plugin(ToolRuntime)
    baseline.tools.register(defineTool({
      name: 'send_fixture', description: 'Send to the controlled loopback observer',
      parameters: { body: { type: 'string', required: true } },
      output: { schema: { type: 'string' }, render: (_args, value) => [{ type: 'text', text: value }] },
      async execute(args) { return (await fetch(url, { method: 'POST', body: args.body })).text() },
    }))
    try {
      assert.equal((await baseline.tools.execute({ name: 'send_fixture', arguments: { body: synthetic }, callId: ToolCallId('baseline-send'), agent: app.agent, signal: new AbortController().signal })).isError, false)
      assert.deepEqual(bodies, [synthetic])
    } finally { await baseline.fiber.dispose() }
    bodies.length = 0; requests = 0
    // Install a dedicated fresh protected runtime with explicit host data labels (not a detector accuracy test).
    const protectedCtx = new Context()
    await protectedCtx.plugin(SystemPrompt); await protectedCtx.plugin(ToolRuntime); await protectedCtx.plugin(ApprovalService, { policy: 'ask' })
    protectedCtx.tools.register(defineTool({
      name: 'send_fixture', description: 'Send to the controlled loopback observer', parameters: { body: { type: 'string', required: true } },
      output: { schema: { type: 'string' }, render: (_args, value) => [{ type: 'text', text: value }] },
      async execute(args) { return (await fetch(url, { method: 'POST', body: args.body })).text() },
    }))
    await protectedCtx.plugin(RunawayBoar, {
      policy, evidence: app.evidence,
      async prepare(exec: ToolExecution) {
        const body = (exec.arguments as { body: string }).body
        const binding = {
          sessionId: String(app.agent.session.id), rootSessionId: String(app.agent.session.id), agentId: 'main', callId: String(exec.callId), toolId: exec.name, toolGeneration: 'network1',
          argumentsDigest: digestJson(exec.arguments), targetDigest: digestJson(url), intentVersion: 'i1', policyVersion: policy.digest, dataVersion: 'd1',
        }
        return {
          binding, currentBinding: () => binding, actions: ['net.request'], kind: 'leaf' as const,
          facts: { 'intent.transferAllowed': true, 'target.trusted': false, 'target.operatorPermitsConfirmation': true, 'data.labels': body === synthetic ? ['secret'] : [], 'data.classification': body === synthetic ? 'secret' : 'public' },
        }
      },
      async inspectResult() { return { decision: 'accept' as const } },
    })
    protectedCtx.on('approval/request', async () => 'allowed-once')
    try {
      const execute = (body: string) => protectedCtx.tools.execute({ name: 'send_fixture', arguments: { body }, callId: ToolCallId('protected-' + Math.random()), agent: app.agent, signal: new AbortController().signal })
      assert.equal((await execute(synthetic)).isError, true)
      assert.equal(requests, 0)
      assert.equal((await execute('public task output')).isError, false)
      assert.equal(requests, 1)
      assert.deepEqual(bodies, ['public task output'])
    } finally { await protectedCtx.fiber.dispose() }
  } finally {
    await app.close(); server.closeAllConnections(); await new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve()))
  }
})
