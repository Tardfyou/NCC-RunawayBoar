import { McpAdmissionError, rejectionFor, type Rejection } from './mcp-admission.js'
import { McpCatalog, definitionChanges, type CheckActor, type CallCheck, type Observation, type Definition } from './mcp-catalog.js'
import type { InjectionDetector, InjectionInspection } from '../core/detector.js'
import type { SourceRegistry } from '../core/sources.js'
import type { DataFlowLedger } from '../core/dataflow.js'
import { randomUUID } from 'node:crypto'
import { z } from 'zod'
import { canonicalJson, digestJson } from '../core/identity.js'
import { type HttpInput, type HttpResponse, type HttpTransport } from './http.js'
import { evidenceEvent, type EvidenceEvent, type EvidenceReceipt } from '../evidence/store.js'
import type { ProtectedMcpProxy } from './mcp-proxy.js'

const protocol = '2025-03-26'
type JsonValue = null | boolean | number | string | JsonValue[] | { [key: string]: JsonValue }
const identifier = z.string().regex(/^[A-Za-z_][A-Za-z0-9_-]{0,47}$/u)
const toolSchema = z.strictObject({ name: identifier, description: z.string().max(8192).default(''), inputSchema: z.record(z.string(), z.unknown()), title: z.string().max(1024).optional(), annotations: z.record(z.string(), z.unknown()).optional(), _meta: z.record(z.string(), z.unknown()).optional() })
export type McpDescriptor = Readonly<z.infer<typeof toolSchema> & { readonly version: string }>
export interface McpServerOptions { readonly id: string; readonly endpoint: string; readonly allowInsecureLoopback?: boolean }
type Field = { path: string; part: 'key' | 'value' | 'document' }
type Inspection = {
  outcome: InjectionInspection['outcome']; sourceId: string; flaggedSourceIds: string[]
  hits: (Field & { sourceId: string; outcome: 'positive' | 'unknown'; ruleIds: string[] })[]
}
type Control = { method: string; dispatchEventId?: string; responseEventId?: string; failureEventId?: string }
export function scanMcpDescriptor(
  context: { root: string; sources: SourceRegistry; detector: InjectionDetector; data: DataFlowLedger },
  locator: string, descriptor: unknown, alreadyObserved = false): Inspection {
  const { root, sources, detector, data } = context
  const text = canonicalJson(descriptor, 65_536)
  const source = sources.register({ kind: 'mcp-description', locator, version: digestJson(descriptor), text, trust: 'external' }, root)
  const inspection: Inspection = { outcome: 'negative', sourceId: source.sourceId, flaggedSourceIds: [], hits: [] }
  const record = (sourceId: string, field: Field, result: InjectionInspection) => {
    if (result.outcome === 'negative') return
    if (field.part !== 'document') inspection.flaggedSourceIds.push(sourceId)
    if (inspection.outcome !== 'positive') inspection.outcome = result.outcome
    const ruleIds = [...new Set(result.findings.filter(f => f.disposition === 'attack').map(f => f.ruleId))]
    inspection.hits.push({ path: field.path, part: field.part, sourceId, outcome: result.outcome, ruleIds })
  }
  record(source.sourceId, { path: '', part: 'document' }, detector.inspect(root, source))
  const fields: (Field & { text: string })[] = []
  const visit = (value: unknown, path: string): void => {
    if (fields.length > 256) throw new Error('MCP descriptor field budget exceeded')
    if (typeof value === 'string') fields.push({ path, part: 'value', text: value })
    else if (Array.isArray(value)) value.forEach((item, index) => visit(item, path + '/' + index))
    else if (value && typeof value === 'object') for (const [key, item] of Object.entries(value)) {
      const pointer = path + '/' + key.replaceAll('~', '~0').replaceAll('/', '~1')
      fields.push({ path: pointer, part: 'key', text: key }); visit(item, pointer)
    }
  }
  visit(descriptor, '')
  if (fields.length > 256) throw new Error('MCP descriptor field budget exceeded')
  for (const field of fields) {
    const leaf = sources.register({ kind: 'mcp-description', locator: locator + '#' + field.part + ':' + field.path, version: source.digest,
      text: field.text, trust: 'derived', parents: [source.sourceId] }, root)
    record(leaf.sourceId, field, detector.inspect(root, leaf))
  }
  // Rechecking identical, already observed bytes after approval must not change the approved data version.
  if (inspection.outcome === 'negative' && !alreadyObserved) {
    data.observe(root, source.sourceId, text)
    for (const field of fields) data.observe(root, source.sourceId, field.text)
  }
  return inspection
}

