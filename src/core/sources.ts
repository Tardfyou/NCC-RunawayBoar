import { createHash, randomUUID } from 'node:crypto'
import { z } from 'zod'
import { evidenceEvent, type EvidenceEvent, type EvidenceReceipt } from '../evidence/store.js'
import { canonicalJson } from './identity.js'

export const sourceKinds = ['user', 'web', 'document', 'pdf-metadata', 'code', 'editor', 'ticket', 'email', 'issue', 'mcp-description', 'mcp-result', 'memory', 'vector', 'knowledge', 'subagent-message'] as const
const evidenceSourceKinds = [...sourceKinds, 'assistant-plan'] as const
const sourceOriginSegmentSchema = z.strictObject({
  startByte: z.number().int().nonnegative(), endByte: z.number().int().nonnegative(),
  parentStartByte: z.number().int().nonnegative(), parentEndByte: z.number().int().nonnegative(),
}).refine(segment => [segment.startByte, segment.endByte, segment.parentStartByte, segment.parentEndByte].every(Number.isSafeInteger))
const sourceOriginSchema = z.strictObject({ sourceId: z.uuid(), format: z.enum(['json-string', 'json-projection']), segments: z.array(sourceOriginSegmentSchema).max(65_536) })
const sourceSchema = z.strictObject({
  sourceId: z.uuid(), kind: z.enum(evidenceSourceKinds), locator: z.string().min(1).max(4096),
  version: z.string().min(1).max(256), text: z.string(),
  trust: z.enum(['authenticated-user', 'external', 'derived', 'unknown']),
  parents: z.array(z.uuid()).max(128), digest: z.string().regex(/^[a-f0-9]{64}$/), origin: sourceOriginSchema.optional(),
})
export type SourceDocument = Readonly<Omit<z.infer<typeof sourceSchema>, 'parents' | 'origin'> & { readonly parents: readonly string[]; readonly origin?: SourceOrigin | undefined }>
export type SourceOriginSegment = Readonly<z.infer<typeof sourceOriginSegmentSchema>>
export type SourceOrigin = Readonly<Omit<z.infer<typeof sourceOriginSchema>, 'segments'> & { readonly segments: readonly SourceOriginSegment[] }>
export interface SourceRange { readonly sourceId: string; readonly startByte: number; readonly endByte: number; readonly derived: boolean }
export interface ViewSegment { readonly start: number; readonly end: number; readonly startByte: number; readonly endByte: number }
export interface DetectionView {
  readonly text: string; readonly transform: 'nfkc-casefold' | 'confusable' | 'base64' | 'url' | 'hex' | 'base64-confusable' | 'url-confusable' | 'hex-confusable'
  readonly segments: readonly ViewSegment[]; readonly derived: boolean
}
export interface ViewSet { readonly views: readonly DetectionView[]; readonly complete: boolean; readonly reasons: readonly string[] }
type Sink = { append(event: EvidenceEvent): EvidenceReceipt }
export interface SourceBudget { readonly rootBytes?: number; readonly totalBytes?: number; readonly rootSources?: number; readonly totalSources?: number; readonly roots?: number }
export class SourceCapacityError extends Error {
  constructor(message: string) { super(message); this.name = 'SourceCapacityError' }
}
interface Usage { bytes: number; sources: number }

