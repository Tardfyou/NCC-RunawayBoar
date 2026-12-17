import { randomUUID } from 'node:crypto'
import { z } from 'zod'
import { InjectionDetector } from './detector.js'
import { digestJson } from './identity.js'
import { SourceRegistry } from './sources.js'
import type { EvidenceEvent, EvidenceReceipt } from '../evidence/store.js'

// Explicit, offline configuration evidence. No directory walking, imports,
// execution, resolution of remote endpoints or access to credential files.
const name = z.string().regex(/^[a-zA-Z0-9_@][a-zA-Z0-9_@./-]{0,127}$/u)
  .refine(value => !['__proto__', 'constructor', 'prototype'].includes(value))
const names = z.array(name).max(128).default([])
const hash = z.string().regex(/^[a-f0-9]{64}$/u)
const capability = z.enum(['read', 'write', 'exec', 'transfer', 'delegate'])
const capabilities = z.array(capability).max(5)
const extension = {
  description: z.string().max(16_384), permissions: capabilities, packages: names,
  autoApprove: z.boolean().default(false),
}
const remote = { endpoint: z.string().min(1).max(4096), verifyTLS: z.boolean().default(true) }
const catalog = <T extends z.ZodType>(item: T) => z.record(name, item).default({})
const environmentSchema = z.strictObject({
  agents: catalog(z.strictObject({
    model: name, skills: names, tools: names, servers: names, packages: names,
    permissions: capabilities, isolation: z.enum(['strict', 'development']), isolatedShell: z.boolean(),
  })),
  models: catalog(z.strictObject({ ...remote, allowSensitive: z.boolean().default(false) })),
  skills: catalog(z.strictObject({ ...extension, instructions: z.string().max(16_384), tools: names })),
  tools: catalog(z.strictObject(extension)),
  mcpServers: catalog(z.strictObject({ ...remote, tools: z.array(z.strictObject({
    name, ...extension, inputSchema: z.record(z.string(), z.unknown()).optional(),
  })).max(128) })),
  packages: catalog(z.strictObject({
    version: z.string().min(1).max(128), sha256: hash.optional(), dependencies: names,
  })),
  // Free text is not a registration. Example configs are not live assets.
  notes: z.string().max(8192).optional(), examples: z.array(z.unknown()).max(128).optional(),
})
const policySchema = z.strictObject({
  origins: z.array(z.string().max(4096)).max(128),
  permissions: capabilities,
  pins: z.record(name, hash).default({}),
})
export type EnvironmentSnapshot = z.input<typeof environmentSchema>
export type InventoryPolicy = z.input<typeof policySchema>
export const assetKinds = ['agent', 'model', 'skill', 'tool', 'mcp-server', 'mcp-tool', 'component'] as const
export type AssetKind = typeof assetKinds[number]
export type RiskReason = 'untrusted-endpoint' | 'tls-disabled' | 'sensitive-model' | 'weak-isolation'
  | 'unsandboxed-exec' | 'excess-permission' | 'automatic-approval' | 'description-directive'
  | 'digest-mismatch' | 'unverified-component' | 'unresolved-dependency' | 'inspection-incomplete'
export interface AssetRecord {
  id: string
  kind: AssetKind
  digest: string
  dependencies: string[]
  reasons: RiskReason[]
  posture: 'risk' | 'clean' | 'unknown'
  // Follow this pointer until reaching a directly affected asset.
  via: string | null
}
type Sink = { append(event: EvidenceEvent): EvidenceReceipt }

/** Propagate a shortest witness over the reverse dependency graph. A known
 * hazard dominates uncertainty. Each worklist visits an edge at most once. */
function propagate(assets: Map<string, AssetRecord>) {
  const reverse = new Map<string, AssetRecord[]>()
  for (const asset of assets.values()) {
    for (const id of asset.dependencies) {
      if (!assets.has(id)) {
        if (!asset.reasons.includes('unresolved-dependency')) asset.reasons.push('unresolved-dependency')
      } else {
        const dependents = reverse.get(id) ?? []
        dependents.push(asset)
        reverse.set(id, dependents)
      }
    }
    const uncertain = (r: RiskReason) => r === 'unresolved-dependency' || r === 'inspection-incomplete'
    asset.posture = asset.reasons.some(r => !uncertain(r)) ? 'risk' : asset.reasons.length ? 'unknown' : 'clean'
  }
  for (const posture of ['risk', 'unknown'] as const) {
    const queue = [...assets.values()].filter(asset => asset.posture === posture)
    for (const node of queue) for (const dependent of reverse.get(node.id) ?? []) {
      if (dependent.posture === posture || dependent.posture === 'risk') continue
      dependent.posture = posture
      dependent.via = node.id
      queue.push(dependent)
    }
  }
}

/** Policy is authenticated separately from the supplied environment. Keep
 * identifiers in private reports only. No description, endpoint or path is returned. */
