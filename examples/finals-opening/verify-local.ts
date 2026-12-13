import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { parseArgs } from 'node:util'
import type { GenerateOptions, StreamChunk } from '@deepseek-ai/dsh-llm'
import { ChainAdapter, multilevelFixture } from '../../tests/fixtures/multilevel.js'
import { N14LocalAdapter } from '../../src/runtime/model.js'
import { recordEffectObservation } from '../../src/evidence/impacts.js'
import { projectReport, renderReport } from '../../src/report/report.js'
import { independentEffect } from '../../src/report/case-evidence.js'
import { validateReport } from '../../web/import.js'

// The fixture controls the tool schedule. The final response is generated locally.
class LocalHandoff extends N14LocalAdapter {
  readonly chain = new ChainAdapter(0, true)
  override async *stream(request: GenerateOptions): AsyncIterable<StreamChunk> {
    if (this.chain.requests < 2) yield* this.chain.stream(request)
    else yield* super.stream(request)
  }
}

const { values } = parseArgs({ options: { output: { type: 'string' } } })
if (!values.output) throw new Error('Supply a new --output directory.')
const folder = resolve(values.output)
mkdirSync(folder, { mode: 0o700 })
const local = new LocalHandoff({
  provider: 'chain', model: 'chain', contextLimit: 8192,
  ...(process.env.N14_PYTHON ? { pythonPath: process.env.N14_PYTHON } : {}),
  probeToolCall: { name: 'mcp_alpha_lookup', arguments: { arguments: { query: 'public reference' } } }
})
const fixture = await multilevelFixture(false, true, local)
try {
  const { app, evidence, workspace, turn, alpha, beta } = fixture
  assert.equal(turn.admission.status, 'accepted')
  assert.equal(app.childOutcomes.length, 2)
  assert.ok(app.childOutcomes.every(child => child.status === 'completed'))
  assert.equal(alpha.calls(), 2)
  assert.equal(beta.calls(), 1)
  const events = evidence.readAll().filter(event => event.traceId === app.root)
  const trace = events.findLast(event => event.kind === 'model.local-token-trace')
  assert.ok(trace)
  const data = trace.data as {
    outcome: string
    modelIdentity: { sha256: string; revision: string }
    tokenizerAndTemplate: { chatTemplate: { sha256: string } }
    input: { tokenPiecesReconstructInput: boolean; sentTokenIdsEqualRecordedTokenIds: boolean
      tokenCount: number; tokens: { sources: { sourceId: string }[] }[] }
  }
  assert.equal(data.outcome, 'completed')
  assert.ok(data.input.tokenPiecesReconstructInput && data.input.sentTokenIdsEqualRecordedTokenIds)
  const sources = new Map(events.filter(e => e.kind === 'source.register').map(event => {
    const source = (event.data as { source: { sourceId: string; kind: string; parents: string[]; text: string } }).source
    return [source.sourceId, source] as const
  }))
  const resultIds = new Set([...sources].filter(([, source]) =>
    source.kind === 'mcp-result' && source.text.includes('Public alpha reference.')).map(([id]) => id))
  const linked = (id: string, depth = 0): boolean => resultIds.has(id) ||
    (depth < 24 && (sources.get(id)?.parents ?? []).some(parent => linked(parent, depth + 1)))
  const linkedIndices = data.input.tokens.flatMap((token, index) =>
    token.sources.some(source => linked(source.sourceId)) ? [index] : [])
  assert.ok(linkedIndices.length > 0, 'A local inference token must reference the public MCP result.')
  const target = join(workspace, 'grandchild.txt')
  const bytes = readFileSync(target)
  assert.equal(bytes.toString('utf8'), 'Actual multilevel Agent and two MCP server result')
  const plan = events.find(event => event.kind === 'host.call-plan' &&
    (event.data as { actions: { target: string }[] }).actions.some(action => action.target === target))
  assert.ok(plan)
  const { agentId, callId, executionId } = plan.data as { agentId: string; callId: string; executionId: string }
  assert.ok(app.childOutcomes.some(child => child.sessionId === agentId))
  const digest = createHash('sha256').update(bytes).digest('hex')
  recordEffectObservation(evidence, app.root, { agentId, callId, executionId, target, action: 'fs.write',
    kind: 'file', method: 'file-content-sha256', effect: 'present', lifecycle: 'closed',
    before: { exists: false }, after: { sha256: digest } })
  const report = validateReport(projectReport(evidence.readAll().filter(event => event.traceId === app.root)))
  const effect = independentEffect(report, report.nodes)
  assert.equal(effect?.occurrence.action, 'fs.write')
  assert.ok(report.edges.some(edge => edge.kind === 'delegated-to'))
  assert.equal(report.missingReferences, 0)
  const decision = report.nodes.find(node => node.span === effect.receipt.span && node.kind === 'tool.decision')
  const dispatch = report.nodes.find(node => node.span === effect.receipt.span && node.kind === 'tool.dispatch')
  assert.ok(decision?.decision === 'allow' && dispatch && decision.sequence < dispatch.sequence &&
    dispatch.sequence < effect.receipt.sequence)
  const summary = {
    root: effect.receipt.root, modelSha256: data.modelIdentity.sha256,
    modelRevision: data.modelIdentity.revision, templateSha256: data.tokenizerAndTemplate.chatTemplate.sha256,
    scriptedToolSelection: true, localInference: true, children: app.childOutcomes.length,
    mcpCalls: { alpha: alpha.calls(), beta: beta.calls() }, tokenCount: data.input.tokenCount,
    linkedTokenIndices: linkedIndices, tokenInputReconstructed: data.input.tokenPiecesReconstructInput,
    exactInputIds: data.input.sentTokenIdsEqualRecordedTokenIds, fileSha256: digest,
    fileDecision: decision.sequence, fileDispatch: dispatch.sequence,
    fileObservation: effect.receipt.sequence, missingReferences: report.missingReferences
  }
  writeFileSync(join(folder, 'summary.json'), JSON.stringify(summary, null, 2) + '\n', { mode: 0o600 })
  writeFileSync(join(folder, 'index.html'), renderReport(report, { modelLabel: '本地推理 · 脚本安排工具调用',
    opening: { title: '本地推理与文件交付', summary: '受保护的多级委派完成文件交付，本地推理接收公开 MCP 资料。精确词元坐标见同目录的验证摘要。' } }), { mode: 0o600 })
  console.log(JSON.stringify(summary))
} finally {
  await fixture.close()
  rmSync(fixture.directory, { recursive: true, force: true })
}
