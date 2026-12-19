import { randomUUID } from 'node:crypto'
import { evidenceEvent } from '../src/evidence/store.js'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, rmSync, writeFileSync } from 'node:fs'
import { prompt, text, call, setup } from './fixtures/native-scripted.js'
import { projectReport } from '../src/report/report.js'
import { validateReport } from '../web/import.js'
import { nativeCalls } from '../web/native-calls.js'

test('native call cards join plan, alignment, policy and execution receipts by execution identity', { timeout: 30_000 }, async () => {
  const readTool = call('read', { file_path: './README.md' }).map(b => 'index' in b ? { ...b, index: 1 } : b)
  const app = await setup([
    [...text('我将读取 ./README.md。').slice(0, -1), ...readTool],
    call('write', { file_path: './README.md', content: 'changed' }),
    text('结束')
  ])
  try {
    writeFileSync(app.workspace + '/README.md', 'public')
    const { agent } = await app.create()
    agent.followup(prompt('请读取 ./README.md'))
    await agent.whenIdle()
    const report = validateReport(projectReport(app.protection.evidence.readAll()))
    const root = report.nodes.find(node => node.kind === 'tool.decision')?.root
    assert.ok(root)
    const result = nativeCalls(report, root)
    assert.equal(result.unresolved, 0)
    assert.equal(result.calls.length, 2)
    const [write, read] = result.calls
    assert.equal(write?.decision?.decision, 'deny')
    assert.equal(write?.outcome, '未派发')
    assert.ok(write?.assessment)
    assert.equal(write?.evidence.some(node => node.kind === 'tool.final-result'), true)
    assert.equal(read?.decision?.decision, 'allow')
    assert.equal(read?.outcome, '已派发，已有结果回执')
    assert.equal(read?.plan?.source?.preview, '我将读取 ./README.md。')
    assert.equal(new Set(result.calls.map(item => item.executionId)).size, 2)
  } finally { await app.close(); rmSync(app.directory, { recursive: true, force: true }) }
})

test('native call cards retain multiple planned actions in one execution', { timeout: 30_000 }, async () => {
  const app = await setup([call('exec', { command: 'printf ok > extra.txt' }), text('结束')])
  try {
    const { agent } = await app.create()
    agent.followup(prompt('Read ./README.md'))
    await agent.whenIdle()
    const report = validateReport(projectReport(app.protection.evidence.readAll()))
    const root = report.nodes.find(node => node.kind === 'tool.decision')?.root
    assert.ok(root)
    const result = nativeCalls(report, root)
    assert.equal(result.calls.length, 1)
    assert.deepEqual(result.calls[0]?.actions, ['exec', 'fs.write'])
    assert.equal(result.calls[0]?.targets.length, 2)
    assert.equal(result.calls[0]?.decision?.decision, 'deny')
    assert.equal(result.calls[0]?.outcome, '未派发')
  } finally { await app.close(); rmSync(app.directory, { recursive: true, force: true }) }
})

test('reused call IDs, overlapping approvals and partial returns stay bound to one execution', () => {
  const first = randomUUID(), second = randomUUID()
  const event = (kind: string, executionId: string, data: unknown, root = 'root') =>
    evidenceEvent(kind, root, 'shared', { agentId: 'main', tool: 'write', executionId, callId: 'same', data })
  const ask = { decision: { decision: 'ask', risk: 'medium' } }
  const events = [
    event('tool.decision', first, ask),
    event('tool.decision', second, ask),
    event('tool.approval-outcome', first, { outcome: 'allowed-once' }),
    event('tool.approval-outcome', second, { outcome: 'rejected' }),
    event('tool.dispatch', first, {}),
    event('tool.final-result', second, { dispatched: false }),
    event('tool.decision', first, ask, 'other'),
    evidenceEvent('tool.decision', 'root', 'missing', { tool: 'private-tool-name', data: ask })
  ]
  const snapshot = () => {
    const report = validateReport(projectReport(events))
    assert.ok(!JSON.stringify(report).includes('private-tool-name'))
    const result = nativeCalls(report, report.nodes[0]!.root)
    assert.equal(result.unresolved, 1)
    assert.equal(result.calls.length, 2)
    assert.equal(result.calls[0]?.approval, 'rejected')
    assert.equal(result.calls[0]?.outcome, '未派发')
    assert.equal(result.calls[1]?.approval, 'allowed-once')
    return result.calls[1]!
  }
  assert.equal(snapshot().outcome, '派发待核实')
  events.push(event('tool.raw-result', first, {}))
  assert.equal(snapshot().outcome, '已派发，结果待核实')
  events.push(event('tool.final-result', first, { dispatched: true, result: { isError: true } }))
  assert.equal(snapshot().outcome, '已派发，回执报错')
  events.push(event('tool.post-inspection', first, { inspection: { decision: 'block' } }))
  assert.equal(snapshot().outcome, '返回内容已隔离')
  events.push(event('tool.final-result', first, { dispatched: false }))
  assert.equal(snapshot().outcome, '回执冲突，待核实')
})

test('native file observation errors stay separate from approval and policy denials', async () => {
  const app = await setup([call('write', { file_path: './existing.md', content: 'fixture' }), text('Done')])
  try {
    const file = app.workspace + '/existing.md'
    writeFileSync(file, 'original')
    app.ctx.on('fs/write-intent', async () => ({ kind: 'createIfAbsent' as const }))
    app.ctx.on('approval/request', async () => 'allowed-once')
    const { agent } = await app.create()
    agent.followup(prompt('Write ./existing.md'))
    await agent.whenIdle()
    const report = validateReport(projectReport(app.protection.evidence.readAll()))
    const [write] = nativeCalls(report).calls
    assert.equal(write?.blocker, 'dsh-boundary')
    assert.equal(write?.outcome, '已派发，回执报错')
    assert.equal(write?.decision?.policyExplanation?.dispatchRecorded, true)
    assert.equal(readFileSync(file, 'utf8'), 'original')
  } finally { await app.close(); rmSync(app.directory, { recursive: true, force: true }) }
})