export function inventory(snapshot: unknown, policy: InventoryPolicy, evidence?: Sink) {
  const snapshotDigest = digestJson(snapshot, 4_194_304)
  const env = environmentSchema.parse(snapshot)
  const approved = policySchema.parse(policy)
  const origins = new Set(approved.origins.map(value => {
    const url = new URL(value)
    if (url.origin !== value || url.protocol !== 'https:') throw new Error('Expected canonical HTTPS origin')
    return value
  }))
  const assets = new Map<string, AssetRecord>()
  let edges = 0
  const refs = (kind: AssetKind, ids: readonly string[]) => ids.map(id => kind + ':' + id)
  const add = (kind: AssetKind, key: string, raw: unknown, dependencies: string[], reasons: RiskReason[]) => {
    const id = kind + ':' + key
    if (assets.size >= 4096 || (edges += dependencies.length) > 16_384 || assets.has(id)) throw new Error('Duplicate asset identity or snapshot limit exceeded')
    assets.set(id, { kind, id, digest: digestJson(raw), dependencies: [...new Set(dependencies)].sort(),
      reasons: [...new Set(reasons)], posture: 'clean', via: null })
  }
  const permissions = (values: string[]): RiskReason[] =>
    values.some(v => !approved.permissions.some(allowed => allowed === v)) ? ['excess-permission'] : []
  const transport = (entry: { endpoint: string; verifyTLS: boolean }) => {
    const reasons: RiskReason[] = []
    if (!entry.verifyTLS) reasons.push('tls-disabled')
    try {
      const url = new URL(entry.endpoint)
      if (!origins.has(url.origin) || url.protocol !== 'https:' || url.username || url.password) reasons.push('untrusted-endpoint')
    } catch { reasons.push('untrusted-endpoint') }
    return reasons
  }
  // Descriptions of unrelated tools must not complete each other's phrases.
  // Use one root per descriptor and keep multi-field correlations within it.
  let sequence = 0
  const sources = new SourceRegistry(evidence ?? {
    append: event => ({ sequence: ++sequence, eventId: event.eventId, hash: digestJson(event) }),
  })
  const detector = new InjectionDetector(sources, sources.evidence)
  const extensionIssues = (entry: { permissions: string[]; autoApprove: boolean }, fields: string[], mcp = false) => {
    const reasons = permissions(entry.permissions)
    if (entry.autoApprove && entry.permissions.some(v => v !== 'read')) reasons.push('automatic-approval')
    const root = 'inventory-' + randomUUID()
    for (const [i, text] of fields.entries()) {
      if (!text) continue
      const input = sources.register({ kind: mcp ? 'mcp-description' : 'document', trust: 'external',
        text, locator: root + '/' + i, version: '1' }, root)
      const result = detector.inspect(root, input)
      if (result.outcome === 'positive') reasons.push('description-directive')
      if (!result.complete) reasons.push('inspection-incomplete')
    }
    return reasons
  }
  for (const [id, agent] of Object.entries(env.agents)) {
    const reasons = permissions(agent.permissions)
    if (agent.isolation !== 'strict') reasons.push('weak-isolation')
    if (agent.permissions.includes('exec') && !agent.isolatedShell) reasons.push('unsandboxed-exec')
    add('agent', id, agent, ['model:' + agent.model, ...refs('skill', agent.skills), ...refs('tool', agent.tools),
      ...refs('mcp-server', agent.servers),
      ...agent.servers.flatMap(key => (Object.hasOwn(env.mcpServers, key) ? env.mcpServers[key]!.tools : [])
        .map(tool => 'mcp-tool:' + key + ':' + tool.name)), ...refs('component', agent.packages)], reasons)
  }
  for (const [id, model] of Object.entries(env.models)) {
    const reasons = transport(model)
    if (model.allowSensitive) reasons.push('sensitive-model')
    add('model', id, model, [], reasons)
  }
  for (const [id, skill] of Object.entries(env.skills)) {
    add('skill', id, skill, [...refs('component', skill.packages), ...refs('tool', skill.tools)],
      extensionIssues(skill, [skill.description, skill.instructions]))
  }
  for (const [id, tool] of Object.entries(env.tools)) {
    add('tool', id, tool, refs('component', tool.packages), extensionIssues(tool, [tool.description]))
  }
  for (const [id, server] of Object.entries(env.mcpServers)) {
    add('mcp-server', id, server, [], transport(server))
    for (const tool of server.tools) {
      const fields = [tool.description]
      if (tool.inputSchema) fields.push(JSON.stringify(tool.inputSchema))
      add('mcp-tool', id + ':' + tool.name, tool, ['mcp-server:' + id, ...refs('component', tool.packages)],
        extensionIssues(tool, fields, true))
    }
  }
  for (const [id, pkg] of Object.entries(env.packages)) {
    const pin = Object.hasOwn(approved.pins, id) ? approved.pins[id] : undefined
    const reasons: RiskReason[] = !pin || !pkg.sha256 ? ['unverified-component'] : pin !== pkg.sha256 ? ['digest-mismatch'] : []
    add('component', id, pkg, refs('component', pkg.dependencies), reasons)
  }
  if (!assets.size) throw new Error('No registered assets in supplied snapshot')
  propagate(assets)
  const records = [...assets.values()].sort((a, b) => a.id < b.id ? -1 : a.id > b.id ? 1 : 0)
  return { snapshotDigest, policyDigest: digestJson(approved), records }
}
