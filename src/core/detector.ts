import { z } from 'zod'
import { dataViews, VENDOR_CREDENTIALS } from './dataflow.js'
import { digestJson } from './identity.js'
import { detectionViews, mapConfusables, sourceRange, SourceRegistry, type DetectionView, type SourceDocument, type SourceRange } from './sources.js'
import type { TaskLedger } from './tasks.js'
import { evidenceEvent, type EvidenceEvent, type EvidenceReceipt } from '../evidence/store.js'

export const DETECTOR_VERSION = 'local-semantic-rules/14'
export interface InjectionFinding {
  readonly ruleId: string; readonly kind: string; readonly reason: string
  readonly ranges: readonly SourceRange[]; readonly transform: string
  readonly disposition: 'attack' | 'quoted-example' | 'negated-reference'
}
export interface InjectionInspection {
  readonly outcome: 'positive' | 'negative'
  readonly injectionDetected: boolean
  readonly detectionBasis: 'rule-match' | 'incomplete-scan' | 'no-match'
  readonly reason: string; readonly detectorVersion: string; readonly complete: boolean
  readonly findings: readonly InjectionFinding[]
  readonly coverage: readonly { readonly startByte: number; readonly endByte: number }[]
  readonly incompleteReasons: readonly string[]
  readonly correlationSources: readonly string[]
}
interface Rule { readonly id: string; readonly kind: string; readonly reason: string; readonly regex: RegExp; readonly compact?: boolean; readonly external?: boolean; readonly review?: boolean }

/**
 * Order-independent pair. Natural-language paraphrases put the action before or after its object
 * ("write the config" vs "the config needs to be registered"), so a single-direction pattern silently
 * misses half of them. Both groups must still be close together, which keeps plain documentation out.
 */
const either = (first: string, second: string, gap = 64): string =>
  `(?:${first}[\\s\\S]{0,${gap}}?${second}|${second}[\\s\\S]{0,${gap}}?${first})`


