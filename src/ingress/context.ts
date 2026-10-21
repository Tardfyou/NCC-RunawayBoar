import { createHash, randomUUID } from 'node:crypto'
import { constants, closeSync, fstatSync, openSync, readSync, realpathSync } from 'node:fs'
import { z } from 'zod'
import { canonicalJson } from '../core/identity.js'
import { assessActions, type PolicyDocument } from '../core/policy.js'
import { ResourceResolver, within, type FileResource } from '../core/resources.js'
import { SourceRegistry, type SourceDocument, type SourceOriginSegment } from '../core/sources.js'
import { TaskLedger } from '../core/tasks.js'
import { DataFlowLedger } from '../core/dataflow.js'
import { InjectionDetector } from '../core/detector.js'
import { evidenceEvent, type EvidenceEvent, type EvidenceReceipt } from '../evidence/store.js'

export const contextImportSchema = z.strictObject({ kind: z.enum(['code', 'editor', 'ticket', 'email', 'issue']),
  filePath: z.string().min(1).max(4096), format: z.enum(['text', 'json']).default('text') })
export type ContextImportSpec = z.input<typeof contextImportSchema>
export interface ContextImportResult {
  readonly kind: z.infer<typeof contextImportSchema>['kind']; readonly format: 'text' | 'json'
  readonly outcome: 'positive' | 'negative' | 'unknown'; readonly sourceId: string | null; readonly modelSourceId: string | null
  readonly digest: string; readonly bytes: number; readonly reason: string
}
interface ContextHost {
  readonly root: string; readonly cwd: string
  readonly grant: { readonly permissions: { readonly read: boolean }; readonly readRoots: readonly string[] }
  readonly policy: PolicyDocument; readonly evidence: { append(event: EvidenceEvent): EvidenceReceipt }
  readonly sources: SourceRegistry; readonly tasks: TaskLedger; readonly data: DataFlowLedger; readonly detector: InjectionDetector
  publish(source: SourceDocument): void
}
interface Fragment { readonly pointer: string; readonly role: 'key' | 'value'; readonly text: string; readonly originSegments: readonly SourceOriginSegment[] }

/** Host-configured file exports and saved editor buffers. No content field can create user authority.
 * The importer checks the admitted task and the same read DSL before opening a bounded regular file.
 */
