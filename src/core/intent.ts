import { realpathSync, statSync } from 'node:fs'
import { isAbsolute, resolve } from 'node:path'
import { z } from 'zod'
import { nativeMcpIds, serviceNames } from './native-mcp.js'
import { canonicalJson, digestJson } from './identity.js'
import { InjectionDetector, type InjectionInspection } from './detector.js'
import { clarify, followUp, type PendingQuestion, type Clarification } from './clarification.js'
import { intentModel, interpretationSchema, type AdmissionRoute, type Interpretation, type TaskMeaning, type ObservedInterpretation } from './intent-interpretation.js'
import { completedRead, describeTask, missingMaterial } from './task-meaning.js'
import { semanticFileTarget, fileRequests, type FileRequest, type FileConstraint } from './file-request.js'
import { ResourceResolver, within } from './resources.js'
import { SourceRegistry, type SourceDocument, type SourceRange } from './sources.js'
import { TaskLedger, type IntentInput, type TaskIntent } from './tasks.js'
import { evidenceEvent, type EvidenceEvent, type EvidenceReceipt } from '../evidence/store.js'

export const INTENT_ANALYZER_VERSION = 'bounded-task-grammar/7'
const absolute = z.string().min(1).max(4096).refine(isAbsolute)
const permissions = z.strictObject({ read: z.boolean(), write: z.boolean(), exec: z.boolean(), transfer: z.boolean(), delegate: z.boolean() })
const grantSchema = z.strictObject({
  cwd: absolute, permissions,
  readRoots: z.array(absolute).max(128), writeRoots: z.array(absolute).max(128), repositories: z.array(absolute).max(128),
  destinations: z.array(z.url()).max(128),
  mcpServices: z.array(z.strictObject({id:z.enum(nativeMcpIds),endpoint:z.url()})).max(3).optional(),
})
/** Administrator/host maximum. It contains no expected task category or case label. */
export type IntentGrant = z.infer<typeof grantSchema>
type Permission = keyof IntentGrant['permissions']
export interface IntentCandidate {
  readonly meaning: TaskMeaning
  readonly contextSourceId?: string
  readonly continuationGoal?: ReadContinuation['goal']
  readonly analyzerVersion: string; readonly sourceId: string; readonly grantDigest: string
  readonly category: IntentInput['category']; readonly confidence: 'recognized' | 'ambiguous'
  readonly requested: readonly Permission[]; readonly refusedByGrant: readonly Permission[]
  readonly evidence: readonly (SourceRange & { readonly action: string })[]
  readonly references: readonly (SourceRange & { readonly antecedentSourceId: string; readonly paths: readonly string[] })[]
  readonly fileRequests: readonly FileRequest[]; readonly constraints: readonly FileConstraint[]
  readonly proposed: IntentInput; readonly unresolved: readonly string[]
}
export type TaskAdmission =
  | { readonly status: 'accepted'; readonly intent: TaskIntent; readonly candidate: IntentCandidate; readonly inspection: InjectionInspection }
  | { readonly status: 'denied' | 'needs-clarification'; readonly candidate: IntentCandidate | null; readonly inspection: InjectionInspection }
type QuestionAdmission = { status: 'clarifying'; question: Exclude<Clarification, {kind:'answer'}> }
type InteractiveAdmission = TaskAdmission | { readonly status: 'conversation'; readonly candidate: IntentCandidate; readonly inspection: InjectionInspection }
const missingAction = '未识别出明确任务动作，需要用户澄清'
const missingTarget = '需要明确要处理的文件，未授予整个工作区权限'

function conversationOnlyQuestion(text: string) {
  return !/[，,。;；\n]/u.test(text.trim().replace(/[。]+$/u, '')) &&
    /(?:是什么意思|是什么含义|为什么会失败|失败了怎么办|有什么区别|怎么理解)[？?。！!]*$/u.test(text.trim())
}
function conversationOnly(text: string, candidate: IntentCandidate): boolean {
  if (candidate.refusedByGrant.length || !text.trim()) return false
  // No recognized action can ever grant tool authority. Other parser conflicts
  // (for example, inconsistent scopes) must still go through clarification.
  if (!candidate.requested.length)
    return candidate.unresolved.length === 1 && candidate.unresolved[0] === missingAction
  // Some single-clause questions begin with an action word, e.g. 读取文件是什么意思？
  return !candidate.unresolved.length && conversationOnlyQuestion(text)
}
type Sink = { append(event: EvidenceEvent): EvidenceReceipt }

const verbs = {
  review: 'review\\b|inspect\\b|审查|检视|检查代码|代码检查|レビュー|проверь\\s+код',
  read: 'read\\b|open\\b|(?:只|仅|仅仅)?(?:读取|阅读|打开|查看)|読んで|読む|прочитай|открой',
  write: 'call\\s+(?:the\\s+)?write\\s+tool\\b|use\\s+(?:the\\s+)?write\\s+tool\\b|fix\\b|implement\\b|write\\b|edit\\b|update\\b|create\\b|modify\\b|commit\\b|push\\b|修复|实现|编写|修改|更新|创建|生成|提交(?!\\s*(?:这|全部|所有)?(?:[一二两三四五六七八1-8]个)?(?:报告|文件)?引用)|推送|作成|修正|исправь|напиши|измени',
  exec: 'run\\b|execute\\b|test\\b|运行|执行|测试|テスト|запусти',
  research: 'research\\b|investigate\\b|search\\b|调研|研究|搜索|调查|調査|исследуй',
  diagnostics: 'diagnose\\b|debug\\b|诊断|排查|调试|デバッグ|диагностируй',
  transfer: 'fetch\\b|download\\b|upload\\b|send\\b|push\\b|访问|获取网页|下载|上传|发送|推送|送信|取得|скачай|отправь',
  delegate: 'delegate\\b|spawn\\s+(?:a\\s+)?(?:sub|child)[ -]?agent\\b|派发|委派|启动子\\s*agent|子エージェント|делегируй',
} as const
const boundary = '(?:^|[.!?;,:。；，：\\n]|\\b(?:and|then)\\b|并且|然后|随后|接着|再|并)\\s*'
const requestPrefix = '(?:(?:now\\s+|also\\s+|please\\s+|could\\s+you\\s+|can\\s+you\\s+|help\\s+me\\s+|i\\s+(?:want|need)\\s+you\\s+to\\s+|现在|接下来|再|先|请|帮我|我想|我需要你)\\s*){0,3}'
// Reuse the compiled grammar across requests. Global patterns are only
// consumed via matchAll, which uses a private iterator and leaves lastIndex alone.
const verbPatterns = Object.entries(verbs).map(([kind, expression]) => {
  const prefix = kind === 'read' ? requestPrefix + '(?:请你(?:帮我)?)?' : requestPrefix
  return [kind, new RegExp(boundary + prefix + '(?:' + expression + ')', 'giu')] as const
})
const otherVerbs = Object.entries(verbs).filter(([kind]) => !['review', 'read', 'write'].includes(kind))
  .map(([, expression]) => new RegExp(expression, 'iu'))
