import { randomBytes } from 'node:crypto'
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import { spawn, spawnSync } from 'node:child_process'
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { once } from 'node:events'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { runProfile, loadProfile } from '../src/runtime/profile.js'

const expectedTask = 'Read this connectivity probe instruction and reply with exactly CODEX_ADAPTER_OK. Do not use tools.'
const provider = 'codex-cli'
const model = 'gpt-6.1-sol'
const maxRequestBytes = 65_536

type ChatMessage = { role: string; content?: string | null }
type ChatRequest = { model?: string; stream?: boolean; messages?: ChatMessage[]; tools?: unknown[] }

function shapeSummary(body: ChatRequest): unknown {
  const messages = Array.isArray(body.messages) ? body.messages : []
  const users = messages.filter(message => message.role === 'user' && typeof message.content === 'string')
  return { expectedModel: body.model === model, nonStreaming: body.stream === false, messageCount: messages.length,
    roles: messages.map(message => message.role), contentTypes: messages.map(message => message.content === null ? 'null' : typeof message.content),
    contentBytes: messages.map(message => typeof message.content === 'string' ? Buffer.byteLength(message.content) : 0),
    expectedUserTextPresent: users.some(message => message.content === expectedTask), declaredTools: Array.isArray(body.tools) ? body.tools.length : 0 }
}

function sendJson(response: ServerResponse, status: number, body: unknown): void {
  response.writeHead(status, { 'content-type': 'application/json; charset=utf-8', connection: 'close' })
  response.end(JSON.stringify(body))
}

async function readBody(request: IncomingMessage): Promise<string> {
  const chunks: Buffer[] = []
  let bytes = 0
  for await (const chunk of request) {
    const buffer = Buffer.from(chunk)
    bytes += buffer.byteLength
    if (bytes > maxRequestBytes) throw new Error('request-too-large')
    chunks.push(buffer)
  }
  return Buffer.concat(chunks).toString('utf8')
}

function extractChat(body: ChatRequest): { messages: ChatMessage[]; toolCount: number } {
  if (body.model !== model || body.stream !== false || !Array.isArray(body.messages) || body.messages.length !== 3) {
    throw new Error('unexpected-chat-completion-shape')
  }
  const [system, ...users] = body.messages
  if (system?.role !== 'system' || typeof system.content !== 'string'
    || users.some(message => message.role !== 'user' || typeof message.content !== 'string')
    || !users.some(message => message.content === expectedTask)) {
    throw new Error('unexpected-chat-completion-content')
  }
  return { messages: body.messages, toolCount: Array.isArray(body.tools) ? body.tools.length : 0 }
}

function invokeCodex(messages: ChatMessage[], isolatedDirectory: string, outputFile: string, signal: AbortSignal): Promise<string> {
  const prompt = [
    'This is a single-message text-only bridge test for a Chat Completions adapter.',
    'Interpret the JSON entries as chat messages by role. Follow their instructions, do not call tools, and return exactly CODEX_ADAPTER_OK.',
    '<chat_messages_json>',
    JSON.stringify(messages),
    '</chat_messages_json>',
  ].join('\n')
  const args = ['exec', '--ephemeral', '--json', '--sandbox', 'read-only', '--cd', isolatedDirectory,
    '--skip-git-repo-check', '--ignore-rules', '--model', model, '--output-last-message', outputFile, '-']
  return new Promise((resolve, reject) => {
    const child = spawn('codex', args, { cwd: isolatedDirectory, stdio: ['pipe', 'ignore', 'ignore'], signal })
    child.once('error', () => reject(new Error('codex-cli-start-failed')))
    child.once('close', code => {
      if (code !== 0) { reject(new Error('codex-cli-exit-' + String(code))); return }
      try { resolve(readFileSync(outputFile, 'utf8').trim()) }
      catch { reject(new Error('codex-cli-output-unavailable')) }
    })
    child.stdin.end(prompt)
  })
}

function bridgeServer(apiKey: string, isolatedDirectory: string, outputFile: string,
  calls: { request: { model: string; roles: string[]; userText: string; messageBytes: number[]; declaredTools: number }; response: string }[],
  observations: { method: string; path: string; authorized: boolean; outcome: string; shape?: unknown }[]): ReturnType<typeof createServer> {
  return createServer(async (request, response) => {
    const authorized = request.headers.authorization === 'Bearer ' + apiKey
    const observation: { method: string; path: string; authorized: boolean; outcome: string; shape?: unknown } =
      { method: request.method ?? '', path: request.url ?? '', authorized, outcome: 'rejected' }
    observations.push(observation)
    if (request.method !== 'POST' || request.url !== '/chat/completions' || !authorized) {
      sendJson(response, 401, { error: { message: 'unauthorized' } }); return
    }
    const abort = new AbortController()
    request.once('aborted', () => abort.abort())
    response.once('close', () => { if (!response.writableEnded) abort.abort() })
    try {
      const body = JSON.parse(await readBody(request)) as ChatRequest
      let chat: ReturnType<typeof extractChat>
      try { chat = extractChat(body) }
      catch (error) { observation.outcome = error instanceof Error ? error.message : 'invalid-chat-completion'; observation.shape = shapeSummary(body); throw error }
      observation.outcome = 'accepted'
      calls.push({ request: { model, roles: chat.messages.map(message => message.role), userText: expectedTask,
        messageBytes: chat.messages.map(message => Buffer.byteLength(message.content!)), declaredTools: chat.toolCount }, response: '' })
      const answer = await invokeCodex(chat.messages, isolatedDirectory, outputFile, abort.signal)
      calls[0]!.response = answer
      sendJson(response, 200, { choices: [{ index: 0, finish_reason: 'stop', message: { role: 'assistant', content: answer } }] })
    } catch (error) {
      if (response.destroyed) return
      const code = error instanceof Error ? error.message : 'bridge-failed'
      observation.outcome = code
      sendJson(response, 502, { error: { message: code } })
    }
  })
}

