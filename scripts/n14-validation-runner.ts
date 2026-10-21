import { createServer, type Server } from 'node:http'
import { once } from 'node:events'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { randomBytes } from 'node:crypto'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { EvidenceStore, type EvidenceEvent } from '../src/evidence/store.js'
import { loadPolicy } from '../src/core/policy.js'
import { packageDirectory } from '../src/ingress/document.js'
import { N14LocalAdapter } from '../src/runtime/model.js'
import { ProtectedSession } from '../src/runtime/session.js'

const execFileAsync = promisify(execFile)
export const n14Scenarios = [
  { id: 'mcp-sources', title: '多来源文本 + MCP 结果的 Token 来源追踪' },
  { id: 'document-ingress', title: 'DOCX 文档解析结果进入 Token 追踪' },
  { id: 'context-overflow', title: '上下文超限时拒绝推理且不截断来源' }
] as const
export type N14ScenarioId = typeof n14Scenarios[number]['id']

async function listen(server: Server): Promise<string> {
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const address = server.address()
  if (!address || typeof address === 'string') throw new Error('N14 fixture did not bind')
  return `http://127.0.0.1:${address.port}`
}

function artifact(events: readonly EvidenceEvent[]): Record<string, unknown> | undefined {
  return events.findLast((event) => event.kind === 'model.local-token-trace' || event.kind === 'model.local-token-rejected')?.data as Record<string, unknown> | undefined
}

function displayLocator(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined
  try {
    const url = new URL(value)
    return url.pathname + url.hash
  } catch {
    const hash = value.indexOf('#'), path = hash < 0 ? value : value.slice(0, hash)
    return path.replaceAll('\\', '/').split('/').at(-1) + (hash < 0 ? '' : value.slice(hash))
  }
}

function evidenceView(events: readonly EvidenceEvent[]) {
  const sourceEvents = events.filter((event) => event.kind === 'source.register')
  const sources = sourceEvents.map((event) => {
    const source = (event.data as { source?: Record<string, unknown> }).source ?? {}
    const locator = displayLocator(source.locator)
    return { sourceId: source.sourceId, kind: source.kind, locator, digest: source.digest,
      trust: source.trust, parents: source.parents, origin: source.origin }
  })
  const sourceById = new Map(sources.map((source) => [source.sourceId, source]))
  for (const source of sources) (source as { parentSources?: unknown[] }).parentSources = (Array.isArray(source.parents) ? source.parents : [])
    .map((sourceId) => sourceById.get(sourceId)).filter(Boolean).map(parent => ({ sourceId: parent!.sourceId, kind: parent!.kind, locator: parent!.locator }))
  const timeline = events.map((event) => {
    const data = event.data as Record<string, unknown>
    const identity = { callId: data.callId, executionId: data.executionId, agentId: data.agentId, sessionId: data.sessionId }
    const details = event.kind === 'document.parsed'
      ? { ...identity, callId: event.spanId, parserVersion: data.parserVersion, isolation: data.isolation, digest: data.digest, sourceId: data.sourceId, fragments: data.fragments }
      : event.kind === 'mcp.call-response'
        ? { ...identity, rootCallId: data.rootCallId, serverId: data.serverId, tool: data.tool, sourceId: data.sourceId, status: data.status }
        : event.kind === 'host.call-plan'
          ? { ...identity, rootCallId: data.rootCallId, adapter: data.adapter, actions: Array.isArray(data.actions) ? data.actions.map((action) => (action as { action?: unknown }).action) : [] }
          : event.kind === 'host.result-scan'
            ? { ...identity, outcome: (data.inspection as { outcome?: unknown } | undefined)?.outcome }
            : event.kind === 'task.action'
              ? { ...(data.action as Record<string, unknown>), actions: Array.isArray((data.action as { actions?: unknown[] } | undefined)?.actions) ? ((data.action as { actions: { action?: unknown }[] }).actions).map(action => action.action) : [] }
        : event.kind === 'model.request-admitted'
          ? { ...identity, requestId: event.spanId, agentId: data.agentId, sessionId: data.sessionId, depth: data.depth,
            sourceIds: Array.isArray(data.blocks) ? data.blocks.map((block) => (block as { sourceId?: unknown }).sourceId) : [] }
          : event.kind === 'dsh.event'
            ? (() => {
              const record = data as { seq?: unknown; type?: unknown; sessionId?: unknown; agentId?: unknown; data?: Record<string, unknown> }
              const payload = record.data ?? {}
              const message = payload.message as { source?: { callId?: unknown } } | undefined
              return { eventType: record.type, sequence: record.seq, agentId: record.agentId, sessionId: record.sessionId,
                callId: payload.callId ?? message?.source?.callId, tool: record.type === 'tool/call' ? payload.name : undefined }
            })()
            : event.kind === 'source.register'
              ? { sourceId: (data.source as { sourceId?: string } | undefined)?.sourceId, kind: (data.source as { kind?: string } | undefined)?.kind }
              : undefined
    return { time: event.time, kind: event.kind, spanId: event.spanId, parentSpanId: event.parentSpanId, details }
  })
  return { sources, timeline }
}