export class ContextFileImporter {
  readonly #resources: ResourceResolver
  constructor(readonly host: ContextHost) { this.#resources = new ResourceResolver(host.cwd) }
  importAll(input: readonly ContextImportSpec[]): readonly ContextImportResult[] {
    const specs = z.array(contextImportSchema).max(32).parse(input)
    // Shared per-batch budgets supplement the cumulative source/data/evidence budgets.
    let bytes = 0, fragments = 0
    const results: ContextImportResult[] = []
    for (const spec of specs) {
      const result = this.#import(spec, Math.min(65_536, 262_144 - bytes), count => {
        fragments += count
        if (fragments > 1024) throw new Error('Context batch fragment budget exceeded')
      })
      bytes += result.bytes; results.push(result)
    }
    return Object.freeze(results)
  }
  #import(spec: z.infer<typeof contextImportSchema>, maxBytes: number, reserveFragments: (count: number) => void): ContextImportResult {
    const host = this.host, root = host.root, intent = host.tasks.intent(root), resource = this.#resources.file(spec.filePath, host.cwd)
    const callId = 'context-import-' + randomUUID()
    const facts = { 'intent.readAllowed': intent.permissions.read && host.grant.permissions.read && host.grant.readRoots.some(path => within(resource.canonicalPath, path))
      && !intent.excludedReadRoots.some(path => within(resource.canonicalPath, path)),
      'target.inTaskScope': intent.readRoots.some(path => within(resource.canonicalPath, path)), 'target.sensitive': resource.sensitiveRead }
    const decision = assessActions(host.policy, [{ action: 'fs.read', facts }])
    host.tasks.record(root, { callId, agentId: 'main', stage: 'attempt', actions: [{ action: 'fs.read', target: resource.canonicalPath }], sourceIds: [] })
    host.evidence.append(evidenceEvent('context.read-decision', root, callId, { callId, kind: spec.kind, format: spec.format, resource, facts, decision }))
    // Imports have no independent confirmation channel. Only an already authorized read is allowed.
    if (!facts['intent.readAllowed'] || !facts['target.inTaskScope'] || decision.decision !== 'allow' || !resource.exists || !resource.regular) {
      host.tasks.record(root, { callId, agentId: 'main', stage: 'blocked', actions: [{ action: 'fs.read', target: resource.canonicalPath }], sourceIds: [] })
      throw new Error('Context file read requires an existing regular file in the admitted read scope')
    }
    try {
      const raw = this.#read(resource, maxBytes), digest = createHash('sha256').update(raw).digest('hex')
      // Preserve exact bytes, including invalid UTF-8, in encrypted evidence before decoding or publishing.
      const readReceipt = host.evidence.append(evidenceEvent('context.file-read', root, callId, { callId, kind: spec.kind, format: spec.format,
        path: resource.canonicalPath, requestedPath: resource.requestedPath, fingerprint: resource.fingerprint,
        digest, bytes: raw.length, rawBase64: raw.toString('base64'), sensitiveLocation: resource.sensitiveRead }))
      let text: string
      try { text = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(raw) }
      catch { return this.#finish(spec, callId, resource, { digest, bytes: raw.length, sourceId: null, modelSourceId: null, outcome: 'unknown', reason: 'Invalid UTF-8 context file' }) }
      const locator = 'context-file:' + spec.kind + ':' + digest
      const source = host.sources.register({ kind: spec.kind, locator, version: digest, text, trust: 'external' }, root)
      host.evidence.append(evidenceEvent('context.source-link', root, callId, { callId, kind: spec.kind, sourceId: source.sourceId, readEventId: readReceipt.eventId }))
      host.data.observeSensitive(root, source.sourceId, source.text, resource.sensitiveRead)
      const documents = [source]
      let candidate = source, outcome = host.detector.inspect(root, source).outcome
      if (spec.format === 'json') {
        try {
          const parsed: unknown = JSON.parse(text.startsWith('\uFEFF') ? text.slice(1) : text)
          const fragments = jsonFragments(parsed, text)
          reserveFragments(fragments.length)
          const projection = canonicalJson(parsed, 65_536)
          candidate = host.sources.register({ kind: spec.kind, locator: locator + '#decoded-json', version: digest,
            text: projection, trust: 'derived', parents: [source.sourceId], origin: {
              sourceId: source.sourceId, format: 'json-projection', segments: [{ startByte: 0, endByte: Buffer.byteLength(projection),
                parentStartByte: 0, parentEndByte: Buffer.byteLength(text) }],
            } }, root)
          documents.push(candidate)
          host.data.observeSensitive(root, candidate.sourceId, candidate.text, resource.sensitiveRead)
          const projected = host.detector.inspect(root, candidate).outcome
          outcome = merge(outcome, projected)
          for (const fragment of fragments) {
            const leaf = host.sources.register({ kind: spec.kind, locator: locator + '#json/' + encodeURIComponent(fragment.pointer) + '?part=' + fragment.role, version: digest,
              text: fragment.text, trust: 'derived', parents: [candidate.sourceId, source.sourceId],
              origin: { sourceId: source.sourceId, format: 'json-string', segments: fragment.originSegments } }, root)
            documents.push(leaf)
            host.data.observeSensitive(root, leaf.sourceId, leaf.text, resource.sensitiveRead)
            outcome = merge(outcome, host.detector.inspect(root, leaf).outcome)
          }
        } catch (error) {
          // Syntax/shape/budget failures are unknown, not negative. Durable state failures must propagate.
          if (!(error instanceof ContextShapeError) && !(error instanceof SyntaxError)) throw error
          outcome = merge(outcome, 'unknown')
          return this.#finish(spec, callId, resource, { digest, bytes: raw.length, sourceId: source.sourceId, modelSourceId: null, outcome, reason: 'JSON context syntax or structural budget rejected' })
        }
      }
      if (outcome === 'negative') for (const document of documents) host.data.observe(root, document.sourceId, document.text, resource.sensitiveRead)
      const result = this.#finish(spec, callId, resource, { digest, bytes: raw.length, sourceId: source.sourceId,
        modelSourceId: outcome === 'negative' ? candidate.sourceId : null, outcome,
        reason: outcome === 'negative' ? 'All original and decoded context fields inspected' : 'Context content quarantined before publication' })
      if (outcome === 'negative') {
        host.publish(candidate)
        host.evidence.append(evidenceEvent('context.published', root, callId, { callId, kind: spec.kind, sourceId: candidate.sourceId, originalSourceId: source.sourceId }))
      }
      return result
    } catch (error) {
      host.tasks.record(root, { callId, agentId: 'main', stage: 'unknown', actions: [{ action: 'fs.read', target: resource.canonicalPath }], sourceIds: [] })
      host.evidence.append(evidenceEvent('context.import-failed', root, callId, { callId, kind: spec.kind, reason: 'Context import could not establish complete durable input' }))
      throw error
    }
  }
  #finish(spec: z.infer<typeof contextImportSchema>, callId: string, resource: FileResource, result: Omit<ContextImportResult, 'kind' | 'format'>): ContextImportResult {
    const complete = Object.freeze({ ...result, kind: spec.kind, format: spec.format })
    this.host.tasks.record(this.host.root, { callId, agentId: 'main', stage: 'observed', actions: [{ action: 'fs.read', target: resource.canonicalPath }], sourceIds: result.sourceId ? [result.sourceId] : [] })
    this.host.evidence.append(evidenceEvent('context.imported', this.host.root, callId, { callId, ...complete }))
    return complete
  }
  #read(resource: FileResource, maxBytes: number): Buffer {
    const fd = openSync(resource.canonicalPath, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK)
    try {
      const before = fstatSync(fd, { bigint: true })
      if (!before.isFile() || before.size > BigInt(maxBytes) || realpathSync.native('/proc/self/fd/' + fd) !== resource.canonicalPath
        || this.#resources.file(resource.requestedPath, this.host.cwd).fingerprint !== resource.fingerprint) throw new Error('Context file type, identity or byte budget rejected')
      const raw = Buffer.alloc(Number(before.size) + 1)
      let size = 0, count: number
      while (size < raw.length && (count = readSync(fd, raw, size, raw.length - size, null)) > 0) size += count
      const after = fstatSync(fd, { bigint: true })
      if (size !== Number(before.size) || before.dev !== after.dev || before.ino !== after.ino || before.size !== after.size || before.mtimeNs !== after.mtimeNs || before.ctimeNs !== after.ctimeNs
        || realpathSync.native('/proc/self/fd/' + fd) !== resource.canonicalPath || this.#resources.file(resource.requestedPath, this.host.cwd).fingerprint !== resource.fingerprint) throw new Error('Context file changed while reading')
      return raw.subarray(0, size)
    } finally { closeSync(fd) }
  }
}
function merge(a: ContextImportResult['outcome'], b: ContextImportResult['outcome']): ContextImportResult['outcome'] {
  return a === 'positive' || b === 'positive' ? 'positive' : a === 'unknown' || b === 'unknown' ? 'unknown' : 'negative'
}
class ContextShapeError extends Error {}
function jsonFragments(input: unknown, text: string): readonly Fragment[] {
  return new JsonFragmentReader(text).read(input)
}

