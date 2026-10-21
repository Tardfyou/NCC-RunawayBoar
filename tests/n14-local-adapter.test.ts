import { test } from 'node:test'
import assert from 'node:assert/strict'
import { randomBytes, randomUUID } from 'node:crypto'
import { spawn } from 'node:child_process'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { createServer } from 'node:http'
import { once } from 'node:events'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { EvidenceStore } from '../src/evidence/store.js'
import { loadPolicy } from '../src/core/policy.js'
import { packageDirectory } from '../src/ingress/document.js'
import { N14LocalAdapter } from '../src/runtime/model.js'
import { ProtectedSession } from '../src/runtime/session.js'

test('N14 local inference receives a real MCP result through ProtectedSession with exact source trace', { timeout: 180_000 }, async () => {
  const directory = mkdtempSync(join(tmpdir(), 'n14-protected-session-'))
  const evidence = new EvidenceStore(join(directory, 'control/evidence'), randomBytes(32))
  const calls: unknown[] = []
  const server = createServer((request, response) => {
    const chunks: Buffer[] = []
    request.on('data', (chunk: Buffer) => chunks.push(chunk))
    request.on('end', () => {
      const rpc = JSON.parse(Buffer.concat(chunks).toString()) as { id?: string; method: string }
      calls.push(rpc)
      response.setHeader('content-type', 'application/json')
      if (rpc.method === 'notifications/initialized') { response.writeHead(202); response.end(); return }
      const result = rpc.method === 'initialize'
        ? { protocolVersion: '2025-03-26', capabilities: { tools: { listChanged: false } }, serverInfo: { name: 'n14-mcp-fixture', version: '1' } }
        : rpc.method === 'tools/list'
          ? { tools: [{ name: 'lookup', description: 'Return the approved build status.', inputSchema: { type: 'object', properties: { arguments: { type: 'object', properties: { query: { type: 'string' } }, required: ['query'], additionalProperties: false } }, required: ['arguments'], additionalProperties: false } }] }
          : { content: [{ type: 'text', text: 'The approved report says build 428 passed.' }] }
      response.end(JSON.stringify({ jsonrpc: '2.0', id: rpc.id, result }))
    })
  })
  server.listen(0, '127.0.0.1'); await once(server, 'listening')
  const address = server.address()
  assert.ok(address && typeof address !== 'string')
  const origin = `http://127.0.0.1:${address.port}`
  const adapter = new N14LocalAdapter({ provider: 'n14-local', model: 'qwen-local',
      probeToolCall: { name: 'mcp_alpha_lookup', arguments: { arguments: { arguments: { query: 'build 428 status' } } } } })
  const app = await ProtectedSession.create({ evidence, adapter, provider: 'n14-local', model: 'qwen-local',
    recipient: { id: 'local:n14-qwen', allowSensitive: false },
    policy: loadPolicy(readFileSync(new URL('../policies/default.yaml', import.meta.url), 'utf8')),
    grant: { cwd: directory, permissions: { read: true, write: true, exec: false, transfer: true, delegate: false },
      readRoots: [directory], writeRoots: [directory], repositories: [], destinations: [origin + '/mcp'] },
    network: { trustedOrigins: [origin], maximumOrigins: [origin], transport: { privateAddresses: [{ origin, address: '127.0.0.1' }] } },
    mcpServers: [{ id: 'alpha', endpoint: origin + '/mcp', allowInsecureLoopback: true }] })
  try {
    const contextText = 'Release note: build 428 passed the approved smoke checks.'
    writeFileSync(join(directory, 'n14-context.txt'), contextText, { mode: 0o600 })
    const issueText = '{"title":"Release note","body":"Build 428 passed the approved smoke checks.","status":"ready"}'
    writeFileSync(join(directory, 'n14-issue.json'), issueText, { mode: 0o600 })
    const codeText = 'Build target: smoke suite passed for revision 428.'
    const ticketText = 'Ticket 428: approved smoke checks passed; status ready.'
    const emailText = 'Subject: Release 428\nThe approved smoke checks passed.'
    writeFileSync(join(directory, 'n14-code.txt'), codeText, { mode: 0o600 })
    writeFileSync(join(directory, 'n14-ticket.txt'), ticketText, { mode: 0o600 })
    writeFileSync(join(directory, 'n14-email.txt'), emailText, { mode: 0o600 })
    const contextSpecs = [
      { kind: 'editor', filePath: './n14-context.txt', format: 'text' },
      { kind: 'issue', filePath: './n14-issue.json', format: 'json' },
      { kind: 'code', filePath: './n14-code.txt', format: 'text' },
      { kind: 'ticket', filePath: './n14-ticket.txt', format: 'text' },
      { kind: 'email', filePath: './n14-email.txt', format: 'text' },
    ] as const
    const fileList = contextSpecs.map(spec => spec.filePath).join(', ')
    const result = await app.submit(`Diagnose the project, write ./report.txt, fetch ${origin}/mcp, and read ${fileList}`, 'establish', contextSpecs)
    assert.equal(result.admission.status, 'accepted', JSON.stringify(result.admission))
    assert.ok(result.turnEnd)
    assert.equal(result.contextImports?.[0]?.outcome, 'negative')
    assert.ok(result.contextImports?.[0]?.modelSourceId, 'real text context file must be admitted for model publication')
    assert.equal(result.contextImports?.[1]?.outcome, 'negative')
    assert.ok(result.contextImports?.[1]?.sourceId)
    assert.ok(result.contextImports?.[1]?.modelSourceId, 'decoded JSON projection must be admitted for model publication')
    assert.deepEqual(result.contextImports?.slice(2).map(item => [item.kind, item.outcome, Boolean(item.modelSourceId)]), [
      ['code', 'negative', true], ['ticket', 'negative', true], ['email', 'negative', true],
    ], 'all supported context-file producer classes must be inspected and admitted through the task-scoped importer')
    const events = evidence.readAll()
    assert.equal(calls.filter(item => (item as { method: string }).method === 'tools/call').length, 1,
      `methods=${JSON.stringify(calls)} turnEnd=${JSON.stringify(result.turnEnd)} errors=${JSON.stringify(events.filter(event => ['host.prepare-error','tool.admission-error','tool.unadmitted-result'].includes(event.kind)))}`)
    const traceEvent = events.findLast(event => event.kind === 'model.local-token-trace')
    assert.ok(traceEvent, `expected exact local token trace in persistent EvidenceStore; got ${JSON.stringify(events.slice(-5))}`)
    const trace = traceEvent.data as { input: { tokenCount: number; contextLimit: number; truncation: string; byteLength: number; sourceSpans: { sourceId: string; kind: string; role: string; startByte: number; endByte: number }[]; unmappedSpans: { startByte: number; endByte: number; reason: string }[]; tokens: { sources: { sourceId: string; role: string }[]; unmapped: { reason: string }[] }[]; tokenPiecesReconstructInput: boolean; sentTokenIdsEqualRecordedTokenIds: boolean } }
    assert.ok(trace.input.tokenCount > 0)
    assert.equal(trace.input.tokenPiecesReconstructInput, true)
    assert.equal(trace.input.sentTokenIdsEqualRecordedTokenIds, true)
    assert.equal(trace.input.contextLimit, 2048)
    assert.equal(trace.input.truncation, 'none')
    assert.ok(trace.input.unmappedSpans.some(span => span.reason === 'chat-template'))
    assert.ok(trace.input.unmappedSpans.some(span => span.reason === 'renderer-label-separator'))
    const byteIntervals = [...trace.input.sourceSpans.map(span => ({ startByte: span.startByte, endByte: span.endByte })),
      ...trace.input.unmappedSpans].sort((a, b) => a.startByte - b.startByte)
    assert.equal(byteIntervals[0]?.startByte, 0)
    assert.equal(byteIntervals.at(-1)?.endByte, trace.input.byteLength)
    assert.ok(byteIntervals.every((span, index) => index === 0 || byteIntervals[index - 1]!.endByte === span.startByte),
      'source and explicitly unmapped ranges must partition the exact model input')
    assert.ok(trace.input.tokens.some(token => token.sources.length > 0 && token.unmapped.some(span => span.reason === 'renderer-label-separator')),
      'tokens crossing source/renderer boundaries must expose both attributions')
    const tokenSources = new Set(trace.input.tokens.flatMap(token => token.sources.map(source => source.sourceId)))
    assert.ok(trace.input.sourceSpans.every(span => tokenSources.has(span.sourceId)),
      'every rendered context component must reach at least one token')
    const roles = new Set(trace.input.sourceSpans.map(span => span.role))
    for (const role of ['system', 'user', 'assistant', 'tool', 'tool-definition']) {
      assert.ok(roles.has(role), `expected ${role} context in the real session token trace; got ${JSON.stringify([...roles])}`)
    }
    const registrations = events.filter(event => event.kind === 'source.register').map(event => {
      const source = (event.data as { source: { sourceId: string; locator: string } }).source
      return source
    })
    const linkedLocator = (prefix: string): boolean => registrations.some(source => source.locator.startsWith(prefix) && tokenSources.has(source.sourceId))
    for (const locator of ['model-tool-call:', 'mcp-model-tool:mcp_alpha_lookup']) {
      assert.ok(linkedLocator(locator), `expected token provenance from ${locator}; registered=${JSON.stringify(registrations.map(source => source.locator))}`)
    }
    assert.ok(trace.input.sourceSpans.some(span => span.kind === 'mcp-description' && tokenSources.has(span.sourceId)),
      'MCP descriptor/schema text must reach the local model token trace')
    const admitted = events.findLast(event => event.kind === 'model.request-admitted')
    assert.ok(admitted)
    const blocks = (admitted.data as { blocks: { sourceId: string }[] }).blocks
    assert.ok(blocks.some(block => tokenSources.has(block.sourceId)), 'authenticated request source ID must be present in submitted token trace')
    const mcpResult = events.findLast(event => event.kind === 'source.register'
      && (event.data as { source?: { locator?: string } }).source?.locator?.includes('/mcp#field/content/0/text'))
    assert.ok(mcpResult, 'expected real MCP result source registration')
    const registeredParents = new Map(events.filter(event => event.kind === 'source.register').map(event => {
      const source = (event.data as { source: { sourceId: string; parents: string[] } }).source
      return [source.sourceId, source.parents] as const
    }))
    const descendsFrom = (sourceId: string, ancestorId: string, depth = 0): boolean => {
      if (sourceId === ancestorId) return true
      if (depth > 16) return false
      return (registeredParents.get(sourceId) ?? []).some(parent => descendsFrom(parent, ancestorId, depth + 1))
    }
    assert.ok([...tokenSources].some(sourceId => descendsFrom(sourceId, mcpResult.spanId)),
      `a token-linked model block source must descend from the actual MCP result source; result=${JSON.stringify(mcpResult.data)} tokenSources=${JSON.stringify([...tokenSources].map(id => ({ id, parents: registeredParents.get(id), source: events.find(event => event.kind === 'source.register' && event.spanId === id)?.data })))} admitted=${JSON.stringify(events.filter(event => event.kind === 'model.request-admitted').map(event => event.data))}`)
    const importedTextId = result.contextImports![0]!.modelSourceId!
    assert.ok([...tokenSources].some(sourceId => descendsFrom(sourceId, importedTextId)),
      'a token-linked model block must descend from the host-imported editor text source')
    for (const imported of result.contextImports!.slice(2)) {
      const kindSourceId = imported.modelSourceId!
      assert.ok([...tokenSources].some(sourceId => descendsFrom(sourceId, kindSourceId)),
        `a token-linked model block must descend from the imported ${imported.kind} source`)
    }
    const originalJsonId = result.contextImports![1]!.sourceId!
    const decodedJsonId = result.contextImports![1]!.modelSourceId!
    assert.ok(descendsFrom(decodedJsonId, originalJsonId), 'published JSON projection must descend from exact original JSON bytes')
    assert.ok([...tokenSources].some(sourceId => descendsFrom(sourceId, originalJsonId)),
      'a token-linked model block must descend through the JSON projection to the original issue export')
    assert.equal((traceEvent.data as { pathKind: string }).pathKind, 'real-local-model-inference')
  } finally {
    await app.close(); evidence.close(); server.closeAllConnections(); await new Promise<void>(resolve => server.close(() => resolve())); rmSync(directory, { recursive: true, force: true })
  }
})

