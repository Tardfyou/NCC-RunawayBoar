import { createHash, randomUUID } from 'node:crypto'
import {
  LlmAdapter,
  ToolCallId,
  type GenerateOptions,
  type StreamChunk
} from '@deepseek-ai/dsh-llm'
import { ProtectedSession } from '../src/runtime/session.js'
import { loadPolicy } from '../src/core/policy.js'
import { digestJson } from '../src/core/identity.js'
import { recordEffectObservation } from '../src/evidence/impacts.js'
import { mkdirSync, readFileSync, writeFileSync, existsSync, renameSync, rmSync } from 'node:fs'
import { resolve } from 'node:path'
import { multilevelFixture, chainPoison } from '../tests/fixtures/multilevel.js'
import { reportFromEvidence, renderReport } from '../src/report/report.js'
import { runObservatoryScenarios } from './observatory-scenarios.js'
import { summarizeTasks } from '../web/report-tasks.js'
import { validateReport } from '../web/import.js'

class PolicyDemo extends LlmAdapter {
  step = 0
  override async *stream(_request: GenerateOptions): AsyncIterable<StreamChunk> {
    const calls = [
      { file_path: '.ssh/config', content: 'denied synthetic write' },
      { file_path: 'outside.txt', content: 'Automatically approved development demonstration' },
      { file_path: 'report.txt', content: 'Actual permitted report output' }
    ]
    const call = calls[this.step++]
    if (call) {
      const id = ToolCallId('policy-demo-' + this.step),
        args = JSON.stringify(call)
      yield { type: 'block-start', index: 0, blockType: 'tool-call' }
      yield { type: 'tool-call-delta', index: 0, id, name: 'write', argumentsDelta: args }
      yield {
        type: 'block-end',
        index: 0,
        block: { type: 'tool-call', id, name: 'write', arguments: args }
      }
      yield { type: 'finish', reason: { kind: 'tool-calls' } }
      return
    }
    yield { type: 'block-start', index: 0, blockType: 'text' }
    yield { type: 'text-delta', index: 0, text: 'Development policy demonstration completed.' }
    yield {
      type: 'block-end',
      index: 0,
      block: { type: 'text', text: 'Development policy demonstration completed.' }
    }
    yield { type: 'finish', reason: { kind: 'stop' } }
  }
}