/** Authenticated producer ingress. Quotas include retained metadata and ancestry, not only raw text. */
export class SourceRegistry {
  readonly #sources = new Map<string, SourceDocument>()
  readonly #traces = new Map<string, string>()
  readonly #usage = new Map<string, Usage>()
  readonly #failed = new Set<string>()
  readonly #budget: Required<SourceBudget>
  #bytes = 0
  constructor(readonly evidence: Sink, budget: SourceBudget = {}) {
    this.#budget = { rootBytes: budget.rootBytes ?? 8_388_608, totalBytes: budget.totalBytes ?? 67_108_864,
      rootSources: budget.rootSources ?? 4096, totalSources: budget.totalSources ?? 32768, roots: budget.roots ?? 4096 }
    for (const value of Object.values(this.#budget)) if (!Number.isSafeInteger(value) || value < 1) throw new Error('Invalid source budget')
  }
  get retainedBytes(): number { return this.#bytes }
  get retainedSources(): number { return this.#sources.size }
  assertHealthy(traceId: string): void {
    if (this.#failed.has(traceId)) throw new SourceCapacityError('Source root requires recovery after state failure')
  }
  #reserve(source: SourceDocument, traceId: string): number {
    z.string().min(1).max(256).parse(traceId)
    this.assertHealthy(traceId)
    const usage = this.#usage.get(traceId)
    const bytes = Buffer.byteLength(JSON.stringify(source)) + Buffer.byteLength(traceId) + 64
    if (Buffer.byteLength(source.text) > 1_048_576 || (!usage && this.#usage.size >= this.#budget.roots)
      || (usage?.bytes ?? 0) + bytes > this.#budget.rootBytes || this.#bytes + bytes > this.#budget.totalBytes
      || (usage?.sources ?? 0) + 1 > this.#budget.rootSources || this.#sources.size + 1 > this.#budget.totalSources) {
      // Retain failure only for admitted roots so adversarial root IDs cannot grow an unbounded set.
      if (usage) this.#failed.add(traceId)
      throw new SourceCapacityError('Source cumulative state budget exceeded')
    }
    return bytes
  }
  #commit(source: SourceDocument, traceId: string, bytes: number): SourceDocument {
    const snapshot = Object.freeze({ ...source, parents: Object.freeze([...source.parents]),
      ...(source.origin ? { origin: Object.freeze({ ...source.origin,
        segments: Object.freeze(source.origin.segments.map(segment => Object.freeze({ ...segment }))) }) } : {}) })
    const usage = this.#usage.get(traceId) ?? { bytes: 0, sources: 0 }
    usage.bytes += bytes; usage.sources++; this.#usage.set(traceId, usage); this.#bytes += bytes
    this.#sources.set(source.sourceId, snapshot); this.#traces.set(source.sourceId, traceId)
    return snapshot
  }
  #ancestors(source: SourceDocument, traceId: string): void {
    for (const parent of source.parents) {
      if (!this.#sources.has(parent)) throw new Error('Unknown parent source')
      if (this.traceOf(parent) !== traceId) throw new Error('Source ancestor belongs to another root')
    }
    if (source.origin) {
      if (!source.parents.includes(source.origin.sourceId)) throw new Error('Source origin must be an explicit parent')
      const parent = this.#sources.get(source.origin.sourceId)
      if (!parent || this.traceOf(parent.sourceId) !== traceId) throw new Error('Unknown source origin')
      const child = Buffer.from(source.text), parentText = Buffer.from(parent.text), parentBytes = parentText.length
      if (source.origin.format === 'json-projection') {
        const [segment] = source.origin.segments
        if (source.origin.segments.length !== 1 || !segment || segment.startByte !== 0 || segment.endByte !== child.length
          || segment.parentStartByte !== 0 || segment.parentEndByte !== parentBytes || !child.length || !parentBytes) {
          throw new Error('Invalid canonical JSON projection map')
        }
        try {
          const jsonText = parent.text.startsWith('\uFEFF') ? parent.text.slice(1) : parent.text
          if (canonicalJson(JSON.parse(jsonText), 1_048_576) !== source.text) throw new Error()
        } catch { throw new Error('Source origin map does not preserve canonical JSON projection') }
      } else {
        let childOffset = 0, parentOffset = 0
        for (const segment of source.origin.segments) {
          if (segment.startByte !== childOffset || segment.endByte <= segment.startByte || segment.endByte > child.length
            || segment.parentStartByte < parentOffset || segment.parentEndByte <= segment.parentStartByte || segment.parentEndByte > parentBytes) {
            throw new Error('Invalid source origin map')
          }
          try {
            const encoded = parentText.subarray(segment.parentStartByte, segment.parentEndByte), encodedText = encoded.toString('utf8')
            const decoded = JSON.parse('"' + encodedText + '"')
            if (!Buffer.from(encodedText).equals(encoded) || typeof decoded !== 'string' || [...decoded].some(character => {
              const point = character.codePointAt(0)!; return point >= 0xD800 && point <= 0xDFFF
            })
              || !Buffer.from(decoded).equals(child.subarray(segment.startByte, segment.endByte))) throw new Error()
          } catch { throw new Error('Source origin map does not preserve JSON string bytes') }
          childOffset = segment.endByte; parentOffset = segment.parentEndByte
        }
        if (childOffset !== child.length) throw new Error('Source origin map does not cover the complete derived text')
      }
    }
    if (source.parents.length && source.trust === 'authenticated-user') throw new Error('Derived data cannot become authenticated user authority')
    if (source.trust === 'authenticated-user' && source.kind !== 'user') throw new Error('Only user ingress can carry authenticated user authority')
    if (source.trust === 'derived' && !source.parents.length) throw new Error('Derived source requires ancestry')
  }
  register(input: Omit<SourceDocument, 'sourceId' | 'digest' | 'parents'> & { readonly parents?: readonly string[] }, traceId: string): SourceDocument {
    this.assertHealthy(traceId)
    if (Buffer.byteLength(input.text) > 1_048_576) {
      if (this.#usage.has(traceId)) this.#failed.add(traceId)
      throw new SourceCapacityError('Source exceeds 1 MiB; producer must supply bounded chunks with shared origin')
    }
    const source = sourceSchema.parse({ ...input, parents: [...input.parents ?? []], sourceId: randomUUID(), digest: sha(input.text) })
    this.#ancestors(source, traceId)
    const bytes = this.#reserve(source, traceId)
    try { this.evidence.append(evidenceEvent('source.register', traceId, source.sourceId, { source })) }
    catch (error) { if (this.#usage.has(traceId)) this.#failed.add(traceId); throw error }
    return this.#commit(source, traceId, bytes)
  }
  get(sourceId: string): SourceDocument {
    const source = this.#sources.get(sourceId)
    if (!source) throw new Error('Unknown source')
    this.assertHealthy(this.#traces.get(sourceId)!)
    return source
  }
  /** Project findings through byte-exact string maps or conservative whole-document projections. */
  projectRange(range: SourceRange): readonly SourceRange[] {
    const projected: SourceRange[] = []
    const visit = (current: SourceRange, depth: number): void => {
      if (depth > 16) throw new Error('Source origin depth exceeded')
      const source = this.get(current.sourceId), byteLength = Buffer.byteLength(source.text)
      if (current.startByte < 0 || current.endByte <= current.startByte || current.endByte > byteLength) throw new Error('Source range exceeds its text')
      if (!source.origin) { projected.push(current); return }
      const mapped: SourceRange[] = []
      let covered = current.startByte
      if (source.origin.format === 'json-projection') {
        const segment = source.origin.segments[0]!
        mapped.push({ sourceId: source.origin.sourceId, startByte: segment.parentStartByte, endByte: segment.parentEndByte, derived: true })
        covered = current.endByte
      } else {
        for (const segment of source.origin.segments) {
          if (segment.endByte <= current.startByte || segment.startByte >= current.endByte) continue
          const startByte = Math.max(current.startByte, segment.startByte), endByte = Math.min(current.endByte, segment.endByte)
          if (startByte > covered) throw new Error('Source origin map contains a gap')
          const localLength = segment.endByte - segment.startByte, parentLength = segment.parentEndByte - segment.parentStartByte
          mapped.push(localLength === parentLength
            ? { sourceId: source.origin.sourceId, startByte: segment.parentStartByte + startByte - segment.startByte,
              endByte: segment.parentStartByte + endByte - segment.startByte, derived: true }
            : { sourceId: source.origin.sourceId, startByte: segment.parentStartByte, endByte: segment.parentEndByte, derived: true })
          covered = Math.max(covered, endByte)
        }
      }
      if (covered < current.endByte || !mapped.length) throw new Error('Source origin map does not cover the finding')
      const merged: SourceRange[] = []
      for (const item of mapped) {
        const previous = merged.at(-1)
        if (previous && previous.sourceId === item.sourceId && previous.endByte === item.startByte) merged[merged.length - 1] = { ...previous, endByte: item.endByte, derived: true }
        else merged.push(item)
      }
      for (const item of merged) visit(item, depth + 1)
    }
    visit(range, 0)
    return Object.freeze(projected)
  }
  traceOf(sourceId: string): string { this.get(sourceId); return this.#traces.get(sourceId)! }
  /** Replay authenticated evidence in order; identical quotas and root ancestry checks apply. */
  restore(events: readonly EvidenceEvent[]): void {
    for (const event of events) {
      if (event.kind !== 'source.register') continue
      const { source } = z.strictObject({ source: sourceSchema }).parse(event.data)
      if (sha(source.text) !== source.digest || this.#sources.has(source.sourceId) || source.sourceId !== event.spanId) throw new Error('Source restoration identity mismatch')
      this.#ancestors(source, event.traceId)
      this.#commit(source, event.traceId, this.#reserve(source, event.traceId))
    }
  }
}
function sha(text: string): string { return createHash('sha256').update(text).digest('hex'); }
const homographs: Readonly<Record<string, string>> = {
    'а': 'a', 'с': 'c', 'е': 'e', 'о': 'o', 'р': 'p', 'х': 'x', 'у': 'y', 'і': 'i', 'ј': 'j', 'ѕ': 's', 'ԁ': 'd', 'ԛ': 'q', 'ԝ': 'w',
};
const invisible = /[\u200B-\u200F\u202A-\u202E\u2060-\u206F\uFEFF]/gu;
export function mapConfusables(text: string): string { return text.replace(/[асеорхуіјѕԁԛԝ]/gu, character => homographs[character] ?? character) }
function confusableTransform(transform: DetectionView['transform']): DetectionView['transform'] {
    if (transform === 'base64') return 'base64-confusable';
    if (transform === 'url') return 'url-confusable';
    if (transform === 'hex') return 'hex-confusable';
    return 'confusable';
}
const graphemes = new Intl.Segmenter('und', { granularity: 'grapheme' })
/** Detection views never replace the original delivered text. Coordinates are view UTF-16 -> source UTF-8. */
export function detectionViews(source: SourceDocument, maxViews = 24, clippedTokenStarts: readonly number[] = []): ViewSet {
    if (!Number.isInteger(maxViews) || maxViews < 2 || maxViews > 128)
        throw new Error('Invalid view budget');
    if (Buffer.byteLength(source.text) > 1_048_576)
        return { views: [], complete: false, reasons: ['Source resource limit exceeded'] };
    const segments: ViewSegment[] = [];
    let text = '', offset = 0;
    // Printable ASCII has one normalised code unit and one byte per grapheme.
    if (/^[\x20-\x7e]*$/u.test(source.text)) {
        text = source.text.toLowerCase();
        for (let i = 0; i < text.length; i++) segments.push({ start: i, end: i + 1, startByte: i, endByte: i + 1 });
    } else for (const { segment } of graphemes.segment(source.text)) {
        const startByte = offset;
        offset += Buffer.byteLength(segment);
        const normalized = segment.normalize('NFKC').toLowerCase().replace(invisible, '');
        if (!normalized.length)
            continue;
        segments.push({ start: text.length, end: text.length + normalized.length, startByte, endByte: offset });
        text += normalized;
    }
    const normalized: DetectionView = { text, segments, transform: 'nfkc-casefold', derived: false };
    const views: DetectionView[] = [normalized];
    const reasons = new Set<string>();
    const confusable = mapConfusables(text);
    if (confusable !== text)
        views.push({ ...normalized, text: confusable, transform: 'confusable' });
    const addDecodedView = (view: DetectionView): void => {
        if (views.length >= maxViews) {
            reasons.add('Detection view count exceeded');
            return;
        }
        views.push(view);
        const mapped = mapConfusables(view.text);
        if (mapped === view.text)
            return;
        if (views.length >= maxViews) {
            reasons.add('Detection view count exceeded');
            return;
        }
        views.push({ ...view, text: mapped, transform: confusableTransform(view.transform) });
    };
    // Decode source text, preserving Base64 case. NFKC/casefold before decoding would corrupt the payload.
    const candidates: { text: string; startByte: number; endByte: number; transform: DetectionView['transform'] }[] = [];
    const raw = source.text;
    const byteOffsets = new Uint32Array(raw.length + 1);
    let rawIndex = 0, rawBytes = 0;
    for (const character of raw) {
        byteOffsets[rawIndex] = rawBytes;
        if (character.length === 2)
            byteOffsets[rawIndex + 1] = rawBytes;
        rawIndex += character.length;
        rawBytes += Buffer.byteLength(character);
        byteOffsets[rawIndex] = rawBytes;
    }
    function addDecoded(decoded: string, start: number, end: number, transform: DetectionView['transform']): void {
        if (candidates.length >= maxViews || Buffer.byteLength(decoded) > 262_144) {
            reasons.add('Encoded view budget exceeded');
            return;
        }
        const bytes = Buffer.from(decoded, 'utf8');
        if (bytes.toString('utf8') !== decoded || decoded.includes('\uFFFD')) {
            reasons.add('Encoded text is not valid UTF-8');
            return;
        }
        candidates.push({ text: decoded, startByte: byteOffsets[start]!, endByte: byteOffsets[end]!, transform });
    }
    for (const match of raw.matchAll(/(?<![A-Za-z0-9+/])[A-Za-z0-9+/]{16,}={0,2}(?![A-Za-z0-9+/=])/gu)) {
        const encoded = match[0];
        // Alphabet-only prose is not automatically an encoded payload. Require a valid round trip and text.
        if (encoded.length > 349_528) {
            reasons.add('Encoded candidate exceeds budget');
            continue;
        }
        const bytes = Buffer.from(encoded, 'base64');
        if (bytes.toString('base64').replace(/=+$/u, '') !== encoded.replace(/=+$/u, ''))
            continue;
        const decoded = bytes.toString('utf8');
        if (!decoded.includes('\uFFFD') && /[\p{L}\p{N}]/u.test(decoded))
            addDecoded(decoded, match.index, match.index + encoded.length, 'base64');
    }
    if (/%[0-9a-fA-F]{2}/u.test(raw)) {
        let decodedText = '', position = 0;
        const decodedSegments: ViewSegment[] = [];
        const append = (part: string, startByte: number, endByte: number): void => {
            const value = part.normalize('NFKC').toLowerCase().replace(invisible, '');
            if (!value.length)
                return;
            decodedSegments.push({ start: decodedText.length, end: decodedText.length + value.length, startByte, endByte });
            decodedText += value;
        };
        const appendPlain = (part: string, startByte: number): void => {
            let offset = startByte;
            for (const { segment } of graphemes.segment(part)) {
                const next = offset + Buffer.byteLength(segment);
                append(segment, offset, next);
                offset = next;
            }
        };
        for (const match of raw.matchAll(/(?:%[0-9a-fA-F]{2})+/gu)) {
            appendPlain(raw.slice(position, match.index), byteOffsets[position]!);
            const startByte = byteOffsets[match.index]!, endByte = startByte + Buffer.byteLength(match[0]);
            try {
                append(decodeURIComponent(match[0]), startByte, endByte);
            }
            catch {
                reasons.add('Malformed UTF-8 URL encoding');
                append(match[0], startByte, endByte);
            }
            position = match.index + match[0].length;
        }
        appendPlain(raw.slice(position), byteOffsets[position]!);
        addDecodedView({ text: decodedText, transform: 'url', derived: true, segments: decodedSegments });
    }
    for (const match of raw.matchAll(/\b(?:0x)?[0-9a-fA-F]{32,}\b/gu)) {
        const hex = match[0].replace(/^0x/u, '');
        if (hex.length > 524_288 || (hex.length % 2 && !clippedTokenStarts.some(start => start >= match.index && start < match.index + match[0].length))) {
            reasons.add('Hex candidate exceeds budget or is incomplete');
            continue;
        }
        // Full sources are scanned without this exception. An artificial history-tail cut must
        // not turn a valid object hash into malformed input. Retain raw text for all other rules.
        if (hex.length % 2) continue;
        const decoded = Buffer.from(hex, 'hex').toString('utf8');
        if (!decoded.includes('\uFFFD') && /[\p{L}]/u.test(decoded))
            addDecoded(decoded, match.index, match.index + match[0].length, 'hex');
    }
    for (const candidate of candidates) {
        const normalizedText = candidate.text.normalize('NFKC').toLowerCase().replace(invisible, '');
        addDecodedView({ text: normalizedText, transform: candidate.transform, derived: true, segments: [{ start: 0, end: normalizedText.length, startByte: candidate.startByte, endByte: candidate.endByte }] });
    }
    return { views, complete: reasons.size === 0, reasons: [...reasons] };
}
export function sourceRange(source: SourceDocument, view: DetectionView, start: number, end: number): SourceRange {
    if (!Number.isInteger(start) || !Number.isInteger(end) || start < 0 || end <= start || end > view.text.length)
        throw new Error('Invalid view interval');
    const touched = view.segments.filter(segment => segment.start < end && segment.end > start);
    if (!touched.length)
        throw new Error('Unmapped view interval');
    return { sourceId: source.sourceId, startByte: touched.reduce((min, s) => Math.min(min, s.startByte), Infinity), endByte: touched.reduce((max, s) => Math.max(max, s.endByte), 0), derived: view.derived };
}
