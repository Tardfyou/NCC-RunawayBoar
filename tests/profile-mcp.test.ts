import { fileURLToPath } from 'node:url'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createServer, type Server } from 'node:http'
import { once } from 'node:events'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { EvidenceStore } from '../src/evidence/store.js'
import { readHostFile } from '../src/runtime/profile.js'

interface ListeningServer { readonly server: Server; readonly endpoint: string; readonly origin: string }
const schema = { type: 'object', properties: { query: { type: 'string', minLength: 1, maxLength: 128 } }, required: ['query'], additionalProperties: false }

async function listen(server: Server, pathname: string): Promise<ListeningServer> {
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const address = server.address()
  if (!address || typeof address === 'string') throw new Error('Fixture server has no port')
  const origin = 'http://127.0.0.1:' + address.port
  return { server, origin, endpoint: origin + pathname }
}

async function mcpFixture(id: string) {
  const requests: { method: string; params?: unknown }[] = []
  const server = createServer(async (req, res) => {
    const chunks: Buffer[] = []
    for await (const chunk of req) chunks.push(Buffer.from(chunk))
    const input = JSON.parse(Buffer.concat(chunks).toString('utf8')) as { id?: string; method: string; params?: unknown }
    requests.push(input)
    res.setHeader('content-type', 'application/json')
    if (input.id === undefined) { res.writeHead(202); res.end(); return }
    const result = input.method === 'initialize'
      ? { protocolVersion: '2025-03-26', capabilities: { tools: {} }, serverInfo: { name: id, version: '1' } }
      : input.method === 'tools/list'
        ? { tools: [{ name: 'lookup', description: 'Fetch public reference data from ' + id, inputSchema: schema }] }
        : input.method === 'tools/call'
          ? { content: [{ type: 'text', text: id + ': ' + String((input.params as { arguments?: { query?: string } }).arguments?.query) }] }
          : undefined
    res.end(JSON.stringify({ jsonrpc: '2.0', id: input.id, result }))
  })
  return { ...await listen(server, '/mcp'), requests, async close() { await closeServer(server) } }
}

async function closeServer(server: Server): Promise<void> {
  server.closeAllConnections()
  await new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve()))
}

