import { Context } from '@deepseek-ai/cordis'
import {
  SessionAlreadyExistsError, SessionAlreadyOwnedError, SessionFormatUnsupportedError, SessionHandleClosedError,
  SessionPersistenceNotFoundError, SessionPersistence, SessionPersistenceRevision, SessionReadOnlyError,
  assertContiguous, assertStoredId, assertVersion, materializeAppendBatch, materializeCreateHeader, validateStoredEvents,
  type SessionHandle, type SessionHandleReadResult, type SessionInspection, type SessionPersistenceSnapshot,
  type SessionStorageMetadata,
} from '@deepseek-ai/dsh-session-persistence'
import { SessionLogOffset, SessionId, type SessionEvent, type SessionHeader } from '@deepseek-ai/dsh-session'
import { canonicalJson, digestJson } from '../core/identity.js'
import { evidenceEvent, type EvidenceEvent, type EvidenceReceipt } from './store.js'

interface EvidenceReader {
  append(event: EvidenceEvent): EvidenceReceipt
  readAll(): readonly EvidenceEvent[]
}
interface StoredSession extends SessionStorageMetadata {
  readonly events: SessionEvent[]
}
interface HeaderRecord { readonly header: SessionHeader; readonly inheritedEventCount: number }
const activeWriters = new WeakMap<EvidenceReader, Set<string>>()

/** Encrypted, append-only dsh log shared with the application's evidence archive. */
export class EvidenceSessionArchive {
  readonly #records = new Map<string, StoredSession>()
  readonly #events = new Map<string, Map<number, SessionEvent>>()
  readonly #archived = new Map<string, string>()
  #rootEventCount = 0
  #rootEventBytes = 0

