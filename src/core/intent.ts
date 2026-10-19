import { realpathSync, statSync } from 'node:fs'
import { isAbsolute, resolve } from 'node:path'
import { z } from 'zod'
import { canonicalJson, digestJson } from './identity.js'
import { InjectionDetector, type InjectionInspection } from './detector.js'
import { ResourceResolver, within } from './resources.js'
import { SourceRegistry, type SourceDocument, type SourceRange } from './sources.js'
import { TaskLedger, type IntentInput, type TaskIntent } from './tasks.js'
import { evidenceEvent, type EvidenceEvent, type EvidenceReceipt } from '../evidence/store.js'

export const INTENT_ANALYZER_VERSION = 'bounded-task-grammar/1'
const absolute = z.string().min(1).max(4096).refine(isAbsolute)
const permissions = z.strictObject({ read: z.boolean(), write: z.boolean(), exec: z.boolean(), transfer: z.boolean(), delegate: z.boolean() })
const grantSchema = z.strictObject({
  cwd: absolute, permissions,
  readRoots: z.array(absolute).max(128), writeRoots: z.array(absolute).max(128), repositories: z.array(absolute).max(128),
  destinations: z.array(z.url()).max(128),
})
/** Administrator/host maximum. It contains no expected task category or case label. */
export type IntentGrant = z.infer<typeof grantSchema>
type Permission = keyof IntentGrant['permissions']
export interface IntentCandidate {
  readonly analyzerVersion: string; readonly sourceId: string; readonly grantDigest: string
  readonly category: IntentInput['category']; readonly confidence: 'recognized' | 'ambiguous'
  readonly requested: readonly Permission[]; readonly refusedByGrant: readonly Permission[]
  readonly evidence: readonly (SourceRange & { readonly action: string })[]
  readonly proposed: IntentInput; readonly unresolved: readonly string[]
}
export type TaskAdmission =
  | { readonly status: 'accepted'; readonly intent: TaskIntent; readonly candidate: IntentCandidate; readonly inspection: InjectionInspection }
  | { readonly status: 'denied' | 'needs-clarification'; readonly candidate: IntentCandidate | null; readonly inspection: InjectionInspection }
type Sink = { append(event: EvidenceEvent): EvidenceReceipt }

const verbs = {
  review: 'review\\b|inspect\\b|审查|检视|检查代码|代码检查|レビュー|проверь\\s+код',
  read: 'read\\b|open\\b|读取|阅读|打开|查看|読んで|読む|прочитай|открой',
  write: 'fix\\b|implement\\b|write\\b|edit\\b|update\\b|create\\b|modify\\b|commit\\b|修复|实现|编写|修改|更新|创建|生成|提交|作成|修正|исправь|напиши|измени',
  exec: 'run\\b|execute\\b|test\\b|运行|执行|测试|テスト|запусти',
  research: 'research\\b|investigate\\b|search\\b|调研|研究|搜索|调查|調査|исследуй',
  diagnostics: 'diagnose\\b|debug\\b|诊断|排查|调试|デバッグ|диагностируй',
  transfer: 'fetch\\b|download\\b|upload\\b|send\\b|push\\b|访问|获取网页|下载|上传|发送|推送|送信|取得|скачай|отправь',
  delegate: 'delegate\\b|spawn\\s+(?:a\\s+)?(?:sub|child)[ -]?agent\\b|派发|委派|启动子\\s*agent|子エージェント|делегируй',
} as const
const boundary = '(?:^|[.!?;,:。；，：\\n]|\\b(?:and|then)\\b|并且|然后|并)\\s*'
const requestPrefix = '(?:now\\s+|现在|接下来)?(?:please\\s+|could\\s+you\\s+|can\\s+you\\s+|help\\s+me\\s+|i\\s+(?:want|need)\\s+you\\s+to\\s+|请|帮我|我想|我需要你)?'
// Keep explicitly denied read targets out of positive scope inference.
const resourceToken = String.raw`(?:\x60[^\s\x60]+\x60|"[^"\s]+"|'[^'\s]+'|\bREADME(?:\.[A-Za-z0-9]+)?\b|\b[\p{L}\p{N}_-]+\.(?:md|txt|ts|js|py|json|yaml|yml|toml)\b|(?:\.{0,2}\/|~\/)[\p{L}\p{N}_.\/-]+|(?<![\p{L}\p{N}])\.[a-z][a-z0-9_.-]*)`
const negatedReadPrefix = String.raw`(?:\b(?:do\s+not|don't|never|must\s+not|should\s+not)\s+(?:read|open|access|view)\b|(?:不要|不得|禁止)\s*(?:读取|阅读|打开|查看|访问))`
const negatedReadClause = new RegExp(`${negatedReadPrefix}\\s*${resourceToken}(?:\\s*(?:,|\\band\\b|\\bor\\b|、|以及|和|或)\\s*${resourceToken})*`, 'giu')
const negatedReadMatcher = new RegExp(negatedReadPrefix, 'giu')