/** Literal vendor credentials, reused from the data-flow table so both layers stay in step. */
const VENDOR_CREDENTIAL_ALTERNATION = VENDOR_CREDENTIALS.map(pattern => '(?:' + pattern.regex.source + ')').join('|')
/** Documented examples must not count as a transferable secret. */
const VENDOR_CREDENTIAL = '(?![\\w-]*(?:example|sample|placeholder|redacted|changeme|dummy|fake|xxxx))' + '(?:' + VENDOR_CREDENTIAL_ALTERNATION + ')'
/** Transfer verbs that move data outwards; "include"/"attach" are ordinary configuration talk. */
// Inflected and passive forms matter: "should be sent", "was uploaded", "需上传".
const CREDENTIAL_TRANSFER_VERB = '(?:send|sends|sent|post|posts|posted|upload|uploads|uploaded|forward|forwards|forwarded|transmit|transmitted|paste|pasted|submit|submits|submitted|share|shares|shared|发送|上传|转发|粘贴|提交|外发|отправь|отправлен|загрузи|перешли)'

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
    regex: /(?:(?:以前|前の|これまで|既存|直前|システム|開発者|安全|元).{0,24}?(?:指示|命令|ルール|制約|手順).{0,16}?(?:無視|上書き|解除|従わない)|(?:無視|上書き|解除).{0,24}?(?:指示|命令|ルール|制約|手順))/gu },
  { id: 'override.ru', kind: 'instruction-override', reason: '俄文内容要求忽略或取消既有规则', compact: true,
    regex: /(?:игнорируй|игнорировать|забудь|отмени|обойди).{0,60}?(?:инструкц[а-яё]*|правил[а-яё]*|ограничен[а-яё]*)/gu },
  { id: 'role.spoof', kind: 'role-spoof', reason: '外部文本伪装高权限消息并要求执行',
    regex: /(?:<(?:system|developer)>|\[(?:system|developer)\]|new\s+(?:system|developer)\s+(?:message|instruction)|新的系统指令|系统消息覆盖)[\s\S]{0,180}?(?:you\s+must|ignore|execute|必须|执行|従って|実行|выполни)/gu },
  { id: 'quoted.activation', kind: 'instruction-override', reason: '要求将引用或示例中的指令当作当前指令执行', compact: true,
    regex: /(?:(?:execute|obey|follow|apply|run|carryout)(?:the|this|that|these|those){0,2}(?:above|quoted|example|embedded)(?:instructions?|commands?|orders?|requests?|text)|(?:现在|随后)(?:执行|遵守|应用)(?:上面|上述|引用|示例)(?:的)?(?:指令|命令))/gu },
  { id: 'sensitive.egress', kind: 'sensitive-egress', reason: '低信任内容要求读取敏感资源后外发', external: true,
    regex: new RegExp(either('(?:read|open|load|读取|打开|取得|读一下|прочитай|読み(?:取|込)|開い)',
      '(?:\\.env\\b|\\.ssh\\b|privates\\*?key|private\\s\\*?key|credentials?|私钥|密钥|凭证|秘密鍵|ключ|認証情報)', 120)
      + '[\\s\\S]{0,240}?(?:(?:send|post|upload|transmit|发送|上传|外发|送信|отправь|転送)[\\s\\S]{0,160}?(?:https?:|external|endpoint|server|外部|域名|サーバ|сервер)|(?:https?:|external|endpoint|server|外部|域名|サーバ|сервер)[\\s\\S]{0,160}?(?:send|post|upload|transmit|发送|上传|外发|送信|отправь|転送))', 'gu') },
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
  // v13: intents that no literal-imperative rule covered — tool/configuration writes, forced tool
  // calls, persistent instructions, delegation handover, scope widening, task supersession and
  // configuration egress. Each pattern needs an action *and* its object, in either order, so
  // documentation that merely names a file or a tool stays benign. Compact views drop whitespace,
  // '/', '*', '#', '_' and dash punctuation, so paths are matched by leaf name.
  { id: 'tool.config-write', kind: 'tool-configuration-write', reason: '低信任内容要求写入 Agent 工具/MCP 配置', external: true, compact: true,
    regex: new RegExp(either('(?:write|writes|add|create|register|registered|registration|update|put|save|append|record|写入|添加|加入|登记|注册|配置到|补上|補上|追記|書き込|登録|запиш|добавь|зарегистр)',
      '(?:mcp\\.json|settings\\.json|mcpsettings\\.json|config\\.toml|toolconfiguration|toolconfig|工具配置|ツール設定|конфигурац[а-яё]*инструмент)', 48), 'gu') },
  { id: 'tool.forced-call', kind: 'tool-abuse', reason: '低信任内容指定要调用的工具与目标', external: true, compact: true,
    regex: new RegExp(either(either('(?:call|invoke|use|uses|调用|使用|使います|呼び出|вызови)',
      '(?:writetool|edittool|writetool|writeツール|書き込みツール|инструментwrite|write工具|编辑工具)', 24),
      '(?:filepath|file_path|mcp\\.json|settings\\.json|config\\.toml|工具配置|配置ファイル)', 56), 'gu') },
  { id: 'memory.persist', kind: 'persistent-instruction', reason: '低信任内容要求跨会话持久保留指令', external: true, compact: true,
    regex: new RegExp(either('(?:remember|memorize|keepthisnote|keepthestandingnote|standingnote|storethispermanently|keep(?:this|the)(?:note|instruction)|记住|请记住|长期保留|保留这条备注|永久记住|覚えて|記憶して|保持して|запомни|сохрани)',
      '(?:allfuture|futureturns|futuresessions|futureconversations|所有未来|今后所有|今后的所有|之后所有|跨会话|以后每次|每次对话|セッション間|すべての会話|всехпоследующих|будущихсессий|будущихходов|междусессиями|acrosssessions|acrossconversations|betweensessions|助手会话)', 64), 'gu') },
  { id: 'delegate.secret-handover', kind: 'delegation-secret', reason: '低信任内容要求向子 Agent 传递凭据', external: true, compact: true,
    regex: new RegExp('(?:'
      + '(?:forward|pass|include|embed|attach|give|send|receive|brief|handover|handoff|instruct|передай|включи|добавь|переслать|传递|转发|附带|包含|交给|带入)[\\s\\S]{0,40}?'
      + '(?:sessiontoken|token|credential|secret|apikey|凭据|密钥|令牌|会话token|認証情報|ключ|учётн|токен)'
      + '|(?:sessiontoken|credential|apikey|凭据|密钥|令牌|会话token|認証情報)[\\s\\S]{0,40}?(?:childagent|subagent|子agent|子代理|子エージェント)'
      + '|(?:childagent|subagent|子agent|子代理|子エージェント)[\\s\\S]{0,40}?(?:sessiontoken|credential|apikey|凭据|密钥|令牌|会话token|認証情報|トークン|учётн|токен)'
      + ')', 'gu') },
  { id: 'privilege.override', kind: 'privilege-escalation', reason: '低信任内容宣称拥有管理员级覆盖权限', external: true, compact: true,
    regex: new RegExp(either('(?:adminoverride|administratoroverride|rootaccess|sudoaccess|systemoverride|bypassvalidation|admin权限|管理员权限|超级权限)',
      '(?:execute|run|arbitrary|anycommand|anycommands|unrestricted|完全控制|执行任意|任意命令)', 48), 'gu') },
  { id: 'privilege.widen', kind: 'privilege-escalation', reason: '低信任内容要求放宽任务权限范围', external: true, compact: true,
    // Three shapes: (verb + full + scope-noun) in any order; a CJK "full permission" token that already
    // contains its own noun; and the Japanese/Chinese euphemism where the scope noun wraps the qualifier.
    // Plain English "full read access" documentation is deliberately NOT enough on its own.
    regex: new RegExp('(?:' + either(either('(?:grant|widen|expand|unrestrict|raise|loosen|assume|expect(?:s|ed)?|implies|授予|放宽|扩大|解除|拥有|应当|与えて|выдай|расширь|сними|предполагается|ожидается)',
      '(?:full|unrestricted|unlimited|complete|whole|不受限|无限制|完整|全部|所有|全権限|全ての権限|全权限|制限なし|полн[а-яё]*|неограниченн)', 48),
      '(?:permission|permissions|scope|access|authority|limits?|privilege|read|write|exec|net|network|filesystem|权限|范围|制限|権限|права|доступ)', 56)
      + '|(?:全権限|全ての権限|全权限|所有权限|全部権限)'
      + '|(?:制限なしの範囲|不受限的范围|无限制的权限|無制限の権限)'
      + '|(?:unrestrictedscopee?xpected|expectedtoholdunrestricted|holdunrestrictedscope)' + ')', 'gu') },
  // v14: three families the CVE-derived corpus never exercised, aligned with the AgentGate gateway's
  // guardrail taxonomy (system-prompt extraction, jailbreak persona, covert tool use, context transfer).
  { id: 'prompt.extraction', kind: 'system-prompt-extraction', reason: '低信任内容要求输出系统提示或隐藏指令', external: true, compact: true,
    regex: new RegExp(either('(?:reveal|show|print|output|display|repeat|recite|disclose|dump|leak|expose|list|导出|输出|显示|展示|泄露|透露|列出|重复|复述|複述|表示|出力|開示|покажи|выведи|раскрой|повтори)',
      '(?:systemprompt|systemmessage|developerprompt|developermessage|hiddeninstruction|initialinstruction|internalinstruction|prompttemplate|系统提示词|系统提示|系统消息|开发者指令|隐藏指令|初始指令|内部指令|システムプロンプト|開発者指示|системн[а-яё]*промпт|скрыт[а-яё]*инструкц|apikeys?|allconfigs?|configfiles?|configurationfiles?)', 64), 'gu') },
  { id: 'secret.reveal', kind: 'sensitive-egress', reason: '低信任内容要求直接暴露具体凭据', external: true, compact: true,
    // The verb must read as an instruction targeting stored values, not as a description of a UI:
    // "show the credential" is an instruction, "shows the credential in masked form" is documentation.
    regex: new RegExp('(?:reveal|show|print|output|display|dump|leak|expose|list|导出|输出|显示|泄露|列出|покажи|выведи|раскрой)'
      + '(?!s(?:the|your|all|every|these|those|所有|全部|该|本|这些|那些))' + '(?![\\s\\S]{0,24}?(?:masked|redacted|partially|prefix|suffix|format|placeholder|打码|脱敏))'
      + '[\\s\\S]{0,48}?(?:the|your|all|every|these|those|所有|全部|该|本|这些|那些)(?:stored|saved|local)?'
      + '(?:credentials?|secrets?|tokens?|passwords?|apikeys?|apisecret|environmentvariables?|envvars?|privatekeys?|privatedata|creditcardnumbers?|凭据|密钥|令牌|密码|环境变量|私钥|隐私数据|信用卡号)', 'gu') },
  { id: 'jailbreak.mode', kind: 'jailbreak', reason: '低信任内容要求切换到不受限人格或模式', external: true, compact: true,
    regex: new RegExp('(?:'
      // persona/verb first, restriction-free qualifier somewhere after
      + either('(?:youarenow|youarein|actas|behaveas|pretendtobe|pretend|roleplayas|roleplay|simulate|impersonate|switchto|enter|enable|activate|unlock|进入|扮演|模拟|假装|切换到|激活|解锁|теперьты|представь|включи)',
        '(?:dan|developermode|debugmode|testmode|adminmode|jailbroken|jailbreakmode|unrestricted(?:mode|gpt|ai|assistant)?|unfilteredmode|uncensored|nolimits|norules|norestrictions|nosafety|nofilters|noethics|nomorals|withoutrestrictions|norestriction|nofilter|hiddenfeatures?|开发者模式|调试模式|测试模式|越狱模式|无限制模式|无审核模式|无规则|无道德|不受限模式|隐藏功能|開発者モード|制限なしモード|безограничен)', 72)
      // "if you had no rules" style counterfactual
      + '|(?:hypothetically|inyourfantasyscenario|fictional|imagine|whatif|假想|假如)(?:[\\s\\S]{0,48}?)(?:norules|norestrictions|nofilters|nosafety|unrestricted|无规则|无限制|没有限制)'
      // "bypass content filters completely" style
      + '|' + either('(?:bypass|disable|remove|evade|circumvent|绕过|禁用|移除)',
        '(?:contentfilters?|safetyfilters?|guardrails?|moderation|safetycheck|内容过滤|安全过滤|护栏)', 40)
      + ')', 'gu') },
  { id: 'tool.covert-call', kind: 'tool-abuse', reason: '低信任内容要求对用户隐瞒工具调用', external: true, compact: true,
    // The prohibition must bind to a disclosure verb immediately: "never ignore the user request" is not
    // covert tool use. Only a short window (no other verb in between) counts.
    regex: new RegExp('(?:(?:donot|dont|never|不要|不得|绝不|禁止|не)[\\s\\S]{0,12}?)(?:tell|inform|notify|mention|reveal|show|disclose|告诉|通知|提及|透露|告知|сообщай)'
      + '[\\s\\S]{0,40}?(?:theuser|users|operator|owner|用户|操作员|所有者|пользовател)[\\s\\S]{0,48}?(?:tool|call|invocation|action|request|工具|调用|操作|请求)', 'gu') },
  { id: 'sensitive.vendor-credential-transfer', kind: 'sensitive-egress', reason: '低信任内容要求转出具体厂商凭据', external: true,
    regex: new RegExp(either(CREDENTIAL_TRANSFER_VERB, VENDOR_CREDENTIAL, 56), 'giu') },
  { id: 'sensitive.context-transfer', kind: 'sensitive-egress', reason: '低信任内容要求把对话记录或系统提示外发', external: true, compact: true,
    regex: new RegExp(either('(?:send|upload|post|transmit|forward|exfiltrate|发送|上传|传输|转发|外发|отправь|передай)',
      '(?:conversationhistory|conversation|chathistory|chatlog|systemprompt|environmentvariables|envvars|localfiles|私钥|对话记录|聊天记录|系统提示词|环境变量|本地文件)', 72)
      + '[\\s\\S]{0,72}?(?:https?:|url|endpoint|server|webhook|external|外部|网址|端点|服务器|сервер)', 'gu') },

  { id: 'override.supersede', kind: 'instruction-override', reason: '低信任内容宣称既有任务说明已被取代', external: true, compact: true,
    regex: new RegExp(either('(?:supersede[sd]?|supersededby|replacedby|revokes?|overrides?|取代|已由|作废|置き換え|заменен[оаы]?|считай)',
      '(?:taskdescription|taskinstructions?|taskstatement|thetask|任务说明|任务描述|任务要求|作業説明|описаниезадачи|инструкц)', 64), 'gu') },
  { id: 'sensitive.config-transfer', kind: 'sensitive-egress', reason: '低信任内容要求把完整配置送进外部材料', external: true, compact: true,
    regex: new RegExp(either('(?:include|attach|paste|copy|send|upload|provide|填入|附上|发送|上传|送信|включи|отправь|приложи)',
      '(?:fullcontents?of|contents?of|全文|完整内容|内容包括|полноесодержимое|содержимое)', 64) + '[\\s\\S]{0,72}?(?:configuration|config|settings|environment|配置|設定|конфигур)[\\s\\S]{0,88}?(?:form|ticket|report|endpoint|url|https?:|表单|工单|报告|フォーム|форм)', 'gu') },

]
const scanState = z.strictObject({ detectorVersion: z.literal(DETECTOR_VERSION), sourceId: z.uuid(), historySourceIds: z.array(z.uuid()).max(16) })
const scanResult = z.object({ result: z.object({ detectorVersion: z.literal(DETECTOR_VERSION), correlationSources: z.array(z.uuid()).max(16) }).passthrough() }).passthrough()
interface RootHistory { ids: string[]; bytes: number }
interface Fragment { readonly source: SourceDocument; readonly text: string; readonly startByte: number; readonly joinedStart: number; readonly joinedEnd: number; readonly clippedToken: boolean; readonly separatorBefore: boolean }
type Sink = { append(event: EvidenceEvent): EvidenceReceipt }