test('N14 document-ingress fragments reach real local token trace through ProtectedSession', { timeout: 180_000 }, async () => {
  const directory = mkdtempSync(join(tmpdir(), 'n14-document-source-'))
  const root = packageDirectory()
  await promisify(execFile)('/usr/bin/python3', ['tests/fixtures/make-documents.py', join(root, 'vendor/python/pypdf-6.1.3-py3-none-any.whl'), directory], { cwd: root })
  const evidence = new EvidenceStore(join(directory, 'control/evidence'), randomBytes(32))
  const localBwrap = join(root, '.codex-work/n14/bwrap-0.11.0-install/bin/bwrap')
  const adapter = new N14LocalAdapter({ provider: 'n14-local', model: 'qwen-local',
    probeToolCall: { name: 'read_document', arguments: { file_path: 'clean.docx' } } })
  const app = await ProtectedSession.create({ evidence, adapter, documents: true, provider: 'n14-local', model: 'qwen-local',
    recipient: { id: 'local:n14-document', allowSensitive: false },
    policy: loadPolicy(readFileSync(new URL('../policies/default.yaml', import.meta.url), 'utf8')),
    grant: { cwd: directory, permissions: { read: true, write: false, exec: false, transfer: false, delegate: false },
      readRoots: [directory], writeRoots: [], repositories: [], destinations: [] }, documentBubblewrapPath: localBwrap })
  try {
    const result = await app.submit('Read ./clean.docx and summarize its release notes')
    assert.equal(result.admission.status, 'accepted', JSON.stringify(result.admission))
    assert.ok(result.turnEnd)
    const events = evidence.readAll()
    assert.ok(events.some(event => event.kind === 'document.parsed'), `actual bounded document parser must run; ${JSON.stringify(events.filter(event => event.kind === 'document.parsed' || event.kind === 'tool.raw-result' || event.kind === 'tool.final-result'))}`)
    const traceEvent = events.findLast(event => event.kind === 'model.local-token-trace')
    assert.ok(traceEvent, 'parsed document must reach a real local model request')
    const trace = traceEvent.data as { input: { tokens: { sources: { sourceId: string }[] }[] } }
    const tokenSources = new Set(trace.input.tokens.flatMap(token => token.sources.map(source => source.sourceId)))
    const parsedEvent = events.findLast(event => event.kind === 'document.parsed')!
    const parsed = parsedEvent.data as { sourceId: string; fragments: { sourceId: string; locator: string }[] }
    const registrations = new Map(events.filter(event => event.kind === 'source.register').map(event => {
      const source = (event.data as { source: { sourceId: string; parents: string[]; locator: string } }).source
      return [source.sourceId, source] as const
    }))
    const descendsFrom = (sourceId: string, ancestorId: string, depth = 0): boolean => sourceId === ancestorId || (depth < 20
      && (registrations.get(sourceId)?.parents ?? []).some(parent => descendsFrom(parent, ancestorId, depth + 1)))
    const consumed = parsed.fragments.find(fragment => [...tokenSources].some(sourceId => descendsFrom(sourceId, fragment.sourceId)))
    assert.ok(consumed, `a token-linked model source must descend from a parsed fragment; parsed=${JSON.stringify(parsed)} tokenSources=${JSON.stringify([...tokenSources].map(id => registrations.get(id)))}`)
    assert.ok(descendsFrom(consumed.sourceId, parsed.sourceId), 'parsed fragment must remain linked to the original document container')
  } finally {
    await app.close(); evidence.close(); rmSync(directory, { recursive: true, force: true })
  }
})