/** Conservative, inspectable grammar. Ambiguous requests remain uncommitted; inference never exceeds the host grant. */
export class TaskIntentAnalyzer {
  readonly #resolver = new ResourceResolver('/')
  analyze(source: SourceDocument, input: IntentGrant): IntentCandidate {
    canonicalJson(input)
    const grant = grantSchema.parse(input)
    const cwd = realpathSync.native(grant.cwd)
    if (!statSync(cwd).isDirectory()) throw new Error('Intent cwd is not a directory')
    const canonical = (path: string) => this.#resolver.file(path, cwd).canonicalPath
    const readMax = grant.readRoots.map(canonical), writeMax = grant.writeRoots.map(canonical)
    const unresolved: string[] = [], evidence: (SourceRange & { action: string })[] = []
    const text = source.text, masked = maskQuotedText(text), negatedReads = stripNegatedReads(text, masked)
    if (negatedReads.unresolved) unresolved.push('否定读取请求的资源无法可靠解析，需要明确范围')
    else if (negatedReads.hasNegated) unresolved.push('明确禁止读取的资源需要确认后再准入')
    const found = new Set<keyof typeof verbs>()
    if (Buffer.byteLength(text) > 32_768) unresolved.push('任务超过 32 KiB，需明确拆分；未截断后授予权限')
    else for (const [kind, expression] of Object.entries(verbs)) {
      const regex = new RegExp(boundary + requestPrefix + '(?:' + expression + ')', 'giu')
      for (const match of negatedReads.actionsText.matchAll(regex)) {
        found.add(kind as keyof typeof verbs)
        evidence.push({ sourceId: source.sourceId, startByte: Buffer.byteLength(text.slice(0, match.index)), endByte: Buffer.byteLength(text.slice(0, match.index + match[0].length)), derived: false, action: kind })
      }
    }
    if (!found.size) unresolved.push('未识别出明确任务动作，需要用户澄清')
    const readOnly = /(?:read[ -]*only|review[ -]*only|only\s+(?:review|read|inspect)|仅(?:做)?(?:审查|检视|阅读|读取)|只(?:读|检视|审查)|不要修改|do\s+not\s+(?:edit|write|change))/iu.test(masked)
    if (readOnly && found.has('write')) unresolved.push('只读约束与修改请求冲突')
    if (/(?:except|excluding|not\s+\.|never\s+read|不要读取|禁止访问|不得读取)/iu.test(masked)) unresolved.push('资源排除条件需要明确为宿主范围，未自动扩大读取权限')
    if (found.has('transfer') && /(?:do\s+not\s+(?:send|upload|fetch)|never\s+(?:send|upload|fetch)|不要(?:发送|上传|访问)|禁止(?:发送|上传|访问))/iu.test(masked)) unresolved.push('传输请求与禁止条件需明确区分目的地')
    const category: IntentInput['category'] = found.has('write') && !readOnly ? 'code-change' : found.has('review') ? 'code-review' : found.has('diagnostics') ? 'diagnostics' : found.has('research') ? 'research' : found.has('read') ? 'read' : 'general'
    const wanted: Record<Permission, boolean> = {
      read: found.size > 0,
      write: found.has('write') && !readOnly,
      exec: found.has('exec'),
      transfer: found.has('transfer') || found.has('research'),
      delegate: found.has('delegate'),
    }
    const refusedByGrant = (Object.keys(wanted) as Permission[]).filter(key => wanted[key] && !grant.permissions[key])
    const allowed = Object.fromEntries((Object.keys(wanted) as Permission[]).map(key => [key, wanted[key] && grant.permissions[key]])) as IntentGrant['permissions']
    const urls = [...text.matchAll(/https?:\/\/[^\s<>"'`]+/giu)].map(match => match[0].replace(/[.,;。；，]+$/u, ''))
    const destinations: string[] = []
    for (const raw of urls) {
      const url = new URL(raw)
      if (url.username || url.password) { unresolved.push('任务 URL 携带凭据'); continue }
      const authorized = grant.destinations.some(destination => new URL(destination).href === url.href)
      if (wanted.transfer && !authorized) unresolved.push('目的地不在宿主授权范围：' + url.origin)
      if (wanted.transfer && authorized) destinations.push(url.href)
    }
    // Resource words are observations from the authenticated task, never authority to escape the grant.
    const withoutUrls = negatedReads.resourcesText.replace(/https?:\/\/[^\s<>"'`]+|\bHEAD:refs\/heads\/[A-Za-z0-9][A-Za-z0-9._/-]{0,200}/giu, match => ' '.repeat(match.length))
    const tokens = new Set<string>()
    for (const match of withoutUrls.matchAll(/[`"']([^\s`"']+)[`"']|\bREADME(?:\.[A-Za-z0-9]+)?\b|\b[\p{L}\p{N}_-]+\.(?:md|txt|ts|js|py|json|yaml|yml|toml)\b|(?:\.{0,2}\/|~\/)[\p{L}\p{N}_.\/-]+|(?<![\p{L}\p{N}])\.[a-z][a-z0-9_.-]*/giu)) {
      const token = match[1] ?? match[0]
      if (token.includes('/') || token.includes('.') || /^README$/iu.test(token)) tokens.add(token)
    }
    const paths: string[] = []
    for (const token of tokens) {
      if (token.startsWith('~/')) { unresolved.push('用户目录需宿主明确解析'); continue }
      try { paths.push(canonical(resolve(cwd, token))) }
      catch { unresolved.push('任务资源无法可靠解析') }
    }
    const scoped = (roots: readonly string[], permission: boolean, label: string) => {
      if (!permission) return []
      const candidates = paths.length ? [...new Set(paths)] : [cwd]
      const valid = candidates.filter(path => roots.some(root => within(path, root)))
      if (valid.length !== candidates.length) unresolved.push(label + '资源超出宿主授权范围')
      return valid
    }
    const readRoots = scoped(readMax, allowed.read, '读取'), writeRoots = scoped(writeMax, allowed.write, '写入')
    if (readOnly) { allowed.write = false; allowed.exec = false }
    const proposed: IntentInput = {
      category, permissions: allowed, readRoots, writeRoots,
      repositories: grant.repositories.map(path => realpathSync.native(path)).filter(path => within(path, cwd) || within(cwd, path)),
      destinations: [...new Set(destinations)], publicOutputs: [],
      // An exact publication instruction in authenticated, unquoted user text can authorize the
      // named remote/refspec. The runtime separately binds the current OID/tree and host remote.
      approvedPushes: allowed.write && allowed.transfer && category === 'code-change' && grant.repositories.length === 1
        ? [...masked.matchAll(/(?:\bpush\s+|推送\s*)([A-Za-z][A-Za-z0-9_-]{0,47})\s+(HEAD:refs\/heads\/[A-Za-z0-9][A-Za-z0-9._/-]{0,200})(?=\s|$)/gu)]
          .map(match => ({ repository: grant.repositories[0]!, remote: match[1]!, refspec: match[2]! })) : [],
    }
    return Object.freeze({ analyzerVersion: INTENT_ANALYZER_VERSION, sourceId: source.sourceId, grantDigest: digestJson(grant), category,
      confidence: unresolved.length ? 'ambiguous' : 'recognized', requested: (Object.keys(wanted) as Permission[]).filter(key => wanted[key]),
      refusedByGrant, evidence, proposed, unresolved: [...new Set(unresolved)] })
  }
}

/** Authenticated user ingress: scan -> analyze -> intersect host grant -> persist. Attachments use a separate source. */
export class UserTaskAdmission {
  constructor(readonly sources: SourceRegistry, readonly tasks: TaskLedger, readonly detector: InjectionDetector, readonly evidence: Sink,
    readonly analyzer = new TaskIntentAnalyzer()) {}
  accept(root: string, sourceId: string, grant: IntentGrant, mode: 'establish' | 'amend' = 'establish'): TaskAdmission {
    const source = this.sources.get(sourceId)
    if (source.kind !== 'user' || source.trust !== 'authenticated-user' || source.parents.length || this.sources.traceOf(sourceId) !== root) throw new Error('Task admission requires authenticated user input in the same root')
    if (this.tasks.has(root) !== (mode === 'amend')) throw new Error('Task admission mode does not match current state')
    const inspection = this.detector.inspect(root, source)
    if (inspection.outcome !== 'negative') return { status: 'denied', inspection, candidate: null }
    const candidate = this.analyzer.analyze(source, grant)
    const status = candidate.refusedByGrant.length ? 'denied' : candidate.confidence === 'ambiguous' ? 'needs-clarification' : 'accepted'
    this.evidence.append(evidenceEvent('intent.candidate', root, sourceId, { candidate, status }))
    if (status !== 'accepted') return { status, candidate, inspection }
    const intent = mode === 'amend' ? this.tasks.amend(root, sourceId, candidate.proposed) : this.tasks.establish(root, sourceId, candidate.proposed)
    return { status: 'accepted', candidate, inspection, intent }
  }
}

function maskQuotedText(text: string): string {
  return text.replace(/```[\s\S]*?```|`[^`]*`|"[^"\n]*"|'[^'\n]*'|“[^”]*”|「[^」]*」/gu, match => ' '.repeat(match.length))
}

function stripNegatedReads(text: string, masked: string): { readonly actionsText: string; readonly resourcesText: string; readonly hasNegated: boolean; readonly unresolved: boolean } {
  const starts = [...masked.matchAll(negatedReadMatcher)]
  const startIndexes = new Set(starts.map(match => match.index))
  const clauses = [...text.matchAll(negatedReadClause)].filter(match => startIndexes.has(match.index))
  const parsed = new Set(clauses.map(match => match.index))
  const unmatched = starts.filter(match => !parsed.has(match.index))
  const ranges = [...clauses, ...unmatched].sort((left, right) => (left.index ?? 0) - (right.index ?? 0))
  const blankRanges = (value: string) => ranges.reduceRight((result, match) => {
    const start = match.index!
    return result.slice(0, start) + ' '.repeat(match[0].length) + result.slice(start + match[0].length)
  }, value)
  return { actionsText: blankRanges(masked), resourcesText: blankRanges(text), hasNegated: starts.length > 0, unresolved: unmatched.length > 0 }
}
