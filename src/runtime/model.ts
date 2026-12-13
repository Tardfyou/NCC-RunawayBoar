import { LlmAdapter, ToolCallId, type GenerateOptions, type StreamChunk, type TokenUsage } from '@deepseek-ai/dsh-llm'
import { randomUUID } from 'node:crypto'
import { execFile } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { promisify } from 'node:util'
import { join } from 'node:path'
import { packageDirectory } from '../ingress/document.js'
import { z } from 'zod'
import { PinnedHttpTransport, type HttpOptions, type HttpResolver, type HttpTransport } from './http.js'
import { canonicalJson, digestJson } from '../core/identity.js'
import { dataViews } from '../core/dataflow.js'
import { evidenceEvent, type EvidenceEvent, type EvidenceReceipt } from '../evidence/store.js'
import { loadDeepSeekV41FlashReference, mapLocalReferenceTokens, type LocalReferenceTokenMap, type ModelTextField, type ModelTextSourceSpan } from './tokenizer-reference.js'

export interface PinnedChatOptions {
  readonly endpoint: string
  readonly provider: string
  readonly model: string
  readonly apiKey: string
  readonly maxOutputTokens?: number
  /** Explicit localhost development service only; remote endpoints always require TLS. */
  readonly allowInsecureLoopback?: boolean
  readonly transport?: HttpOptions
  /** Adds pinned local reference token spans; it does not establish remote prompt equivalence. */
  readonly includeLocalReferenceTokenMap?: boolean
}
interface Binding {
  readonly root: string
  readonly sessionId?: string
  readonly agentId?: string
  readonly signal: AbortSignal
  healthy(): boolean
  admit(payload: unknown): void
  readonly evidence: { append(event: EvidenceEvent): EvidenceReceipt }
  readonly registerModelSource?: (input: { readonly kind: 'code' | 'mcp-description'; readonly locator: string; readonly text: string; readonly parentSourceId?: string }) => string
  readonly resolveModelBlockSource?: (messageId: string | undefined, block: number, text: string) => string | undefined
}
const execFileAsync = promisify(execFile)

interface LocalBinding extends Binding { readonly sessionId?: string; readonly agentId?: string }

export interface N14LocalAdapterOptions {
  readonly provider: string
  readonly model: string
  readonly contextLimit?: number
  readonly pythonPath?: string
  readonly probeToolCall?: { readonly name: string; readonly arguments: unknown }
}

/**
 * Development-only, file-bound local GGUF route used to produce independently
 * verifiable token evidence. It is deliberately separate from PinnedChatAdapter
 * and never represents DeepSeek API equivalence.
 */
