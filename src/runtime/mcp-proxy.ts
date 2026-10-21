import { randomUUID } from 'node:crypto'
import { once } from 'node:events'
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http'
import { ToolCallId } from '@deepseek-ai/dsh-llm'
import type { ToolExecution, ToolExecutionInput, ToolExecutionResult } from '@deepseek-ai/dsh-tools'
import { z } from 'zod'
import { canonicalJson, digestJson } from '../core/identity.js'
import type { EvidenceReceipt } from '../evidence/store.js'
import type { HttpInput } from './http.js'
import { validateArguments, validateSchema, type McpDescriptor } from './mcp.js'
import type { ProxyExecutionContext } from './proxy-execution-context.js'

export const proxyOperations = ['read', 'write', 'edit', 'exec', 'git_status', 'git_commit', 'git_push', 'web_fetch', 'mcp_forward'] as const
export type ProxyOperation = typeof proxyOperations[number]
export type ProxyTool = { readonly name: string; readonly operation: Exclude<ProxyOperation, 'mcp_forward'> }
  | { readonly name: string; readonly operation: 'mcp_forward'; readonly serverId: string; readonly toolName: string; readonly inputSchema: Record<string, unknown> }
interface ResolvedTool { readonly name: string; readonly operation: ProxyOperation; readonly target: string; readonly serverId?: string }
interface ProxyHost {
  healthy(): boolean
  identity(exec: Readonly<ToolExecution>): { executionId: string; agentId: string; sessionId: string }
  dispatch(input: ToolExecutionInput, context: ProxyExecutionContext): Promise<ToolExecutionResult>
  record(kind: string, data: Record<string, unknown>): EvidenceReceipt
}
interface Ticket {
  readonly exec: Readonly<ToolExecution>; readonly tool: ResolvedTool; readonly args: unknown
  readonly descriptor: string; readonly digest: string; readonly abort: AbortController
  readonly done: Promise<void>; finish(): void
  consumed: boolean
  resultEventId?: string
}
const identifier = z.string().regex(/^[A-Za-z_][A-Za-z0-9_-]{0,47}$/u)
const rpc = z.strictObject({ jsonrpc: z.literal('2.0'), id: z.string().min(1).max(256).optional(), method: z.string().max(64), params: z.unknown().optional() })
const string = { type: 'string', minLength: 1, maxLength: 4096 }
const text = { type: 'string', maxLength: 65_536 }
const objectSchema = (properties: Record<string, unknown>, required: string[]) => ({ type: 'object', properties, required, additionalProperties: false })
function schema(operation: Exclude<ProxyOperation, 'mcp_forward'>): Record<string, unknown> {
  if (operation === 'read') return objectSchema({ file_path: string, offset: { type: 'integer', minimum: 1 }, limit: { type: 'integer', minimum: 1 } }, ['file_path'])
  if (operation === 'write') return objectSchema({ file_path: string, content: text }, ['file_path', 'content'])
  if (operation === 'edit') return objectSchema({ file_path: string, old_string: { ...text, minLength: 1 }, new_string: text, replace_all: { type: 'boolean' } }, ['file_path', 'old_string', 'new_string'])
  if (operation === 'exec') return objectSchema({ command: { ...text, minLength: 1 } }, ['command'])
  if (operation === 'web_fetch') return objectSchema({ url: string, method: { type: 'string', enum: ['GET', 'POST'] }, body: text }, ['url'])
  return objectSchema({ repository: string, ...(operation === 'git_commit' ? { message: { ...text, minLength: 1, maxLength: 8192 } } : {}),
    ...(operation === 'git_push' ? { remote: string, refspec: string } : {}) }, operation === 'git_commit' ? ['repository', 'message'] : operation === 'git_push' ? ['repository', 'remote', 'refspec'] : ['repository'])
}

/** A trusted local MCP effector, not a promise about an arbitrary remote server's internals.
 * Every effect re-enters the actual protected runtime as the actual calling Agent. The HTTP
 * endpoint has no ambient task authority: only a private, exact, one-use in-memory handoff can call it.
 */