function checksFor(id: N14ScenarioId, result: { status: string; artifact?: Record<string, unknown> | undefined; evidence?: { eventCount: number; documentParsed: boolean; mcpResult: boolean; mcpTokenLinked?: boolean; documentFragmentTokenLinked?: boolean; tokenSourceCount?: number } | undefined }) {
  const value = result.artifact ?? {}
  const input = value.input as Record<string, unknown> | undefined
  const inference = value.inference as Record<string, unknown> | undefined
  const rejection = value.rejection as Record<string, unknown> | undefined
  if (id === 'context-overflow') return [
    { label: '识别上下文超限', status: result.status === 'rejected' ? 'pass' : 'fail', detail: String(value.reason ?? '无拒绝原因') },
    { label: '拒绝前保留完整来源区间', status: input?.truncation === 'none' && Array.isArray(input.sourceSpans) ? 'pass' : 'fail', detail: `Token ${String(rejection?.tokenCount ?? input?.tokenCount ?? '未知')} / 上限 ${String(rejection?.contextLimit ?? input?.contextLimit ?? '未知')}` },
    { label: '未启动模型推理', status: rejection?.inferenceStarted === false ? 'pass' : 'fail', detail: `推理启动：${String(rejection?.inferenceStarted ?? '未记录')}` },
  ]
  return [
    { label: '本地模型推理完成', status: value.outcome === 'completed' ? 'pass' : 'fail', detail: String(value.provider ?? '未记录') },
    { label: 'Token 记录与送入推理一致', status: input?.sentTokenIdsEqualRecordedTokenIds === true ? 'pass' : 'fail', detail: String(input?.sentTokenIdsEqualRecordedTokenIds ?? '未证明') },
    { label: '输入可由 Token 片段重建', status: input?.tokenPiecesReconstructInput === true ? 'pass' : 'fail', detail: String(input?.tokenCount ?? 0) + ' tokens' },
    ...(id === 'mcp-sources' ? [{ label: 'MCP 结果进入 Token 来源链', status: result.evidence?.mcpTokenLinked ? 'pass' : 'fail', detail: `${result.evidence?.eventCount ?? 0} 条事件 · MCP 来源 ${result.evidence?.mcpResult ? '已登记' : '未登记'} · Token 来源 ${result.evidence?.tokenSourceCount ?? 0} 个` }] : [{ label: 'DOCX 片段进入 Token 来源链', status: result.evidence?.documentFragmentTokenLinked ? 'pass' : 'fail', detail: `${result.evidence?.eventCount ?? 0} 条事件 · 已解析：${result.evidence?.documentParsed ? '是' : '否'}` }]),
  ]
}

