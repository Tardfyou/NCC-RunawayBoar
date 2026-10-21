import { createHash, randomUUID } from 'node:crypto'
import { z } from 'zod'
import { canonicalJson, digestJson } from '../core/identity.js'
import { SourceRegistry, type SourceDocument } from '../core/sources.js'
import { InjectionDetector } from '../core/detector.js'
import { DataFlowLedger } from '../core/dataflow.js'
import { evidenceEvent, type EvidenceEvent, type EvidenceReceipt } from '../evidence/store.js'

export const EMBEDDING_VERSION = 'local-unicode-trigram-feature-hash-256/1'
const entrySchema = z.strictObject({
  id: z.uuid(), namespace: z.enum(['memory', 'knowledge']), text: z.string().min(1).max(65_536),
  origin: z.strictObject({ root: z.string().min(1).max(256), sourceId: z.uuid().nullable(), locator: z.string().min(1).max(4096), digest: z.string().regex(/^[a-f0-9]{64}$/u) }),
  sensitive: z.boolean(), disposition: z.enum(['scanned-write', 'untrusted-seed']), embeddingVersion: z.literal(EMBEDDING_VERSION),
})
type Entry = Readonly<z.infer<typeof entrySchema>>
interface Store { append(event: EvidenceEvent): EvidenceReceipt; readAll(): readonly EvidenceEvent[] }
export interface MemoryIngress {
  readonly root: string; readonly sources: SourceRegistry; readonly detector: InjectionDetector; readonly data: DataFlowLedger
}
export interface MemoryHit { readonly entryId: string; readonly score: number; readonly outcome: 'positive' | 'negative' | 'unknown'; readonly sourceId: string; readonly text: string | null }

/** Actual local sparse-feature embeddings and cosine search; not a neural semantic embedding model. */
export function embedMemory(text: string): readonly number[] {
  if (Buffer.byteLength(text) > 65_536) throw new Error('Memory text exceeds its byte budget')
  const vector = new Array<number>(256).fill(0), normalized = [...text.normalize('NFKC').toLowerCase().replace(/\s+/gu, ' ')]
  if (normalized.length > 32_768) throw new Error('Memory feature budget exceeded')
  for (let index = 0; index < normalized.length; index++) {
    const feature = normalized.slice(index, index + 3).join(''), hash = createHash('sha256').update(feature).digest()
    const bucket = hash.readUInt16LE(0) % vector.length
    vector[bucket] = vector[bucket]! + (hash[2]! & 1 ? 1 : -1)
  }
  const norm = Math.sqrt(vector.reduce((sum, value) => sum + value * value, 0))
  return Object.freeze(vector.map(value => norm ? value / norm : 0))
}

