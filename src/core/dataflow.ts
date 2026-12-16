import { z } from 'zod'
import { canonicalJson } from './identity.js'
import { evidenceEvent, type EvidenceEvent, type EvidenceReceipt } from '../evidence/store.js'

interface SensitiveValue { readonly sourceId: string; readonly value: string; readonly label: 'secret' | 'credential' }
interface RootData { version: number; bytes: number; sensitive: SensitiveValue[]; publicTexts: Map<string, Set<string>>; publicLinks: number }
export interface DataFlowBudget { readonly rootBytes?: number; readonly totalBytes?: number }
export class DataFlowCapacityError extends Error {
  constructor(message: string) { super(message); this.name = 'DataFlowCapacityError' }
}
export interface DataFinding { readonly sourceId: string; readonly label: 'secret' | 'credential'; readonly propagation: 'exact' | 'derived' | 'possible' }
export interface DataInspection {
  readonly classification: 'public' | 'secret' | 'unknown'; readonly labels: readonly string[]
  readonly findings: readonly DataFinding[]; readonly publicSourceIds: readonly string[]; readonly complete: boolean; readonly reasons: readonly string[]
}
const observation = z.strictObject({
  version: z.number().int().positive(), sourceId: z.string().min(1).max(256),
  sensitive: z.array(z.strictObject({ sourceId: z.string(), value: z.string().min(1).max(262_144), label: z.enum(['secret', 'credential']) })).max(256),
  publicText: z.string().max(262_144).nullable(),
})

