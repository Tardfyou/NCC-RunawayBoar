import { canonicalJson, digestJson } from '../core/identity.js'
import type { EvidenceEvent } from '../evidence/store.js'
import type { McpDescriptor } from './mcp.js'

export type Definition = Omit<McpDescriptor, 'version'>
export type Observation = { tool: Definition; version: string; eventId: string }
export type CheckActor = { agentId: string; sessionId: string; taskVersion?: string }
export type CallCheck = CheckActor & { callId: string; executionId: string }

type Category = 'description' | 'parameters' | 'schema' | 'metadata'
type Change = { path: string; category: Category; kind: 'added' | 'removed' | 'modified' }
const record = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === 'object' && !Array.isArray(value)

function category(keys: string[]): Category {
  if (keys[0] === 'description') return 'description'
  if (keys[0] !== 'inputSchema') return 'metadata'
  const last = keys.at(-1)
  return last === 'properties' || keys.at(-2) === 'properties' || last === 'type' ? 'parameters' : 'schema'
}

// Paths are RFC 6901 pointers into encrypted evidence. Never copy changed text to the summary.
export function definitionChanges(before: Definition, after: Definition) {
  const changes: Change[] = []
  const categories = new Set<Category>()
  let truncated = false, bytes = 0
  function visit(a: unknown, b: unknown, keys: string[]) {
    if (a === b) return
    if (record(a) && record(b)) {
      for (const key of [...new Set([...Object.keys(a), ...Object.keys(b)])].sort()) {
        visit(Object.hasOwn(a, key) ? a[key] : undefined, Object.hasOwn(b, key) ? b[key] : undefined, [...keys, key])
      }
      return
    }
    // Treat ordered lists as one field, e.g. required or enum.
    if (Array.isArray(a) && Array.isArray(b) && canonicalJson(a) === canonicalJson(b)) return
    const group = category(keys)
    categories.add(group)
    const path = '/' + keys.map(k => k.replaceAll('~', '~0').replaceAll('/', '~1')).join('/')
    if (changes.length >= 128 || (bytes += Buffer.byteLength(path)) > 16_384) { truncated = true; return }
    changes.push({ path, category: group, kind: a === undefined ? 'added' : b === undefined ? 'removed' : 'modified' })
  }
  visit(before, after, [])
  return { categories: [...categories], changes, truncated }
}

// One catalog per root, agent session and normalized server. Only a completed list
// advances the comparison baseline. Never restore executable bindings from it.
export class McpCatalog {
  readonly scopeId: string
  #generation = 0
  #baseline?: ReadonlyMap<string, Observation>
  static scope(root: string, serverId: string, endpoint: string, actor?: CheckActor) {
    return digestJson([root, actor?.sessionId ?? null, actor?.agentId ?? null, serverId, endpoint])
  }
  constructor(root: string, serverId: string, endpoint: string, actor?: CheckActor, history: readonly EvidenceEvent[] = []) {
    this.scopeId = McpCatalog.scope(root, serverId, endpoint, actor)
    const last = history.findLast(e => e.traceId === root && e.kind === 'mcp.catalog' &&
      (e.data as { scopeId?: string }).scopeId === this.scopeId)
    if (!last) return
    const { descriptorEventIds, responseEventId } = last.data as { descriptorEventIds: string[]; responseEventId: string }
    const ids = new Set(descriptorEventIds)
    if (ids.size !== descriptorEventIds.length || ids.size > 32) return
    const restored = new Map<string, Observation>()
    for (const event of history) {
      if (event === last) break
      if (event.traceId !== root || event.kind !== 'mcp.descriptor' || !ids.has(event.eventId)) continue
      const data = event.data as Observation & { scopeId: string; responseEventId: string }
      const { tool, version } = data
      if (data.scopeId !== this.scopeId || data.responseEventId !== responseEventId || digestJson(tool) !== version) continue
      restored.set(tool.name, { tool, version, eventId: event.eventId })
    }
    if (restored.size === ids.size) this.#baseline = restored
  }
  begin(): number { return ++this.#generation }
  current(generation: number): boolean { return generation === this.#generation }
  get baseline() { return this.#baseline }
  commit(next: ReadonlyMap<string, Observation>): void { this.#baseline = next }
}