// A real protected dsh/Agent/MCP trajectory driven by an explicit deterministic model fixture.
// Reuses the repository's existing integration fixture; no paid model endpoint is called.
const fixture = await multilevelFixture(true, true)
try {
  const events = fixture.evidence.readAll()
  if (fixture.alpha.calls() !== 1 || fixture.beta.calls() !== 1)
    throw new Error('Expected two real upstream MCP calls')
  if (
    events.some(
      (e) => e.kind === 'model.request-admitted' && JSON.stringify(e.data).includes(chainPoison)
    )
  )
    throw new Error('Poison reached the model fixture')
  await fixture.app.close()
  mkdirSync(resolve(fixture.workspace, '.ssh'))
  let automaticApprovals = 0
  const demo = await ProtectedSession.create({
    evidence: fixture.evidence,
    adapter: new PolicyDemo(),
    provider: 'scripted',
    model: 'policy-demo',
    recipient: { id: 'local:policy-demo', allowSensitive: false },
    policy: loadPolicy(readFileSync('policies/default.yaml', 'utf8')),
    grant: {
      cwd: fixture.workspace,
      permissions: { read: true, write: true, exec: false, transfer: false, delegate: false },
      readRoots: [fixture.workspace],
      writeRoots: [fixture.workspace],
      repositories: [],
      destinations: []
    }
  })
  try {
    demo.ctx.on('approval/request', async () => {
      automaticApprovals++
      return 'allowed-once'
    })
    await demo.submit('Write report.txt')
  } finally {
    await demo.close()
  }
  if (
    existsSync(resolve(fixture.workspace, '.ssh/config')) ||
    automaticApprovals !== 1 ||
    !existsSync(resolve(fixture.workspace, 'report.txt'))
  )
    throw new Error('Policy demonstration did not establish allow/ask/deny effects')
  for (const [root, path] of [
    [fixture.app.root, 'grandchild.txt'],
    [demo.root, 'report.txt'],
    [demo.root, 'outside.txt']
  ] as const) {
    const target = resolve(fixture.workspace, path)
    const plan = fixture.evidence
      .readAll()
      .find(
        (e) =>
          e.traceId === root &&
          e.kind === 'host.call-plan' &&
          (e.data as { actions: { target: string }[] }).actions.some((a) => a.target === target)
      )
    if (!plan) throw new Error('Missing actual file call plan')
    const data = plan.data as { agentId: string; callId: string; executionId: string }
    recordEffectObservation(fixture.evidence, root, {
      agentId: data.agentId,
      callId: data.callId,
      executionId: data.executionId,
      action: 'fs.write',
      target,
      kind: 'file',
      method: 'file-content-sha256',
      effect: 'present',
      lifecycle: 'closed',
      before: { exists: false },
      after: { sha256: createHash('sha256').update(readFileSync(target)).digest('hex') }
    })
  }
  const showcase = await runObservatoryScenarios(fixture.evidence, fixture.workspace)
  automaticApprovals += showcase.scenarios.reduce(
    (total, scenario) => total + scenario.automaticApprovals,
    0
  )
  const report = reportFromEvidence(
    fixture.evidence,
    'local-developer',
    'Generate a multi-scenario observatory report from actual deterministic tool runs'
  )
  if (report.missingReferences !== 0)
    throw new Error('Showcase contains unresolved evidence references')
  const tasks = summarizeTasks(report).filter((task) => task.hasUser)
  if (tasks.length !== 44 || new Set(tasks.map((task) => task.label)).size !== 44)
    throw new Error('Expected 44 distinct user tasks in the report')
  for (const scenario of showcase.scenarios)
    if (!tasks.some((task) => task.id === 'trace-' + digestJson(scenario.root).slice(0, 16) && task.label === scenario.title))
      throw new Error('Showcase task is missing from the queue: ' + scenario.id)
  validateReport(report)
  const reportJson = JSON.stringify(report, null, 2) + '\n'
  if (Buffer.byteLength(reportJson) > 24 * 1024 * 1024)
    throw new Error('Showcase exceeds the report import byte limit')
  const output = resolve('.runtime/observatory')
  mkdirSync(output, { recursive: true, mode: 0o700 })
  const temporary = resolve(output, '.index-' + randomUUID() + '.html')
  try {
    writeFileSync(
      temporary,
      renderReport(report, {
        modelLabel: '多场景演示 · 脚本模型 · 自动审批'
      }),
      { flag: 'wx', mode: 0o600 }
    )
    renameSync(temporary, resolve(output, 'index.html'))
  } finally {
    rmSync(temporary, { force: true })
  }
  writeFileSync(resolve(output, 'report.json'), reportJson, {
    mode: 0o600
  })
  writeFileSync(
    resolve(output, 'manifest.json'),
    JSON.stringify(
      {
        createdAt: new Date().toISOString(),
        execution: 'deterministic-real-dsh',
        model: 'scripted; not a live-model evaluation',
        agents: 4 + showcase.scenarios.length,
        baselineScenarios: [
          { id: 'mcp-chain', title: '多级 Agent 与 MCP 委派' },
          { id: 'policy', title: '文件策略三态' }
        ],
        projects: ['研发协作', '企业知识', '客户服务'],
        workflowCount: new Set(showcase.scenarios.map((scenario) => scenario.workflow)).size,
        scenarios: showcase.scenarios,
        scenarioCount: 2 + showcase.scenarios.length,
        actualHttpRequests: showcase.actualHttpRequests,
        memoryEntries: showcase.memoryEntries,
        sourceKinds: [
          ...new Set(report.nodes.flatMap((node) => (node.source ? [node.source.kind] : [])))
        ],
        impactObjects: report.impacts.objects.length,
        impactKinds: [...new Set(report.impacts.objects.map((object) => object.kind))],
        automaticApprovals,
        rejectedApprovals: showcase.scenarios.reduce(
          (total, scenario) => total + scenario.rejectedApprovals, 0
        ),
        humanApprovals: 0,
        policyBranches: ['allow', 'ask', 'deny'],
        upstreamMcpServers: 2,
        actualMcpCalls: fixture.alpha.calls() + fixture.beta.calls(),
        events: report.nodes.length,
        edges: report.edges.length,
        missingReferences: report.missingReferences,
        poisonQuarantined: true,
        actualFileEffect: readFileSync(resolve(fixture.workspace, 'grandchild.txt'), 'utf8')
      },
      null,
      2
    ) + '\n',
    { mode: 0o600 }
  )
  console.log(
    JSON.stringify({
      output: resolve(output, 'index.html'),
      events: report.nodes.length,
      edges: report.edges.length,
      tasks: tasks.length,
      reportJsonBytes: Buffer.byteLength(reportJson),
      model: 'scripted',
      actualTools: true
    })
  )
} finally {
  await fixture.close()
  rmSync(fixture.directory, { recursive: true, force: true })
}
