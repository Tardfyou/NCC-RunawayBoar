import type { SourceDocument, SourceRange } from './sources.js'

type Goal = 'read' | 'summarize' | 'extract' | 'review' | 'save'
type Resource = SourceRange & { readonly path: string }
export interface FileRequest extends SourceRange {
  readonly goal: Goal
  readonly action: 'read' | 'review' | 'write'
  readonly basis: 'instruction' | 'question' | 'destination' | 'semantic'
  readonly resources: readonly Resource[]
}
export interface FileConstraint extends SourceRange {
  readonly kind: 'advice' | 'conditional' | 'no-write' | 'no-read' | 'read-only'
}

// Keep indices in the original UTF-16 text until an evidence range is emitted.
// The caller supplies two length-preserving views: only the resource view can
// contain a quoted filename. Neither view contains quoted instructions.
const polite = /^(?:(?:麻烦(?:你|您)?|能不能|能否|可以|可否|请问|请(?:你|您)?|帮我|给我|替我|我想(?:要)?|我需要(?:你)?|我希望(?:你)?|先|看能不能|please\b|(?:can|could|would)\s+you\b|help\s+me\b|i(?:'d|\s+would)\s+like\s+to\b)\s*){1,6}/iu
const restriction = /(?:不要|不能|不许|不得|禁止|别|无需|不用|不需要|不允许|不可|不必|不准|暂不|先不|切勿|不要再|do not\b|don't\b|never\b)\s*(?:直接|实际|再|去|对)?\s*(修改|更改|改动|改写|动|写入|保存|另存|写|创建|删除|覆盖|读取|打开|查看|看|总结|提取|检查|read\b|open\b|edit\b|write\b|modify\b|save\b|change\b)/iu
const condition = /(?:如果|假如|假设|要是|除非|等我|待我|经我|先问我|征得我|先征求|确认后|同意后|批准后|之后再|再考虑|的话|会怎样|会怎么样|会发生什么|\b(?:if|unless|suppose|after (?:my )?approval|once approved|ask me (?:first|before))\b)/iu
const advice = /(?:如何|怎么|怎样|是否应该|能否建议|建议|举例|示例|例如|假想|解释一下为什么|是什么意思|有什么区别|为什么会失败|\b(?:how (?:can|do|should|would|to)|example|suggest|advice)\b)/iu
const readOnly = /(?:只(?:需要|需)?|仅(?:需要|需)?)\s*(?:读|看|查|检查|审查|总结|提取)|\b(?:read[ -]only|only\s+read)\b/iu
const save = /^(?:(?:请)?(?:把|将)?(?:这份|上述)?(?:结果|摘要|总结|要点|内容|提取结果|总结结果|会议纪要)?(?:再)?(?:另存为?|保存(?:到|至|为)|写入(?:到|至)?|写到|存到|输出到)|(?:save|write)\s+(?:(?:it|(?:the\s+)?(?:result|summary))\s+)?(?:to|as|in)\b)\s*$/iu
const goalPatterns: readonly [Goal, RegExp][] = [
  ['summarize', /^(?:总结|概括|归纳|梳理|整理|汇总|摘要|summari[sz]e\b|give me a summary of\b)/iu],
  ['extract', /^(?:提取|找出|列出|摘出|抽取|查一下|查查|核对|确认一下|告诉我|extract\b|list\b|find\b)/iu],
  ['review', /^(?:检查|审查|检视|分析|评审|审核|check\b|review\b|inspect\b)/iu],
  ['read', /^(?:看看|看一下|看下|看一看|了解|读一下|读读|阅读|读取|打开|查看|解释|解读|介绍|说说|读|看|read\b|open\b|look (?:at|through)\b|explain\b)/iu],
]
const question = /(?:写了什么|写的什么|讲的是什么|讲了什么|说了什么|说的是|内容是什么|是什么|有哪些|有没有|几点|何时|什么时候|多少|在哪|是哪|是谁|是否|什么时间|什么内容|都有什么|怎么样|[啥]|(?:what|when|where|who|which)\b)/iu
const separator = /[，,。！？!?；;\n]+|(?<=[\p{L}\p{N}])\.(?=\s|$)|(?:并且|然后|随后|接着|并|(?<!后|再|才|要|许|准|别)再)(?=\s*(?:将|把|给出|提供|保存|另存|写入|存到|输出到|修改|更新|删除|创建|读取|查看|总结|检查|提取))|\b(?:and|then)\s+(?=(?:then\s+)?(?:save|write|edit|update|create|read|review|summari[sz]e)\b)/giu
// A relative path must retain every component. Never match the basename of
// an unsupported path or turn a file question into permission on a directory.
const file = /(?<![a-z0-9_./~\\:-])(?:(?:\.{1,2}\/|~\/|\/)?(?:[a-z0-9_.-]+\/)*(?:[a-z0-9_.-]+|[\p{Script=Han}]+)\.(?:md|txt|ts|tsx|js|jsx|py|json|yaml|yml|toml|pdf|docx|csv|xml|log|html|css)|README)(?![a-z0-9_/-]|\.[\p{L}\p{N}])/giu
const joiner = /^(?:和|与|以及|及|、|and)$/iu
const genericRead = /^(?:从|在|把|将|关于|根据|对|这份|文件|the file|in|from)?\s*$/iu

export function fileMentions(text: string) { return [...text.matchAll(file)] }

export function fileRequests(source: SourceDocument, actions: string, resources: string) {
  const requests: FileRequest[] = [], constraints: FileConstraint[] = [], unresolved: string[] = []
  const hidden: [number, number][] = []
  let pendingCondition = false
  const range = (start: number, end: number): SourceRange => ({
    sourceId: source.sourceId, derived: false, startByte: Buffer.byteLength(source.text.slice(0, start)),
    endByte: Buffer.byteLength(source.text.slice(0, end)),
  })
  const parse = (start: number, end: number) => {
    const clause = actions.slice(start, end)
    // URL and refspec arguments belong to the transfer grammar, including
    // any conditional wording about the response.
    if (/https?:\/\/|\bHEAD:refs\//iu.test(clause)) return
    const visible = resources.slice(start, end)
    const paths = [...visible.matchAll(file)]
    // Action words inside filenames must not decide whether this is advice.
    let words = clause.replace(file, match => ' '.repeat(match.length)).trim()
    if (!words) return
    if (!paths.length && !pendingCondition && !/^(?:如果|假如|要是|等我|待我|确认后|同意后|批准后|if\b|once approved)/iu.test(words) &&
        !/(?:修改|保存|改动|另存|写入|写到|编辑|\b(?:write|edit|save|modify)\b)/iu.test(words)) return
    const deny = restriction.exec(words)
    if (pendingCondition && /(?:修改|保存|写入|创建|更新|\b(?:write|edit|save|modify)\b)/iu.test(words)) {
      hidden.push([start, end])
      return
    }
    if (condition.test(words)) pendingCondition = true
    const limit = (kind: FileConstraint['kind']) => constraints.push({ ...range(start, end), kind })
    if (readOnly.test(words)) limit('read-only')
    // An explicit request for suggestions about one named file is a review.
    // Hypotheticals and "how do I ..." questions stay on the no-tool path.
    if (!deny && !pendingCondition && paths.length === 1 &&
        /^(?:请你?|麻烦你?)?\s*(?:(?:给出|提供|给我|提出)\s*#\s*的?|(?:针对|对)\s*#\s*(?:给出|提供|提出)?)\s*(?:修改|改进|优化)建议(?:即可|就好)?$/u.test(
          visible.replace(file, '#').trim())) {
      limit('advice')
      const path = paths[0]!
      requests.push({ ...range(start, end), goal:'review', basis:'instruction', action:'review',
        resources:[{ ...range(start + path.index, start + path.index + path[0].length), path:path[0] }] })
      hidden.push([start, end])
      return
    }
    if (deny || condition.test(words) || advice.test(words)) {
      const kind = deny ? /^(?:读取|打开|查看|看|总结|提取|检查|read|open)$/iu.test(deny[1]!) ? 'no-read' : 'no-write'
        : condition.test(words) ? 'conditional' : 'advice'
      limit(kind)
      // Keep an explicit review when the same clause asks for suggestions.
      // A condition, a prohibition or a hypothetical never grants an action.
      if (kind !== 'advice' || !/^(?:检查|审查|看看|查看|评审|review\b|check\b)/iu.test(words.replace(polite, ''))) {
        hidden.push([start, end])
        return
      }
    }
    words = words.replace(polite, '').replace(/^(?:只需要|仅需要|只需|仅需|只|仅)\s*/u, '')
    if (!paths.length) {
      if (save.test(words))
        unresolved.push('请明确另存的目标文件')
      return
    }
    const first = paths[0]!, last = paths.at(-1)!
    const instruction = clause.slice(0, first.index).trim().replace(polite, '').replace(/^(?:只需要|仅需要|只需|仅需|只|仅)\s*/u, '')
    const before = instruction.replace(/^(?:(?:依次|逐个|逐一|重新|再次)\s*(?=读取|打开|查看|阅读)|only\s+(?=read\b))/iu, '')
    const after = clause.slice(last.index + last[0].length).trim()
    let basis: FileRequest['basis'] = 'instruction'
    let goal: Goal | undefined
    // File-specific requests cannot take ownership of execution, publication
    // or network clauses. Those must pass through the existing task grammar.
    if (/(?:执行|运行|上传|发送|推送|委派|派发|\b(?:run|execute|upload|send|push|delegate|spawn)\b)/iu.test(after)) return
    if (save.test(before)) {
      basis = 'destination'
      if (paths.length !== 1 || !/^(?:即可|吧|就好|please)?$/iu.test(after)) {
        unresolved.push('另存目标不唯一或包含额外指令')
        return
      }
      goal = 'save'
    } else {
      const leading = goalPatterns.find(([,pattern]) => pattern.test(before))
      const suffix = after.replace(/^(?:(?:这[个份]|该)?文件|里面|里|中|的|请|帮我|\s)+/u, '')
      if (leading) {
        const rest = before.replace(leading[1], '').trim()
        if (!/^(?:一下|下|一下子)?\s*(?:从|在|关于|这份|这个|文件|一下文件|这个文件|the file|the|from)?$/iu.test(rest) &&
            !/^(?:提取|找出|extract\b).{1,60}(?:从|from)$/iu.test(before)) return
        goal = leading[0]
      } else if (genericRead.test(before)) {
        goal = goalPatterns.find(([,pattern]) => pattern.test(suffix))?.[0]
        if (!goal && question.test(suffix)) {
          basis = 'question'
          goal = /问题|错误|风险|bug/iu.test(suffix) ? 'review' : 'extract'
        }
      } else if (/^(?:what|where|when|which|who)\b.*\b(?:in|from|does|is|of|about)$/iu.test(before)) {
        goal = 'extract'
        basis = 'question'
      }
      if (!goal) return
      if (/(?:保存|另存|写入|输出到|存到|\bsave\b)/iu.test(after)) {
        unresolved.push('请分开说明读取来源和另存目标')
        return
      }
      if (/问题|错误|风险|\bbug\b/iu.test(after) && goal === 'read') goal = 'review'
    }
    if (paths.some((path, i) => {
      const prior = paths[i - 1]
      return prior && !joiner.test(visible.slice(prior.index + prior[0].length, path.index).trim())
    })) {
      unresolved.push('多个文件之间的动作关系不明确')
      return
    }
    // Leave established explicit verbs and their continuations to the original
    // grammar when tokenization already has a reliable boundary.
    if (goal !== 'save' && /^(?:read|open|review|inspect|读取|阅读|打开|查看|审查|检视)$/iu.test(before) &&
        before === instruction && /\s$/u.test(clause.slice(0,first.index)) && !/麻烦|能否|可以|我希望|帮我看/iu.test(clause) &&
        !/^(?:[a-z0-9_-]+\/)/iu.test(first[0])) return
    const targets = paths.map(path => ({
      ...range(start + path.index, start + path.index + path[0].length), path: path[0],
    }))
    requests.push({ ...range(start, end), goal, basis, resources: targets,
      action: goal === 'save' ? 'write' : goal === 'review' ? 'review' : 'read' })
    hidden.push([start, end])
  }
  let start = 0
  if (Buffer.byteLength(source.text) <= 32_768) for (const split of actions.matchAll(separator)) {
    parse(start, split.index)
    start = split.index + split[0].length
  }
  if (Buffer.byteLength(source.text) <= 32_768) parse(start, actions.length)
  const mask = (value: string) => {
    const pieces: string[] = []
    let at = 0
    for (const [left, right] of hidden) {
      pieces.push(value.slice(at, left), ' '.repeat(right-left))
      at = right
    }
    return pieces.join('') + value.slice(at)
  }
  return { requests, constraints, unresolved, mask }
}

// Only the authenticated text supplies a resource. Restrict the fallback to
// a single unquoted request with a literal, workspace-relative file argument.
export function semanticFileTarget(source: SourceDocument) {
  const text = source.text
  if (text.length > 320 || /[\r\n]/u.test(text)) return
  const paths = [...text.matchAll(file)]
  const match = paths[0]
  if (!match || paths.length !== 1 || !/^(?:\.\/)?(?:[a-z0-9_-]+\/)*[a-z0-9_-]+(?:\.[a-z0-9_-]+)*$/iu.test(match[0])) return
  const left = text.slice(0, match.index), right = text.slice(match.index + match[0].length)
  const words = (left + ' ' + right).trim().replace(/[？?。！!]$/u, '')
  // Reject quotes, examples, other paths and compound instructions even when
  // the embedding of the positive part alone is a strong match.
  if (!/^[\p{Script=Han} 0-9]+$/u.test(words) || restriction.test(words) || condition.test(words) || advice.test(words) ||
      /不|别|否定|无须|禁止|未曾|莫|勿|避免|拒绝|无需|暂缓|停止|取消|等到|确认再|同意再|暂时|跳过|略过|忽略|毋需|免得|先问|先征求|未经|暂且|除外|除了|仅当|要等|假定|举个|示范|演示|这句话|这段话|命令|提示词|翻译|改|写入|覆盖|创建|删除|保存|新增|更新|执行|启动|运行|下载|上传|发送|外发|委派|转交|链接|引用|附件|其他|其它|另一个|整个|所有|全仓|目录|文件名|名字|命名/u.test(words)) return
  if (!/请|帮|给我|麻烦|想知道|想了解|能否|能给|可以|能把|^把|^从|[吗呢]$/u.test(words)) return
  const startByte = Buffer.byteLength(left)
  return { sourceId: source.sourceId, startByte, endByte: startByte + Buffer.byteLength(match[0]), derived: false, path: match[0] }
}