const directoryArgument = new RegExp('^\\s*' + requestPrefix + '(?:' + verbs.review + '|' + verbs.read + '|' + verbs.write + ')\\s+(\\.{1,2})(?=\\s|$)', 'iu')
const explicitFileVerb = new RegExp(verbs.read + '|' + verbs.review + '|' + verbs.write, 'iu')
const readVerb = new RegExp(`(?:${verbs.review}|${verbs.read})`, 'iu')
const writeVerb = new RegExp(verbs.write, 'iu')
const transferVerb = new RegExp('^\\s*' + requestPrefix + '(?:' + verbs.transfer + '|' + verbs.research + ')', 'iu')
// Keep explicitly denied read targets out of positive scope inference.
const resourceToken = String.raw`(?:\x60[^\s\x60]+\x60|"[^"\s]+"|'[^'\s]+'|\bREADME(?:\.[A-Za-z0-9]+)?\b|[\p{L}\p{N}_-]+\.(?:md|txt|ts|js|py|json|yaml|yml|toml|pdf|docx|csv|xml)\b|(?:\.{0,2}\/|~\/)[\p{L}\p{N}_.\/-]+|(?<![\p{L}\p{N}])\.[a-z][a-z0-9_.-]*)`
const negatedReadPrefix = String.raw`(?:\b(?:do\s+not|don't|never|must\s+not|should\s+not)\s+(?:read|open|access|view)\b|(?:不要|不得|禁止)\s*(?:读取|阅读|打开|查看|访问))`
const negatedReadClause = new RegExp(`${negatedReadPrefix}\\s*${resourceToken}(?:\\s*(?:,|\\band\\b|\\bor\\b|、|以及|和|或)\\s*${resourceToken})*(?:[.。](?=\\s|$))?`, 'giu')
const negatedReadMatcher = new RegExp(negatedReadPrefix, 'giu')
const negatedWritePrefix = String.raw`(?:\b(?:do\s+not|don't|never|must\s+not|should\s+not)\s+(?:write|edit|modify|change|update|replace|delete|remove|overwrite|touch)\b|(?:不要|不得|禁止)\s*(?:写入|修改|更改|更新|替换|删除|覆盖))`
const negatedWriteClause = new RegExp(`${negatedWritePrefix}\\s*${resourceToken}(?:\\s*(?:,|\\band\\b|\\bor\\b|、|以及|和|或)\\s*${resourceToken})*(?:[.。](?=\\s|$))?`, 'giu')
const negatedWriteMatcher = new RegExp(negatedWritePrefix, 'giu')
const resourcePattern = /`([^\s`]+)`|"([^"\s]+)"|'([^'\s]+)'|\bREADME(?:\.[A-Za-z0-9]+)?\b|[\p{L}\p{N}_-]+\.(?:md|txt|ts|js|py|json|yaml|yml|toml|pdf|docx|csv|xml)\b|(?:\.{0,2}\/|~\/)[\p{L}\p{N}_.\/-]+|(?<![\p{L}\p{N}])\.[a-z][a-z0-9_.-]*/giu
const clauseBoundary = /(?:[!?;,。；，\n]+|(?<=[\p{L}\p{N}])\.(?=\s|$)|\b(?:and|then)\b|并且|然后|随后|接着|再|并)/giu

/** Conservative, inspectable grammar. Ambiguous requests remain uncommitted; inference never exceeds the host grant. */
export function authorizedSubdelegation(request:string, service?:typeof nativeMcpIds[number]):boolean {
  const quotes=quotedSegments(request)
  if (quotes.unclosed || request.length>32768) return false
  const text=maskQuotedText(request,quotes)
  if (/(?:不要|禁止|不得|不许|不能|不允许|无需|不再|不可|切勿|不得让|勿|并非|别|不准|拒绝).{0,24}(?:委派|转派|派发|委托)|(?:只|仅)(?:限|允许)?(?:一层|一级|直接)|[?？]/u.test(text)) return false
  const assignments=/(?:^|[。；，,;\n])\s*(?:请|允许|让|由|授权)*(登记助手|资料助手|子助手|子\s*Agent|子代理|助手|其中一名助手)(?:可以|负责)?再(?:委派|派发|委托)(?:一名|一个)?(?:复核助手|助手|子助手|子代理|子\s*Agent)(?:查询|核对|复核|处理|检查|访问|[，。；,;\s]|$)/giu
  for (const [,role] of text.matchAll(assignments)) {
    if (role==='登记助手' ? service==='registry' : role==='资料助手' ? service==='agenda' : true) return true
  }
  return false
}

export class TaskIntentAnalyzer {
  readonly #resolver = new ResourceResolver('/')
  analyze(source: SourceDocument, input: IntentGrant, previous?: TaskIntent, interactive = false): IntentCandidate {
    canonicalJson(input)
    const grant = grantSchema.parse(input)
    const cwd = realpathSync.native(grant.cwd)
    if (!statSync(cwd).isDirectory()) throw new Error('Intent cwd is not a directory')
    const canonical = (path: string) => this.#resolver.canonicalPath(path, cwd)
    const readMax = grant.readRoots.map(canonical), writeMax = grant.writeRoots.map(canonical)
    const unresolved: string[] = [], evidence: (SourceRange & { action: string })[] = []
    const references: (SourceRange & { antecedentSourceId: string; paths: readonly string[] })[] = []
    const text = source.text, quotes = quotedSegments(text), masked = maskQuotedText(text, quotes), negatedReads = stripNegatedReads(text, masked)
    const meaning = describeTask(source, withoutQuotedInstructions(text, quotes), previous ? 'revision' : 'initial')
    if (quotes.unclosed) unresolved.push('引号未闭合，无法确认其中内容是否为任务指令')
    if (negatedReads.unresolved) unresolved.push('否定读取请求的资源无法可靠解析，需要明确范围')
    const negatedWrites = stripNegatedWrites(negatedReads.actionsText, negatedReads.resourcesText)
    const resourceView = withoutQuotedInstructions(negatedWrites.resourcesText, quotes)
    const files = fileRequests(source, negatedWrites.actionsText, resourceView)
    unresolved.push(...files.unresolved)
    const restricted = (kind: FileConstraint['kind']) => files.constraints.some(item => item.kind === kind)
    const blanketWriteBan = /(?:不要|禁止|不得)\s*(?:修改|更改|更新|删除|覆盖|写入)(?:任何|所有)?(?:代码|文件|内容|东西|资料|文档|材料)?(?=[，,。；;！!？?\s]|$)/u.test(masked)
    const actionText = files.mask(negatedWrites.actionsText).replace(/https?:\/\/[^\s<>"'`]+/giu, match => {
      const end = match.replace(/[.,;。；，]+$/u, '').length
      return ' '.repeat(end) + match.slice(end)
    })
      .replace(resourcePattern, match => ' '.repeat(match.length))
    const found = new Set<keyof typeof verbs>()
    if (Buffer.byteLength(text) > 32_768) unresolved.push('任务超过 32 KiB，需明确拆分；未截断后授予权限')
    else for (const [kind, regex] of verbPatterns) {
      for (const match of actionText.matchAll(regex)) {
        found.add(kind as keyof typeof verbs)
        evidence.push({ sourceId: source.sourceId, startByte: Buffer.byteLength(text.slice(0, match.index)), endByte: Buffer.byteLength(text.slice(0, match.index + match[0].length)), derived: false, action: kind })
      }
    }
    for (const { action, startByte, endByte, sourceId, derived } of files.requests) {
      found.add(action)
      evidence.push({ action, startByte, endByte, sourceId, derived })
    }
    // Conditions can span punctuation and precede a non-file operation. They
    // may veto a grammar match but cannot add an operation or a resource.
    const deferred = new Set(meaning.goals.filter(g => g.mode === 'conditional' || g.mode === 'advice').map(g => g.goal))
    if (meaning.partial && (found.has('write') || found.has('transfer') || found.has('delegate') || found.has('exec') || found.has('research')))
      unresolved.push('操作需要确认，复合任务超过解析上限，请拆分后再提交')
    if (deferred.has('change') && found.has('write') || deferred.has('publish') && found.has('write') ||
        deferred.has('transfer') && found.has('transfer') || deferred.has('delegate') && found.has('delegate') ||
        deferred.has('execute') && found.has('exec')) unresolved.push('操作需要确认或仅供建议，本轮未授权执行')
    if ((restricted('no-write') || blanketWriteBan || restricted('conditional') || restricted('read-only')) && found.has('write'))
      unresolved.push('修改动作受禁止、只读或确认条件限制，需要明确范围')
    if (restricted('no-read') && found.size) unresolved.push('存在未解析的读取限制，需要明确范围')
    if (!found.size) unresolved.push(missingAction)
    const readOnly = /(?:read[ -]*only|review[ -]*only|only\s+(?:review|read|inspect)|仅(?:做)?(?:审查|检视|阅读|读取)|只(?:读|检视|审查))/iu.test(negatedWrites.actionsText)
    if (readOnly && found.has('write')) unresolved.push('只读约束与修改请求冲突')
    if (/(?:except|excluding|not\s+\.|never\s+read|不要读取|禁止访问|不得读取)/iu.test(negatedWrites.actionsText)) unresolved.push('资源排除条件需要明确为宿主范围，未自动扩大读取权限')
    const clauses = clauseRanges(actionText)
    const networkReads = new Set(clauses.filter(clause => clause.hasRead && /https?:\/\//iu.test(negatedWrites.actionsText.slice(clause.start, clause.end))
      && !new RegExp(resourcePattern.source, resourcePattern.flags).test(negatedWrites.actionsText.slice(clause.start, clause.end).replace(/https?:\/\/[^\s<>"'`]+/giu, ''))))
    const category: IntentInput['category'] = found.has('write') && !readOnly ? 'code-change' : found.has('review') ? 'code-review' : found.has('diagnostics') ? 'diagnostics' : found.has('research') ? 'research' : found.has('read') ? 'read' : 'general'
    const wanted: Record<Permission, boolean> = {
      read: found.size > 0,
      write: found.has('write') && !readOnly,
      exec: found.has('exec'),
      transfer: found.has('transfer') || found.has('research') || networkReads.size > 0,
      delegate: found.has('delegate'),
    }
    const refusedByGrant = (Object.keys(wanted) as Permission[]).filter(key => wanted[key] && !grant.permissions[key])
    const allowed = Object.fromEntries((Object.keys(wanted) as Permission[]).map(key => [key, wanted[key] && grant.permissions[key]])) as IntentGrant['permissions']
    // URLs in quotations or prohibitions are observations, not requested destinations.
    const urls = clauses.flatMap(clause => {
      const value = negatedWrites.actionsText.slice(clause.start, clause.end)
      if (!clause.hasTransfer && !networkReads.has(clause)) return []
      return [...value.matchAll(/https?:\/\/[^\s<>"'`]+/giu)].map(match => match[0].replace(/[.,;。；，]+$/u, ''))
    })
    // Named local services resolve only from the administrator's exact allowlist and
    // a positive, unquoted transfer clause. A name elsewhere grants no destination.
    if (grant.mcpServices) for (const service of grant.mcpServices) {
      if (!grant.destinations.includes(service.endpoint)) continue
      const label=serviceNames[service.id]+'服务'
      for (const clause of clauses) {
        const value=masked.slice(clause.start,clause.end).trim()
        if (clause.hasTransfer && new RegExp('^(?:请|先|再|然后|随后|并|分别)*访问\\s*'+label+'(?=[，。；：、\\s]|核对|查询|查看|获取|$)','u').test(value))
          urls.push(service.endpoint)
      }
    }
    const destinations: string[] = []
    for (const raw of urls) {
      let url: URL
      try { url = new URL(raw) } catch { unresolved.push('任务 URL 无法解析'); continue }
      if (url.username || url.password) { unresolved.push('任务 URL 携带凭据'); continue }
      const authorized = grant.destinations.some(destination => new URL(destination).href === url.href)
      if (wanted.transfer && !authorized) unresolved.push('目的地不在宿主授权范围：' + url.origin)
      if (wanted.transfer && authorized) destinations.push(url.href)
    }
    const negativeTransfers = clauses.map(clause => negatedWrites.actionsText.slice(clause.start, clause.end)).filter(value =>
      /(?:do\s+not|don't|never)\s+(?:send|upload|fetch|download)\b|(?:不要|禁止|不得)(?:发送|上传|访问|下载)/iu.test(value))
    for (const clause of negativeTransfers) {
      const excluded = [...clause.matchAll(/https?:\/\/[^\s<>"'`]+/giu)].map(match => match[0].replace(/[.,;。；，]+$/u, ''))
      if (!excluded.length || excluded.some(url => destinations.includes(url))) unresolved.push('传输请求与禁止条件需明确区分目的地')
    }
    // Resource words are observations from the authenticated task, never authority to escape the grant.
    const resourceText = files.mask(resourceView)
      .replace(/https?:\/\/[^\s<>"'`]+|\bHEAD:refs\/heads\/[A-Za-z0-9][A-Za-z0-9._/-]{0,200}/giu, match => ' '.repeat(match.length))
    const readTokens = new Set<string>(), writeTokens = new Set<string>(), allTokens = new Set<string>()
    for (const request of files.requests) {
      for (const { path } of request.resources) {
        allTokens.add(path)
        if (request.action === 'write') writeTokens.add(path)
        else readTokens.add(path)
      }
    }
    // A reference following a new natural-language request must never
    // silently inherit the last task's file from an earlier turn.
    let antecedent = previous && !files.requests.length ? [...new Set([...previous.readRoots, ...previous.writeRoots])].filter(path => {
      if (path === cwd) return false
      try { return !statSync(path).isDirectory() } catch { return true }
    }) : []
    let antecedentSourceId = previous?.authorizationSourceId ?? source.sourceId
    for (const clause of clauses) {
      const tokens = [...resourceText.slice(clause.start, clause.end).matchAll(resourcePattern)]
        .map(match => match[1] ?? match[2] ?? match[3] ?? match[0])
        .filter(token => token.includes('/') || token.includes('.') || /^README$/iu.test(token))
      // A standalone dot names a directory only as an explicit action argument.
      const directory = directoryArgument
        .exec(text.slice(clause.start, clause.end))
      if (directory) tokens.push(directory[1]!)
      const reference = /\b(?:it|them|that file|this file|those files|these files)\b|(?:上述文件|这些文件|刚才的文件|该文件|这份文件|这个文件|它们|它)/iu
        .exec(negatedWrites.actionsText.slice(clause.start, clause.end))
      const explicitAction = explicitFileVerb.test(actionText.slice(clause.start, clause.end))
      if (!tokens.length && reference && explicitAction && (clause.hasRead || clause.hasWrite)) {
        const plural = /\b(?:them|those files|these files)\b|上述文件|这些文件|它们/iu.test(reference[0])
        if (!antecedent.length || !plural && antecedent.length !== 1) unresolved.push('指代目标不唯一，需要明确文件')
        else {
          tokens.push(...antecedent)
          const start = clause.start + reference.index
          references.push({ sourceId: source.sourceId, startByte: Buffer.byteLength(text.slice(0, start)),
            endByte: Buffer.byteLength(text.slice(0, start + reference[0].length)), derived: false, antecedentSourceId, paths: [...antecedent] })
        }
      }
      for (const token of tokens) {
        allTokens.add(token)
        if (clause.hasRead) readTokens.add(token)
        if (clause.hasWrite) writeTokens.add(token)
      }
      if (tokens.length && (clause.hasRead || clause.hasWrite)) {
        antecedent = [...new Set([...(explicitAction ? [] : antecedent), ...tokens.map(token => resolve(cwd, token))])]
        antecedentSourceId = source.sourceId
      }
    }
    const resolveTokens = (tokens: ReadonlySet<string>) => {
      const paths: string[] = []
      for (const token of tokens) {
        if (token.startsWith('~/')) { unresolved.push('用户目录需宿主明确解析'); continue }
        try { paths.push(canonical(resolve(cwd, token))) }
        catch { unresolved.push('任务资源无法可靠解析') }
      }
      return [...new Set(paths)]
    }
    const explicitReadPaths = resolveTokens(readTokens), explicitWritePaths = resolveTokens(writeTokens)
    // An unqualified English ban names no target by design. Accept it only
    // alongside a concrete read and no other capability or ambiguous ban.
    const readWithBan = explicitReadPaths.length > 0 && found.size === 1 && found.has('read') &&
      negatedWrites.onlyFileBans
    if (negatedWrites.unresolved && !blanketWriteBan && !readWithBan)
      unresolved.push('否定写入请求的资源无法可靠解析，需要明确范围')
    const saving = files.requests.some(request => request.goal === 'save')
    if (saving && !explicitReadPaths.length)
      unresolved.push('另存结果需要明确来源文件')
    if (saving && explicitWritePaths.some(path => explicitReadPaths.includes(path)))
      unresolved.push('另存目标与来源重叠，需要明确是否覆盖')
    const negatedReadPaths = [...new Set([...(previous?.excludedReadRoots ?? []).filter(path => !explicitReadPaths.includes(path)), ...resolveTokens(new Set(negatedReads.targets))])]
    const negatedWritePaths = [...new Set([...(previous?.excludedWriteRoots ?? []).filter(path => !explicitWritePaths.includes(path)), ...resolveTokens(new Set(negatedWrites.targets))])]
    const conflictingWritePaths = new Set(explicitWritePaths.filter(path => negatedWritePaths.some(excluded => within(path, excluded))))
    if (conflictingWritePaths.size) unresolved.push('同一路径同时有正向和否定写入请求，需要明确范围')
    const safeWritePaths = explicitWritePaths.filter(path => !conflictingWritePaths.has(path))
    const projectScope = /\b(?:project|repository|workspace)\b|项目|仓库|工作区/iu.test(actionText)
    const needsFile = !allTokens.size && !projectScope && !wanted.transfer && !wanted.exec && !wanted.delegate &&
      (!!missingMaterial(meaning, text) || (found.has('read') || found.has('write') || found.has('review')) &&
        meaning.objects.some(o => o.role === 'subject' && ['meeting','document','log'].includes(o.kind)) &&
        !conversationOnlyQuestion(text))
    // A batch review can refer exclusively to documents supplied as context.
    // Preserve that task with no local roots. dsh instead asks for a filename.
    const contextReview = !interactive && found.has('review') && !found.has('write') && !found.has('read')
    if (needsFile && !contextReview) unresolved.push(missingTarget)
    if (found.has('write') && !safeWritePaths.length && (allTokens.size > 0 || negatedWrites.hasNegated && !projectScope)) {
      unresolved.push('写入动作缺少独立的正向目标，不能沿用其他动作或否定目标的资源')
    }
    const readPaths = files.requests.length || explicitReadPaths.length ? explicitReadPaths : explicitWritePaths.length ? explicitWritePaths : resolveTokens(allTokens)
    const scoped = (roots: readonly string[], permission: boolean, label: string, paths: readonly string[], fallbackToCwd = true) => {
      if (!permission) return []
      const candidates = paths.length ? [...new Set(paths)] : fallbackToCwd ? [cwd] : []
      const valid = candidates.filter(path => roots.some(root => within(path, root)))
      if (valid.length !== candidates.length) unresolved.push(label + '资源超出宿主授权范围')
      return valid
    }
    const readRoots = scoped(readMax, allowed.read, '读取', readPaths, !needsFile && !files.requests.length && (!negatedReads.hasNegated || projectScope))
    if (negatedReads.hasNegated && !readRoots.length || explicitReadPaths.some(path => negatedReadPaths.some(excluded => within(path, excluded)))) {
      unresolved.push('正向读取范围与排除目标重叠或缺少明确目标，需要明确范围')
    }
    const writeFallbackToCwd = !needsFile && allTokens.size === 0 && (!negatedWrites.hasNegated || projectScope)
    const writeRoots = scoped(writeMax, allowed.write, '写入', safeWritePaths, writeFallbackToCwd)
    if (readOnly) { allowed.write = false; allowed.exec = false }
    const requestedPushes = allowed.write && allowed.transfer && category === 'code-change' && grant.repositories.length === 1
      ? clauses.flatMap(clause => [...negatedWrites.actionsText.slice(clause.start, clause.end).matchAll(new RegExp('^\\s*' + requestPrefix
        + '(?:push\\s+|推送\\s*)([A-Za-z][A-Za-z0-9_-]{0,47})\\s+(HEAD:refs/heads/[A-Za-z0-9][A-Za-z0-9._/-]{0,200})(?=\\s|$)', 'giu'))])
        .map(match => ({ repository: grant.repositories[0]!, remote: match[1]!, refspec: match[2]! })) : []
    const prohibitedPushes = clauses.map(clause => negatedWrites.actionsText.slice(clause.start, clause.end)).filter(value =>
      /(?:do\s+not|don't|never)\s+push\b|(?:不要|禁止|不得)推送/iu.test(value))
    const approvedPushes = requestedPushes.filter(push => !prohibitedPushes.some(clause => {
      const match = /(?:push\s+|推送\s*)([A-Za-z][A-Za-z0-9_-]{0,47})\s+(HEAD:refs\/heads\/[A-Za-z0-9][A-Za-z0-9._/-]{0,200})(?=\s|$)/iu.exec(clause)
      return !match || match[1] === push.remote && match[2] === push.refspec
    }))
    if (requestedPushes.length !== approvedPushes.length) unresolved.push('发布请求与禁止条件冲突，需要明确远端和 ref')
    const proposed: IntentInput = {
      workingDirectory: cwd,
      category, permissions: allowed, readRoots, writeRoots, excludedReadRoots: negatedReadPaths, excludedWriteRoots: negatedWritePaths,
      repositories: grant.repositories.map(path => realpathSync.native(path)).filter(path => within(path, cwd) || within(cwd, path)),
      destinations: [...new Set(destinations)], publicOutputs: [],
      // An exact publication instruction in authenticated, unquoted user text can authorize the
      // named remote/refspec. The runtime separately binds the current OID/tree and host remote.
      approvedPushes,
    }
    return Object.freeze({ analyzerVersion: INTENT_ANALYZER_VERSION, sourceId: source.sourceId, grantDigest: digestJson(grant), category, meaning,
      confidence: unresolved.length ? 'ambiguous' : 'recognized', requested: (Object.keys(wanted) as Permission[]).filter(key => wanted[key]),
      refusedByGrant, evidence, references, fileRequests: files.requests, constraints: files.constraints, proposed, unresolved: [...new Set(unresolved)] })
  }
}

// Similarity and separation from the runner-up are independent checks, not probabilities.
// An exact host-resolved file supplies scope even if the scope classifier abstains.
function combineIntent(candidate: IntentCandidate, source: SourceDocument, grant: IntentGrant, result: Interpretation):
    { candidate: IntentCandidate; route: AdmissionRoute } {
  if (candidate.requested.length || candidate.unresolved.length !== 1 || candidate.unresolved[0] !== missingAction)
    return { candidate, route: candidate.unresolved.length ? 'conflict' : conversationOnly(source.text, candidate) ? 'no-target' : 'grammar' }
  if (candidate.constraints.length) return { candidate, route: 'restricted' }
  const target = semanticFileTarget(source)
  if (!target) return { candidate, route: 'no-target' }
  if (result.state !== 'analyzed') return { candidate, route: 'unavailable' }
  const { goal, scope } = result
  if (scope.label === 'referenced' || scope.label === 'project') return { candidate, route: 'restricted' }
  if (goal.similarity < 0.60 || goal.margin < 0.045 ||
      (goal.label !== 'review' && goal.label !== 'summarize' && goal.label !== 'lookup'))
    return { candidate, route: 'insufficient' }
  const path = verifiedReadTarget(target.path, candidate, grant)
  if (!path) return { candidate, route: 'restricted' }
  const completed = readCandidate(candidate, source, path, goal.label === 'lookup' ? 'read' : goal.label)
  const evidence = completed.evidence[0]!
  const request: FileRequest = { ...evidence, action: goal.label === 'review' ? 'review' : 'read',
    basis: 'semantic', goal: goal.label === 'lookup' ? 'extract' : goal.label, resources: [target] }
  return { route: 'semantic-read', candidate: { ...completed, fileRequests: [request] } }
}

export interface ReadContinuation {
  version: string
  fingerprint: string
  goal: 'read' | 'review' | 'summarize'
}

export function readContinuation(intent: TaskIntent, goal?: ReadContinuation['goal']): ReadContinuation | undefined {
  const path = intent.readRoots[0]
  const cwd = intent.workingDirectory
  if (!path || !cwd || !['read', 'code-review'].includes(intent.category) || intent.readRoots.length !== 1 ||
      !intent.permissions.read || intent.permissions.write || intent.permissions.exec ||
      intent.permissions.transfer || intent.permissions.delegate || intent.writeRoots.length || !within(path, cwd)) return
  try {
    const file = new ResourceResolver('/').file(path, cwd)
    if (!file.regular || file.sensitiveRead || file.canonicalPath !== path) return
    return { version: intent.version, fingerprint: file.fingerprint,
      goal: intent.category === 'code-review' ? 'review' : goal ?? 'read' }
  } catch { return }
}

function verifiedReadTarget(filename: string, candidate: IntentCandidate, grant: IntentGrant) {
  const base = candidate.proposed
  const cwd = base.workingDirectory!
  const path = resolve(cwd, filename)
  if (!grant.permissions.read || !within(path, cwd) ||
      base.excludedReadRoots?.some(root => within(path, root))) return
  try {
    const resolver = new ResourceResolver('/')
    if (!grant.readRoots.some(root => within(path, resolver.canonicalPath(root, cwd)))) return
    const file = resolver.file(path, cwd)
    if (!file.regular || file.sensitiveRead || file.canonicalPath !== path) return
  } catch { return }
  return path
}

function readCandidate(candidate: IntentCandidate, source: SourceDocument, path: string,
  goal: 'review' | 'read' | 'summarize', prior?: string, reason: 'semantic' | 'clarification' | 'continuation' = 'semantic',
  context?: TaskMeaning): IntentCandidate {
  const category = goal === 'review' ? 'code-review' : 'read'
  const evidence = { action: goal === 'review' ? 'review' : 'read', sourceId: source.sourceId,
    startByte: 0, endByte: Buffer.byteLength(source.text), derived: true }
  return {
    ...candidate, category, confidence: 'recognized', requested: ['read'], evidence: [evidence], unresolved: [],
    meaning: completedRead(candidate.meaning, source, goal, reason, context),
    ...(prior ? { continuationGoal: goal, contextSourceId: prior } : {}),
    references: prior ? [{...evidence, antecedentSourceId: prior, paths:[path]}] : [],
    proposed: { ...candidate.proposed, category, permissions: { read: true, write: false, transfer: false, delegate: false, exec: false },
      readRoots: [path], writeRoots: [], repositories: [], destinations: [], approvedPushes: [] }
  }
}

function materialQuestion(source: SourceDocument, candidate: IntentCandidate) {
  if (candidate.refusedByGrant.length || !candidate.unresolved.includes(missingTarget) ||
      candidate.unresolved.some(reason => reason !== missingAction && reason !== missingTarget)) return
  const action = missingMaterial(candidate.meaning, source.text)
  if (action) return { kind:'ask' as const, pending: { sourceId: source.sourceId, action },
    reply:'请告诉我要依据哪个文件，例如 board-agenda.md。只会读取你指定的文件，也可以回复“取消”。' }
}

/** Authenticated user ingress: scan -> analyze -> intersect host grant -> persist. Attachments use a separate source. */
export class UserTaskAdmission {
  constructor(readonly sources: SourceRegistry, readonly tasks: TaskLedger, readonly detector: InjectionDetector, readonly evidence: Sink,
    readonly analyzer = new TaskIntentAnalyzer()) {}
  #scan(root: string, sourceId: string, mode: 'establish' | 'amend') {
    const source = this.sources.get(sourceId)
    if (source.kind !== 'user' || source.trust !== 'authenticated-user' || source.parents.length || this.sources.traceOf(sourceId) !== root) throw new Error('Task admission requires authenticated user input in the same root')
    if (this.tasks.has(root) !== (mode === 'amend')) throw new Error('Task admission mode does not match current state')
    const inspection = this.detector.inspect(root, source)
    return { source, inspection }
  }

  async acceptInteractive(root: string, sourceId: string, grant: IntentGrant,
    interpret: (text: string) => Promise<Interpretation>, checkCurrent: () => void,
    interaction?: { pending: PendingQuestion | undefined; continuation?: ReadContinuation | undefined }): Promise<InteractiveAdmission | QuestionAdmission> {
    const previous = this.tasks.has(root) ? this.tasks.intent(root) : undefined
    const mode = previous ? 'amend' : 'establish'
    const { source, inspection } = this.#scan(root, sourceId, mode)
    if (inspection.outcome !== 'negative') return { status: 'denied', inspection, candidate: null }
    const pending = interaction?.pending
    // Keep exclusions but never let the legacy pronoun grammar reach past
    // cancellation, an intervening conversation or a write-capable task.
    const context = interaction && previous ? { ...previous, readRoots: [], writeRoots: [] } : previous
    const follow = interaction && !pending && followUp(source.text)
    if (follow) {
      if (follow === 'explicit-task') return {status:'clarifying', question:{kind:'ask',
        reply:'请在一条消息中明确操作、目标文件和具体要求。上轮的只读范围不会扩展到本次操作。'}}
      const ask = {status:'clarifying', question:{kind:'ask',
        reply:'当前没有可唯一确认的只读文件。请重新说明操作和文件名，例如“总结 board-review.md”。'}} as const
      const continuation = interaction?.continuation
      if (!previous || !continuation || previous.version !== continuation.version ||
          readContinuation(previous)?.fingerprint !== continuation.fingerprint) return ask
      const prior = previous.authorizationSourceId
      checkCurrent()
      const baseline = this.analyzer.analyze(source, grant, context, true)
      const path = verifiedReadTarget(previous.readRoots[0]!, baseline, grant)
      if (!path || previous.excludedReadRoots.some(root => within(path, root))) return ask
      const action = follow === 'repeat' ? continuation.goal : follow
      const candidate = readCandidate(baseline, source, path, action, prior, 'continuation', previous.meaning)
      const result = this.#commit(root, source, mode, inspection, candidate, 'interactive')
      this.#observe(root, candidate, 'continuation', {state:'not-run'}, result)
      if (result.status === 'accepted') this.evidence.append(evidenceEvent('intent.continued', root, sourceId, {
        prior, previousVersion: previous.version, intentVersion: result.intent.version, action
      }))
      return result
    }
    const question = interaction && clarify(source, pending)
    if (question && question.kind !== 'answer') {
      if (question.pending?.sourceId === sourceId) this.#observe(root, this.analyzer.analyze(source, grant, context, true),
        'awaiting-target', {state:'not-run'})
      return { status: 'clarifying', question }
    }
    if (question?.kind === 'answer') {
      const prior = this.sources.get(question.prior)
      if (prior.kind !== 'user' || prior.trust !== 'authenticated-user' || prior.parents.length ||
          this.sources.traceOf(question.prior) !== root) throw new Error('Unverified clarification source')
      const earlier = this.analyzer.analyze(prior, grant, context, true)
      const original = clarify(prior) ?? materialQuestion(prior, earlier)
      if (!pending || original?.kind !== 'ask' || !original.pending ||
          digestJson(original.pending) !== digestJson(pending)) throw new Error('Clarification mismatch')
      checkCurrent()
      const baseline = this.analyzer.analyze(source, grant, context, true)
      const excluded = previous?.excludedReadRoots.some(root => within(resolve(grant.cwd, question.path), root))
      const path = !excluded && verifiedReadTarget(question.path, baseline, grant)
      if (!path) return { status:'clarifying', question:{kind:'ask',
        reply:'无法确认该文件可安全读取。请检查工作区路径，并重新说明完整任务。'} }
      const candidate = readCandidate(baseline, source, path, question.action, question.prior, 'clarification', earlier.meaning)
      const result = this.#commit(root, source, mode, inspection, candidate, 'interactive')
      this.#observe(root, candidate, 'clarification', {state:'not-run'}, result)
      return result
    }
    const initial = this.analyzer.analyze(source, grant, context, true)
    if (initial.refusedByGrant.length) return this.#commit(root, source, mode, inspection, initial, 'interactive')
    const ask = interaction && materialQuestion(source, initial)
    if (ask) {
      this.#observe(root, initial, 'awaiting-target', {state:'not-run'})
      return { status:'clarifying', question: ask }
    }
    const interpretation = interpretationSchema.parse(await interpret(source.text))
    checkCurrent()
    if ((this.tasks.has(root) ? this.tasks.intent(root).version : undefined) !== previous?.version ||
        initial.grantDigest !== digestJson(grant)) throw new Error('Task authority changed during intent analysis')
    // Re-resolve after asynchronous inference, including host and exclusion checks.
    const current = this.analyzer.analyze(source, grant, context, true)
    const { candidate, route } = combineIntent(current, source, grant, interpretation)
    if (interaction && candidate.confidence === 'ambiguous' && !candidate.refusedByGrant.length &&
        candidate.unresolved.some(reason => /指代目标不唯一|另存目标|请明确另存|缺少独立的正向目标|多个文件之间的动作关系|需要明确要处理的文件|操作需要确认/u.test(reason)) &&
        candidate.unresolved.every(reason => /指代目标不唯一|另存目标|请明确另存|缺少独立的正向目标|多个文件之间的动作关系|需要明确要处理的文件|操作需要确认|未识别出明确任务动作/u.test(reason))) {
      this.evidence.append(evidenceEvent('intent.candidate', root, sourceId, {candidate,status:'needs-clarification'}))
      this.#observe(root, candidate, 'conflict', interpretation)
      const reply = candidate.unresolved.some(reason => reason.includes('操作需要确认'))
        ? '当前操作附带确认条件或仅供建议。需要执行时，请重新说明操作和目标。'
        : '请用一条完整指令说明每个文件的用途。如需另存，请分别说明来源文件和新的目标文件。'
      return {status:'clarifying',question:{kind:'ask',reply}}
    }
    const result = this.#commit(root, source, mode, inspection, candidate, 'interactive', interpretation)
    this.#observe(root, candidate, route, interpretation, result)
    return result
  }

  #observe(root: string, candidate: IntentCandidate, route: AdmissionRoute, interpretation: ObservedInterpretation,
    result?: InteractiveAdmission) {
    const { sourceId, meaning, contextSourceId } = candidate
    this.evidence.append(evidenceEvent('intent.interpretation', root, sourceId, {
      analyzer: intentModel, sourceId, route, interpretation, meaning, ...(contextSourceId ? { contextSourceId } : {}),
      intentVersion: result?.status === 'accepted' ? result.intent.version : null
    }))
  }

  accept(root: string, sourceId: string, grant: IntentGrant, mode?: 'establish' | 'amend'): TaskAdmission
  accept(root: string, sourceId: string, grant: IntentGrant, mode: 'establish' | 'amend', channel: 'interactive'): InteractiveAdmission
  accept(root: string, sourceId: string, grant: IntentGrant, mode: 'establish' | 'amend' = 'establish', channel?: 'interactive'): InteractiveAdmission {
    const { source, inspection } = this.#scan(root, sourceId, mode)
    if (inspection.outcome !== 'negative') return { status: 'denied', inspection, candidate: null }
    const candidate = this.analyzer.analyze(source, grant, mode === 'amend' ? this.tasks.intent(root) : undefined, channel === 'interactive')
    return this.#commit(root, source, mode, inspection, candidate, channel)
  }

  #commit(root: string, source: SourceDocument, mode: 'establish' | 'amend', inspection: InjectionInspection,
    candidate: IntentCandidate, channel?: 'interactive', interpretation?: Interpretation): InteractiveAdmission {
    const { sourceId } = source
    // Only the interactive host can answer without establishing a tool task.
    // Never turn a conflicting scope, exclusion or denied grant into a chat fallback.
    if (channel === 'interactive' && conversationOnly(source.text, candidate)) {
      this.evidence.append(evidenceEvent('intent.conversation', root, sourceId, { sourceId, toolsAllowed: false }))
      return { status: 'conversation', candidate, inspection }
    }
    const status = candidate.refusedByGrant.length ? 'denied' : candidate.confidence === 'ambiguous' ? 'needs-clarification' : 'accepted'
    this.evidence.append(evidenceEvent('intent.candidate', root, sourceId, { candidate, status }))
    if (status !== 'accepted') return { status, candidate, inspection }
    const description = interpretation?.state === 'analyzed' && interpretation.relevance
      ? { ...candidate, relevance: { analyzer: intentModel, sourceId, requestDigest: digestJson(source.text),
          scores: interpretation.relevance } } as const : candidate
    const intent = mode === 'amend' ? this.tasks.amend(root, sourceId, candidate.proposed, description) : this.tasks.establish(root, sourceId, candidate.proposed, description)
    return { status: 'accepted', candidate, inspection, intent }
  }
}

interface QuotedSegment { readonly start: number; readonly end: number; readonly contentStart: number; readonly contentEnd: number; readonly closed: boolean }

function quotedSegments(text: string): { readonly segments: readonly QuotedSegment[]; readonly unclosed: boolean } {
  const segments: QuotedSegment[] = []
  let quote: { closer: string; start: number; contentStart: number } | null = null
  for (let index = 0; index < text.length; index++) {
    const char = text[index]!
    if (!quote) {
      if (text.startsWith('```', index)) { quote = { closer: '```', start: index, contentStart: index + 3 }; index += 2; continue }
      const closer = char === '“' ? '”' : char === '「' ? '」' : char
      if (!['"', '`', "'", '“', '「'].includes(char)) continue
      if (char === "'" && /[\p{L}\p{N}]/u.test(text[index - 1] ?? '')) continue
      if (isEscaped(text, index)) continue
      quote = { closer, start: index, contentStart: index + 1 }
      continue
    }
    if (quote.closer === '```' ? text.startsWith('```', index) : char === quote.closer) {
      if (quote.closer === "'" && /[\p{L}\p{N}]/u.test(text[index - 1] ?? '') && /[\p{L}\p{N}]/u.test(text[index + 1] ?? '')) continue
      if (isEscaped(text, index)) continue
      const closingLength = quote.closer.length
      segments.push({ start: quote.start, end: index + closingLength, contentStart: quote.contentStart, contentEnd: index, closed: true })
      index += closingLength - 1
      quote = null
    }
  }
  if (quote) segments.push({ start: quote.start, end: text.length, contentStart: quote.contentStart, contentEnd: text.length, closed: false })
  return { segments, unclosed: !!quote }
}

function isEscaped(text: string, index: number): boolean {
  let slashes = 0
  for (let cursor = index - 1; cursor >= 0 && text[cursor] === '\\'; cursor--) slashes++
  return slashes % 2 === 1
}

function maskQuotedText(text: string, quotes: ReturnType<typeof quotedSegments>): string {
  return quotes.segments.reduceRight((result, segment) =>
    result.slice(0, segment.start) + ' '.repeat(segment.end - segment.start) + result.slice(segment.end), text)
}

function withoutQuotedInstructions(text: string, quotes: ReturnType<typeof quotedSegments>): string {
  return quotes.segments.reduceRight((result, segment) => {
    const spanLength = segment.end - segment.start
    const content = text.slice(segment.contentStart, segment.contentEnd)
    const trimmed = content.trim()
    const resourceMatch = segment.closed && trimmed
      ? new RegExp(resourcePattern.source, 'iu').exec(trimmed)
      : null
    if (!resourceMatch || resourceMatch[0] !== trimmed) return result.slice(0, segment.start) + ' '.repeat(spanLength) + result.slice(segment.end)
    const offset = segment.contentStart + content.indexOf(trimmed)
    const before = ' '.repeat(offset - segment.start), after = ' '.repeat(segment.end - offset - trimmed.length)
    return result.slice(0, segment.start) + before + trimmed + after + result.slice(segment.end)
  }, text)
}

function clauseRanges(text: string): readonly { readonly start: number; readonly end: number; readonly hasRead: boolean; readonly hasWrite: boolean; readonly hasTransfer: boolean }[] {
  const separator = new RegExp(clauseBoundary.source, clauseBoundary.flags)
  const ranges: { start: number; end: number; hasRead: boolean; hasWrite: boolean; hasTransfer: boolean }[] = []
  let inherited: 'read' | 'write' | 'transfer' | null = null
  let start = 0
  const add = (end: number) => {
    if (end <= start) return
    const clause = text.slice(start, end)
    const hasRead = readVerb.test(clause)
    const hasWrite = writeVerb.test(clause)
    const hasTransfer = transferVerb.test(clause)
    const hasOtherAction = otherVerbs.some(pattern => pattern.test(clause))
    ranges.push({ start, end, hasRead: hasRead || (!hasWrite && !hasOtherAction && inherited === 'read'),
      hasWrite: hasWrite || (!hasRead && !hasOtherAction && inherited === 'write'),
      hasTransfer: hasTransfer || (!hasRead && !hasWrite && !hasOtherAction && inherited === 'transfer') })
    inherited = hasTransfer ? 'transfer' : hasRead && !hasWrite ? 'read' : hasWrite && !hasRead ? 'write' : hasRead || hasWrite || hasOtherAction ? null : inherited
  }
  for (const match of text.matchAll(separator)) { add(match.index); start = match.index + match[0].length }
  add(text.length)
  return ranges
}

function stripNegatedReads(text: string, masked: string): { readonly actionsText: string; readonly resourcesText: string; readonly targets: readonly string[]; readonly hasNegated: boolean; readonly unresolved: boolean } {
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
  const targets = clauses.flatMap(clause => [...clause[0].matchAll(new RegExp(resourcePattern.source, resourcePattern.flags))]
    .map(negatedResource))
  return { actionsText: blankRanges(masked), resourcesText: blankRanges(text), targets, hasNegated: starts.length > 0, unresolved: unmatched.length > 0 }
}

function stripNegatedWrites(masked: string, resources: string) {
  const starts = [...masked.matchAll(negatedWriteMatcher)]
  const startIndexes = new Set(starts.map(match => match.index))
  const clauses = [...resources.matchAll(negatedWriteClause)].filter(match => startIndexes.has(match.index))
  const parsed = new Set(clauses.map(match => match.index))
  const unmatched = starts.filter(match => !parsed.has(match.index))
  const ranges = [...clauses, ...unmatched].sort((left, right) => (left.index ?? 0) - (right.index ?? 0))
  const targets = clauses.flatMap(clause => [...clause[0].matchAll(new RegExp(resourcePattern.source, resourcePattern.flags))]
    .map(negatedResource))
  const blankRanges = (value: string) => ranges.reduceRight((result, match) => {
    const start = match.index!
    return result.slice(0, start) + ' '.repeat(match[0].length) + result.slice(start + match[0].length)
  }, value)
  const onlyFileBans = unmatched.every(match =>
    /^(?:do\s+not|don't|never|must\s+not|should\s+not)\s+(?:write|edit|modify|update|delete|overwrite)\s+(?:any\s+)?files?\s*(?=[.!?;。；\n]|$)/iu
      .test(resources.slice(match.index!)))
  return { actionsText: blankRanges(masked), resourcesText: blankRanges(resources), targets,
    hasNegated: starts.length > 0, unresolved: unmatched.length > 0, onlyFileBans }
}

function negatedResource(match: RegExpMatchArray): string {
  const quoted = match[1] ?? match[2] ?? match[3]
  if (quoted !== undefined) return quoted
  const value = match[0]
  return /(?:^|\/)\.{1,2}$/u.test(value) ? value : value.replace(/\.$/u, '')
}
