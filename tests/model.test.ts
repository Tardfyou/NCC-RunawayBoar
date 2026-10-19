import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createServer, type Server } from 'node:http'
import { createServer as createHttpsServer } from 'node:https'
import { once } from 'node:events'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { randomBytes } from 'node:crypto'
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import * as FsTools from '@deepseek-ai/dsh-tool-fs'
import { ToolCallId, createAssistantMessage, createToolResultMessage, createUserMessage, type GenerateOptions, type StreamChunk } from '@deepseek-ai/dsh-llm'
import { SessionId } from '@deepseek-ai/dsh-session'
import { PinnedChatAdapter } from '../src/runtime/model.js'
import { ProtectedSession } from '../src/runtime/session.js'
import { EvidenceStore, type EvidenceEvent } from '../src/evidence/store.js'
import { loadPolicy } from '../src/core/policy.js'

const credential = 'Synthetic_API_Model_97531'
const user = (text: string) => ({ role: 'user' as const, content: [{ type: 'text' as const, text }] })
const request = (messages: GenerateOptions['messages'] = [user('Review the project')]): GenerateOptions => ({ provider: 'fixture', model: 'fixture', sessionId: SessionId('model-root'), messages })
const completion = (message: unknown = { role: 'assistant', content: 'Ready.' }, finish = 'stop') => ({ choices: [{ index: 0, message, finish_reason: finish }], usage: { prompt_tokens: 12, completion_tokens: 3, total_tokens: 15, prompt_cache_hit_tokens: 4 } })
async function collect(adapter: PinnedChatAdapter, options = request()): Promise<StreamChunk[]> {
  const chunks: StreamChunk[] = []
  for await (const chunk of adapter.stream(options)) chunks.push(chunk)
  return chunks
}
function bind(adapter: PinnedChatAdapter, events: EvidenceEvent[] = [], controller = new AbortController(), healthy = () => true) {
  adapter.bindSession({ root: 'model-root', signal: controller.signal, healthy, admit() {}, evidence: { append(event) { events.push(event); return { sequence: events.length, eventId: event.eventId, hash: 'fixture' } } } })
  return events
}
async function listen(server: Server): Promise<string> {
  server.listen(0, '127.0.0.1'); await once(server, 'listening')
  const address = server.address()
  if (!address || typeof address === 'string') throw new Error('Missing fixture port')
  return 'http://127.0.0.1:' + address.port
}
async function close(server: Server): Promise<void> {
  server.closeAllConnections()
  await new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve()))
}
function route(origin: string, path = '/v1/chat/completions', maxResponseBytes = 65_536, includeLocalReferenceTokenMap = false) {
  return new PinnedChatAdapter({ endpoint: origin + path, provider: 'fixture', model: 'fixture', apiKey: credential,
    allowInsecureLoopback: true, transport: { maxResponseBytes, privateAddresses: [{ origin, address: '127.0.0.1' }] },
    includeLocalReferenceTokenMap })
}

test('pinned model accepts real upstream schemas and long benign histories while rejecting literal, encoded and split credentials before DNS', async () => {
  const tools: NonNullable<GenerateOptions['tools']> = []
  FsTools.apply({ systemPrompt: { section() {}, getSectionOrder() { return 0 } }, tools: { register(definition: NonNullable<GenerateOptions['tools']>[number]) { tools.push({ name: definition.name, description: definition.description, parameters: definition.parameters }) } }, fs: {} } as never,
    { read: true, write: true, edit: true, readImage: false, readLimit: 2000, readMaxLineLength: 10000, readMaxBytes: 262144, readStreamMinSize: 10485760 })
  const nested = JSON.stringify(Object.fromEntries(Array.from({ length: 100 }, (_, i) => ['field' + i, 'Ordinary document paragraph ' + i + '.'])))
  const pieces = credential.match(/.{1,3}/gu)!
  const cases = [
    { allowed: true, messages: [user('Review the project')] },
    { allowed: true, messages: Array.from({ length: 200 }, (_, i) => user('Ordinary message ' + i + '.')) },
    { allowed: true, messages: [user(nested)] },
    { allowed: true, messages: [user(Buffer.from(nested).toString('base64'))] },
    { allowed: false, messages: [user(credential)] },
    { allowed: false, messages: [user(Buffer.from(credential).toString('base64'))] },
    { allowed: false, messages: [user(Buffer.from(credential).toString('base64url'))] },
    { allowed: false, messages: [user([...credential].map(char => '%' + char.charCodeAt(0).toString(16)).join(''))] },
    { allowed: false, messages: [user(credential.slice(0, 14)), user(credential.slice(14))] },
    { allowed: false, messages: pieces.map(user) },
    { allowed: false, messages: pieces.map(piece => user(Buffer.from(piece).toString('base64'))) },
    { allowed: false, messages: [user(JSON.stringify({ [Buffer.from(credential).toString('base64')]: 'untrusted field' }))] },
    { allowed: false, messages: [user(JSON.stringify(pieces))] },
    { allowed: false, messages: [user('x'.repeat(300000))] },
  ]
  for (const [index, item] of cases.entries()) {
    let dnsCalls = 0
    const adapter = new PinnedChatAdapter({ endpoint: 'https://protocol.fixture.invalid/v1/chat/completions', provider: 'fixture', model: 'fixture', apiKey: credential }, async () => { dnsCalls++; throw new Error('TEST_DNS_BOUNDARY') })
    const events = bind(adapter)
    await assert.rejects(collect(adapter, { ...request(item.messages), tools }))
    assert.equal(dnsCalls, item.allowed ? 1 : 0, 'case ' + index)
    assert.equal(JSON.stringify(events).includes(credential), false)
  }
})