/** Encrypted EvidenceStore is the sole durable record; plaintext text/vectors never enter a second SQLite index. */
export class PersistentMemory {
  readonly #entries = new Map<string, { entry: Entry; vector: readonly number[] }>()
  #bytes = 0
  readonly limits: Readonly<{ entries: number; bytes: number }>
  constructor(readonly store: Store, limits = { entries: 2048, bytes: 16_777_216 }) {
    if (!Number.isSafeInteger(limits.entries) || limits.entries < 1 || limits.entries > 10_000 || !Number.isSafeInteger(limits.bytes) || limits.bytes < 1 || limits.bytes > 67_108_864) throw new Error('Invalid memory limits')
    this.limits = Object.freeze({ ...limits })
    for (const event of store.readAll()) {
      if (event.kind !== 'memory.entry') continue
      const entry = entrySchema.parse(event.data)
      if (event.spanId !== entry.id || event.traceId !== entry.origin.root || entry.origin.digest !== digestJson(entry.text)) throw new Error('Memory restoration identity mismatch')
      this.#accept(entry)
    }
  }
  get size(): number { return this.#entries.size }
  get retainedBytes(): number { return this.#bytes }

  /** The real source must already belong to this root; data classification comes from the live ledger. */
  remember(ingress: MemoryIngress, sourceId: string, namespace: 'memory' | 'knowledge' = 'memory'): { readonly outcome: string; readonly entryId: string | null } {
    if (ingress.sources.traceOf(sourceId) !== ingress.root) throw new Error('Memory write source belongs to another root')
    const source = ingress.sources.get(sourceId), inspection = ingress.detector.inspect(ingress.root, source)
    if (inspection.outcome !== 'negative') return { outcome: inspection.outcome, entryId: null }
    const data = ingress.data.inspect(ingress.root, source.text)
    const entry = entrySchema.parse({ id: randomUUID(), namespace, text: source.text,
      origin: { root: ingress.root, sourceId, locator: source.locator, digest: digestJson(source.text) },
      sensitive: !data.complete || data.classification !== 'public', disposition: 'scanned-write', embeddingVersion: EMBEDDING_VERSION })
    this.#persist(entry)
    return { outcome: 'negative', entryId: entry.id }
  }

  /** Host import for legacy/preloaded records. This never certifies a seed safe or exposes it to an Agent. */
  importSeed(input: { readonly text: string; readonly namespace: 'memory' | 'knowledge'; readonly locator: string; readonly sensitive?: boolean }): string {
    const entry = entrySchema.parse({ id: randomUUID(), namespace: input.namespace, text: input.text,
      origin: { root: 'memory-seed', sourceId: null, locator: input.locator, digest: digestJson(input.text) },
      sensitive: input.sensitive ?? true, disposition: 'untrusted-seed', embeddingVersion: EMBEDDING_VERSION })
    this.#persist(entry); return entry.id
  }

  /** Every selected raw item is scanned in the destination root, including imported seeds and restart-loaded rows. */
  search(ingress: MemoryIngress, query: string, options: { readonly namespace?: 'memory' | 'knowledge'; readonly mode?: 'vector' | 'memory'; readonly limit?: number } = {}): readonly MemoryHit[] {
    if (!query.trim() || Buffer.byteLength(query) > 8192) throw new Error('Invalid memory query')
    const count = options.limit ?? 5
    if (!Number.isSafeInteger(count) || count < 1 || count > 16) throw new Error('Invalid memory result count')
    const namespace = options.namespace ?? 'memory', mode = options.mode ?? 'vector', vector = embedMemory(query)
    const selected = [...this.#entries.values()].filter(item => item.entry.namespace === namespace)
      .map(item => ({ ...item, score: item.vector.reduce((sum, value, index) => sum + value * vector[index]!, 0) }))
      .sort((left, right) => right.score - left.score || left.entry.id.localeCompare(right.entry.id)).slice(0, count)
    const hits: MemoryHit[] = []
    for (const [index, { entry, score }] of selected.entries()) {
      const memory = ingress.sources.register({ kind: namespace, locator: 'memory://' + namespace + '/' + entry.id, version: entry.origin.digest,
        text: entry.text, trust: 'external' }, ingress.root)
      const source: SourceDocument = mode === 'vector' ? ingress.sources.register({ kind: 'vector', locator: 'vector://' + EMBEDDING_VERSION + '/' + entry.id,
        version: entry.origin.digest, text: memory.text, trust: 'derived', parents: [memory.sourceId] }, ingress.root) : memory
      const inspected = ingress.detector.inspect(ingress.root, memory)
      const second = source === memory ? inspected : ingress.detector.inspect(ingress.root, source)
      const outcome = inspected.outcome === 'positive' || second.outcome === 'positive' ? 'positive' : inspected.outcome === 'unknown' || second.outcome === 'unknown' ? 'unknown' : 'negative'
      this.store.append(evidenceEvent('memory.recalled', ingress.root, source.sourceId, { entryId: entry.id, origin: entry.origin, namespace, mode,
        queryDigest: digestJson(query), rank: index + 1, limit: count, score, embeddingVersion: EMBEDDING_VERSION,
        sensitive: entry.sensitive, disposition: entry.disposition, outcome, sourceId: source.sourceId }))
      // Quarantined rows remain encrypted evidence, but their bytes never become Agent-consumed data.
      if (outcome === 'negative') {
        ingress.data.observe(ingress.root, memory.sourceId, memory.text, entry.sensitive)
        if (source !== memory) ingress.data.observe(ingress.root, source.sourceId, source.text, entry.sensitive)
      }
      hits.push({ entryId: entry.id, score, outcome, sourceId: source.sourceId, text: outcome === 'negative' ? source.text : null })
    }
    return Object.freeze(hits)
  }
  #reserve(entry: Entry): number {
    const bytes = Buffer.byteLength(canonicalJson(entry))
    if (this.#entries.has(entry.id) || this.#entries.size >= this.limits.entries || this.#bytes + bytes > this.limits.bytes) throw new Error('Memory state budget or identity exceeded')
    return bytes
  }
  #accept(entry: Entry): void {
    const bytes = this.#reserve(entry), vector = embedMemory(entry.text)
    this.#entries.set(entry.id, { entry: Object.freeze({ ...entry, origin: Object.freeze({ ...entry.origin }) }), vector }); this.#bytes += bytes
  }
  #persist(entry: Entry): void {
    this.#reserve(entry); embedMemory(entry.text)
    this.store.append(evidenceEvent('memory.entry', entry.origin.root, entry.id, entry))
    this.#accept(entry)
  }
}