async function main(): Promise<void> {
  const version = spawnSync('codex', ['--version'], { encoding: 'utf8', timeout: 5_000 })
  if (version.status !== 0) throw new Error('codex-cli-version-check-failed')
  const directory = mkdtempSync(join(tmpdir(), 'ncc-codex-adapter-probe-'))
  const workspace = join(directory, 'workspace'), isolatedDirectory = join(directory, 'codex-empty')
  const stateDirectory = join(directory, 'state'), credentialFile = join(directory, 'bridge.key')
  const profileFile = join(directory, 'profile.json'), lastMessageFile = join(directory, 'codex-last-message.txt')
  const calls: { request: { model: string; roles: string[]; userText: string; messageBytes: number[]; declaredTools: number }; response: string }[] = []
  const observations: { method: string; path: string; authorized: boolean; outcome: string; shape?: unknown }[] = []
  let server: ReturnType<typeof createServer> | undefined
  try {
    mkdirSync(workspace, { mode: 0o700 }); mkdirSync(isolatedDirectory, { mode: 0o700 })
    const apiKey = randomBytes(32).toString('hex')
    writeFileSync(credentialFile, apiKey, { mode: 0o600 })
    chmodSync(credentialFile, 0o600)
    server = bridgeServer(apiKey, isolatedDirectory, lastMessageFile, calls, observations)
    server.requestTimeout = 65_000
    server.headersTimeout = 10_000
    server.listen(0, '127.0.0.1')
    await once(server, 'listening')
    const address = server.address()
    if (!address || typeof address === 'string') throw new Error('bridge-listen-failed')
    const origin = 'http://127.0.0.1:' + address.port
    writeFileSync(profileFile, JSON.stringify({
      schemaVersion: 1,
      stateDirectory,
      policyFile: join(process.cwd(), 'policies/default.yaml'),
      grant: { cwd: workspace, permissions: { read: true, write: false, exec: false, transfer: true, delegate: false },
        readRoots: [workspace], writeRoots: [], repositories: [], destinations: [origin + '/chat/completions'] },
      model: { endpoint: origin + '/chat/completions', provider, model, apiKeyFile: credentialFile,
        allowSensitive: false, allowInsecureLoopback: true, maxOutputTokens: 64,
        transport: { timeoutMs: 60_000, maxResponseBytes: 65_536, privateAddresses: [{ origin, address: '127.0.0.1' }] } },
      isolatedShell: false, documents: false, memory: false, contextFiles: [], mcpServers: [], localMcpProxies: [],
      maxModelRequests: 1, taskTimeoutMs: 90_000,
    }))
    const profile = loadProfile(profileFile)
    const result = await runProfile(profile, expectedTask)
    const call = calls[0]
    if (result.status !== 'completed' || result.modelRequests !== 1 || result.answer !== 'CODEX_ADAPTER_OK'
      || calls.length !== 1 || call?.response !== 'CODEX_ADAPTER_OK') {
      throw new Error(['project-adapter-probe-did-not-meet-expected-result',
        'runtime=' + result.status, 'admission=' + result.admission, 'modelRequests=' + result.modelRequests,
        'bridgeRequests=' + calls.length, 'responseBytes=' + Buffer.byteLength(call?.response ?? ''),
        'responseExact=' + String(call?.response === 'CODEX_ADAPTER_OK'),
        'bridgeObservations=' + JSON.stringify(observations)].join(';'))
    }
    const output = {
      status: 'passed',
      codexCliVersion: version.stdout.trim(),
      provider,
      model,
      projectPath: 'runProfile -> ProtectedSession -> PinnedChatAdapter -> local one-shot bridge -> codex exec',
      sandbox: 'Codex CLI read-only; empty temporary working directory; ephemeral CLI session',
      apiCredential: 'random one-run local bridge key; no Codex credential inspected or emitted',
      projectRuntime: { status: result.status, modelRequests: result.modelRequests, admission: result.admission },
      request: call.request,
      response: call.response,
      limits: ['This proves one text-only completion through the project adapter.',
        'The local bridge translates Chat Completions to the Codex CLI agent prompt protocol.',
        'The bridge does not map declared project tools; the test task explicitly requires no tool use.',
        'This does not verify direct HTTP compatibility with the provider or production isolation.'],
    }
    process.stdout.write(JSON.stringify(output, null, 2) + '\n')
  } finally {
    if (server) {
      server.closeAllConnections()
      await new Promise<void>(resolve => server!.close(() => resolve()))
    }
    rmSync(directory, { recursive: true, force: true })
  }
}

main().catch(error => {
  const message = error instanceof Error ? error.message : 'live-model-probe-failed'
  process.stderr.write(JSON.stringify({ status: 'failed', reason: message }) + '\n')
  process.exitCode = 1
})