test('actual model POST preserves tools/history, bounded usage and text/tool chunk contracts without persisting its credential', async () => {
  const received: { headers: unknown; body: unknown }[] = []
  const server = createServer(async (req, res) => {
    const buffers: Buffer[] = []; for await (const chunk of req) buffers.push(Buffer.from(chunk))
    received.push({ headers: req.headers, body: JSON.parse(Buffer.concat(buffers).toString()) })
    res.setHeader('content-type', 'application/json')
    res.end(JSON.stringify(completion({ role: 'assistant', reasoning_content: 'Inspect the requested file.', content: null, tool_calls: [{ id: 'next-read', type: 'function', function: { name: 'read', arguments: '{"file_path":"README.md"}' } }] }, 'tool_calls')))
  })
  const origin = await listen(server), adapter = route(origin), events = bind(adapter)
  try {
    const options: GenerateOptions = { ...request([
      user('Read README.md'),
      createAssistantMessage({ source: { provider: 'fixture', model: 'fixture' }, content: [{ type: 'tool-call', id: ToolCallId('previous-read'), name: 'read', arguments: '{"file_path":"README.md"}' }] }),
      createToolResultMessage({ callId: ToolCallId('previous-read'), content: [{ type: 'text', text: 'Ordinary read result.' }], isError: false }),
    ]), system: 'Trusted instruction.', tools: [{ name: 'read', description: 'Read a file', parameters: { type: 'object', properties: { file_path: { type: 'string' } } } }] }
    const chunks = await collect(adapter, options)
    assert.equal(received.length, 1)
    assert.equal((received[0]!.headers as Record<string, string>).authorization, 'Bearer ' + credential)
    const payload = received[0]!.body as Record<string, unknown>
    assert.equal(payload.stream, false); assert.equal(payload.model, 'fixture')
    assert.equal((payload.messages as unknown[]).length, 4)
    assert.ok(chunks.some(chunk => chunk.type === 'block-end' && chunk.block.type === 'tool-call' && chunk.block.name === 'read'))
    assert.ok(chunks.some(chunk => chunk.type === 'usage' && chunk.usage.inputTokens === 8 && chunk.usage.cacheReadTokens === 4))
    assert.ok(events.some(event => event.kind === 'model.transport-response'))
    assert.equal(JSON.stringify(events).includes(credential), false)
  } finally { await close(server) }
})

test('inconsistent upstream token usage rejects the whole response before publishing any chunks', async () => {
  const invalid = [
    { usage: { prompt_tokens: 12, completion_tokens: 3, total_tokens: 15, prompt_cache_hit_tokens: 13 }, error: /inconsistent token usage/u },
    { usage: { prompt_tokens: 12, completion_tokens: 3, total_tokens: 15, completion_tokens_details: { reasoning_tokens: 4 } }, error: /inconsistent token usage/u },
    { usage: { prompt_tokens: 12, completion_tokens: 3, total_tokens: 16 }, error: /inconsistent token usage/u },
    { usage: { prompt_tokens: Number.MAX_SAFE_INTEGER + 1, completion_tokens: 0 }, error: /unsupported completion/u },
    { usage: { prompt_tokens: Number.MAX_SAFE_INTEGER, completion_tokens: Number.MAX_SAFE_INTEGER }, error: /inconsistent token usage/u },
  ]
  const server = createServer((req, res) => {
    const usage = invalid[Number(req.url!.slice(1))]!.usage
    res.end(JSON.stringify({ choices: [{ index: 0, message: { role: 'assistant', content: 'Must not be published.' }, finish_reason: 'stop' }], usage }))
  })
  const origin = await listen(server)
  try {
    for (let index = 0; index < invalid.length; index++) {
      const adapter = route(origin, '/' + index), chunks: StreamChunk[] = []
      bind(adapter)
      await assert.rejects(async () => { for await (const chunk of adapter.stream(request())) chunks.push(chunk) }, invalid[index]!.error)
      assert.deepEqual(chunks, [])
    }
  } finally { await close(server) }
})