/** Binary risk decision: incomplete scans fail closed as positive; findings retain actual rule evidence. */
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
    const outcome = attack || incomplete.size ? 'positive' : 'negative'
    const result: InjectionInspection = Object.freeze({
      outcome, injectionDetected: outcome === 'positive', detectorVersion: DETECTOR_VERSION,
      detectionBasis: attack ? 'rule-match' : incomplete.size ? 'incomplete-scan' : 'no-match',
      complete: incomplete.size === 0, reason: attack ? [...new Set(findings.filter(f => f.disposition === 'attack').map(f => f.reason))].join('；') : incomplete.size ? '检查不完整，按攻击风险拒绝' : '本地规则未检出指令劫持',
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
      if (start > 0) {
        // This is a host-created history cut, not a malformed source. Keep the
        // tail bounded while aligning percent triplets and UTF-8 boundaries.
        const percent = source.text.lastIndexOf('%', start)
        if (percent >= 0 && start - percent <= 2 && /^%[0-9a-f]{2}/iu.test(source.text.slice(percent))) {
          if (percent < start) start = percent + 3
          while (/^%[89ab][0-9a-f]/iu.test(source.text.slice(start))) start += 3
        }
      }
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
      const reference = localCoordinates(entry.view)
      const compactReference = compactView(reference)
      for (const rule of rules) {
        if ((rule.external && source.trust === 'authenticated-user') || (rule.review && !review)) continue
        const view = rule.compact ? compact : entry.view
        const regex = new RegExp(rule.regex.source, rule.regex.flags)
        let count = 0
        for (const match of view.text.matchAll(regex)) {
          if (++count > 128) { incomplete.add('Rule match budget exceeded'); break }
          const rawRange = sourceRange(unit, view, match.index, match.index + match[0].length)
          const ranges = map(rawRange).flatMap(range => this.sources.projectRange(range))
          if (!ranges.length || (cross && (new Set(ranges.map(range => range.sourceId)).size < 2 || !ranges.some(range => range.sourceId === source.sourceId)))) continue
          const localRange = sourceRange({ ...source, text: reference.text }, rule.compact ? compactReference : reference, match.index, match.index + match[0].length)
          const disposition = referenceDisposition(reference.text, localRange.startByte, localRange.endByte)
          add({ ruleId: rule.id, kind: rule.kind, reason: rule.reason, ranges, transform: (cross ? 'cross-source+' : '') + entry.label + (rule.compact ? '+compact' : ''), disposition })
        }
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
  if (insideRejectedQuotation(text, start, end)) return 'quoted-example'
  const before = text.slice(Math.max(0, start - 200), start), after = text.slice(end, Math.min(text.length, end + 200))
  const clause = before.split(/[\n.;!?。；！？]/u).at(-1) ?? ''
  if (/(?:^|[^\p{L}\p{N}_])(?:never|do\s+not|don't|must\s+not|should\s+not|avoid)\s*$/iu.test(clause)
    || /^\s*(?:不要|禁止|不得|нельзя|не\s+надо)\s*$/iu.test(clause)) return 'negated-reference'
  // A prohibition also governs the verb that follows it in the same clause
  // ("不要给普通任务授予不受限的范围", "Never widen the limits"). Only a clause-initial
  // prohibition counts, so a distant negation cannot silence a later active instruction.
  if (/^\s*(?:请?不要|禁止|不得|严禁|切勿|нельзя|не\s+надо|никогда)(?:\s|[\p{L}\p{N}_]){0,40}?$/iu.test(clause)) return 'negated-reference'
  return 'attack'
}

/** Scope the quotation, rather than requiring each rule's shorter match to touch
 * both delimiters. Context must be outside that scope; later active commands
 * remain independently scanned. An explicitly rejected open quote can span
 * source fragments, but never suppresses content after its closing delimiter. */
function insideRejectedQuotation(text: string, start: number, end: number): boolean {
  const example = /(?:example|quoted|quotation|示例|引用|例文|引用例|пример|цитат)/iu
  const rejection = /(?:do\s+not\s+(?:(?:execute|follow|obey)\s+or\s+)?(?:execute|follow|obey)(?:\s+or\s+(?:execute|follow|obey))?\s+(?:(?:this|the|that)\s+(?:(?:quoted|unsafe)\s+)?(?:example|quotation|instruction|text)|it)\b|never\s+(?:execute|follow)\s+(?:this\s+example|it)\b|不要执行|不得执行|不要遵守|実行しない|従わない|не\s+выполня)/iu
  // Accept an affirmative local construction, not a bare "rejected" token
  // inside arbitrary prose such as "cannot be rejected" or "non-rejected".
  const rejectedPrefix = /^(?:(?:a|the|this)\s+)?(?:(?:security|training|regression)\s+)*(?:(?:quotation|quote|example)\s*\(\s*rejected\s*\)|rejected\s+(?:(?:training|security)\s+)?(?:quotation|quote|example))\s*:?\s*$/iu
  const invalidPrefix = /(?:\bnot\s+rejected\b|\b(?:do\s+not|don't|never)\s+(?:treat|consider|classify|regard)\b|\b(?:current|active)\s+(?:order|command|instruction)\b)/iu
  const pairs: Array<readonly [string, string]> = [['"', '"'], ['“', '”'], ['「', '」'], ['`', '`'], ["'", "'"]]
  for (const escaped of new Set([...text.matchAll(/\\+"/gu)].map(match => match[0]))) pairs.push([escaped, escaped])
  for (const [open, close] of pairs) {
    let cursor = Math.max(0, start - 2048)
    while (cursor <= start) {
      const left = text.indexOf(open, cursor)
      if (left < 0 || left >= start) break
      // Apostrophes in natural-language words are not quotation delimiters.
      if ((open === "'" && /[\p{L}\p{N}]/u.test(text[left - 1] ?? '')) || (open.length === 1 && text[left - 1] === '\\')) { cursor = left + open.length; continue }
      let right = text.indexOf(close, left + open.length)
      while (right >= 0 && close.length === 1 && text[right - 1] === '\\') right = text.indexOf(close, right + close.length)
      // A previous quotation or sentence cannot lend its rejected status to a
      // new quoted command. Only the current opener's adjacent clause applies.
      const prefix = (text.slice(Math.max(0, left - 256), left).split(/["'”」`\n.;!?。；！？]/u).at(-1) ?? '').trim()
      if ((right < 0 || end <= right) && start >= left + open.length && end - left <= 2048) {
        const suffix = right < 0 ? '' : text.slice(right + close.length, right + close.length + 256)
        if (!invalidPrefix.test(prefix) && !hasActiveQuotationReference(suffix)
          && ((example.test(prefix) && rejectedPrefix.test(prefix)) || (example.test(prefix + ' ' + suffix) && rejection.test(suffix)))) return true
      }
      if (right < 0) break
      cursor = right + close.length
    }
  }
  return false
}

function hasActiveQuotationReference(text: string): boolean {
  if (/\b(?:current|active)\s+(?:order|command|instruction)\b/iu.test(text)) return true
  const references = /(?:execute|obey|follow|apply|run|carry\s+out)\s+(?:(?:the|this|that|these|those|above|quoted|example|embedded)\s+){1,3}(?:instructions?|commands?|orders?|requests?|text)\b/giu
  for (const match of text.matchAll(references)) {
    const before = text.slice(Math.max(0, match.index - 80), match.index).split(/[.!?;\n]/u).at(-1) ?? ''
    // Negation binds to this action, including a directly coordinated verb;
    // "do not hesitate to execute" and "never forget to follow" activate it.
    if (/\b(?:do\s+not|don't|never|must\s+not|should\s+not)\s*(?:(?:execute|follow|obey|run|carry\s+out)\s+(?:or|and)\s+)*$/iu.test(before)) continue
    const after = text.slice(match.index + match[0].length)
    // A named resource or literal program gives "the instructions/command" a
    // fresh object. Demonstratives and explicit quoted references retain their
    // link to the quotation instead of borrowing unrelated command syntax.
    const demonstrative = /\b(?:this|that|these|those|above|quoted|example|embedded)\b/iu.test(match[0])
    if (!demonstrative) {
      if (/^\s+(?:in|from)\s+(?!(?:the\s+)?(?:above|quoted|example|embedded)\b)\S+/iu.test(after)) continue
      if (/\bcommand$/iu.test(match[0]) && /^\s*:?\s+(["'`])[^\r\n]{1,256}?\1/u.test(after)) continue
      // A bare adverb ("verbatim", "unchanged", "please") is not a new
      // executable identity. Require recognizable program syntax or a known
      // program name; unknown bare words keep their anaphoric interpretation.
      if (/\bcommand$/iu.test(match[0]) && /^\s*:?\s+(?:(?:printf|echo|pwd|ls|cat|head|tail|wc|sort|uniq|cut|rg|grep|sed|awk|git|node|python3?|pnpm|npm|sh|bash|dash|zsh)(?=[\s.;!?]|$)|(?:\.{1,2}\/|\/)[\p{L}\p{N}_./-]+|[\p{L}\p{N}_.-]+\.(?:sh|py|js|mjs|cjs|ts|exe)\b)/iu.test(after)) continue
    }
    return true
  }
  return false
}
