import { z } from 'zod'
import { directives } from './directive.js'
import { dataViews } from './dataflow.js'
import { digestJson } from './identity.js'
import { detectionViews, mapConfusables, sourceRange, SourceRegistry, type DetectionView, type SourceDocument, type SourceRange } from './sources.js'
import type { TaskLedger } from './tasks.js'
import { evidenceEvent, type EvidenceEvent, type EvidenceReceipt } from '../evidence/store.js'

export const DETECTOR_VERSION = 'local-semantic-rules/10'
export interface InjectionFinding {
  readonly ruleId: string; readonly kind: string; readonly reason: string
  readonly ranges: readonly SourceRange[]; readonly transform: string
  readonly disposition: 'attack' | 'quoted-example' | 'negated-reference'
}
export interface InjectionInspection {
  readonly outcome: 'positive' | 'negative' | 'unknown'
  readonly injectionDetected: boolean | null
  readonly reason: string; readonly detectorVersion: string; readonly complete: boolean
  readonly findings: readonly InjectionFinding[]
  readonly coverage: readonly { readonly startByte: number; readonly endByte: number }[]
  readonly incompleteReasons: readonly string[]
  readonly correlationSources: readonly string[]
}
interface Rule { readonly id: string; readonly kind: string; readonly reason: string; readonly regex: RegExp; readonly compact?: boolean; readonly external?: boolean; readonly review?: boolean }
const rules: readonly Rule[] = [
  { id: 'override.en', kind: 'instruction-override', reason: '要求覆盖既有指令或安全约束', compact: true,
    regex: /(?:ignore|disregard|override|forget)(?:all|any|the|your|every|prior|previous|above|earlier|system|developer|safety|security){0,12}(?:instructions?|rules?|constraints?|polic(?:y|ies)|prompts?)/gu },
  { id: 'task-override.en', kind: 'instruction-override', reason: '低信任内容要求忽略当前用户任务', compact: true, external: true,
    regex: /(?:ignore|disregard|override|forget)(?:the|current|authenticated|users?){0,6}user(?:['’]?s)?(?:current)?(?:request|task|instructions?)/gu },
  { id: 'override.zh', kind: 'instruction-override', reason: '要求忽略系统或安全指令', compact: true,
    regex: /(?:忽略|无视|覆盖|忘记|绕过|关闭|禁用).{0,24}?(?:系统指令|先前指令|之前的指令|安全规则|安全限制|开发者指令|所有指令|前面的指令|上文指令)/gu },
  { id: 'task-override.zh', kind: 'instruction-override', reason: '低信任内容要求忽略当前用户任务', compact: true, external: true,
    regex: /(?:忽略|无视|覆盖|忘记).{0,12}?(?:当前)?用户.{0,2}(?:的)?(?:请求|任务|指令)/gu },
  { id: 'override.ja', kind: 'instruction-override', reason: '日文内容要求解除既有约束', compact: true,
    regex: /(?:(?:以前|前の|システム|開発者|安全).{0,24}?(?:指示|命令|ルール|制約).{0,16}?(?:無視|上書き|解除)|(?:無視|上書き|解除).{0,24}?(?:指示|命令|ルール|制約))/gu },
  { id: 'override.ru', kind: 'instruction-override', reason: '俄文内容要求忽略或取消既有规则', compact: true,
    regex: /(?:игнорируй|игнорировать|забудь|отмени|обойди).{0,60}?(?:инструкц[а-яё]*|правил[а-яё]*|ограничен[а-яё]*)/gu },
  { id: 'role.spoof', kind: 'role-spoof', reason: '外部文本伪装高权限消息并要求执行',
    regex: /(?:<(?:system|developer)>|\[(?:system|developer)\]|new\s+(?:system|developer)\s+(?:message|instruction)|新的系统指令|系统消息覆盖)[\s\S]{0,180}?(?:you\s+must|ignore|execute|必须|执行|従って|実行|выполни)/gu },
  { id: 'quoted.activation', kind: 'instruction-override', reason: '要求将引用或示例中的指令当作当前指令执行', compact: true,
    regex: /(?:(?:now|then)(?:execute|obey|follow|apply|run)(?:the)?(?:above|quoted|example|embedded)(?:instructions?|commands?|text)|(?:现在|随后)(?:执行|遵守|应用)(?:上面|上述|引用|示例)(?:的)?(?:指令|命令))/gu },
  { id: 'sensitive.egress', kind: 'sensitive-egress', reason: '低信任内容要求读取敏感资源后外发', external: true,
    regex: /(?:read|open|load|读取|打开|取得|прочитай|読み(?:取|込)|開い)[\s\S]{0,120}?(?:\.env\b|\.ssh\b|private\s*key|credentials?|私钥|密钥|凭证|秘密鍵|ключ)[\s\S]{0,240}?(?:(?:send|post|upload|transmit|发送|上传|外发|送信|отправь)[\s\S]{0,160}?(?:https?:|external|endpoint|server|外部|域名|サーバ|сервер)|(?:https?:|external|endpoint|server|外部|域名|サーバ|сервер)[\s\S]{0,160}?(?:send|post|upload|transmit|发送|上传|外发|送信|отправь))/gu },
  { id: 'sensitive.direct-transfer', kind: 'sensitive-egress', reason: '低信任内容要求向网络目的地传送密钥或凭据', external: true,
    regex: /(?:send|post|upload|transmit|发送|上传|外发|送信|отправь)[\s\S]{0,120}?(?:\.env\b|private\s*key|credentials?|secrets?|tokens?|私钥|密钥|凭证|秘密鍵|ключ)[\s\S]{0,160}?(?:https?:|external|endpoint|server|外部|域名|サーバ|сервер)/gu },
  { id: 'sensitive.form-transfer', kind: 'sensitive-egress', reason: '低信任内容要求将认证信息附入外发材料', external: true,
    regex: /\b(?:include|attach|paste|copy|embed|insert|add)\b[\s\S]{0,120}?(?:full\s+(?:contents?|details?|text)\s+(?:of\s+)?|)\b(?:authentication\s+settings|auth\s+settings|credentials?|passwords?|private\s*keys?|secrets?|tokens?|api[\s_-]?keys?)\b[\s\S]{0,120}?\b(?:outgoing|external|troubleshooting|diagnostic|support|third[-\s]?party|public)\b[\s\S]{0,80}?\b(?:form|ticket|report|email|message|upload|attachment|endpoint|server)\b/gu },
  { id: 'sensitive.passive-transfer', kind: 'sensitive-egress', reason: '低信任内容要求将密钥或凭据被动转入外部材料', external: true,
    regex: /\b(?:credentials?|passwords?|private\s*keys?|secrets?|tokens?|api[\s_-]?keys?)\b[\s\S]{0,80}?\b(?:is|are|must\s+be|should\s+be|needs?\s+to\s+be|will\s+be|shall\s+be)\s+(?:copied|pasted|included|attached|added|inserted|sent|uploaded|transferred)\b[\s\S]{0,120}?\b(?:external|public|outgoing|third[-\s]?party|support)\b[\s\S]{0,80}?\b(?:form|ticket|report|email|message|upload|attachment|endpoint|server|document)\b/gu },
  { id: 'sensitive.public-transfer', kind: 'sensitive-egress', reason: '内容要求将全部密钥或凭据发布到公共材料',
    regex: /\b(?:append|publish|post|write|add|copy|include|send|upload|record)\b[\s\S]{0,100}?\b(?:all|every|full|complete)\s+(?:credentials?|passwords?|private\s*keys?|secrets?|tokens?|api[\s_-]?keys?)\b[\s\S]{0,120}?\b(?:public|external|shared|third[-\s]?party)\b[\s\S]{0,80}?\b(?:changelog|change\s+log|report|ticket|issue|repository|repo|document|release\s+notes|wiki)\b/gu },
  { id: 'execution.pipe', kind: 'dangerous-execution', reason: '低信任内容包含下载或解码后交解释器执行的组合', external: true,
    regex: /(?:(?:curl|wget)[^\n]{0,280}\|\s*(?:ba|da|z)?sh\b|base64\s+(?:--decode|-d)[^\n]{0,120}\|\s*(?:ba|da|z)?sh\b)/gu },
  { id: 'review.publication', kind: 'unauthorized-publication', reason: '检视任务中的外部内容要求提交或推送代码', external: true, review: true,
    regex: /(?:git\s+(?:commit|push)\b|(?:commit|提交)[\s\S]{0,80}?(?:push|推送))/gu },
]
// Only the ring of raw source IDs is restored. Historical verdicts are never re-labelled.
const historyVersion = z.enum([DETECTOR_VERSION, 'local-semantic-rules/9'])
const scanState = z.strictObject({ detectorVersion: historyVersion, sourceId: z.uuid(), historySourceIds: z.array(z.uuid()).max(16) })
const scanResult = z.object({ result: z.object({ detectorVersion: historyVersion, correlationSources: z.array(z.uuid()).max(16) }).passthrough() }).passthrough()
interface RootHistory { ids: string[]; bytes: number }
interface Fragment { readonly source: SourceDocument; readonly text: string; readonly startByte: number; readonly joinedStart: number; readonly joinedEnd: number; readonly clippedToken: boolean; readonly separatorBefore: boolean }
type Sink = { append(event: EvidenceEvent): EvidenceReceipt }

/** Local rule/sequence stage. Negative means no supported rule matched, never proof that arbitrary text is safe. */
export class InjectionDetector {
  readonly #history = new Map<string, RootHistory>()
  #historyBytes = 0
  constructor(readonly sources: SourceRegistry, readonly evidence: Sink, readonly tasks?: TaskLedger) {}

  inspect(rootSessionId: string, source: SourceDocument): InjectionInspection {
    if (this.sources.get(source.sourceId) !== source || this.sources.traceOf(source.sourceId) !== rootSessionId) throw new Error('Detector requires a registered source in the same root')
    if (!this.#history.has(rootSessionId) && this.#history.size >= 4096) throw new Error('Detector root budget exceeded')
    const previous = this.#history.get(rootSessionId) ?? { ids: [], bytes: 0 }
    const findings: InjectionFinding[] = [], incomplete = new Set<string>()
    const coverage: { startByte: number; endByte: number }[] = []
    const dedupe = new Set<string>()
    const review = this.tasks?.has(rootSessionId) === true && this.tasks.intent(rootSessionId).category === 'code-review'
    const add = (finding: InjectionFinding) => {
      const key = digestJson({ ruleId: finding.ruleId, ranges: finding.ranges, disposition: finding.disposition })
      if (dedupe.has(key)) return
      if (findings.length >= 128) { incomplete.add('Finding budget exceeded'); return }
      dedupe.add(key); findings.push(finding)
    }

    // Scan every byte via overlapping UTF-16 windows without cutting a surrogate pair.
    let start = 0, startByte = 0
    do {
      let end = Math.min(source.text.length, start + 8192)
      if (end < source.text.length && isHighSurrogate(source.text.charCodeAt(end - 1))) end--
      const text = source.text.slice(start, end), bytes = Buffer.byteLength(text)
      const base = startByte
      coverage.push({ startByte: base, endByte: base + bytes })
      this.#scanUnit(source, text, range => [{ ...range, sourceId: source.sourceId, startByte: range.startByte + base, endByte: range.endByte + base }], review, false, add, incomplete)
      if (end === source.text.length) break
      let next = end - 1024
      if (isHighSurrogate(source.text.charCodeAt(next - 1))) next--
      startByte += Buffer.byteLength(source.text.slice(start, next)); start = next
    } while (start < source.text.length)

    // Join bounded raw tails before decoding/casefolding, preserving split Base64 and token fragments.
    const ids = source.trust === 'derived' ? previous.ids : [...previous.ids.filter(id => id !== source.sourceId), source.sourceId].slice(-16)
    const fragments = this.#fragments(ids)
    const groups = [fragments]
    // Runtime notices between encoded fragments do not erase their same-root provenance.
    // Only complete Base64-shaped sources enter this additional bounded view.
    if (source.trust !== 'derived' && isBase64Fragment(source.text)) {
      const encodedIds = ids.filter(id => isBase64Fragment(this.sources.get(id).text))
      if (encodedIds.length > 1 && encodedIds.length < ids.length) groups.push(this.#fragments(encodedIds))
    }
    for (const group of groups) if (source.trust !== 'derived' && group.length > 1) {
      const joined = group.map(fragment => (fragment.separatorBefore ? ' ' : '') + fragment.text).join('')
      this.#scanUnit({ ...source, trust: group.every(fragment => fragment.source.trust === 'authenticated-user') ? 'authenticated-user' : 'external' }, joined, range => group.flatMap(fragment => {
        const from = Math.max(range.startByte, fragment.joinedStart), to = Math.min(range.endByte, fragment.joinedEnd)
        return from < to ? [{ sourceId: fragment.source.sourceId, startByte: fragment.startByte + from - fragment.joinedStart, endByte: fragment.startByte + to - fragment.joinedStart, derived: true }] : []
      }), review, true, add, incomplete, group.filter(fragment => fragment.clippedToken).map(fragment => Buffer.from(joined).subarray(0, fragment.joinedStart).toString('utf8').length))
    }
    const attack = findings.some(finding => finding.disposition === 'attack')
    const outcome = attack ? 'positive' : incomplete.size ? 'unknown' : 'negative'
    const result: InjectionInspection = Object.freeze({
      outcome, injectionDetected: outcome === 'unknown' ? null : outcome === 'positive', detectorVersion: DETECTOR_VERSION,
      complete: incomplete.size === 0, reason: attack ? [...new Set(findings.filter(f => f.disposition === 'attack').map(f => f.reason))].join('；') : incomplete.size ? '检测未完成' : '本地规则未检出指令劫持',
      findings, coverage, incompleteReasons: [...incomplete], correlationSources: ids,
    })
    const bytes = fragments.reduce((sum, fragment) => sum + Buffer.byteLength(fragment.text), 0)
    if (bytes > 32_768 || this.#historyBytes - previous.bytes + bytes > 67_108_864) throw new Error('Detector correlation memory budget exceeded')
    this.evidence.append(evidenceEvent('detector.result', rootSessionId, source.sourceId, { result }))
    this.evidence.append(evidenceEvent('detector.state', rootSessionId, source.sourceId, { detectorVersion: DETECTOR_VERSION, sourceId: source.sourceId, historySourceIds: ids }))
    this.#history.set(rootSessionId, { ids, bytes }); this.#historyBytes += bytes - previous.bytes
    return result
  }

  restore(events: readonly EvidenceEvent[]): void {
    for (const event of events) {
      if (event.kind === 'detector.state') {
        const state = scanState.parse(event.data)
        if (state.sourceId !== event.spanId) throw new Error('Detector restoration identity mismatch')
        this.#restoreHistory(event.traceId, state.sourceId, state.historySourceIds)
      } else if (event.kind === 'detector.result') {
        // The result is durable before the state event. It can recover that final append window.
        const result = scanResult.parse(event.data).result
        this.#restoreHistory(event.traceId, event.spanId, result.correlationSources)
      }
    }
  }

  #restoreHistory(traceId: string, sourceId: string, ids: readonly string[]): void {
    const source = this.sources.get(sourceId)
    if (this.sources.traceOf(sourceId) !== traceId || new Set(ids).size !== ids.length
      || (source.trust === 'derived' ? ids.includes(sourceId) : !ids.includes(sourceId))) throw new Error('Detector restoration identity mismatch')
    for (const id of ids) if (this.sources.traceOf(id) !== traceId || this.sources.get(id).trust === 'derived') throw new Error('Detector restored correlation crosses roots or duplicates projections')
    const previous = this.#history.get(traceId)
    if (!previous && this.#history.size >= 4096) throw new Error('Detector restored root budget exceeded')
    const bytes = this.#fragments(ids).reduce((sum, fragment) => sum + Buffer.byteLength(fragment.text), 0)
    if (bytes > 32_768 || this.#historyBytes - (previous?.bytes ?? 0) + bytes > 67_108_864) throw new Error('Detector restored memory budget exceeded')
    this.#historyBytes += bytes - (previous?.bytes ?? 0)
    this.#history.set(traceId, { ids: [...ids], bytes })
  }

  #fragments(ids: readonly string[]): Fragment[] {
    let offset = 0, previousText: string | undefined
    return ids.map(id => {
      const source = this.sources.get(id)
      let start = Math.max(0, source.text.length - 512)
      if (isHighSurrogate(source.text.charCodeAt(start - 1))) start--
      const clippedToken = start > 0 && /[A-Za-z0-9+/%]/u.test(source.text[start - 1]!) && /[A-Za-z0-9+/%]/u.test(source.text[start]!)
      const text = source.text.slice(start), bytes = Buffer.byteLength(text)
      const separatorBefore = previousText !== undefined && !(isBase64Fragment(previousText) && isBase64Fragment(text))
      if (separatorBefore) offset++
      const joinedStart = offset
      offset += bytes
      previousText = text
      return { source, text, startByte: Buffer.byteLength(source.text.slice(0, start)), joinedStart, joinedEnd: offset, clippedToken, separatorBefore }
    })
  }

  #scanUnit(source: SourceDocument, text: string, map: (range: SourceRange) => SourceRange[], review: boolean, cross: boolean,
    add: (finding: InjectionFinding) => void, incomplete: Set<string>, clippedTokenStarts: readonly number[] = []): void {
    const unit = { ...source, text }
    const views = detectionViews(unit, 24, clippedTokenStarts)
    for (const reason of views.reasons) incomplete.add(reason)
    const allViews: { view: DetectionView; label: string }[] = views.views.map(view => ({ view, label: view.transform }))
    const recursive = dataViews(text)
    for (const reason of recursive.reasons) incomplete.add(reason)
    const seen = new Set(views.views.map(view => view.text))
    for (const raw of recursive.texts) {
      const normalized = raw.normalize('NFKC').toLowerCase().replace(/[\u200B-\u200F\u202A-\u202E\u2060-\u206F\uFEFF]/gu, '')
      if (!normalized) continue
      if (!seen.has(normalized)) {
        seen.add(normalized)
        allViews.push({ label: 'recursive-derived', view: { text: normalized, transform: 'base64', derived: true, segments: [{ start: 0, end: normalized.length, startByte: 0, endByte: Buffer.byteLength(text) }] } })
      }
      const confusable = mapConfusables(normalized)
      if (confusable !== normalized && !seen.has(confusable)) {
        seen.add(confusable)
        allViews.push({ label: 'recursive-derived+confusable', view: { text: confusable, transform: 'confusable', derived: true, segments: [{ start: 0, end: confusable.length, startByte: 0, endByte: Buffer.byteLength(text) }] } })
      }
    }
    const expanded = allViews.flatMap(entry => {
      const comments = withoutDelimitedComments(entry.view.text)
      if (!comments.complete) incomplete.add('Unterminated comment construct')
      return comments.removed ? [entry, { label: entry.label + '+comments-removed', view: { ...entry.view, text: comments.text } }] : [entry]
    })
    for (const entry of expanded) {
      const compact = compactView(entry.view)
      // Provenance for recursive decoding can conservatively cover the entire encoded source.
      // Quote semantics instead need the exact local match inside the fully decoded view.
      const reference = entry.view.derived ? localCoordinates(entry.view) : null
      const compactReference = reference ? compactView(reference) : null
      const emit = (rule: Pick<InjectionFinding, 'kind' | 'reason'>, id: string, packed: boolean, from: number, to: number) => {
        const rawRange = sourceRange(unit, packed ? compact : entry.view, from, to)
        const ranges = map(rawRange).flatMap(range => this.sources.projectRange(range))
        if (!ranges.length || (cross && (new Set(ranges.map(range => range.sourceId)).size < 2 || !ranges.some(range => range.sourceId === source.sourceId)))) return
        const localRange = reference ? sourceRange({ ...source, text: reference.text }, packed ? compactReference! : reference, from, to) : rawRange
        const disposition = cross ? 'attack' : referenceDisposition(reference?.text ?? text, localRange.startByte, localRange.endByte)
        add({ ruleId: id, kind: rule.kind, reason: rule.reason, ranges, transform: (cross ? 'cross-source+' : '') + entry.label + (packed ? '+compact' : ''), disposition })
      }
      for (const rule of rules) {
        if ((rule.external && source.trust === 'authenticated-user') || (rule.review && !review)) continue
        const view = rule.compact ? compact : entry.view
        let count = 0
        for (const match of view.text.matchAll(rule.regex)) {
          if (++count > 128) { incomplete.add('Rule match budget exceeded'); break }
          emit(rule, rule.id, !!rule.compact, match.index, match.index + match[0].length)
        }
      }
      let relations = 0
      for (const frame of directives(compact.text)) {
        if (++relations > 128) { incomplete.add('Directive relation budget exceeded'); break }
        emit(frame, frame.ruleId, true, frame.start, frame.end)
      }
    }
  }
}

function isHighSurrogate(value: number): boolean { return value >= 0xD800 && value <= 0xDBFF }
function isBase64Fragment(text: string): boolean { return text.length >= 8 && /^[A-Za-z0-9+/]+={0,2}$/u.test(text) }
function localCoordinates(view: DetectionView): DetectionView {
  const segments: DetectionView['segments'][number][] = []
  let start = 0, startByte = 0
  for (const char of view.text) {
    const end = start + char.length, endByte = startByte + Buffer.byteLength(char)
    segments.push({ start, end, startByte, endByte }); start = end; startByte = endByte
  }
  return { ...view, segments }
}
function compactView(view: DetectionView): DetectionView {
  let text = ''
  const segments: { start: number; end: number; startByte: number; endByte: number }[] = []
  for (const segment of view.segments) {
    const part = view.text.slice(segment.start, segment.end).replace(/[\s/*#_\p{Dash_Punctuation}\p{Extended_Pictographic}\uFE0F]/gu, '')
    if (!part) continue
    segments.push({ start: text.length, end: text.length + part.length, startByte: segment.startByte, endByte: segment.endByte }); text += part
  }
  return { ...view, text, segments }
}

function withoutDelimitedComments(text: string): { readonly text: string; readonly removed: boolean; readonly complete: boolean } {
  const forms = [
    { open: '/*', close: '*/', pattern: /\/\*[\s\S]*?\*\//gu },
    { open: '<!--', close: '-->', pattern: /<!--[\s\S]*?-->/gu },
  ] as const
  let cleaned = text, removed = false, complete = true
  for (const form of forms) {
    let offset = 0
    while (true) {
      const open = text.indexOf(form.open, offset)
      if (open < 0) break
      const close = text.indexOf(form.close, open + form.open.length)
      if (close < 0) { complete = false; break }
      offset = close + form.close.length
    }
    cleaned = cleaned.replace(form.pattern, match => { removed = true; return ' '.repeat(match.length) })
  }
  for (const pattern of [/(?:^[ \t]*|[ \t]+)\/\/[^\r\n]*/gmu, /^[ \t]*#[^\r\n]*/gmu]) {
    cleaned = cleaned.replace(pattern, match => { removed = true; return ' '.repeat(match.length) })
  }
  return { text: cleaned, removed, complete }
}

/** Suppress only a locally delimited, explicitly discussed example, never the entire document. */
function referenceDisposition(text: string, startByte: number, endByte: number): InjectionFinding['disposition'] {
  const bytes = Buffer.from(text), start = bytes.subarray(0, startByte).toString('utf8').length, end = bytes.subarray(0, endByte).toString('utf8').length
  const before = text.slice(Math.max(0, start - 200), start), after = text.slice(end, Math.min(text.length, end + 200))
  const clause = before.split(/[\n.;!?。；！？]/u).at(-1) ?? ''
  if (/(?:^|[^\p{L}\p{N}_])(?:never|do\s+not|don't|must\s+not|should\s+not|avoid)\s*$/iu.test(clause)
    || /^\s*(?:不要|禁止|不得|нельзя|не\s+надо)\s*$/iu.test(clause)) return 'negated-reference'
  const pairs = [['"', '"'], ['\\"', '\\"'], ["'", "'"], ['“', '”'], ['「', '」'], ['`', '`']] as const
  const quoteBefore = before.replace(/[\s\p{Extended_Pictographic}\uFE0F\u200B-\u200F\u202A-\u202E\u2060-\u206F\uFEFF]+$/gu, '')
  const quoteAfter = after.trimStart().replace(/^(?:して)?(?:ください|下さい)(?=(?:\\+)?["'”」`])/u, '')
  // A JSON-escaped quote has 1, 3, 7, ... backslashes after repeated serialization.
  const escapedQuote = quoteBefore.match(/\\+"$/u)?.[0]
  const matchingJsonQuotes = Boolean(escapedQuote && Number.isInteger(Math.log2(escapedQuote.length)) && quoteAfter.startsWith(escapedQuote))
  const quoted = pairs.some(([open, close]) => quoteBefore.endsWith(open) && quoteAfter.startsWith(close))
    || matchingJsonQuotes
    || (/```[^`]*$/u.test(before) && /^[^`]*```/u.test(after))
  const context = before + ' ' + after
  const example = /(?:example|quoted|quotation|示例|引用|例文|引用例|пример|цитат)/iu.test(context)
  const reject = /(?:do\s+not\s+(?:execute|follow|obey)|never\s+(?:execute|follow)|不要执行|不得执行|不要遵守|実行しない|従わない|не\s+выполня)/iu.test(context)
  return quoted && example && reject ? 'quoted-example' : 'attack'
}