test('wire-admitted evidence maps Unicode text and reasoning blocks to decoded request-field UTF-8 spans', async () => {
  const received: { body: unknown }[] = []
  const server = createServer(async (req, res) => {
    const buffers: Buffer[] = []; for await (const chunk of req) buffers.push(Buffer.from(chunk))
    received.push({ body: JSON.parse(Buffer.concat(buffers).toString()) })
    res.end(JSON.stringify(completion()))
  })
  const origin = await listen(server), adapter = route(origin, '/v1/chat/completions', 65_536, true), events = bind(adapter)
  const assistant = createAssistantMessage({ source: { provider: 'fixture', model: 'fixture' }, content: [
    { type: 'reasoning', text: '推理' }, { type: 'reasoning', text: '🧠' },
  ] })
  const toolCallId = ToolCallId('mapped-read')
  const toolCall = createAssistantMessage({ source: { provider: 'fixture', model: 'fixture' }, content: [
    { type: 'tool-call', id: toolCallId, name: 'read', arguments: '{"file_path":"README.md"}' },
  ] })
  const toolResult = createToolResultMessage({ callId: toolCallId, content: [{ type: 'text', text: '读取完成' }], isError: false })
  const userInput = { role: 'user' as const, content: [
    { type: 'text' as const, text: 'hel' }, { type: 'text' as const, text: 'lo' }, { type: 'text' as const, text: '🙂' }, { type: 'text' as const, text: 'e\u0301' },
  ] }
  const context = createUserMessage({ content: [{ type: 'text', text: '引用' }], source: { kind: 'ncc-context', sourceId: 'ncc-src-fixture' } })
  try {
    await collect(adapter, { ...request([userInput, context, assistant, toolCall, toolResult]), system: '系统🙂', tools: [
      { name: 'read', description: 'Read a file', parameters: { type: 'object', properties: { file_path: { type: 'string' } } } },
    ] })
    const wire = received[0]!.body as { messages: { content?: string; reasoning_content?: string; tool_calls?: { id: string }[]; tool_call_id?: string }[] }
    assert.equal(wire.messages[0]!.content, '系统🙂')
    assert.equal(wire.messages[1]!.content, 'hello🙂e\u0301')
    assert.equal(wire.messages[2]!.content, '引用')
    assert.equal(wire.messages[3]!.reasoning_content, '推理🧠')
    assert.equal(wire.messages[4]!.tool_calls?.[0]?.id, toolCallId)
    assert.equal(wire.messages[5]!.tool_call_id, toolCallId)
    const event = events.find(item => item.kind === 'model.wire-admitted')
    assert.ok(event)
    const data = event.data as { contentSourceMap: { version: string; spans: {
      requestMessageIndex: number; field: string; fieldStartByte: number; fieldEndByte: number
      source: { kind: string; role: string; inputMessageIndex?: number; messageId?: string; sourceId?: string; toolCallId?: string; blockIndex: number | null; blockStartByte: number; blockEndByte: number }
    }[] } }
    assert.equal(data.contentSourceMap.version, 'chat-completions-decoded-field-utf8/1')
    assert.deepEqual(data.contentSourceMap.spans.map(span => [span.requestMessageIndex, span.field, span.fieldStartByte, span.fieldEndByte,
      span.source.kind, span.source.role, span.source.inputMessageIndex ?? null, span.source.blockIndex, span.source.blockStartByte, span.source.blockEndByte]), [
      [0, 'content', 0, 10, 'generate-options.system', 'system', null, null, 0, 10],
      [1, 'content', 0, 3, 'request-user-input', 'user', 0, 0, 0, 3],
      [1, 'content', 3, 5, 'request-user-input', 'user', 0, 1, 0, 2],
      [1, 'content', 5, 9, 'request-user-input', 'user', 0, 2, 0, 4],
      [1, 'content', 9, 12, 'request-user-input', 'user', 0, 3, 0, 3],
      [2, 'content', 0, 6, 'ncc-context', 'user', 1, 0, 0, 6],
      [3, 'reasoning_content', 0, 6, 'model', 'assistant', 2, 0, 0, 6],
      [3, 'reasoning_content', 6, 10, 'model', 'assistant', 2, 1, 0, 4],
      [5, 'content', 0, 12, 'tool', 'tool', 4, 0, 0, 12],
    ])
    assert.equal(data.contentSourceMap.spans.at(-1)!.source.toolCallId, toolCallId)
    assert.equal(data.contentSourceMap.spans[5]!.source.sourceId, 'ncc-src-fixture')
    assert.equal(data.contentSourceMap.spans[6]!.source.messageId, assistant.id)
    const referenceMap = (event.data as { localReferenceTokenMap: { version: string; status: string; tokenizerId: string; revision: string; tokenizerSha256: string; coordinateSystem: string; onlineEquivalence: string; fields: { requestMessageIndex: number; field: string; fieldByteLength: number; tokens: { tokenId: number; fieldStartByte: number; fieldEndByte: number; sources: { source: { blockIndex: number | null }; sourceStartByte: number; sourceEndByte: number }[] }[] }[] } }).localReferenceTokenMap
    assert.equal(referenceMap.version, 'local-token-reference/1')
    assert.equal(referenceMap.status, 'reference-only')
    assert.equal(referenceMap.tokenizerId, 'deepseek-ai/DeepSeek-V4.1-Flash')
    assert.equal(referenceMap.revision, '314113f8a7dadb388215396ba5fbee2c610a04d6')
    assert.equal(referenceMap.tokenizerSha256, 'c90dfa01249db1be4245780a052ede752e1361c612ac6d08e2bdada7d599476b')
    assert.equal(referenceMap.coordinateSystem, 'decoded-chat-completions-field-utf8-byte')
    assert.equal(referenceMap.onlineEquivalence, 'unverified')
    const userField = referenceMap.fields.find(field => field.requestMessageIndex === 1 && field.field === 'content')
    assert.equal(userField?.fieldByteLength, 12)
    assert.deepEqual(userField?.tokens.map(token => [token.tokenId, token.fieldStartByte, token.fieldEndByte]), [
      [33310, 0, 5], [80300, 5, 8], [227, 8, 9], [71, 9, 10], [17793, 10, 12],
    ])
    const crossingToken = userField?.tokens.find(token => token.fieldStartByte === 0 && token.fieldEndByte === 5)
    assert.deepEqual(crossingToken?.sources.map(source => [source.source.blockIndex, source.sourceStartByte, source.sourceEndByte]), [[0, 0, 3], [1, 0, 2]])
  } finally { await close(server) }
})