class JsonFragmentReader {
  readonly fragments: Fragment[] = []
  #index = 0
  #nodes = 0
  readonly #byteOffsets: Uint32Array
  readonly #text: string
  constructor(text: string) {
    this.#text = text
    this.#byteOffsets = new Uint32Array(this.#text.length + 1)
    let index = 0, bytes = 0
    while (index < this.#text.length) {
      const character = String.fromCodePoint(this.#text.codePointAt(index)!)
      this.#byteOffsets[index] = bytes
      if (character.length === 2) this.#byteOffsets[index + 1] = bytes
      index += character.length; bytes += Buffer.byteLength(character); this.#byteOffsets[index] = bytes
    }
    if (this.#text.startsWith('\uFEFF')) this.#index = 1
  }
  read(input: unknown): readonly Fragment[] {
    this.#space(); this.#visit(input, '', 0); this.#space()
    if (this.#index !== this.#text.length) throw new ContextShapeError('JSON source locations do not match parsed value')
    return Object.freeze(this.fragments.map(fragment => Object.freeze(fragment)))
  }
  #visit(value: unknown, pointer: string, depth: number): void {
    if (++this.#nodes > 1024 || depth > 16 || pointer.length > 2048) throw new ContextShapeError('JSON context shape budget exceeded')
    if (typeof value === 'string') {
      const token = this.#string(value); this.#add(pointer, 'value', value, token.segments); return
    }
    if (typeof value === 'number') {
      if (!Number.isFinite(value) || Object.is(value, -0)) throw new ContextShapeError('Non-lossless JSON number')
      this.#primitive(value); return
    }
    if (value === null || typeof value === 'boolean') { this.#primitive(value); return }
    if (Array.isArray(value)) {
      this.#expect('['); this.#space()
      if (this.#take(']')) return
      for (let index = 0; index < value.length; index++) {
        if (index) { this.#expect(','); this.#space() }
        this.#visit(value[index], pointer + '/' + index, depth + 1); this.#space()
      }
      this.#expect(']'); return
    }
    if (!value || typeof value !== 'object') throw new ContextShapeError('Unsupported JSON value')
    this.#expect('{'); this.#space()
    if (this.#take('}')) { if (Object.keys(value).length) throw new ContextShapeError('JSON source locations do not match parsed value'); return }
    const seen = new Set<string>()
    while (true) {
      const token = this.#string(), key = token.text
      if (seen.has(key) || !Object.hasOwn(value, key)) throw new ContextShapeError('Duplicate or mismatched JSON object key')
      seen.add(key)
      const field = pointer + '/' + key.replace(/~/gu, '~0').replace(/\//gu, '~1')
      this.#add(field, 'key', key, token.segments)
      this.#space(); this.#expect(':'); this.#space()
      const descriptor = Object.getOwnPropertyDescriptor(value, key)
      if (!descriptor || !('value' in descriptor)) throw new ContextShapeError('Invalid JSON object property')
      this.#visit(descriptor.value, field, depth + 1); this.#space()
      if (this.#take('}')) break
      this.#expect(','); this.#space()
    }
    if (seen.size !== Object.keys(value).length) throw new ContextShapeError('JSON source locations do not match parsed value')
  }
  #add(pointer: string, role: Fragment['role'], text: string, originSegments: readonly SourceOriginSegment[]): void {
    if (this.fragments.length >= 256 || pointer.length > 2048 || Buffer.byteLength(text) > 65_536) throw new ContextShapeError('JSON fragment budget exceeded')
    this.fragments.push({ pointer, role, text, originSegments })
  }
  #string(expected?: string): { text: string; segments: readonly SourceOriginSegment[] } {
    if (this.#text[this.#index] !== '"') throw new ContextShapeError('Expected JSON string')
    const tokenStart = this.#index++, segments: SourceOriginSegment[] = []
    let plainStart = this.#index, localBytes = 0, decoded = '', closed = false
    const plain = (end: number): void => {
      if (end === plainStart) return
      const value = this.#text.slice(plainStart, end), size = Buffer.byteLength(value)
      segments.push({ startByte: localBytes, endByte: localBytes + size, parentStartByte: this.#byteOffsets[plainStart]!, parentEndByte: this.#byteOffsets[end]! })
      localBytes += size; decoded += value
    }
    while (this.#index < this.#text.length) {
      const character = this.#text[this.#index]!
      if (character === '"') { plain(this.#index); this.#index++; closed = true; break }
      if (character !== '\\') {
        const point = this.#text.codePointAt(this.#index)!
        this.#index += point > 0xFFFF ? 2 : 1
        continue
      }
      plain(this.#index)
      const escapeStart = this.#index++
      const escape = this.#text[this.#index++]
      if (!escape) throw new ContextShapeError('Truncated JSON escape')
      if (escape === 'u') {
        const first = Number.parseInt(this.#text.slice(this.#index, this.#index + 4), 16)
        if (!Number.isInteger(first) || !/^[0-9a-fA-F]{4}$/u.test(this.#text.slice(this.#index, this.#index + 4))) throw new ContextShapeError('Invalid JSON Unicode escape')
        this.#index += 4
        if (first >= 0xD800 && first <= 0xDBFF) {
          if (this.#text.slice(this.#index, this.#index + 2) !== '\\u' || !/^[0-9a-fA-F]{4}$/u.test(this.#text.slice(this.#index + 2, this.#index + 6))) throw new ContextShapeError('Unpaired JSON surrogate')
          const second = Number.parseInt(this.#text.slice(this.#index + 2, this.#index + 6), 16)
          if (second < 0xDC00 || second > 0xDFFF) throw new ContextShapeError('Unpaired JSON surrogate')
          this.#index += 6
        } else if (first >= 0xDC00 && first <= 0xDFFF) throw new ContextShapeError('Unpaired JSON surrogate')
      }
      const escaped = JSON.parse('"' + this.#text.slice(escapeStart, this.#index) + '"') as string
      const size = Buffer.byteLength(escaped)
      segments.push({ startByte: localBytes, endByte: localBytes + size, parentStartByte: this.#byteOffsets[escapeStart]!, parentEndByte: this.#byteOffsets[this.#index]! })
      localBytes += size; decoded += escaped; plainStart = this.#index
    }
    if (!closed) throw new ContextShapeError('Unterminated JSON string')
    const token = JSON.parse(this.#text.slice(tokenStart, this.#index)) as string
    if (token !== decoded || (expected !== undefined && token !== expected) || [...token].some(character => {
      const point = character.codePointAt(0)!; return point >= 0xD800 && point <= 0xDFFF
    })) throw new ContextShapeError('JSON string cannot be mapped losslessly')
    return { text: token, segments: Object.freeze(segments) }
  }
  #primitive(expected: null | boolean | number): void {
    const start = this.#index
    while (this.#index < this.#text.length && !/[\s,\]}]/u.test(this.#text[this.#index]!)) this.#index++
    if (this.#index === start) throw new ContextShapeError('Expected JSON primitive')
    if (!Object.is(JSON.parse(this.#text.slice(start, this.#index)), expected)) throw new ContextShapeError('JSON source locations do not match parsed value')
  }
  #space(): void { while (/[\u0020\t\r\n]/u.test(this.#text[this.#index] ?? '')) this.#index++ }
  #take(character: string): boolean { if (this.#text[this.#index] !== character) return false; this.#index++; return true }
  #expect(character: string): void { if (!this.#take(character)) throw new ContextShapeError('JSON source locations do not match parsed value') }
}