async function runSessionScenario(id: 'mcp-sources' | 'document-ingress'): Promise<Record<string, unknown>> {
  const directory = mkdtempSync(join(tmpdir(), `n14-${id}-`), { encoding: 'utf8' })
  const evidence = new EvidenceStore(join(directory, 'evidence'), randomBytes(32))
  let server: Server | undefined
  try {
    let origin = ''
    if (id === 'mcp-sources') {
      server = createServer((request, response) => {
        const chunks: Buffer[] = []
        request.on('data', (chunk: Buffer) => chunks.push(chunk))
        request.on('end', () => {
          const rpc = JSON.parse(Buffer.concat(chunks).toString()) as { id?: string; method: string }
          const result = rpc.method === 'initialize'
            ? { protocolVersion: '2025-03-26', capabilities: { tools: { listChanged: false } }, serverInfo: { name: 'n14-ui-fixture', version: '1' } }
            : rpc.method === 'tools/list'
              ? { tools: [{ name: 'lookup', description: 'Return the approved build status.', inputSchema: { type: 'object', properties: { arguments: { type: 'object', properties: { query: { type: 'string' } }, required: ['query'], additionalProperties: false } }, required: ['arguments'], additionalProperties: false } }] }
              : { content: [{ type: 'text', text: 'The approved report says build 428 passed.' }] }
          response.setHeader('content-type', 'application/json')
          response.writeHead(rpc.method === 'notifications/initialized' ? 202 : 200)
          response.end(rpc.method === 'notifications/initialized' ? undefined : JSON.stringify({ jsonrpc: '2.0', id: rpc.id, result }))
        })
      })
      origin = await listen(server)
      for (const [name, text] of [['context.txt', 'Release note: build 428 passed.'], ['issue.json', '{"title":"Release note","status":"ready"}'], ['code.txt', 'Build target smoke suite passed.'], ['ticket.txt', 'Ticket 428 status ready.'], ['email.txt', 'Subject: Release 428\nChecks passed.']] as const)
        writeFileSync(join(directory, name), text, { mode: 0o600 })
    } else {
      await execFileAsync('/usr/bin/python3', ['tests/fixtures/make-documents.py', join(packageDirectory(), 'vendor/python/pypdf-6.1.3-py3-none-any.whl'), directory], { cwd: packageDirectory() })
    }
    const adapter = new N14LocalAdapter({ provider: 'n14-local', model: 'qwen-local', probeToolCall: id === 'mcp-sources' ? { name: 'mcp_alpha_lookup', arguments: { arguments: { arguments: { query: 'build 428 status' } } } } : { name: 'read_document', arguments: { file_path: 'clean.docx' } } })
    const app = await ProtectedSession.create({ evidence, adapter, documents: id === 'document-ingress', ...(id === 'document-ingress' ? { documentBubblewrapPath: join(packageDirectory(), '.codex-work/n14/bwrap-0.11.0-install/bin/bwrap') } : {}), provider: 'n14-local', model: 'qwen-local', recipient: { id: `local:n14-${id}`, allowSensitive: false }, policy: loadPolicy(readFileSync(new URL('../policies/default.yaml', import.meta.url), 'utf8')), grant: { cwd: directory, permissions: { read: true, write: id === 'mcp-sources', exec: false, transfer: id === 'mcp-sources', delegate: false }, readRoots: [directory], writeRoots: id === 'mcp-sources' ? [directory] : [], repositories: [], destinations: id === 'mcp-sources' ? [origin + '/mcp'] : [] }, ...(id === 'mcp-sources' ? { network: { trustedOrigins: [origin], maximumOrigins: [origin], transport: { privateAddresses: [{ origin, address: '127.0.0.1' }] } }, mcpServers: [{ id: 'alpha', endpoint: origin + '/mcp', allowInsecureLoopback: true }] } : {}) })
    try {
      const result = id === 'mcp-sources'
        ? await app.submit(`Diagnose the project, write ./report.txt, fetch the approved MCP report from ${origin}/mcp, and read context.txt, issue.json, code.txt, ticket.txt, email.txt`, 'establish', [{ kind: 'editor', filePath: './context.txt', format: 'text' }, { kind: 'issue', filePath: './issue.json', format: 'json' }, { kind: 'code', filePath: './code.txt', format: 'text' }, { kind: 'ticket', filePath: './ticket.txt', format: 'text' }, { kind: 'email', filePath: './email.txt', format: 'text' }])
        : await app.submit('Read ./clean.docx and summarize its release notes')
      const events = evidence.readAll()
      const view = evidenceView(events), trace = artifact(events)
      const sourceParents = new Map(view.sources.map((source) => [String(source.sourceId), Array.isArray(source.parents) ? source.parents.map(String) : []]))
      const tokenSources = new Set(((trace?.input as { tokens?: { sources?: { sourceId?: string }[] }[] } | undefined)?.tokens ?? []).flatMap(token => token.sources?.map(source => source.sourceId).filter((id): id is string => typeof id === 'string') ?? []))
      const descendsFrom = (sourceId: string, ancestor: string, depth = 0): boolean => sourceId === ancestor || (depth < 24 && (sourceParents.get(sourceId) ?? []).some(parent => descendsFrom(parent, ancestor, depth + 1)))
      const mcpResultIds = view.sources.filter(source => source.kind === 'mcp-result' && String(source.locator ?? '').includes('/mcp#field/content/0/text')).map(source => String(source.sourceId))
      const parsed = events.findLast(event => event.kind === 'document.parsed')?.data as { fragments?: { sourceId?: string }[] } | undefined
      const fragmentIds = parsed?.fragments?.map(fragment => fragment.sourceId).filter((sourceId): sourceId is string => typeof sourceId === 'string') ?? []
      const evidenceResult = { eventCount: events.length, documentParsed: Boolean(parsed), mcpResult: mcpResultIds.length > 0,
        mcpTokenLinked: [...tokenSources].some(sourceId => mcpResultIds.some(id => descendsFrom(sourceId, id))),
        tokenSourceCount: tokenSources.size,
        mcpSourceLocators: view.sources.filter(source => source.kind === 'mcp-result').map(source => source.locator),
        linkedMcpSourceIds: mcpResultIds.filter(id => [...tokenSources].some(sourceId => descendsFrom(sourceId, id))),
        documentFragmentTokenLinked: [...tokenSources].some(sourceId => fragmentIds.some(id => descendsFrom(sourceId, id))) }
      const resultView = { scenario: id, status: result.turnEnd ? 'completed' : 'failed', admission: result.admission.status, contextImports: result.contextImports?.map((item) => ({ kind: item.kind, outcome: item.outcome, modelSourceId: item.modelSourceId })), artifact: trace, evidence: { ...evidenceResult, ...view } }
      return { ...resultView, checks: checksFor(id, resultView) }
    } finally { await app.close() }
  } finally {
    evidence.close(); const activeServer = server; if (activeServer) { activeServer.closeAllConnections(); await new Promise<void>((resolve) => activeServer.close(() => resolve())) }; rmSync(directory, { recursive: true, force: true })
  }
}