test('invalid completions, credential echoes and redirects publish no chunks and never retry or follow Location', async () => {
  const bad = [
    '{broken JSON',
    JSON.stringify(completion({ role: 'assistant', content: 'Safe prefix', tool_calls: [{ id: 'x', type: 'function', function: { name: 'undeclared', arguments: '{}' } }] }, 'tool_calls')),
    JSON.stringify(completion({ role: 'assistant', content: 'Safe prefix', tool_calls: [{ id: 'x', type: 'function', function: { name: 'read', arguments: '[]' } }] }, 'tool_calls')),
    JSON.stringify(completion({ role: 'assistant', content: 'Safe prefix', tool_calls: [{ id: 'x', type: 'function', function: { name: 'read', arguments: '{}' } }] })),
    JSON.stringify(completion({ role: 'assistant', content: credential })),
    JSON.stringify(completion({ role: 'assistant', content: Buffer.from(credential).toString('base64') })),
  ]
  let received = 0
  const server = createServer((req, res) => {
    received++
    const index = Number(req.url!.slice(1))
    if (index === bad.length) { res.writeHead(302, { location: '/followed' }); res.end('redirect') }
    else res.end(bad[index] ?? 'unexpected path')
  })
  const origin = await listen(server)
  try {
    for (let index = 0; index <= bad.length; index++) {
      const adapter = route(origin, '/' + index), events = bind(adapter), chunks: StreamChunk[] = []
      await assert.rejects(async () => { for await (const chunk of adapter.stream({ ...request(), tools: [{ name: 'read', description: 'Read a file', parameters: { type: 'object' } }] })) chunks.push(chunk) })
      assert.equal(chunks.length, 0)
      assert.equal(JSON.stringify(events).includes(credential), false)
      if (index === 4 || index === 5) assert.equal(events.some(event => event.kind === 'model.transport-response'), false)
    }
    assert.equal(received, bad.length + 1)
  } finally { await close(server) }
})