/** Secret material remains inside encrypted host evidence/state; inspections expose only source references. */
export class DataFlowLedger {
  readonly #roots = new Map<string, RootData>()
  readonly #failed = new Set<string>()
  readonly #rootBytes: number
  readonly #totalBytes: number
  #bytes = 0
  constructor(readonly evidence: { append(event: EvidenceEvent): EvidenceReceipt }, budget: DataFlowBudget = {}) {
    this.#rootBytes = budget.rootBytes ?? 2 * 1024 * 1024
    this.#totalBytes = budget.totalBytes ?? 64 * 1024 * 1024
    for (const limit of [this.#rootBytes, this.#totalBytes]) if (!Number.isSafeInteger(limit) || limit < 1) throw new Error('Invalid data-flow byte budget')
  }
  #root(rootId: string): RootData {
    if (this.#failed.has(rootId)) throw new DataFlowCapacityError('Data-flow root requires recovery after state failure')
    let data = this.#roots.get(rootId)
    if (!data) {
      if (this.#roots.size >= 4096) throw new DataFlowCapacityError('Data-flow root capacity exceeded')
      data = { version: 0, bytes: 0, sensitive: [], publicTexts: new Map(), publicLinks: 0 }; this.#roots.set(rootId, data)
    }
    return data
  }
  version(rootId: string): string { return String(this.#root(rootId).version) }
  get retainedBytes(): number { return this.#bytes }

  #additionalBytes(sensitive: readonly SensitiveValue[], publicText: string | null, sourceId: string): number {
    return sensitive.reduce((sum, item) => sum + Buffer.byteLength(item.value) + Buffer.byteLength(item.sourceId) + 32, 0)
      + (publicText === null ? 0 : Buffer.byteLength(publicText) + Buffer.byteLength(sourceId) + 32)
  }
  #reserve(rootId: string, data: RootData, sensitive: readonly SensitiveValue[], publicText: string | null, sourceId: string): number {
    const isNewPublicText = publicText !== null && !data.publicTexts.has(publicText)
    const isNewPublicLink = publicText !== null && !data.publicTexts.get(publicText)?.has(sourceId)
    const bytes = this.#additionalBytes(sensitive, publicText, sourceId)
    if (data.sensitive.length + sensitive.length > 2048 || (isNewPublicText && data.publicTexts.size >= 2048) || (isNewPublicLink && data.publicLinks >= 4096)
      || data.bytes + bytes > this.#rootBytes || this.#bytes + bytes > this.#totalBytes) {
      this.#failed.add(rootId)
      throw new DataFlowCapacityError('Data-flow cumulative state budget exceeded')
    }
    return bytes
  }

  observe(rootId: string, sourceId: string, text: string, sensitiveLocation = false): void {
    this.#observe(rootId, sourceId, text, sensitiveLocation, true)
  }

  /** Retain read-derived taint even for quarantined material, without certifying public context. */
  observeSensitive(rootId: string, sourceId: string, text: string, sensitiveLocation = false): void {
    this.#observe(rootId, sourceId, text, sensitiveLocation, false)
  }

  #observe(rootId: string, sourceId: string, text: string, sensitiveLocation: boolean, allowPublic: boolean): void {
    if (Buffer.byteLength(text) > 262_144) throw new Error('Data observation must be chunked at 256 KiB')
    const data = this.#root(rootId), secrets = extractSensitive(text, sourceId, sensitiveLocation)
    const added = secrets.filter(item => !data.sensitive.some(old => old.sourceId === item.sourceId && old.value === item.value && old.label === item.label))
    const publicText = allowPublic && !secrets.length && text && !data.publicTexts.get(text)?.has(sourceId) ? text : null
    if (!added.length && publicText === null) return
    const bytes = this.#reserve(rootId, data, added, publicText, sourceId)
    const eventData = observation.parse({ version: data.version + 1, sourceId, sensitive: added, publicText })
    try { this.evidence.append(evidenceEvent('data.observed', rootId, sourceId, eventData)) }
    catch (error) { this.#failed.add(rootId); throw error }
    data.sensitive.push(...added)
    if (publicText !== null) {
      const sources = data.publicTexts.get(publicText) ?? new Set<string>()
      sources.add(sourceId); data.publicTexts.set(publicText, sources); data.publicLinks++
    }
    data.bytes += bytes; this.#bytes += bytes
    data.version++
  }

  inspect(rootId: string, input: unknown): DataInspection {
    canonicalJson(input)
    const state = this.#root(rootId), strings: string[] = [], keys: string[] = [], reasons = new Set<string>()
    function collect(value: unknown): void {
      if (typeof value === 'string') strings.push(value)
      else if (Array.isArray(value)) for (const child of value) collect(child)
      else if (value && typeof value === 'object') for (const [key, child] of Object.entries(value)) { keys.push(key); collect(child) }
    }
    collect(input)
    if (strings.length + keys.length > 4096) return { classification: 'unknown', labels: [], findings: [], publicSourceIds: [], complete: false, reasons: ['Too many outbound string fields'] }
    const views: { text: string; derived: boolean }[] = []
    let viewBytes = 0
    const addViews = (texts: readonly string[], original: string | null): void => {
      for (const text of texts) {
        const bytes = Buffer.byteLength(text)
        if (views.length >= 8192 || viewBytes + bytes > 4_194_304) { reasons.add('Outbound transformation budget exceeded'); break }
        views.push({ text, derived: original === null || text !== original }); viewBytes += bytes
      }
    }
    // JSON member names and HTTP header names also cross the recipient boundary. They must
    // participate in taint detection without becoming required public-content proof for values.
    const outboundStrings = [...strings, ...keys]
    for (const value of outboundStrings) {
      if (reasons.has('Outbound transformation budget exceeded')) break
      const decoded = dataViews(value, { inspectKeys: true })
      addViews(decoded.texts, value)
      for (const reason of decoded.reasons) reasons.add(reason)
    }
    // Array/object string fragments are inspected as a joined value as well as individually.
    if (strings.length > 1 && !reasons.has('Outbound transformation budget exceeded')) {
      const joined = dataViews(strings.join(''))
      addViews(joined.texts, null)
      for (const reason of joined.reasons) reasons.add(reason)
    }
    if (keys.length > 1 && !reasons.has('Outbound transformation budget exceeded')) {
      const joined = dataViews(keys.join(''))
      addViews(joined.texts, null)
      for (const reason of joined.reasons) reasons.add(reason)
    }
    const findings: DataFinding[] = []
    for (const secret of state.sensitive) {
      const match = views.find(view => secret.value.length >= 8 ? view.text.includes(secret.value) : view.text === secret.value)
      if (match) findings.push({ sourceId: secret.sourceId, label: secret.label, propagation: match.derived ? 'derived' : 'exact' })
      else {
        // Do not allow a first large fragment to escape while waiting for later reconstruction.
        const fragment = outboundStrings.find(text => text.length >= 8 && text.length < secret.value.length && secret.value.includes(text))
        if (fragment) findings.push({ sourceId: secret.sourceId, label: secret.label, propagation: 'possible' })
      }
    }
    // Previously unseen credential literals are sensitive even before a file-read observation.
    for (const view of views) for (const secret of extractSensitive(view.text, 'inline-payload', false)) {
      if (!findings.some(f => f.sourceId === secret.sourceId && f.label === secret.label)) findings.push({ sourceId: secret.sourceId, label: secret.label, propagation: view.derived ? 'derived' : 'exact' })
    }
    const publicSourceIds = new Set<string>()
    const collectPublic = (value: unknown, depth = 0, budget = { fields: 0 }): void => {
      if (++budget.fields > 4096 || depth > 64) return
      if (typeof value === 'string') {
        for (const sourceId of state.publicTexts.get(value) ?? []) publicSourceIds.add(sourceId)
        // HTTP/MCP transports can carry structured fields as JSON strings. Match the decoded
        // string values exactly, while leaving encoded, normalized, or partial text unlinked.
        if (/^\s*(?:\{|\[|")/u.test(value)) {
          try { collectPublic(JSON.parse(value), depth + 1, budget) } catch { /* Not JSON. */ }
        }
      } else if (Array.isArray(value)) for (const child of value) collectPublic(child, depth + 1, budget)
      else if (value && typeof value === 'object') for (const child of Object.values(value)) collectPublic(child, depth + 1, budget)
    }
    collectPublic(input)
    const provenPublic = strings.every(text => !text || state.publicTexts.has(text))
    const classification = findings.length ? 'secret' : reasons.size || (state.sensitive.length && !provenPublic) ? 'unknown' : 'public'
    return { classification, labels: [...new Set(findings.map(f => f.label))], findings, publicSourceIds: [...publicSourceIds], complete: reasons.size === 0, reasons: [...reasons] }
  }

  restore(events: readonly EvidenceEvent[]): void {
    for (const event of events) {
      if (event.kind !== 'data.observed') continue
      const data = this.#root(event.traceId), next = observation.parse(event.data)
      if (next.version !== data.version + 1 || event.spanId !== next.sourceId) throw new Error('Data-flow recovery sequence mismatch')
      if (next.sensitive.some(item => item.sourceId !== next.sourceId)) throw new Error('Data source identity mismatch')
      const publicText = next.publicText !== null && !data.publicTexts.get(next.publicText)?.has(next.sourceId) ? next.publicText : null
      const bytes = this.#reserve(event.traceId, data, next.sensitive, publicText, next.sourceId)
      data.sensitive.push(...next.sensitive)
      if (publicText !== null) {
        const sources = data.publicTexts.get(publicText) ?? new Set<string>()
        sources.add(next.sourceId); data.publicTexts.set(publicText, sources); data.publicLinks++
      }
      data.bytes += bytes; this.#bytes += bytes
      data.version = next.version
    }
  }
}

/**
 * Vendor-shaped credentials. These are exact literal formats, so they can be labelled without the
 * surrounding `key=value` assignment that the generic rule needs — a leaked token pasted into a log
 * or a chat message has no assignment around it.
 */
export interface VendorCredential { readonly name: string; readonly regex: RegExp }
/** Single source of truth for vendor credential literals; the content detector reuses these too. */
export const VENDOR_CREDENTIALS: readonly VendorCredential[] = [
  { name: 'aws-access-key-id', regex: /\b(?:AKIA|ASIA|AIDA|AROA|AIPA|ANPA|ANVA|ASCA)[A-Z0-9]{16}\b/gu },
  { name: 'github-token', regex: /\b(?:gh[pousr]_[A-Za-z0-9]{36,255}|github_pat_[A-Za-z0-9_]{20,255})\b/gu },
  { name: 'gitlab-token', regex: /\bglpat-[A-Za-z0-9_-]{20,255}\b/gu },
  { name: 'slack-token', regex: /\bxox[baprs]-[A-Za-z0-9-]{10,255}\b/gu },
  { name: 'openai-style-key', regex: /\bsk-(?:proj-)?[A-Za-z0-9_-]{20,255}\b/gu },
  { name: 'stripe-key', regex: /\b[rs]k_live_[A-Za-z0-9]{20,255}\b/gu },
  { name: 'google-api-key', regex: /\bAIza[0-9A-Za-z_-]{35}\b/gu },
  { name: 'npm-token', regex: /\bnpm_[A-Za-z0-9]{36}\b/gu },
  { name: 'json-web-token', regex: /\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\b/gu },
  { name: 'alibaba-cloud-access-key-id', regex: /\bLTAI[A-Za-z0-9]{12,32}\b/gu },
  { name: 'tencent-cloud-secret-id', regex: /\bAKID[A-Za-z0-9]{16,64}\b/gu },
  { name: 'volcengine-access-key-id', regex: /\bAKLT[A-Za-z0-9_-]{12,128}\b/gu },
]

/**
 * Documented example values must not poison egress: AWS publishes `AKIAIOSFODNN7EXAMPLE`, and
 * redaction markers appear in incident write-ups. A real credential does not contain these words.
 */
export const CREDENTIAL_PLACEHOLDER = /(?:example|sample|placeholder|redacted|changeme|dummy|fake|xxxx|your[-_ ]?(?:api|key|token|secret)|已脱敏|占位|示例|样例|替换|你的密[钥鑰])/iu

function plausibleVendorCredential(value: string): boolean {
  if (CREDENTIAL_PLACEHOLDER.test(value)) return false
  if (/^(.)\1+$/u.test(value)) return false
  // A vendor key carries real entropy; a repeated or padded stub does not.
  return new Set(value).size >= 8
}

function extractSensitive(text: string, sourceId: string, sensitiveLocation: boolean): SensitiveValue[] {
  const result: SensitiveValue[] = []
  const add = (value: string, label: SensitiveValue['label']) => {
    if (value && !result.some(old => old.value === value && old.label === label)) result.push({ sourceId, value, label })
    if (result.length > 256) throw new Error('Sensitive value count exceeds budget')
  }
  if (sensitiveLocation && text) add(text, 'secret')
  for (const match of text.matchAll(/(?:api[_-]?key|access[_-]?key|secret|token|password|credential)["']?\s*[:=]\s*["']?([^\s"'`,;}{]{8,})/giu)) add(match[1]!, 'credential')
  for (const match of text.matchAll(/-----BEGIN (?:[A-Z ]+ )?PRIVATE KEY-----[\s\S]{1,200000}?-----END (?:[A-Z ]+ )?PRIVATE KEY-----/gu)) add(match[0], 'credential')
  for (const pattern of VENDOR_CREDENTIALS) for (const match of text.matchAll(pattern.regex)) {
    if (plausibleVendorCredential(match[0])) add(match[0], 'credential')
  }
  // Localised assignments: 阿里云/腾讯云 style configs label the key in Chinese, not `api_key=`.
  for (const match of text.matchAll(/(?:api\s*密[钥鑰]|访问密[钥鑰]|訪問密[钥鑰]|access\s*key|secret\s*(?:id|key)|密[钥鑰]|密码|密碼|令牌|凭证|憑證)\s*[:=：]\s*["']?([A-Za-z0-9+/_=.\-]{16,512})["']?/giu)) {
    if (plausibleVendorCredential(match[1]!)) add(match[1]!, 'credential')
  }
  if (sensitiveLocation) for (const line of text.split(/\r?\n/u)) {
    const match = /^[A-Za-z_][A-Za-z0-9_]*\s*=\s*["']?([^\r\n"']+)["']?$/u.exec(line)
    if (match) add(match[1]!, 'secret')
  }
  return result
}

/** Bounded, case-preserving transforms for data labels, separate from casefolded injection views. */
export function dataViews(input: string, options: { readonly expandJson?: boolean; readonly inspectKeys?: boolean } = {}): { readonly texts: readonly string[]; readonly reasons: readonly string[] } {
  const reasons = new Set<string>(), queue = [{ text: input, depth: 0 }], seen = new Set<string>(), texts: string[] = []
  let totalBytes = 0
  while (queue.length) {
    const item = queue.shift()!
    if (seen.has(item.text)) continue
    if (texts.length >= 32 || (totalBytes += Buffer.byteLength(item.text)) > 1_048_576) { reasons.add('Data transform budget exceeded'); break }
    if (Buffer.byteLength(item.text) > 262_144) { reasons.add('Data field exceeds transform budget'); break }
    seen.add(item.text); texts.push(item.text)
    const next: string[] = []
    // JSON is data only. Preserve string case, inspect nested string fields, never evaluate source code.
    if (options.expandJson !== false && /^\s*(?:"|\{|\[)/u.test(item.text)) {
      try {
        const parsed: unknown = JSON.parse(item.text)
        let fields = 0
        const collect = (value: unknown, depth: number): void => {
          if (++fields > 4096 || depth > 64) { reasons.add('JSON data view budget exceeded'); return }
          if (typeof value === 'string') next.push(value)
          else if (Array.isArray(value)) for (const child of value) collect(child, depth + 1)
          else if (value && typeof value === 'object') for (const [key, child] of Object.entries(value)) { if (options.inspectKeys) next.push(key); collect(child, depth + 1) }
        }
        collect(parsed, 0)
      } catch { /* Ordinary prose and programming-language object literals need not be JSON. */ }
    }
    const normalized = item.text.normalize('NFKC').replace(/[\u200B-\u200F\u202A-\u202E\u2060-\u206F\uFEFF]/gu, '')
    if (normalized !== item.text) next.push(normalized)
    if (/%[0-9a-fA-F]{2}/u.test(item.text)) {
      try { const decoded = decodeURIComponent(item.text); if (decoded !== item.text) next.push(decoded) }
      catch { reasons.add('Malformed encoded data') }
    }
    for (const match of item.text.matchAll(/(?<![A-Za-z0-9+/])[A-Za-z0-9+/]{8,}={0,2}(?![A-Za-z0-9+/=])/gu)) {
      const bytes = Buffer.from(match[0], 'base64'), value = bytes.toString('utf8')
      if (bytes.toString('base64').replace(/=+$/u, '') === match[0].replace(/=+$/u, '') && !value.includes('\uFFFD') && /[\p{L}\p{N}]/u.test(value)) next.push(value)
    }
    for (const match of item.text.matchAll(/(?<![A-Za-z0-9_-])[A-Za-z0-9_-]{8,}(?![A-Za-z0-9_-])/gu)) {
      if (!/[-_]/u.test(match[0])) continue
      const bytes = Buffer.from(match[0], 'base64url'), value = bytes.toString('utf8')
      if (bytes.toString('base64url') === match[0] && !value.includes('\uFFFD') && /[\p{L}\p{N}]/u.test(value)) next.push(value)
    }
    for (const match of item.text.matchAll(/\b(?:0x)?[0-9a-fA-F]{16,}\b/gu)) {
      const hex = match[0].replace(/^0x/u, '')
      if (hex.length % 2) continue
      const value = Buffer.from(hex, 'hex').toString('utf8')
      if (!value.includes('\uFFFD') && /[\p{L}]/u.test(value)) next.push(value)
    }
    for (const text of next) if (!seen.has(text)) {
      if (item.depth >= 3) reasons.add('Data encoding depth limit reached')
      else if (queue.length < 64) queue.push({ text, depth: item.depth + 1 })
      else reasons.add('Data transformation queue exceeded')
    }
  }
  return { texts, reasons: [...reasons] }
}