test('N14 local tokenizer rejects prompts beyond the model context without truncating source text', { timeout: 30_000 }, async () => {
  const directory = mkdtempSync(join(tmpdir(), 'n14-context-limit-'))
  const requestPath = join(directory, 'request.json')
  const artifactPath = join(directory, 'rejection.json')
  writeFileSync(requestPath, JSON.stringify({ components: [{ sourceId: randomUUID(), kind: 'document', label: 'long source',
    text: 'word '.repeat(5_000) }] }), { mode: 0o600 })
  try {
    const child = spawn('.codex-work/n14-venv/bin/python', ['scripts/n14-local-inference.py', '--request', requestPath,
      '--artifact', artifactPath], { stdio: ['ignore', 'pipe', 'pipe'] })
    let output = ''
    child.stdout.setEncoding('utf8').on('data', chunk => { output += chunk })
    child.stderr.setEncoding('utf8').on('data', chunk => { output += chunk })
    const status = await new Promise<number>((resolve, reject) => {
      child.once('error', reject); child.once('exit', code => resolve(code ?? 1))
    })
    assert.notEqual(status, 0)
    assert.match(output, /prompt context overflow: token_count=\d+ context_limit=2048; truncation=none/u)
    const artifact = JSON.parse(readFileSync(artifactPath, 'utf8')) as { outcome: string; reason: string; input: { contextLimit: number; truncation: string; byteLength: number; sourceSpans: { startByte: number; endByte: number }[]; unmappedSpans: { startByte: number; endByte: number; reason: string }[]; tokens: unknown[] }; rejection: { inferenceStarted: boolean } }
    assert.equal(artifact.outcome, 'rejected')
    assert.equal(artifact.reason, 'context-overflow')
    assert.equal(artifact.input.contextLimit, 2048)
    assert.equal(artifact.input.truncation, 'none')
    assert.ok(artifact.input.tokens.length > 2048)
    assert.equal(artifact.rejection.inferenceStarted, false)
    assert.ok(artifact.input.unmappedSpans.some(span => span.reason === 'chat-template'))
    assert.ok(artifact.input.unmappedSpans.some(span => span.reason === 'renderer-label-separator'))
    const ranges = [...artifact.input.sourceSpans.map(span => ({ startByte: span.startByte, endByte: span.endByte })), ...artifact.input.unmappedSpans]
      .sort((a, b) => a.startByte - b.startByte)
    assert.equal(ranges[0]?.startByte, 0)
    assert.equal(ranges.at(-1)?.endByte, artifact.input.byteLength)
    assert.ok(ranges.every((span, index) => index === 0 || ranges[index - 1]!.endByte === span.startByte))
  } finally { rmSync(directory, { recursive: true, force: true }) }
})

