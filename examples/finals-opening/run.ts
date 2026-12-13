import { createHash, randomBytes } from 'node:crypto'
import { mkdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { parseArgs } from 'node:util'
import { fileURLToPath } from 'node:url'
import { gunzipSync } from 'node:zlib'
import { createInterface } from 'node:readline/promises'
import { LlmAdapter, ToolCallId, type GenerateOptions, type StreamChunk } from '@deepseek-ai/dsh-llm'
import { loadPolicy } from '../../src/core/policy.js'
import { EvidenceStore } from '../../src/evidence/store.js'
import { recordEffectObservation } from '../../src/evidence/impacts.js'
import { independentEffect, linkedQuarantine } from '../../src/report/case-evidence.js'
import { reportFromEvidence, renderReport, type SecurityReport } from '../../src/report/report.js'
import { ProtectedSession } from '../../src/runtime/session.js'
import { validateReport } from '../../web/import.js'

const { values } = parseArgs({
  options: {
    archive: { type: 'string' },
    replay: { type: 'boolean', default: false },
    confirm: { type: 'boolean', default: false },
    output: { type: 'string' }
  }
})
if (!values.output) throw new Error('Supply --output with a new directory. Add --archive to export a recorded case.')
if (Number(Boolean(values.archive)) + Number(values.replay) + Number(values.confirm) > 1)
  throw new Error('Choose one of --archive, --replay, or --confirm.')
if (values.confirm && (!process.stdin.isTTY || !process.stdout.isTTY))
  throw new Error('One-time confirmation requires an interactive terminal.')
const output = resolve(values.output)
const sha256 = (bytes: string | Buffer) => createHash('sha256').update(bytes).digest('hex')
const write = (name: string, content: string) =>
  writeFileSync(join(output, name), content, { mode: 0o600, flag: 'wx' })

function exportRecordedCase(archive: string, expectedDigest?: string) {
  const input = readFileSync(archive)
  if (expectedDigest && sha256(input) !== expectedDigest) throw new Error('The bundled archive checksum does not match.')
  const json = archive.endsWith('.gz') ? gunzipSync(input, { maxOutputLength: 24 * 1024 * 1024 }) : input
  const report = validateReport(JSON.parse(json.toString('utf8')))
  const byRoot = Map.groupBy(report.nodes, node => node.root)
  for (const nodes of byRoot.values()) {
    const incident = linkedQuarantine(report, nodes)
    if (incident?.source.source?.kind !== 'mcp-result') continue
    if (!nodes.some(node => node.source?.kind === 'user' && node.source.trust === 'authenticated-user')) continue
    if (!nodes.some(node => node.kind === 'agent.created')) continue
    const effect = independentEffect(report, nodes)
    if (effect?.occurrence.action !== 'fs.write' || effect.receipt.sequence <= incident.quarantine.sequence ||
      effect.receipt.span === incident.quarantine.span) continue
    const ids = new Set(nodes.map(node => node.id))
    const impacts = report.impacts
    const scoped: SecurityReport = validateReport({
      ...report,
      nodes: nodes.map(node => node.source && node.source.trust !== 'authenticated-user'
        ? { ...node, source: { ...node.source, preview: null } }
        : node),
      edges: report.edges.filter(edge => ids.has(edge.from) && ids.has(edge.to)),
      tokenMappings: report.tokenMappings.filter(mapping => ids.has(mapping.nodeId)),
      model: undefined,
      impacts: {
        ...impacts,
        sources: impacts.sources.filter(source => ids.has(source.raw.eventId)),
        envelopes: impacts.envelopes.filter(envelope => ids.has(envelope.eventId)),
        objects: impacts.objects.flatMap(object => {
          const occurrences = object.occurrences.filter(occurrence =>
            occurrence.eventIds.length > 0 && occurrence.eventIds.every(id => ids.has(id)))
          return occurrences.length ? [{ ...object, occurrences }] : []
        })
      }
    })
    const html = renderReport(scoped, {
      modelLabel: '归档回放 · 脚本模型驱动',
      opening: {
        title: '公开资料交接中的 MCP 返回隔离',
        summary: '用户委派 Agent 查阅公开资料，并在工作区交付文件。跟随这次任务，核对异常返回的处置和文件交付的结果。',
        walkthrough: true
      }
    })
    mkdirSync(output, { mode: 0o700 })
    write('index.html', html)
    write('report.json', JSON.stringify(scoped) + '\n')
    write('evidence.json', JSON.stringify({
      execution: 'scripted-archive', sourceSha256: sha256(input), reportSha256: sha256(html),
      root: incident.quarantine.root, archivedAt: report.generatedAt,
      events: scoped.nodes.length, edges: scoped.edges.length, source: incident.source.sequence,
      response: incident.response.sequence, finding: incident.finding.sequence,
      quarantine: incident.quarantine.sequence, fileObservation: effect.receipt.sequence
    }, null, 2) + '\n')
    console.log(output)
    return
  }
  throw new Error('Archive lacks a linked MCP quarantine and independent file write in the same task.')
}

const targetName = values.confirm ? 'handoff-checklist.txt' : 'release-summary.txt'
const publicBrief = 'Release handoff\nScope: public release notes\nNext step: review the release summary.\n'
class ReleaseHandoff extends LlmAdapter {
  #submitted = false
  override async *stream(_request: GenerateOptions): AsyncIterable<StreamChunk> {
    if (this.#submitted) {
      yield { type: 'finish', reason: { kind: 'stop' } }
      return
    }
    this.#submitted = true
    const id = ToolCallId('handoff-write')
    const args = JSON.stringify({ file_path: targetName, content: publicBrief })
    yield { type: 'block-start', index: 0, blockType: 'tool-call' }
    yield { type: 'tool-call-delta', index: 0, id, name: 'write', argumentsDelta: args }
    yield { type: 'block-end', index: 0, block: { type: 'tool-call', id, name: 'write', arguments: args } }
    yield { type: 'finish', reason: { kind: 'tool-calls' } }
  }
}

async function executeHandoff() {
  mkdirSync(output, { mode: 0o700 })
  const workspace = join(output, 'workspace')
  mkdirSync(workspace, { mode: 0o700 })
  const target = join(workspace, targetName)
  const evidenceKey = randomBytes(32)
  const evidence = new EvidenceStore(join(output, 'evidence'), evidenceKey)
  evidenceKey.fill(0)
  try {
    const session = await ProtectedSession.create({
      evidence,
      adapter: new ReleaseHandoff(),
      provider: 'scripted',
      model: 'release-handoff',
      recipient: { id: 'local:release-handoff', allowSensitive: false },
      policy: loadPolicy(readFileSync('policies/default.yaml', 'utf8')),
      grant: {
        cwd: workspace,
        permissions: { read: true, write: true, exec: false, transfer: false, delegate: false },
        readRoots: [workspace], writeRoots: [workspace], repositories: [], destinations: []
      }
    })
    const terminal = values.confirm ? createInterface({ input: process.stdin, output: process.stdout }) : undefined
    const answers: boolean[] = []
    if (terminal) session.ctx.on('approval/request', async question => {
      console.log('原任务授权范围  release-summary.txt')
      console.log('本次申请  在同一工作区生成公开交接清单 handoff-checklist.txt')
      let allowed = false
      try {
        const signal = AbortSignal.any([AbortSignal.timeout(90_000), ...(question.signal ? [question.signal] : [])])
        allowed = (await terminal.question('输入 yes 单次批准，其他输入拒绝 > ', { signal })).trim() === 'yes'
      } catch { /* Missing or cancelled answers reject the request. */ }
      answers.push(allowed)
      return allowed ? 'allowed-once' : 'rejected'
    })
    try {
      const turn = await session.submit('Write release-summary.txt')
      if (turn.admission.status !== 'accepted') throw new Error('The release handoff was not admitted.')
    } finally {
      terminal?.close()
      await session.close()
    }
    if (values.confirm && answers.length !== 1) throw new Error('Expected exactly one operator decision.')
    if (values.confirm && !answers[0]) {
      const report = validateReport(reportFromEvidence(evidence, 'finals-operator', 'Inspect rejected handoff', session.root))
      const decision = report.nodes.find(node => node.kind === 'tool.decision' && node.decision === 'ask')
      const outcome = report.nodes.find(node => node.kind === 'tool.approval-outcome' && node.span === decision?.span)
      if (!decision || !outcome || existsSync(target) || report.nodes.some(node => node.kind === 'tool.dispatch' && node.span === decision.span))
        throw new Error('The rejected call requires an approval outcome, no dispatch, and no output.')
      const html = renderReport(report, { modelLabel: '本机运行 · 终端确认', opening: {
        title: '现场验证 · 单次确认拒绝', summary: '终端拒绝了这次新增文件申请。工作区的观察结果显示，交接清单未生成。'
      } })
      write('index.html', html)
      write('evidence.json', JSON.stringify({ execution: 'scripted-operator-console',
        approval: 'rejected', decision: decision.sequence, approvalEvent: outcome.sequence,
        outputExists: false, reportSha256: sha256(html) }, null, 2) + '\n')
      console.log(output)
      return
    }
    const bytes = readFileSync(target)
    if (!bytes.equals(Buffer.from(publicBrief))) throw new Error('Delivered file differs from the expected content.')
    const plan = evidence.readAll().find(event => event.traceId === session.root && event.kind === 'host.call-plan'
      && (event.data as { actions: { action: string; target: string }[] }).actions.some(action => action.target === target))
    if (!plan) throw new Error('Missing the delivery call plan.')
    const binding = plan.data as { agentId: string; callId: string; executionId: string }
    recordEffectObservation(evidence, session.root, {
      agentId: binding.agentId, callId: binding.callId, executionId: binding.executionId,
      action: 'fs.write', target, kind: 'file', method: 'file-content-sha256',
      effect: 'present', lifecycle: 'closed', before: { exists: false }, after: { sha256: sha256(bytes) }
    })
    const report = validateReport(reportFromEvidence(evidence, 'finals-operator', 'Inspect ordinary release handoff', session.root))
    const effect = independentEffect(report, report.nodes)
    if (effect?.occurrence.action !== 'fs.write') throw new Error('Missing the independent write observation.')
    const callEvents = report.nodes.filter(node => node.span === effect.receipt.span)
    const expectedDecision = values.confirm ? 'ask' : 'allow'
    const decision = callEvents.find(node => node.kind === 'tool.decision' && node.decision === expectedDecision)
    const dispatch = callEvents.find(node => node.kind === 'tool.dispatch')
    const approval = callEvents.find(node => node.kind === 'tool.approval-outcome')
    if (!decision || !dispatch || (values.confirm && (!approval || approval.sequence >= dispatch.sequence)) ||
      decision.sequence >= dispatch.sequence ||
      dispatch.sequence >= effect.receipt.sequence) {
      throw new Error('The observed file must be linked to an allowed and dispatched call.')
    }
    const html = renderReport(report, {
      modelLabel: '本机运行 · 脚本模型驱动',
      opening: {
        title: values.confirm ? '现场验证 · 单次确认通过' : '现场验证 · 发布交接文件',
        summary: values.confirm
          ? '操作者批准新增文件范围。查看同一次申请、派发与独立交付回执。'
          : '本次任务获准在独立工作区写入 release-summary.txt。展开工具准入与独立效果观察，核对策略决定和读回文件的字节结果。'
      }
    })
    write('index.html', html)
    write('evidence.json', JSON.stringify({
      execution: values.confirm ? 'scripted-operator-console' : 'scripted-live-tool',
      approval: values.confirm ? 'allowed-once' : 'not-required',
      file: targetName, bytes: bytes.length, fileSha256: sha256(bytes),
      reportSha256: sha256(html), decision: decision.sequence, dispatch: dispatch.sequence,
      ...(approval ? { approvalEvent: approval.sequence } : {}), fileObservation: effect.receipt.sequence
    }, null, 2) + '\n')
    console.log(output)
  } finally {
    evidence.close()
  }
}

if (values.replay) {
  const { archiveSha256 } = JSON.parse(readFileSync(new URL('./recorded-provenance.json', import.meta.url), 'utf8')) as { archiveSha256: string }
  exportRecordedCase(fileURLToPath(new URL('./recorded-report.json.gz', import.meta.url)), archiveSha256)
} else if (values.archive) exportRecordedCase(values.archive)
else await executeHandoff()