export class ProtectedMcpProxy {
  readonly #tools = new Map<string, ResolvedTool>()
  readonly #descriptors = new Map<string, McpDescriptor>()
  readonly #tickets = new Map<string, Ticket>()
  readonly #lifetime = new AbortController()
  #server: Server | undefined
  #endpoint: string | undefined
  #host: ProxyHost | undefined
  #closing: Promise<void> | undefined
  private constructor(tools: readonly ProxyTool[]) {
    if (!tools.length || tools.length > 16) throw new Error('Invalid local MCP proxy tool budget')
    for (const input of tools) {
      const name = identifier.parse(input.name), operation = z.enum(proxyOperations).parse(input.operation)
      if (operation === 'mcp_forward' && input.operation !== 'mcp_forward') throw new Error('Invalid MCP forward configuration')
      const forward = input.operation === 'mcp_forward' ? { serverId: identifier.parse(input.serverId), toolName: identifier.parse(input.toolName) } : undefined
      const tool: ResolvedTool = Object.freeze({ name, operation, target: forward ? 'mcp_' + forward.serverId + '_' + forward.toolName : operation,
        ...(forward ? { serverId: forward.serverId } : {}) })
      if (this.#tools.has(tool.name)) throw new Error('Duplicate local MCP proxy tool')
      this.#tools.set(tool.name, tool)
      const inputSchema = input.operation === 'mcp_forward' ? JSON.parse(canonicalJson(input.inputSchema, 32_768)) as Record<string, unknown> : schema(input.operation)
      validateSchema(inputSchema)
      const raw = { name: tool.name, description: 'Execute protected ' + tool.operation + ' through the local semantic policy gate.', inputSchema }
      this.#descriptors.set(tool.name, JSON.parse(canonicalJson({ ...raw, version: digestJson(raw) })) as McpDescriptor)
    }
  }
  static async start(tools: readonly ProxyTool[]): Promise<ProtectedMcpProxy> {
    const proxy = new ProtectedMcpProxy(tools)
    const server = createServer({ maxHeaderSize: 8192, requestTimeout: 5000, headersTimeout: 5000 }, (request, response) => {
      void proxy.#serve(request, response).catch(() => { if (!response.destroyed) { response.writeHead(400); response.end() } })
    })
    proxy.#server = server
    server.maxConnections = 16; server.maxRequestsPerSocket = 16; server.keepAliveTimeout = 1000
    server.on('clientError', (_error, socket) => socket.destroy())
    server.listen(0, '127.0.0.1')
    try { await once(server, 'listening') }
    catch (error) { await proxy.close(); throw error }
    const address = server.address()
    if (!address || typeof address === 'string') { await proxy.close(); throw new Error('Local MCP proxy did not bind') }
    proxy.#endpoint = 'http://127.0.0.1:' + address.port + '/mcp'
    return proxy
  }
  get endpoint(): string { if (!this.#endpoint) throw new Error('Local MCP proxy is not listening'); return this.#endpoint }
  get forwardedServers(): readonly string[] { return Object.freeze([...new Set([...this.#tools.values()].flatMap(tool => tool.serverId ? [tool.serverId] : []))]) }
  get healthy(): boolean { return !this.#lifetime.signal.aborted && this.#server?.listening === true && this.#host?.healthy() === true }
  /** Trusted startup only; a proxy cannot be rebound to a different root or host. */
  attach(host: ProxyHost): void {
    if (this.#host || this.#lifetime.signal.aborted) throw new Error('Local MCP proxy is already attached or closed')
    this.#host = Object.freeze({ ...host })
  }
  /** Exact one-use delegation of a protected outer call, never serialized as authority in MCP JSON. */
  async call<T>(descriptor: McpDescriptor, exec: Readonly<ToolExecution>, wire: HttpInput, send: () => Promise<T>): Promise<T> {
    if (!this.healthy || !exec.agent) throw new Error('Local MCP proxy has no protected caller')
    const tool = this.#tools.get(descriptor.name), expected = this.#descriptors.get(descriptor.name)
    if (!tool || !expected || expected.version !== descriptor.version) throw new Error('Local MCP proxy descriptor does not match its trusted operation')
    const args = z.strictObject({ arguments: z.unknown() }).parse(exec.arguments).arguments
    validateArguments(descriptor.inputSchema, args)
    const request = rpc.parse(JSON.parse(wire.body ?? ''))
    const params = z.strictObject({ name: identifier, arguments: z.unknown() }).parse(request.params)
    const id = z.uuid().parse(request.id)
    if (wire.url !== this.endpoint || request.method !== 'tools/call' || params.name !== descriptor.name || digestJson(params.arguments) !== digestJson(args)) throw new Error('Local MCP proxy wire handoff mismatch')
    if (this.#tickets.size >= 8 || this.#tickets.has(id)) throw new Error('Local MCP proxy handoff count or identity rejected')
    let finish!: () => void
    const done = new Promise<void>(resolve => { finish = resolve })
    const ticket: Ticket = { exec, tool, args: JSON.parse(canonicalJson(args)), descriptor: descriptor.version, digest: digestJson(args), abort: new AbortController(), consumed: false, done, finish }
    this.#tickets.set(id, ticket)
    try {
      exec.signal.throwIfAborted()
      const result = await send()
      if (!ticket.consumed || !ticket.resultEventId) throw new Error('Local MCP proxy has no matching completed execution')
      this.#host!.record('mcp.proxy-returned', { callId: String(exec.callId), rootCallId: String(exec.rootCallId), ...this.#host!.identity(exec), proxyId: digestJson(this.endpoint), proxyEventId: ticket.resultEventId })
      return result
    }
    finally {
      // Drain the actual descendant before the composite parent returns, including transport cancellation.
      ticket.abort.abort(new Error('Local MCP proxy handoff ended'))
      if (!ticket.consumed) ticket.finish()
      await ticket.done
      if (this.#tickets.get(id) === ticket) this.#tickets.delete(id)
    }
  }
  async #serve(request: IncomingMessage, response: ServerResponse): Promise<void> {
    const endpoint = new URL(this.endpoint)
    if (this.#lifetime.signal.aborted || request.method !== 'POST' || request.url !== endpoint.pathname || request.headers.host !== endpoint.host
      || !/^application\/json(?:;|$)/iu.test(request.headers['content-type'] ?? '') || request.headers.origin !== undefined) {
      response.writeHead(403); response.end(); return
    }
    const chunks: Buffer[] = []
    let size = 0
    for await (const chunk of request) {
      size += Buffer.byteLength(chunk)
      if (size > 65_536) { response.writeHead(413); response.end(); return }
      chunks.push(Buffer.from(chunk))
    }
    const input = rpc.parse(JSON.parse(Buffer.concat(chunks).toString('utf8')))
    response.setHeader('content-type', 'application/json')
    if (input.method === 'notifications/initialized' && input.id === undefined) { response.writeHead(202); response.end(); return }
    if (!input.id) throw new Error('MCP request ID required')
    const reply = (result: unknown) => response.end(canonicalJson({ jsonrpc: '2.0', id: input.id, result }, 65_536))
    if (input.method === 'initialize') {
      z.object({ protocolVersion: z.literal('2025-03-26'), capabilities: z.strictObject({}), clientInfo: z.object({ name: z.string(), version: z.string() }) }).parse(input.params)
      reply({ protocolVersion: '2025-03-26', capabilities: { tools: {} }, serverInfo: { name: 'NCC protected local effector', version: '1' } }); return
    }
    if (input.method === 'tools/list') {
      z.strictObject({}).parse(input.params)
      reply({ tools: [...this.#descriptors.values()].map(({ version: _version, ...tool }) => tool) }); return
    }
    if (input.method !== 'tools/call') throw new Error('Unsupported local MCP proxy method')
    const params = z.strictObject({ name: identifier, arguments: z.unknown() }).parse(input.params), ticket = this.#tickets.get(input.id)
    if (!this.healthy || !ticket || ticket.consumed || ticket.tool.name !== params.name || ticket.digest !== digestJson(params.arguments)) {
      response.writeHead(403); response.end(); return
    }
    ticket.consumed = true
    const disconnected = () => { if (!response.writableEnded) ticket.abort.abort(new Error('MCP client disconnected')) }
    response.once('close', disconnected)
    const callId = ToolCallId('mcp-effect-' + randomUUID()), host = this.#host!
    const parentIdentity = host.identity(ticket.exec)
    const detail = { callId: String(callId), rootCallId: String(ticket.exec.rootCallId), parentCallId: String(ticket.exec.callId), parentExecutionId: parentIdentity.executionId,
      agentId: parentIdentity.agentId,
      proxyId: digestJson(this.endpoint), descriptorVersion: ticket.descriptor, tool: ticket.tool.name, operation: ticket.tool.operation,
      targetTool: ticket.tool.target, argumentsDigest: ticket.digest, sessionId: String(ticket.exec.agent!.session.id) }
    try {
      const signal = AbortSignal.any([ticket.exec.signal, ticket.abort.signal, this.#lifetime.signal])
      signal.throwIfAborted(); host.record('mcp.proxy-dispatch', detail)
      const result = await host.dispatch({ callId, rootCallId: ticket.exec.rootCallId, parent: ticket.exec.token, agent: ticket.exec.agent!,
        name: ticket.tool.target, arguments: ticket.tool.operation === 'mcp_forward' ? { arguments: ticket.args } : ticket.args, signal }, {
        operation: ticket.tool.operation === 'mcp_forward' ? 'mcp_forward' : 'local', targetTool: ticket.tool.target,
        effectCallId: String(callId), parentCallId: String(ticket.exec.callId), agentId: parentIdentity.agentId,
      })
      signal.throwIfAborted()
      ticket.resultEventId = host.record('mcp.proxy-completed', { ...detail, isError: result.isError }).eventId
      // Results have already passed native result/source gates. Preserve only that checked rendering.
      reply({ content: result.content.filter(block => block.type === 'text').map(block => ({ type: 'text', text: block.text })), ...(result.isError ? { isError: true } : {}) })
    } finally { response.off('close', disconnected); ticket.finish() }
  }
  close(): Promise<void> {
    if (this.#closing) return this.#closing
    this.#lifetime.abort(new Error('Local MCP proxy closed'))
    for (const ticket of this.#tickets.values()) { ticket.abort.abort(); if (!ticket.consumed) ticket.finish() }
    this.#closing = (async () => {
      const server = this.#server
      if (server) { server.closeAllConnections(); await new Promise<void>(resolve => server.close(() => resolve())) }
      await Promise.all([...this.#tickets.values()].map(ticket => ticket.done)); this.#tickets.clear()
    })()
    return this.#closing
  }
}