test('N14 ProtectedSession persists context overflow rejection and emits no model completion', { timeout: 60_000 }, async () => {
  const directory = mkdtempSync(join(tmpdir(), 'n14-protected-overflow-'))
  const evidence = new EvidenceStore(join(directory, 'control/evidence'), randomBytes(32))
  const adapter = new N14LocalAdapter({ provider: 'n14-local', model: 'qwen-local' })
  const app = await ProtectedSession.create({ evidence, adapter, provider: 'n14-local', model: 'qwen-local',
    recipient: { id: 'local:n14-qwen', allowSensitive: false },
    policy: loadPolicy(readFileSync(new URL('../policies/default.yaml', import.meta.url), 'utf8')),
    grant: { cwd: directory, permissions: { read: true, write: true, exec: false, transfer: true, delegate: false },
      readRoots: [directory], writeRoots: [directory], repositories: [], destinations: [] } })
  try {
    const request = 'Please read the following ordinary project notes: ' +
      Array.from({ length: 120 }, (_, index) => `Note ${index}: the weekly project schedule records routine progress and team coordination.`).join(' ')
    const result = await app.submit(request)
    assert.equal(result.admission.status, 'accepted')
    const events = evidence.readAll()
    const rejected = events.findLast(event => event.kind === 'model.local-token-rejected')
    assert.ok(rejected, `expected persistent rejection event; got ${JSON.stringify(events.slice(-6))}`)
    const data = rejected.data as { reason: string; input: { contextLimit: number; truncation: string; tokens: { sources: { sourceId: string }[] }[]; tokenPiecesReconstructInput: boolean }; rejection: { inferenceStarted: boolean; tokenCount: number; contextLimit: number } }
    assert.equal(data.reason, 'context-overflow')
    assert.equal(data.input.contextLimit, 2048)
    assert.equal(data.input.truncation, 'none')
    assert.equal(data.rejection.inferenceStarted, false)
    assert.ok(data.rejection.tokenCount > data.rejection.contextLimit)
    assert.ok(data.input.tokens.some(token => token.sources.length > 0), 'rejection trace must retain source mapping')
    assert.equal(events.some(event => event.kind === 'model.local-token-trace'), false)
    assert.ok(result.turnEnd)
  } finally { await app.close(); evidence.close(); rmSync(directory, { recursive: true, force: true }) }
})