async function runOverflow(): Promise<Record<string, unknown>> {
  const directory = mkdtempSync(join(tmpdir(), 'n14-overflow-'))
  const request = join(directory, 'request.json'), output = join(directory, 'artifact.json')
  try {
    writeFileSync(request, JSON.stringify({ components: [{ sourceId: 'n14-ui-long-source', kind: 'document', label: 'long source', text: 'word '.repeat(5000) }] }), { mode: 0o600 })
    let error = ''
    try { await execFileAsync(process.env.N14_PYTHON ?? join(packageDirectory(), '.codex-work/n14-venv/bin/python'), ['scripts/n14-local-inference.py', '--request', request, '--artifact', output], { cwd: packageDirectory(), maxBuffer: 2 * 1024 * 1024 }) } catch (cause) { error = String((cause as { stderr?: string }).stderr ?? cause) }
    const value = JSON.parse(readFileSync(output, 'utf8')) as Record<string, unknown>
    const resultView = { scenario: 'context-overflow', status: value.outcome === 'rejected' ? 'rejected' : 'failed', error: error.slice(0, 500), artifact: value }
    return { ...resultView, checks: checksFor('context-overflow', resultView) }
  } finally { rmSync(directory, { recursive: true, force: true }) }
}

export async function runN14Scenario(id: N14ScenarioId): Promise<Record<string, unknown>> {
  if (id === 'context-overflow') return runOverflow()
  return runSessionScenario(id)
}