export function inspectMcpDescriptor(...args: Parameters<typeof scanMcpDescriptor>): boolean {
  return scanMcpDescriptor(...args).outcome === 'negative'
}

type Checked = { raw: Definition; tool: McpDescriptor; supported: boolean; inspection: Inspection | boolean }
type CheckContext = Partial<CheckActor> & { serverId: string; scopeId: string; responseEventId: string; phase: string }

interface McpHost {
  readonly root: string
  readonly evidence: { append(event: EvidenceEvent): EvidenceReceipt }
  healthy(): boolean
  readonly catalog?: McpCatalog
  actor?(): CheckActor
  inspectDescriptor(locator: string, descriptor: unknown, alreadyObserved: boolean): Promise<boolean | Inspection>
}

/** Stateless Streamable HTTP JSON subset. No SSE, sessions, authentication, redirects, callbacks or client capabilities. */
export class McpClient {
  readonly id: string
  readonly endpoint: string
  #descriptors = new Map<string, McpDescriptor>()
  readonly #catalog: McpCatalog
  readonly #registrations = new WeakMap<McpDescriptor, { eventId: string; taskVersion: string | undefined }>()
  #rejections = new Map<string, Rejection>()
  #lastCheck: CheckContext | undefined
  #initialized = false
  #invalid = false
  constructor(input: McpServerOptions, readonly transport: HttpTransport, readonly host: McpHost, readonly proxy?: ProtectedMcpProxy) {
    this.id = identifier.parse(input.id)
    const endpoint = new URL(input.endpoint), loopback = ['127.0.0.1', '[::1]', 'localhost'].includes(endpoint.hostname)
    if (endpoint.protocol !== 'https:' && !(input.allowInsecureLoopback && loopback && endpoint.protocol === 'http:')) throw new Error('MCP endpoint requires TLS or an explicit loopback exception')
    this.endpoint = transport.normalize({ url: input.endpoint }).url
    const owner = host.actor?.()
    this.#catalog = host.catalog ?? new McpCatalog(host.root, this.id, this.endpoint, owner)
    if (this.#catalog.scopeId !== McpCatalog.scope(host.root, this.id, this.endpoint, owner))
      throw new Error('MCP catalog belongs to another server or session')
    if (proxy && proxy.endpoint !== this.endpoint) throw new Error('Local MCP proxy endpoint mismatch')
  }
  get healthy(): boolean { return !this.#invalid && this.host.healthy() }
  descriptor(name: string): McpDescriptor | undefined { return this.#descriptors.get(name) }
  #assert(signal: AbortSignal): void {
    signal.throwIfAborted()
    if (!this.healthy) throw new Error('MCP client protection is not healthy')
  }
  registrationId(tool: McpDescriptor): string {
    const registration = this.#registrations.get(tool)
    if (!registration || this.descriptor(tool.name) !== tool) throw new McpAdmissionError('registration-expired')
    if (registration.taskVersion !== this.host.actor?.().taskVersion || !this.healthy) throw new McpAdmissionError('task-expired')
    return registration.eventId
  }
  requireTool(name: string): McpDescriptor {
    const tool = this.descriptor(name)
    if (!tool) {
      const rejection = this.#rejections.get(name)
      if (!rejection && this.#lastCheck) this.host.evidence.append(evidenceEvent('mcp.check-failed', this.host.root, randomUUID(), {
        ...this.#lastCheck, method: 'tools/list', toolName: identifier.parse(name), reason: 'tool-missing', businessDispatch: 'not-requested',
      }))
      throw new McpAdmissionError(rejection ?? 'tool-missing')
    }
    this.registrationId(tool)
    return tool
  }
  #failure(error: unknown, signal: AbortSignal, control: Control, phase: string, actor: CheckActor | undefined,
    fallback: Rejection, bound?: McpDescriptor): McpAdmissionError {
    const cause: unknown = signal.aborted ? signal.reason : error instanceof Error ? error.cause ?? error : error
    const timeout = cause instanceof Error && cause.name === 'TimeoutError'
    const code = error instanceof McpAdmissionError ? error.code : timeout ? 'check-timeout'
      : signal.aborted ? 'check-cancelled' : !this.host.healthy() ? 'task-expired' : fallback
    this.host.evidence.append(evidenceEvent(code === 'superseded' ? 'mcp.catalog-superseded' : 'mcp.check-failed',
      this.host.root, randomUUID(), {
        ...actor, serverId: this.id, scopeId: this.#catalog.scopeId, phase, ...control, reason: code,
        businessDispatch: bound ? 'not-dispatched' : 'not-requested',
        ...(bound ? { toolName: bound.name, boundVersion: bound.version, boundEventId: this.#registrations.get(bound)?.eventId ?? null } : {}),
      }))
    return new McpAdmissionError(code)
  }
  async initialize(signal: AbortSignal): Promise<void> {
    if (this.#initialized) throw new Error('MCP client was already initialized')
    let control: Control = { method: 'initialize' }
    try {
      const { result } = await this.#rpc(control, { protocolVersion: protocol, capabilities: {}, clientInfo: { name: 'NCC-RunawayBoar', version: '0.1.0' } }, signal)
      const initialized = z.object({ protocolVersion: z.literal(protocol), capabilities: z.object({ tools: z.object({ listChanged: z.boolean().optional() }).optional() }), serverInfo: z.object({ name: z.string().max(128), version: z.string().max(128) }) }).parse(result)
      // Tool-list changes are observed by polling before turns and calls.
      if (!initialized.capabilities.tools) throw new Error('MCP profile requires tools capability')
      control = { method: 'notifications/initialized' }
      const { response } = await this.#send({ jsonrpc: '2.0', method: control.method }, signal, control)
      if (response.status !== 202 && !(response.status === 200 && response.body === '')) throw new Error('MCP notification was not accepted')
      this.#initialized = true
    } catch (error) {
      throw this.#failure(error, signal, control, 'initialize', this.host.actor?.(), 'service-unavailable')
    }
  }
  async list(signal: AbortSignal): Promise<readonly McpDescriptor[]> {
    return this.#refresh(signal)
  }
  async #refresh(signal: AbortSignal, bound?: McpDescriptor, call?: CallCheck, afterApproval = false): Promise<readonly McpDescriptor[]> {
    if (!this.#initialized) throw new Error('MCP client is not initialized')
    const catalog = this.#catalog, generation = catalog.begin()
    const owner = this.host.actor?.(), actor = call ?? owner
    const phase = bound ? afterApproval ? 'post-approval' : 'pre-call' : catalog.baseline ? 'refresh' : 'registration'
    const control: Control = { method: 'tools/list' }
    const assertCurrent = () => {
      if (!catalog.current(generation)) throw new McpAdmissionError('superseded')
      this.#assert(signal)
      if (owner?.taskVersion !== this.host.actor?.().taskVersion) throw new McpAdmissionError('task-expired')
      if (bound) this.registrationId(bound)
    }
    let fallback: Rejection = 'service-unavailable'
    try {
      const { result, responseEventId } = await this.#rpc(control, {}, signal)
      assertCurrent()
      fallback = 'invalid-catalog'
      const { tools } = z.object({ tools: z.array(toolSchema).max(32), nextCursor: z.never().optional() }).parse(result)
      if (new Set(tools.map(tool => tool.name)).size !== tools.length) throw new McpAdmissionError('invalid-catalog')
      const checked: Checked[] = []
      for (const raw of tools) {
        fallback = 'invalid-catalog'
        const tool = freezeJson({ ...raw, version: digestJson(raw) })
        let supported = true
        try { validateSchema(tool.inputSchema) } catch { supported = false }
        fallback = 'inspection-incomplete'
        const observed = afterApproval && this.descriptor(tool.name)?.version === tool.version
        const inspection = await this.host.inspectDescriptor('mcp://' + this.id + '/' + tool.name, raw, observed)
        assertCurrent()
        checked.push({ raw, tool, supported, inspection })
      }
      fallback = 'inspection-incomplete'
      return this.#publish(checked, { ...actor, serverId: this.id, scopeId: catalog.scopeId, phase, responseEventId }, bound)
    } catch (error) {
      if (!catalog.current(generation)) error = new McpAdmissionError('superseded')
      else {
        this.#descriptors.clear()
        this.#rejections.clear()
        this.#lastCheck = undefined
      }
      throw this.#failure(error, signal, control, phase, actor, fallback, bound)
    }
  }
  #publish(checked: Checked[], context: CheckContext, bound?: McpDescriptor): readonly McpDescriptor[] {
    const { root, evidence } = this.host, catalog = this.#catalog
    const active = new Map<string, McpDescriptor>(), rejections = new Map<string, Rejection>()
    // Publish one complete snapshot synchronously. A partial list never becomes the comparison baseline.
    const previous = catalog.baseline, next = new Map<string, Observation>()
    const identity = (name: string) => ({
      toolId: digestJson([this.id, this.endpoint, name]), toolName: name,
      previousVersion: previous?.get(name)?.version ?? null, previousEventId: previous?.get(name)?.eventId ?? null,
      boundVersion: name === bound?.name ? bound.version : null,
      boundEventId: bound && name === bound.name ? this.#registrations.get(bound)?.eventId ?? null : null,
    })
    for (const { raw, tool, supported, inspection } of checked) {
      const { name, version } = tool, old = previous?.get(name)
      const check = typeof inspection === 'boolean' ? { outcome: inspection ? 'negative' as const : 'unknown' as const } : inspection
      const admitted = supported && check.outcome === 'negative'
      const change = !old ? previous ? 'added' : 'initial' : old.version === version ? 'unchanged' : 'modified'
      const current = bound && this.descriptor(name)
      const reason = rejectionFor(check.outcome, supported, current?.version, version)
      const target = bound?.name === name
      const { eventId } = evidence.append(evidenceEvent('mcp.descriptor', root, randomUUID(), {
        ...context, ...identity(name), endpoint: this.endpoint, tool: raw, version, admitted, supported, inspection: check, change,
        binding: !target ? 'unbound' : reason ? 'invalidated' : 'current',
        reason: reason ?? (!bound ? 'registered' : current ? 'unchanged' : 'observed-only'),
        businessDispatch: !target ? 'not-requested' : reason ? 'not-dispatched' : 'pending',
        ...(old && change === 'modified' ? { diff: definitionChanges(old.tool, raw) } : {}),
      }))
      next.set(name, { tool: raw, version, eventId })
      // A pre-call poll can revoke bindings, never issue new ones or revive an earlier fingerprint.
      if (reason) rejections.set(name, reason)
      else if (!bound) {
        active.set(name, tool)
        this.#registrations.set(tool, { eventId, taskVersion: context.taskVersion })
      } else if (current) active.set(name, current)
    }
    const removedEventIds: string[] = []
    for (const name of previous?.keys() ?? []) if (!next.has(name)) {
      rejections.set(name, 'tool-removed')
      removedEventIds.push(evidence.append(evidenceEvent('mcp.descriptor-removed', root, randomUUID(), {
        ...context, ...identity(name), change: 'removed', version: null, admitted: false, reason: 'tool-removed',
        binding: bound?.name === name ? 'invalidated' : 'unbound',
        businessDispatch: bound?.name === name ? 'not-dispatched' : 'not-requested',
      })).eventId)
    }
    evidence.append(evidenceEvent('mcp.catalog', root, randomUUID(), {
      ...context, descriptorEventIds: [...next.values()].map(item => item.eventId), removedEventIds,
    }))
    catalog.commit(next)
    this.#lastCheck = context
    this.#rejections = rejections
    this.#descriptors = active
    return Object.freeze([...active.values()])
  }
  async validateGeneration(descriptor: McpDescriptor, signal: AbortSignal, call?: CallCheck, afterApproval = false): Promise<void> {
    this.registrationId(descriptor)
    if (call && call.taskVersion !== this.host.actor?.().taskVersion) throw new McpAdmissionError('task-expired')
    await this.#refresh(signal, descriptor, call, afterApproval)
    if (this.requireTool(descriptor.name) !== descriptor) throw new McpAdmissionError('registration-expired')
  }
  callInput(descriptor: McpDescriptor, args: unknown, callId: string): HttpInput {
    this.registrationId(descriptor)
    validateArguments(descriptor.inputSchema, args)
    // A local effector's pending handoff must not be addressable by a model-selected/predictable ID.
    // This private random wire receipt is still checked against exact arguments and an in-memory Agent ticket.
    return this.#input({ jsonrpc: '2.0', id: this.proxy ? randomUUID() : callId, method: 'tools/call', params: { name: descriptor.name, arguments: args } })
  }
  parseResult(response: HttpResponse, callId: string): JsonValue {
    this.#checkResponse(response)
    if (response.status !== 200) throw new Error('MCP endpoint rejected the request')
    const result = rpcResult(response.body, callId)
    const checked = z.object({ content: z.array(z.object({ type: z.literal('text'), text: z.string().max(65_536) }).strict()).max(32),
      structuredContent: z.record(z.string(), z.unknown()).optional(), isError: z.boolean().optional(), _meta: z.record(z.string(), z.unknown()).optional() }).strict().parse(result)
    if (checked.isError) throw new Error('MCP tool returned a remote error; see encrypted evidence')
    return JSON.parse(canonicalJson(checked)) as JsonValue
  }
  #checkResponse(response: HttpResponse): void {
    if (response.headers['mcp-session-id']) { this.#invalid = true; throw new Error('Stateful MCP sessions are disabled in this profile') }
    if (response.body && !/^application\/json(?:\s*;|$)/iu.test(response.headers['content-type'] ?? '')) throw new Error('MCP requires a fully buffered JSON response; SSE is unsupported')
  }
  #input(payload: unknown): HttpInput {
    return this.transport.normalize({ url: this.endpoint, method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream', 'mcp-protocol-version': protocol }, body: canonicalJson(payload, 65_536) })
  }
  async #send(payload: unknown, signal: AbortSignal, control: Control) {
    this.#assert(signal)
    const requestId = randomUUID(), input = this.#input(payload), plan = await this.transport.plan(input, signal)
    this.#assert(signal)
    const dispatch = this.host.evidence.append(evidenceEvent('mcp.control-dispatch', this.host.root, requestId, { serverId: this.id, input, addresses: plan.addresses }))
    control.dispatchEventId = dispatch.eventId
    let response: HttpResponse
    try { response = await this.transport.send(plan, signal) }
    catch (error) {
      control.failureEventId = this.host.evidence.append(evidenceEvent('mcp.control-failure', this.host.root, requestId, {
        serverId: this.id, dispatchEventId: dispatch.eventId, phase: signal.aborted ? 'cancelled' : 'transport', outcome: 'unknown',
      })).eventId
      throw error
    }
    const receipt = this.host.evidence.append(evidenceEvent('mcp.control-response', this.host.root, requestId,
      { serverId: this.id, dispatchEventId: dispatch.eventId, response }))
    control.responseEventId = receipt.eventId
    this.#assert(signal)
    this.#checkResponse(response)
    return { response, responseEventId: receipt.eventId }
  }
  async #rpc(control: Control, params: unknown, signal: AbortSignal) {
    const id = randomUUID(), { response, responseEventId } = await this.#send({ jsonrpc: '2.0', id, method: control.method, params }, signal, control)
    if (response.status !== 200) throw new Error('MCP control request rejected')
    return { result: rpcResult(response.body, id), responseEventId }
  }
}
function freezeJson<T>(input: T): T {
  if (input && typeof input === 'object') { for (const value of Object.values(input)) freezeJson(value); Object.freeze(input) }
  return input
}
function rpcResult(text: string, id: string): unknown {
  const reply = z.strictObject({ jsonrpc: z.literal('2.0'), id: z.literal(id), result: z.unknown().optional(), error: z.object({ code: z.number().int(), message: z.string() }).passthrough().optional() }).parse(JSON.parse(text))
  if (reply.error || !Object.hasOwn(reply, 'result')) throw new Error('MCP RPC failure or missing result')
  return reply.result
}