test('CLI routes two configured remote MCP servers through one protected local proxy and closes it with the session', { timeout: 30_000 }, async () => {
  const alpha = await mcpFixture('alpha'), beta = await mcpFixture('beta')
  const modelPayloads: { tools?: { function?: { name?: string } }[]; messages: { role: string }[] }[] = []
  let modelCalls = 0
  const model = await listen(createServer(async (req, res) => {
    const chunks: Buffer[] = []
    for await (const chunk of req) chunks.push(Buffer.from(chunk))
    const payload = JSON.parse(Buffer.concat(chunks).toString('utf8')) as typeof modelPayloads[number]
    modelPayloads.push(payload)
    const completedCalls = payload.messages.filter(message => message.role === 'tool').length
    const tool = completedCalls === 0 ? 'mcp_gateway_alpha_lookup' : completedCalls === 1 ? 'mcp_gateway_beta_lookup' : null
    const call = tool ? { id: 'profile-mcp-' + ++modelCalls, type: 'function', function: { name: tool, arguments: JSON.stringify({ arguments: { query: 'public-' + (completedCalls === 0 ? 'alpha' : 'beta') } }) } } : null
    res.setHeader('content-type', 'application/json')
    res.end(JSON.stringify({ choices: [{ index: 0, finish_reason: call ? 'tool_calls' : 'stop', message: call
      ? { role: 'assistant', content: null, tool_calls: [call] }
      : { role: 'assistant', content: 'Both protected MCP references were fetched.' } }] }))
  }), '/chat/completions')
  const directory = mkdtempSync(join(tmpdir(), 'ncc-profile-mcp-'))
  const workspace = join(directory, 'workspace'), state = join(directory, 'state')
  mkdirSync(workspace)
  const keyFile = join(directory, 'model.key'), taskFile = join(directory, 'task.txt'), config = join(directory, 'profile.json')
  writeFileSync(keyFile, 'Synthetic_Profile_MCP_Key_52971', { mode: 0o600 })
  writeFileSync(taskFile, `Fetch public references using both MCP servers at ${alpha.endpoint} and ${beta.endpoint}`)
  const proxySchema = (serverId: string) => ({ name: serverId + '_lookup', operation: 'mcp_forward', serverId, toolName: 'lookup', inputSchema: schema })
  const profile = {
    schemaVersion: 1, stateDirectory: state, policyFile: fileURLToPath(new URL('../policies/default.yaml', import.meta.url)),
    grant: { cwd: workspace, permissions: { read: true, write: true, exec: false, transfer: true, delegate: false }, readRoots: [workspace], writeRoots: [workspace], repositories: [], destinations: [alpha.endpoint, beta.endpoint] },
    model: { endpoint: model.endpoint, provider: 'fixture', model: 'profile-mcp-fixture', apiKeyFile: keyFile, allowInsecureLoopback: true,
      transport: { privateAddresses: [{ origin: model.origin, address: '127.0.0.1' }] } },
    isolationMode: 'development', requireImmovableWriteRoots: false,
    network: { trustedOrigins: [alpha.origin, beta.origin], maximumOrigins: [alpha.origin, beta.origin], permitNewPublicDestinations: false,
      transport: { privateAddresses: [{ origin: alpha.origin, address: '127.0.0.1' }, { origin: beta.origin, address: '127.0.0.1' }] } },
    mcpServers: [{ id: 'alpha', endpoint: alpha.endpoint, allowInsecureLoopback: true }, { id: 'beta', endpoint: beta.endpoint, allowInsecureLoopback: true }],
    localMcpProxies: [{ id: 'gateway', tools: [proxySchema('alpha'), proxySchema('beta')] }],
    taskTimeoutMs: 20_000,
  }
  writeFileSync(config, JSON.stringify(profile))
  try {
    const result = await promisify(execFile)(process.execPath, ['--import', 'tsx', 'src/production-launcher.ts', '--config', config, '--task-file', taskFile], {
      cwd: new URL('..', import.meta.url), timeout: 25_000,
    })
    const output = JSON.parse(result.stdout) as { status: string; answer: string; modelRequests: number }
    assert.equal(output.status, 'completed', result.stdout + result.stderr)
    assert.equal(output.answer, 'Both protected MCP references were fetched.')
    assert.equal(output.modelRequests, 3)
    assert.deepEqual(alpha.requests.filter(request => request.method === 'tools/call').length, 1)
    assert.deepEqual(beta.requests.filter(request => request.method === 'tools/call').length, 1)
    assert.ok(modelPayloads.every(payload => payload.tools?.some(tool => tool.function?.name === 'mcp_gateway_alpha_lookup')
      && payload.tools?.some(tool => tool.function?.name === 'mcp_gateway_beta_lookup')))

    const evidence = new EvidenceStore(state, readHostFile(join(state, 'evidence.key'), 32, true))
    let localEndpoint = ''
    try {
      const events = evidence.readAll()
      const dispatched = events.filter(event => event.kind === 'mcp.proxy-dispatch')
      assert.deepEqual(dispatched.map(event => (event.data as { targetTool: string }).targetTool).sort(), ['mcp_alpha_lookup', 'mcp_beta_lookup'])
      assert.equal(events.filter(event => event.kind === 'mcp.proxy-completed' && !(event.data as { isError: boolean }).isError).length, 2)
      assert.equal(events.filter(event => event.kind === 'mcp.proxy-returned').length, 2)
      localEndpoint = String(events.find(event => event.kind === 'mcp.descriptor' && (event.data as { serverId: string }).serverId === 'gateway')?.data
        && (events.find(event => event.kind === 'mcp.descriptor' && (event.data as { serverId: string }).serverId === 'gateway')!.data as { endpoint: string }).endpoint)
      assert.ok(localEndpoint.startsWith('http://127.0.0.1:'))
      assert.equal(JSON.stringify(events).includes('Synthetic_Profile_MCP_Key_52971'), false)
      assert.equal(evidence.verify().hash, JSON.parse(result.stdout).evidenceHead.hash)
    } finally { evidence.close() }
    await assert.rejects(fetch(localEndpoint + '/mcp'), /fetch failed/u)
    for (const filename of ['evidence.sqlite', 'evidence.sqlite-wal', 'evidence.sqlite-shm']) {
      const evidencePath = join(state, filename)
      if (existsSync(evidencePath)) assert.equal(readFileSync(evidencePath).includes(Buffer.from('Synthetic_Profile_MCP_Key_52971')), false)
    }
  } finally {
    await Promise.all([alpha.close(), beta.close(), closeServer(model.server)])
  }
})