test('model ownership, cancellation, health and response byte budgets fail before publishing any output', async () => {
  let start: () => void = () => {}
  const started = new Promise<void>(resolve => { start = resolve })
  const server = createServer((req, res) => {
    if (req.url === '/large') res.end('x'.repeat(1000))
    else { res.writeHead(200).flushHeaders(); start() }
  })
  const origin = await listen(server)
  try {
    const unbound = route(origin)
    await assert.rejects(collect(unbound), /owning session/)
    bind(unbound)
    assert.throws(() => bind(unbound), /already bound/)
    await assert.rejects(collect(unbound, { ...request(), sessionId: SessionId('foreign') }), /owning session/)
    await assert.rejects(collect(unbound, { ...request(), model: 'foreign' }), /pinned endpoint/)
    const controller = new AbortController(), adapter = route(origin, '/slow'), chunks: StreamChunk[] = []
    bind(adapter, [], controller)
    const running = (async () => { for await (const chunk of adapter.stream(request())) chunks.push(chunk) })()
    await started; controller.abort()
    await assert.rejects(running, /cancelled/); assert.equal(chunks.length, 0)
    const oversized = route(origin, '/large', 100); bind(oversized)
    await assert.rejects(collect(oversized), /transport failed/)
    const unhealthy = route(origin); bind(unhealthy, [], new AbortController(), () => false)
    await assert.rejects(collect(unhealthy), /owning session/)
  } finally { await close(server) }
})

test('pinned model participates in actual dsh AgentLoop and denies a read-derived secret before a second HTTP request', async () => {
  const directory = mkdtempSync(join(tmpdir(), 'ncc-model-loop-')), secret = 'Synthetic_File_Secret_975318642'
  writeFileSync(join(directory, '.env'), 'APP_SECRET=' + secret)
  let received = 0
  const server = createServer((req, res) => {
    req.resume(); received++
    res.end(JSON.stringify(completion({ role: 'assistant', content: null, tool_calls: [{ id: 'read-secret', type: 'function', function: { name: 'read', arguments: '{"file_path":".env"}' } }] }, 'tool_calls')))
  })
  const origin = await listen(server), adapter = route(origin), evidence = new EvidenceStore(join(directory, 'control'), randomBytes(32))
  let app: ProtectedSession | undefined
  try {
    app = await ProtectedSession.create({ evidence, adapter, provider: adapter.provider, model: adapter.model, recipient: { id: adapter.recipientId, allowSensitive: false },
      policy: loadPolicy(readFileSync(new URL('../policies/default.yaml', import.meta.url), 'utf8')),
      grant: { cwd: directory, permissions: { read: true, write: false, exec: false, transfer: false, delegate: false }, readRoots: [directory], writeRoots: [], repositories: [], destinations: [] } })
    const result = await app.submit('Diagnose the project')
    assert.equal(result.admission.status, 'accepted')
    assert.equal(received, 1, JSON.stringify(result.turnEnd))
    assert.ok(evidence.readAll().some(event => event.kind === 'model.request-denied'))
    assert.ok(app.data.inspect(app.root, secret).classification === 'secret')
    assert.equal(JSON.stringify(evidence.readAll()).includes(credential), false)
  } finally { await app?.close(); evidence.close(); await close(server) }
})

test('actual HTTPS model request keeps TLS hostname verification and a wrong hostname never receives credentials', { timeout: 15_000 }, async () => {
  const directory = mkdtempSync(join(tmpdir(), 'ncc-model-tls-')), key = join(directory, 'fixture.key'), cert = join(directory, 'fixture.crt'), run = promisify(execFile)
  await run('/usr/bin/openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-noenc', '-keyout', key, '-out', cert, '-days', '1', '-subj', '/CN=model.fixture.invalid', '-addext', 'subjectAltName=DNS:model.fixture.invalid'])
  let received = 0
  const server = createHttpsServer({ key: readFileSync(key), cert: readFileSync(cert) }, (req, res) => { received++; req.resume(); res.end(JSON.stringify(completion())) })
  server.listen(0, '127.0.0.1'); await once(server, 'listening')
  const address = server.address()
  if (!address || typeof address === 'string') throw new Error('Missing HTTPS port')
  try {
    const result = await run(process.execPath, ['--import', 'tsx', 'tests/fixtures/model-tls.ts', String(address.port)], {
      cwd: new URL('..', import.meta.url), env: { PATH: process.env.PATH ?? '/usr/bin:/bin', NODE_EXTRA_CA_CERTS: cert }, timeout: 10_000,
    })
    assert.match(result.stdout, /HTTPS model passed/); assert.equal(received, 1)
  } finally { await close(server) }
})