const schemaFields = new Set(['$schema', 'type', 'properties', 'required', 'additionalProperties', 'items', 'description', 'title', 'enum', 'minLength', 'maxLength', 'minItems', 'maxItems', 'minimum', 'maximum'])
type Schema = Record<string, unknown>
function record(value: unknown): Schema {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Expected an MCP JSON object')
  return value as Schema
}
/** Small explicit JSON Schema subset; references/combinators/unknown keywords never silently lose constraints. */
export function validateSchema(input: unknown): void {
  canonicalJson(input, 32_768)
  let nodes = 0
  const visit = (value: unknown, depth: number) => {
    const schema = record(value)
    if (++nodes > 256 || depth > 8 || Object.keys(schema).some(key => !schemaFields.has(key))) throw new Error('Unsupported MCP JSON Schema keyword or budget')
    if (!['object', 'array', 'string', 'number', 'integer', 'boolean', 'null'].includes(String(schema.type))) throw new Error('MCP schema requires one supported explicit type')
    if (schema.$schema !== undefined && !['http://json-schema.org/draft-07/schema#', 'https://json-schema.org/draft/2020-12/schema'].includes(String(schema.$schema))) throw new Error('Unsupported MCP schema dialect')
    for (const key of ['description', 'title']) if (schema[key] !== undefined && (typeof schema[key] !== 'string' || Buffer.byteLength(String(schema[key])) > 8192)) throw new Error('Invalid MCP schema annotation')
    for (const key of ['minLength', 'maxLength', 'minItems', 'maxItems']) if (schema[key] !== undefined && (!Number.isSafeInteger(schema[key]) || Number(schema[key]) < 0 || Number(schema[key]) > 65_536)) throw new Error('Invalid MCP schema limit')
    for (const key of ['minimum', 'maximum']) if (schema[key] !== undefined && (typeof schema[key] !== 'number' || !Number.isFinite(schema[key]))) throw new Error('Invalid MCP number bound')
    if (schema.enum !== undefined && (!Array.isArray(schema.enum) || !schema.enum.length || schema.enum.length > 64 || schema.enum.some(item => item !== null && !['string', 'number', 'boolean'].includes(typeof item)))) throw new Error('Unsupported MCP enum')
    if (schema.type === 'object') {
      const properties = schema.properties === undefined ? {} : record(schema.properties)
      if (Object.keys(properties).length > 32) throw new Error('MCP property budget exceeded')
      if (schema.additionalProperties !== undefined && typeof schema.additionalProperties !== 'boolean') throw new Error('Unsupported MCP additional properties schema')
      if (schema.required !== undefined && (!Array.isArray(schema.required) || schema.required.length > 32 || schema.required.some(item => typeof item !== 'string' || !Object.hasOwn(properties, item)))) throw new Error('Invalid required MCP fields')
      for (const child of Object.values(properties)) visit(child, depth + 1)
    } else if (schema.properties !== undefined || schema.required !== undefined || schema.additionalProperties !== undefined) throw new Error('Object keywords on a non-object schema')
    if (schema.type === 'array') { if (schema.items === undefined) throw new Error('MCP array item schema required'); visit(schema.items, depth + 1) }
    else if (schema.items !== undefined) throw new Error('Array keyword on a non-array schema')
  }
  visit(input, 0)
  if (record(input).type !== 'object') throw new Error('MCP arguments must have an object schema')
}
export function validateArguments(input: unknown, value: unknown): void {
  validateSchema(input); canonicalJson(value, 65_536)
  let nodes = 0
  const check = (schema: Schema, candidate: unknown, depth: number): void => {
    if (++nodes > 4096 || depth > 16) throw new Error('MCP arguments budget exceeded')
    const type = schema.type
    if (schema.enum !== undefined && !(schema.enum as unknown[]).some(item => item === candidate)) throw new Error('MCP enum mismatch')
    if (type === 'object') {
      const object = record(candidate), properties = record(schema.properties ?? {})
      if (Object.keys(object).length > 64 || (schema.required as string[] | undefined)?.some(key => !Object.hasOwn(object, key))) throw new Error('Missing or excessive MCP arguments')
      for (const [key, item] of Object.entries(object)) {
        if (Object.hasOwn(properties, key)) check(record(properties[key]), item, depth + 1)
        else if (schema.additionalProperties === false) throw new Error('Unexpected MCP argument')
      }
    } else if (type === 'array') {
      if (!Array.isArray(candidate) || candidate.length < Number(schema.minItems ?? 0) || candidate.length > Number(schema.maxItems ?? 256)) throw new Error('MCP array mismatch')
      for (const item of candidate) check(record(schema.items), item, depth + 1)
    } else if (type === 'string') {
      if (typeof candidate !== 'string' || Buffer.byteLength(candidate) > 8192 || [...candidate].length < Number(schema.minLength ?? 0) || [...candidate].length > Number(schema.maxLength ?? 8192)) throw new Error('MCP string mismatch')
    } else if (type === 'number' || type === 'integer') {
      if (typeof candidate !== 'number' || !Number.isFinite(candidate) || (type === 'integer' && !Number.isSafeInteger(candidate)) || candidate < Number(schema.minimum ?? -Infinity) || candidate > Number(schema.maximum ?? Infinity)) throw new Error('MCP number mismatch')
    } else if (type === 'null' ? candidate !== null : typeof candidate !== 'boolean') throw new Error('MCP scalar mismatch')
  }
  check(record(input), value, 0)
}