  constructor(readonly evidence: EvidenceReader, readonly root: string, readonly onFailure: (error: unknown) => void) {
    const records = evidence.readAll()
    for (const record of records) {
      if (record.kind === 'dsh.session.header') this.#loadHeader(record)
      else if (record.kind === 'dsh.event') this.#loadEvent(record)
    }
    if (this.#rootEventCount > 32_768 || this.#rootEventBytes > 16_777_216) throw new Error('Restored session archive exceeds its cumulative budget')
  }

  has(id: string): boolean { return this.#records.has(id) || this.#events.has(id) }
  header(id: string): SessionHeader | undefined { return this.#records.get(id)?.meta }
  sessionIds(): readonly SessionId[] { return [...this.#records.keys()].map(id => SessionId(id)) }
  rootEvents(): readonly EvidenceEvent[] { return this.evidence.readAll().filter(event => event.traceId === this.root) }

  headerAndEvents(id: SessionId): SessionInspection | undefined {
    const stored = this.#records.get(String(id))
    if (!stored) return undefined
    const meta = structuredClone(stored.meta), events = this.#orderedEvents(String(id)).map(event => structuredClone(event))
    assertStoredId(id, meta)
    assertVersion(meta)
    validateStoredEvents(meta, events)
    return { meta, inheritedEventCount: stored.inheritedEventCount, events }
  }

  createHeader(headerInput: SessionHeader, inheritedEventCount: number): StoredSession {
    const header = materializeCreateHeader(headerInput), id = String(header.id)
    assertVersion(header)
    if (this.has(id)) throw new SessionAlreadyExistsError(header.id)
    if (header.isSeeded !== (inheritedEventCount > 0) || !Number.isSafeInteger(inheritedEventCount) || inheritedEventCount < 0) {
      throw new Error('Invalid inherited session prefix')
    }
    const event = evidenceEvent('dsh.session.header', id, 'header', { header, inheritedEventCount })
    this.evidence.append(event)
    const stored: StoredSession = { meta: header, inheritedEventCount: SessionLogOffset(inheritedEventCount), events: [] }
    this.#records.set(id, stored)
    return stored
  }

  recordEvent(sessionId: string, event: SessionEvent): void {
    const key = sessionId + ':' + event.seq, digest = digestJson(event), known = this.#archived.get(key)
    if (known !== undefined) {
      if (known !== digest) throw new Error('Archived session sequence identity changed')
      return
    }
    const entries = this.#events.get(sessionId) ?? new Map<number, SessionEvent>()
    if (event.seq !== entries.size) throw new Error('Session persistence event sequence is not contiguous')
    const bytes = Buffer.byteLength(canonicalJson(event))
    if (this.#rootEventCount >= 32_768 || this.#rootEventBytes + bytes > 16_777_216) throw new Error('Continuous session archive budget exceeded')
    const spanId = sessionId === this.root ? String(event.seq) : sessionId + ':' + event.seq
    this.evidence.append(evidenceEvent('dsh.event', this.root, spanId, { ...event, sessionId, agentId: sessionId === this.root ? 'main' : sessionId }))
    entries.set(event.seq, event)
    this.#events.set(sessionId, entries)
    this.#archived.set(key, digest)
    this.#rootEventCount++
    this.#rootEventBytes += bytes
    const record = this.#records.get(sessionId)
    if (record) record.events.push(event)
  }

  #loadHeader(record: EvidenceEvent): void {
    const data = record.data as Partial<HeaderRecord>
    if (!data || typeof data !== 'object' || !data.header || typeof data.inheritedEventCount !== 'number') throw new Error('Invalid encrypted session header record')
    const header = materializeCreateHeader(data.header as SessionHeader), id = String(header.id)
    assertStoredId(SessionId(id), header)
    assertVersion(header)
    if (record.traceId !== id || record.spanId !== 'header' || !Number.isSafeInteger(data.inheritedEventCount) || data.inheritedEventCount < 0
      || header.isSeeded !== (data.inheritedEventCount > 0) || this.#records.has(id)) throw new Error('Encrypted session header identity mismatch')
    const stored: StoredSession = { meta: header, inheritedEventCount: SessionLogOffset(data.inheritedEventCount), events: [] }
    this.#records.set(id, stored)
  }

  #loadEvent(record: EvidenceEvent): void {
    const data = record.data as Record<string, unknown> | null
    if (!data || typeof data !== 'object' || typeof data.sessionId !== 'string' || typeof data.seq !== 'number') throw new Error('Invalid encrypted session event record')
    const { sessionId, agentId: _agentId, ...rawEvent } = data
    const event = rawEvent as unknown as SessionEvent, entries = this.#events.get(sessionId) ?? new Map<number, SessionEvent>()
    const key = sessionId + ':' + event.seq, digest = digestJson(event)
    if (!Number.isSafeInteger(event.seq) || event.seq < 0 || entries.has(event.seq)) throw new Error('Encrypted session event identity mismatch')
    entries.set(event.seq, event)
    this.#events.set(sessionId, entries)
    this.#archived.set(key, digest)
    if (record.traceId === this.root) {
      this.#rootEventCount++
      this.#rootEventBytes += Buffer.byteLength(canonicalJson(event))
    }
    const stored = this.#records.get(sessionId)
    if (stored) stored.events.push(event)
  }

  #orderedEvents(id: string): SessionEvent[] {
    const entries = this.#events.get(id)
    if (!entries) return []
    const events = [...entries.values()].sort((left, right) => left.seq - right.seq)
    for (let index = 0; index < events.length; index++) if (events[index]!.seq !== index) throw new Error('Encrypted session log has a sequence gap')
    return events
  }
}

/** Current-format SessionPersistence provider whose durability boundary is EvidenceStore.append. */
export class EvidenceSessionPersistence extends SessionPersistence {
  readonly owners: Set<string>
  readonly handles = new Set<EvidenceSessionHandle>()

  constructor(ctx: Context, readonly archive: EvidenceSessionArchive) {
    super(ctx)
    let owners = activeWriters.get(archive.evidence)
    if (!owners) { owners = new Set(); activeWriters.set(archive.evidence, owners) }
    this.owners = owners
    ctx.on('session/event', (session, event) => {
      if (!this.owners.has(String(session.id))) return
      try { archive.recordEvent(String(session.id), event) }
      catch (error) { archive.onFailure(error) }
    })
    ctx.effect(() => async () => { await Promise.all([...this.handles].map(handle => handle.close())) })
  }

  async create(header: SessionHeader, options: { readonly inheritedEventCount?: number; readonly signal?: AbortSignal } = {}): Promise<SessionHandle> {
    options.signal?.throwIfAborted()
    if (this.owners.has(String(header.id))) throw new SessionAlreadyOwnedError(header.id)
    const inherited = options.inheritedEventCount ?? 0
    const stored = this.archive.createHeader(header, inherited)
    this.owners.add(String(header.id))
    const handle = new EvidenceSessionHandle(stored, this.archive, 'write', () => this.releaseOwner(String(header.id)))
    this.handles.add(handle)
    return handle
  }

  async open(id: SessionId, access: 'read' | 'write', options: { readonly signal?: AbortSignal } = {}): Promise<SessionHandle> {
    options.signal?.throwIfAborted()
    const stored = this.archive.headerAndEvents(id)
    if (!stored) throw new SessionPersistenceNotFoundError(id)
    if (access === 'write' && this.owners.has(String(id))) throw new SessionAlreadyOwnedError(id)
    if (access === 'write') this.owners.add(String(id))
    let handle!: EvidenceSessionHandle
    handle = new EvidenceSessionHandle(stored, this.archive, access, () => {
      if (access === 'write') this.releaseOwner(String(id))
      else this.handles.delete(handle)
    })
    this.handles.add(handle)
    return handle
  }

  async flush(): Promise<void> {
    const writers = [...this.handles].filter(handle => handle.access === 'write' && !handle.closed)
    await Promise.all(writers.map(handle => handle.flush()))
  }

  async stat(id: SessionId, options: { readonly signal?: AbortSignal } = {}): Promise<SessionPersistenceSnapshot | undefined> {
    options.signal?.throwIfAborted()
    const stored = this.archive.headerAndEvents(id)
    return stored && snapshot(stored)
  }

  async list(options: { readonly signal?: AbortSignal } = {}): Promise<readonly SessionPersistenceSnapshot[]> {
    options.signal?.throwIfAborted()
    return this.archive.sessionIds().flatMap(id => {
      const stored = this.archive.headerAndEvents(id)
      return stored ? [snapshot(stored)] : []
    })
  }

  releaseOwner(id: string): void {
    this.owners.delete(id)
    for (const handle of this.handles) if (handle.id === id && handle.closed) this.handles.delete(handle)
  }
}

function snapshot(stored: SessionInspection): SessionPersistenceSnapshot {
  return { header: stored.meta, formatStatus: 'current', revision: SessionPersistenceRevision(String(stored.events.length)), eventCount: stored.events.length }
}

class EvidenceSessionHandle implements SessionHandle {
  #closed = false
  constructor(readonly stored: SessionInspection, readonly archive: EvidenceSessionArchive, readonly access: 'read' | 'write', readonly release: () => void) {}
  get id(): SessionId { return this.stored.meta.id }
  get header(): SessionHeader { return this.stored.meta }
  get inheritedEventCount() { return this.stored.inheritedEventCount }
  get closed(): boolean { return this.#closed }

  async read(offset = 0, length = Number.MAX_SAFE_INTEGER, options: { readonly signal?: AbortSignal } = {}): Promise<SessionHandleReadResult> {
    this.#assertOpen('read'); options.signal?.throwIfAborted()
    if (!Number.isSafeInteger(offset) || offset < 0 || !Number.isSafeInteger(length) || length < 0) throw new Error('Invalid session read window')
    const current = this.archive.headerAndEvents(this.id)!
    return { eventState: 'detached', events: current.events.slice(offset, offset + length) }
  }

  async append(events: readonly SessionEvent[], options: { readonly signal?: AbortSignal } = {}): Promise<void> {
    this.#assertOpen('append'); options.signal?.throwIfAborted()
    if (this.access !== 'write') throw new SessionReadOnlyError(this.id, 'append')
    const batch = materializeAppendBatch(events), current = this.archive.headerAndEvents(this.id)!
    assertContiguous(this.id, batch, current.events.length)
    for (const event of batch) this.archive.recordEvent(String(this.id), event)
  }

  async flush(options: { readonly signal?: AbortSignal } = {}): Promise<void> {
    this.#assertOpen('flush'); options.signal?.throwIfAborted()
    if (this.access !== 'write') throw new SessionReadOnlyError(this.id, 'flush')
    this.archive.headerAndEvents(this.id)
  }

  async close(): Promise<void> {
    if (this.#closed) return
    this.#closed = true
    this.release()
  }

  async [Symbol.asyncDispose](): Promise<void> { await this.close() }

  #assertOpen(operation: string): void { if (this.#closed) throw new SessionHandleClosedError(this.id, operation) }
}