export class N14LocalAdapter extends LlmAdapter {
  readonly #provider: string
  readonly #model: string
  readonly #contextLimit: number
  readonly #pythonPath: string
  readonly #probeToolCall: N14LocalAdapterOptions['probeToolCall']
  #binding: LocalBinding | undefined
  #probeUsed = false
  constructor(options: N14LocalAdapterOptions) {
    super()
    this.#provider = name.parse(options.provider); this.#model = name.parse(options.model)
    this.#contextLimit = options.contextLimit ?? 2048
    if (!Number.isSafeInteger(this.#contextLimit) || this.#contextLimit < 1 || this.#contextLimit > 32_768) throw new Error('Invalid local model context limit')
    this.#pythonPath = options.pythonPath ?? join(packageDirectory(), '.codex-work/n14-venv/bin/python')
    this.#probeToolCall = options.probeToolCall
  }
  bindSession(binding: LocalBinding): void {
    if (this.#binding) throw new Error('Local model route is already bound to a session')
    this.#binding = Object.freeze({ ...binding })
  }
  override async resolveModel(provider: string, model: string) {
    if (provider !== this.#provider || model !== this.#model) throw new Error('Model route differs from the pinned local model')
    return { provider, id: model, name: model, inputModalities: ['text' as const] }
  }
  override async *stream(options: GenerateOptions): AsyncIterable<StreamChunk> {
    if (options.provider !== this.#provider || options.model !== this.#model) throw new Error('Model route differs from the pinned local model')
    const binding = this.#binding
    if (!binding || options.sessionId !== (binding.sessionId ?? binding.root) || !binding.healthy()) throw new Error('Local model route has no healthy owning session')
    const signal = options.signal ? AbortSignal.any([options.signal, binding.signal]) : binding.signal
    signal.throwIfAborted()
    const directory = mkdtempSync(join('/tmp', 'ncc-n14-local-'))
    const requestPath = join(directory, 'request.json'), artifactPath = join(directory, 'artifact.json')
    try {
      const components: Record<string, unknown>[] = []
      if (options.system) components.push({ sourceId: randomUUID(), kind: 'system-prompt', label: 'system', text: options.system, role: 'system' })
      for (const message of options.messages) {
        for (const [index, block] of message.content.entries()) if (block.type === 'text') {
          const source = message.source as unknown as Record<string, unknown>
          components.push({ sourceId: binding.resolveModelBlockSource?.(message.id === undefined ? undefined : String(message.id), index, block.text)
            ?? (typeof source.sourceId === 'string' ? source.sourceId : randomUUID()),
          kind: typeof source.kind === 'string' ? source.kind : `message-${message.role}`, label: message.role, text: block.text, role: message.role })
        }
        if (message.role === 'assistant') for (const block of message.content) if (block.type === 'tool-call') {
          const sourceId = binding.registerModelSource?.({ kind: 'code', locator: 'model-tool-call:' + block.name, text: block.arguments }) ?? randomUUID()
          components.push({ sourceId, kind: 'model-tool-call', label: block.name, text: block.arguments, role: 'assistant' })
        }
      }
      for (const tool of options.tools ?? []) {
        const sourceId = binding.registerModelSource?.({ kind: 'mcp-description', locator: 'mcp-model-tool:' + tool.name, text: JSON.stringify(tool.parameters) }) ?? randomUUID()
        components.push({ sourceId, kind: 'mcp-description', label: tool.name, text: JSON.stringify(tool.parameters), role: 'tool-definition' })
      }
      writeFileSync(requestPath, JSON.stringify({ components }), { mode: 0o600 })
      const artifactArgs = ['scripts/n14-local-inference.py', '--request', requestPath, '--artifact', artifactPath, '--context-limit', String(this.#contextLimit)]
      let stdout = '', stderr = ''
      try {
        const result = await execFileAsync(this.#pythonPath, artifactArgs, { cwd: packageDirectory(), signal, maxBuffer: 16 * 1024 * 1024 })
        stdout = result.stdout; stderr = result.stderr
      } catch (error) {
        stdout = String((error as { stdout?: string }).stdout ?? ''); stderr = String((error as { stderr?: string }).stderr ?? error)
      }
      signal.throwIfAborted()
      const artifact = JSON.parse(readFileSync(artifactPath, 'utf8')) as Record<string, unknown>
      const kind = artifact.outcome === 'rejected' ? 'model.local-token-rejected' : 'model.local-token-trace'
      binding.evidence.append(evidenceEvent(kind, binding.root, 'model-local-' + randomUUID(), { ...artifact, modelIdentity: artifact.model, pathKind: 'real-local-model-inference', provider: this.#provider, model: this.#model, sessionId: binding.sessionId ?? binding.root, agentId: binding.agentId ?? 'main', stderr: stderr.slice(0, 2048) }))
      if (artifact.outcome === 'rejected') throw new Error('Local model context overflow')
      if (this.#probeToolCall && !this.#probeUsed) {
        this.#probeUsed = true
        const id = ToolCallId('n14-local-' + randomUUID())
        const args = JSON.stringify(this.#probeToolCall.arguments)
        yield { type: 'block-start', index: 0, blockType: 'tool-call' }
        yield { type: 'tool-call-delta', index: 0, id, name: this.#probeToolCall.name, argumentsDelta: args }
        yield { type: 'block-end', index: 0, block: { type: 'tool-call', id, name: this.#probeToolCall.name, arguments: args } }
        yield { type: 'finish', reason: { kind: 'tool-calls' } }
        return
      }
      const completion = String((artifact.inference as Record<string, unknown> | undefined)?.completion ?? '').trim() || 'Local inference completed.'
      yield { type: 'block-start', index: 0, blockType: 'text' }
      yield { type: 'text-delta', index: 0, text: completion }
      yield { type: 'block-end', index: 0, block: { type: 'text', text: completion } }
      const usage = (artifact.inference as Record<string, unknown> | undefined)?.usage as Record<string, unknown> | undefined
      if (usage && Number.isSafeInteger(usage.prompt_tokens) && Number.isSafeInteger(usage.completion_tokens)) yield { type: 'usage', usage: { inputTokens: Number(usage.prompt_tokens), outputTokens: Number(usage.completion_tokens), totalTokens: Number(usage.total_tokens ?? Number(usage.prompt_tokens) + Number(usage.completion_tokens)) } }
      yield { type: 'finish', reason: { kind: 'stop' } }
    } finally { rmSync(directory, { recursive: true, force: true }) }
  }
}
interface ContentSourceMap {
  readonly version: 'chat-completions-decoded-field-utf8/1'
  readonly spans: readonly ModelTextSourceSpan[]
}
const name = z.string().regex(/^[A-Za-z0-9_][A-Za-z0-9_.:/-]{0,127}$/u)
const callSchema = z.object({ id: z.string().min(1).max(256), type: z.literal('function'), function: z.object({ name, arguments: z.string().max(65_536) }) })
const responseSchema = z.object({
  choices: z.array(z.object({
    index: z.literal(0), finish_reason: z.enum(['stop', 'tool_calls', 'length']),
    message: z.object({ role: z.literal('assistant'), content: z.string().nullable().optional(),
      reasoning_content: z.string().nullable().optional(), tool_calls: z.array(callSchema).max(16).optional(),
      refusal: z.string().nullable().optional() }),
  })).length(1),
  usage: z.object({ prompt_tokens: z.number().int().nonnegative(), completion_tokens: z.number().int().nonnegative(),
    total_tokens: z.number().int().nonnegative().optional(), prompt_cache_hit_tokens: z.number().int().nonnegative().optional(),
    completion_tokens_details: z.object({ reasoning_tokens: z.number().int().nonnegative().optional() }).optional() }).optional(),
})

/** Bounded Chat Completions transport. Responses are fully buffered; no SSE, retries or redirect following. */
export class PinnedChatAdapter extends LlmAdapter {
  readonly #transport: HttpTransport
  readonly #key: string
  readonly #endpoint: string
  readonly #provider: string
  readonly #model: string
  readonly #maxTokens: number
  readonly #recipientId: string
  readonly #routeVersion: string
  readonly #forkOptions: PinnedChatOptions
  readonly #referenceTokenizer: ReturnType<typeof loadDeepSeekV41FlashReference> | undefined
  #binding: Binding | undefined
  get recipientId(): string { return this.#recipientId }
  get endpoint(): string { return this.#endpoint }
  get provider(): string { return this.#provider }
  get model(): string { return this.#model }
  get maxOutputTokens(): number { return this.#maxTokens }
  get routeVersion(): string { return this.#routeVersion }
  constructor(input: PinnedChatOptions, resolver?: HttpResolver, transport?: HttpTransport) {
    super()
    const endpoint = new URL(input.endpoint)
    if (endpoint.username || endpoint.password || endpoint.search || endpoint.hash || /[\s\u0000-\u001f\u007f]/u.test(input.endpoint)) throw new Error('Invalid model endpoint')
    const local = ['127.0.0.1', '[::1]', 'localhost'].includes(endpoint.hostname)
    if (endpoint.protocol !== 'https:' && !(input.allowInsecureLoopback === true && local && endpoint.protocol === 'http:')) throw new Error('Model endpoint requires HTTPS or an explicit localhost development exception')
    this.#provider = name.parse(input.provider); this.#model = name.parse(input.model)
    if (!/^[\x21-\x7e]{16,512}$/u.test(input.apiKey)) throw new Error('Invalid model credential')
    this.#key = input.apiKey; this.#endpoint = endpoint.href
    this.#forkOptions = Object.freeze({ ...input, ...(input.transport ? { transport: JSON.parse(canonicalJson(input.transport)) as HttpOptions } : {}) })
    this.#referenceTokenizer = input.includeLocalReferenceTokenMap ? loadDeepSeekV41FlashReference() : undefined
    this.#maxTokens = input.maxOutputTokens ?? 4096
    if (!Number.isSafeInteger(this.#maxTokens) || this.#maxTokens < 1 || this.#maxTokens > 8192) throw new Error('Invalid model output budget')
    this.#transport = transport ?? new PinnedHttpTransport({ ...input.transport, maxRedirects: 0 }, resolver)
    this.#recipientId = 'chat:' + endpoint.href + '#model=' + encodeURIComponent(this.#model)
    this.#routeVersion = digestJson({ recipient: this.#recipientId, provider: this.#provider, maxTokens: this.#maxTokens,
      transport: this.#transport.version, protocol: 'chat-completions-buffered/1',
      ...(this.#referenceTokenizer ? { localReferenceTokenizer: { id: this.#referenceTokenizer.tokenizerId,
        revision: this.#referenceTokenizer.revision, sha256: this.#referenceTokenizer.tokenizerSha256 } } : {}) })
  }
  /** Trusted session ownership only: a route cannot be reused by a second session or without parent gates. */
  bindSession(binding: Binding): void {
    if (this.#binding) throw new Error('Model route is already bound to a session')
    this.#binding = Object.freeze({ ...binding })
  }
  /** Trusted ownership split: private credentials stay inside a new independently bound adapter. */
  fork(): PinnedChatAdapter { return new PinnedChatAdapter(this.#forkOptions, undefined, this.#transport) }
  override async resolveModel(provider: string, model: string) {
    this.#assertRoute(provider, model)
    return { provider, id: model, name: model, inputModalities: ['text' as const] }
  }
  #assertRoute(provider: string, model: string): void {
    if (provider !== this.#provider || model !== this.#model) throw new Error('Model route differs from the pinned endpoint')
  }
  #assertNoCredential(value: unknown): void {
    const failure = () => new Error('Model payload or response contains a transport credential or cannot be inspected')
    if (canonicalJson(value, 262_144).includes(this.#key)) throw failure()
    let nodes = 0, fields = 0, views = 0, bytes = 0
    let offsets = new Set<number>([0])
    const inspect = (text: string, fragments: boolean): readonly string[] => {
      if (++fields > 8192) throw failure()
      const decoded = dataViews(text, { expandJson: false })
      if (decoded.reasons.length) throw failure()
      const texts = new Set(decoded.texts)
      // The prose decoder skips short tokens; protocol fields can contain short or URL-safe Base64.
      if (/^[A-Za-z0-9+/_-]{2,}={0,2}$/u.test(text)) {
        const normalized = text.replace(/-/gu, '+').replace(/_/gu, '/').replace(/=+$/u, '')
        const buffer = Buffer.from(normalized, 'base64')
        if (buffer.toString('base64').replace(/=+$/u, '') === normalized) {
          let plain: string | undefined
          try { plain = new TextDecoder('utf-8', { fatal: true }).decode(buffer) } catch { /* Binary is not a credential string. */ }
          if (plain !== undefined) {
            const additional = dataViews(plain, { expandJson: false })
            if (additional.reasons.length) throw failure()
            for (const item of additional.texts) texts.add(item)
          }
        }
      }
      const previous = [...offsets], next = new Set(offsets)
      for (const item of texts) {
        if (++views > 8192 || (bytes += Buffer.byteLength(item)) > 4_194_304) throw failure()
        if (item.includes(this.#key)) throw failure()
        if (fragments && item) {
          if (item.length >= 8 && item.length < this.#key.length && this.#key.includes(item)) throw failure()
          for (const offset of previous) if (this.#key.startsWith(item, offset)) next.add(offset + item.length)
        }
      }
      if (fragments) {
        offsets = next
        if (offsets.has(this.#key.length)) throw failure()
      }
      return [...texts]
    }
    const visit = (node: unknown, depth: number): void => {
      if (++nodes > 8192 || depth > 64) throw failure()
      if (typeof node === 'string') {
        const decoded = inspect(node, true), parsed = new Set<string>()
        for (const text of decoded) {
          if (!/^\s*(?:"|\{|\[)/u.test(text)) continue
          let child: unknown
          try { child = JSON.parse(text) } catch { continue }
          const identity = canonicalJson(child, 262_144)
          if (parsed.has(identity)) continue
          parsed.add(identity); visit(child, depth + 1)
        }
      } else if (Array.isArray(node)) {
        for (const child of node) visit(child, depth + 1)
      } else if (node && typeof node === 'object') {
        for (const [key, child] of Object.entries(node)) { inspect(key, false); visit(child, depth + 1) }
      }
    }
    visit(value, 0)
  }
  #payload(options: GenerateOptions): { readonly payload: Record<string, unknown>; readonly contentSourceMap: ContentSourceMap; readonly localReferenceTokenMap?: LocalReferenceTokenMap } {
    if (options.reasoningEffort !== undefined) throw new Error('This model profile does not support an explicit reasoning effort')
    const messages: Record<string, unknown>[] = [], pending = new Set<string>(), seen = new Set<string>()
    const spans: ModelTextSourceSpan[] = [], referenceFields: ModelTextField[] = []
    const addSpan = (span: ModelTextSourceSpan): void => {
      if (span.fieldStartByte !== span.fieldEndByte) spans.push(span)
    }
    const byteLength = (text: string): number => {
      const bytes = Buffer.from(text, 'utf8')
      if (bytes.toString('utf8') !== text) throw new Error('Model content cannot be mapped to UTF-8 source offsets')
      return bytes.length
    }
    if (options.system !== undefined) {
      const endByte = byteLength(options.system)
      messages.push({ role: 'system', content: options.system })
      referenceFields.push({ requestMessageIndex: 0, field: 'content', text: options.system })
      addSpan({ requestMessageIndex: 0, field: 'content', fieldStartByte: 0, fieldEndByte: endByte,
        source: { kind: 'generate-options.system', role: 'system', blockIndex: null, blockStartByte: 0, blockEndByte: endByte } })
    }
    for (const [inputMessageIndex, message] of options.messages.entries()) {
      const text: string[] = [], reasoning: string[] = [], calls: { id: string; type: 'function'; function: { name: string; arguments: string } }[] = []
      const messageSource = 'source' in message && message.source && typeof message.source === 'object' ? message.source : undefined
      const messageId = 'id' in message && typeof message.id === 'string' ? message.id : undefined
      const toolCallId = message.role === 'tool' ? message.toolCallId : undefined
      const sourceKind = messageSource && 'kind' in messageSource && typeof messageSource.kind === 'string'
        ? messageSource.kind : message.role === 'tool' ? 'tool-response' : 'request-user-input'
      const sourceId = messageSource && 'sourceId' in messageSource && typeof messageSource.sourceId === 'string'
        ? messageSource.sourceId : undefined
      let textBytes = 0, reasoningBytes = 0
      for (const [blockIndex, block] of message.content.entries()) {
        if (block.type === 'text') {
          const endByte = textBytes + byteLength(block.text)
          addSpan({ requestMessageIndex: messages.length, field: 'content', fieldStartByte: textBytes, fieldEndByte: endByte,
            source: { kind: sourceKind, role: message.role, inputMessageIndex, ...(messageId ? { messageId } : {}), ...(sourceId ? { sourceId } : {}), ...(toolCallId ? { toolCallId } : {}), blockIndex, blockStartByte: 0, blockEndByte: endByte - textBytes } })
          textBytes = endByte; text.push(block.text)
        }
        else if (message.role === 'assistant' && block.type === 'reasoning') {
          const endByte = reasoningBytes + byteLength(block.text)
          addSpan({ requestMessageIndex: messages.length, field: 'reasoning_content', fieldStartByte: reasoningBytes, fieldEndByte: endByte,
            source: { kind: sourceKind, role: message.role, inputMessageIndex, ...(messageId ? { messageId } : {}), ...(sourceId ? { sourceId } : {}), blockIndex, blockStartByte: 0, blockEndByte: endByte - reasoningBytes } })
          reasoningBytes = endByte; reasoning.push(block.text)
        }
        else if (message.role === 'assistant' && block.type === 'tool-call') {
          const call = callSchema.parse({ id: block.id, type: 'function', function: { name: block.name, arguments: block.arguments } })
          let parsed: unknown
          try { parsed = JSON.parse(call.function.arguments) } catch { throw new Error('Invalid tool argument history') }
          if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed) || seen.has(call.id)) throw new Error('Invalid tool call identity or arguments')
          seen.add(call.id); calls.push(call)
        } else throw new Error('This model profile only supports text and assistant tool calls')
      }
      if (message.role === 'tool') {
        if (!pending.delete(message.toolCallId)) throw new Error('Tool response has no pending call')
        referenceFields.push({ requestMessageIndex: messages.length, field: 'content', text: text.join('') })
        messages.push({ role: 'tool', tool_call_id: message.toolCallId, content: text.join('') })
      } else {
        if (pending.size) throw new Error('Model history has unresolved tool calls')
        referenceFields.push({ requestMessageIndex: messages.length, field: 'content', text: text.join('') })
        if (reasoning.length) referenceFields.push({ requestMessageIndex: messages.length, field: 'reasoning_content', text: reasoning.join('') })
        messages.push({ role: message.role, content: text.join(''), ...(calls.length ? { tool_calls: calls } : {}), ...(reasoning.length ? { reasoning_content: reasoning.join('') } : {}) })
        for (const call of calls) pending.add(call.id)
      }
    }
    if (pending.size) throw new Error('Model history ends with unresolved tools')
    const maxTokens = options.maxTokens ?? this.#maxTokens
    if (!Number.isSafeInteger(maxTokens) || maxTokens < 1 || maxTokens > this.#maxTokens) throw new Error('Model output exceeds administrator budget')
    if (options.temperature !== undefined && (!Number.isFinite(options.temperature) || options.temperature < 0 || options.temperature > 2)) throw new Error('Invalid model temperature')
    if (options.stop !== undefined && (options.stop.length > 4 || options.stop.some(text => !text || Buffer.byteLength(text) > 256))) throw new Error('Invalid model stop sequences')
    const tools = options.tools?.map(tool => {
      if (tool.deferLoading) throw new Error('Deferred tool loading is not supported by this model profile')
      return { type: 'function', function: { name: name.parse(tool.name), ...(tool.description === undefined ? {} : { description: tool.description }), parameters: tool.parameters } }
    })
    if (tools && (tools.length > 64 || new Set(tools.map(tool => tool.function.name)).size !== tools.length)) throw new Error('Invalid model tool budget or duplicate tool')
    const localReferenceTokenMap = this.#referenceTokenizer
      ? mapLocalReferenceTokens(this.#referenceTokenizer, referenceFields, spans)
      : undefined
    return {
      payload: { model: this.#model, messages, stream: false, max_tokens: maxTokens,
        ...(tools?.length ? { tools } : {}), ...(options.temperature === undefined ? {} : { temperature: options.temperature }), ...(options.stop === undefined ? {} : { stop: options.stop }) },
      contentSourceMap: { version: 'chat-completions-decoded-field-utf8/1', spans },
      ...(localReferenceTokenMap ? { localReferenceTokenMap } : {}),
    }
  }
  override async *stream(options: GenerateOptions): AsyncIterable<StreamChunk> {
    this.#assertRoute(options.provider, options.model)
    const binding = this.#binding
    if (!binding || options.sessionId !== (binding.sessionId ?? binding.root) || !binding.healthy()) throw new Error('Model route has no healthy owning session')
    const signal = options.signal ? AbortSignal.any([options.signal, binding.signal]) : binding.signal
    signal.throwIfAborted()
    const built = this.#payload(options), payload = built.payload
    this.#assertNoCredential({ payload, contentSourceMap: built.contentSourceMap }); binding.admit(payload)
    const requestId = 'model-wire-' + randomUUID()
    binding.evidence.append(evidenceEvent('model.wire-admitted', binding.root, requestId, { recipient: this.#recipientId, routeVersion: this.#routeVersion, payload, contentSourceMap: built.contentSourceMap,
      ...(built.localReferenceTokenMap ? { localReferenceTokenMap: built.localReferenceTokenMap } : {}),
      protocol: 'chat-completions-buffered/1', sessionId: binding.sessionId ?? binding.root, agentId: binding.agentId ?? 'main' }))
    const input = this.#transport.normalize({ url: this.#endpoint, method: 'POST', headers: { authorization: 'Bearer ' + this.#key, 'content-type': 'application/json' }, body: canonicalJson(payload, 65_536) })
    const plan = await this.#transport.plan(input, signal)
    if (!binding.healthy()) throw new Error('Protection ended before model connection')
    signal.throwIfAborted(); binding.admit(payload)
    binding.evidence.append(evidenceEvent('model.transport-dispatch', binding.root, requestId, { recipient: this.#recipientId, routeVersion: this.#routeVersion, addresses: plan.addresses }))
    let response
    try { response = await this.#transport.send(plan, signal) }
    catch { throw new Error(signal.aborted ? 'Model request cancelled' : 'Model transport failed') }
    if (!binding.healthy()) throw new Error('Protection ended before model response publication')
    signal.throwIfAborted()
    this.#assertNoCredential(response.body)
    binding.evidence.append(evidenceEvent('model.transport-response', binding.root, requestId, { status: response.status, bytes: response.bytes, remoteAddress: response.remoteAddress, body: response.body }))
    if (response.status !== 200) throw new Error('Model endpoint rejected the request (HTTP ' + response.status + ')')
    let decoded: unknown
    try { decoded = JSON.parse(response.body) } catch { throw new Error('Model endpoint returned invalid JSON') }
    this.#assertNoCredential(decoded)
    const parsed = responseSchema.safeParse(decoded)
    if (!parsed.success) throw new Error('Model endpoint returned an unsupported completion')
    const choice = parsed.data.choices[0]!, message = choice.message, calls = message.tool_calls ?? []
    if (message.refusal || new Set(calls.map(call => call.id)).size !== calls.length || (calls.length > 0) !== (choice.finish_reason === 'tool_calls')) throw new Error('Model completion has a refusal or inconsistent tool calls')
    for (const call of calls) {
      let args: unknown
      try { args = JSON.parse(call.function.arguments) } catch { throw new Error('Model completion has invalid tool arguments') }
      if (!args || typeof args !== 'object' || Array.isArray(args) || !options.tools?.some(tool => tool.name === call.function.name)) throw new Error('Model completion selected an undeclared tool or invalid arguments')
    }
    const usage = parsed.data.usage
    let translatedUsage: TokenUsage | undefined
    if (usage) {
      const cache = usage.prompt_cache_hit_tokens ?? 0, reasoning = usage.completion_tokens_details?.reasoning_tokens
      const total = usage.prompt_tokens + usage.completion_tokens
      if (!Number.isSafeInteger(usage.prompt_tokens) || !Number.isSafeInteger(usage.completion_tokens)
        || !Number.isSafeInteger(total) || (usage.total_tokens !== undefined && usage.total_tokens !== total)
        || (usage.total_tokens !== undefined && !Number.isSafeInteger(usage.total_tokens))
        || !Number.isSafeInteger(cache) || cache > usage.prompt_tokens
        || (reasoning !== undefined && (!Number.isSafeInteger(reasoning) || reasoning > usage.completion_tokens))) {
        throw new Error('Model endpoint returned inconsistent token usage')
      }
      translatedUsage = { inputTokens: usage.prompt_tokens - cache, outputTokens: usage.completion_tokens, ...(cache ? { cacheReadTokens: cache } : {}),
        ...(usage.total_tokens === undefined ? {} : { totalTokens: usage.total_tokens }), ...(reasoning === undefined ? {} : { reasoningTokens: reasoning }) }
    }
    // No chunk is published until the complete bounded response and every tool call have passed validation.
    let index = 0
    for (const [type, text] of [['reasoning', message.reasoning_content], ['text', message.content]] as const) {
      if (!text) continue
      yield { type: 'block-start', index, blockType: type }
      yield type === 'text' ? { type: 'text-delta', index, text } : { type: 'reasoning-delta', index, text }
      yield { type: 'block-end', index, block: { type, text } }; index++
    }
    for (const call of calls) {
      const id = ToolCallId(call.id)
      yield { type: 'block-start', index, blockType: 'tool-call' }
      yield { type: 'tool-call-delta', index, id, name: call.function.name, argumentsDelta: call.function.arguments }
      yield { type: 'block-end', index, block: { type: 'tool-call', id, name: call.function.name, arguments: call.function.arguments } }; index++
    }
    if (translatedUsage) yield { type: 'usage', usage: translatedUsage }
    yield { type: 'finish', reason: { kind: choice.finish_reason === 'tool_calls' ? 'tool-calls' : choice.finish_reason === 'length' ? 'max-tokens' : 'stop' } }
  }
}
