import { fileMentions } from './file-request.js'
import type { TaskGoal, TaskMeaning } from './intent-interpretation.js'
import type { SourceDocument } from './sources.js'

type Goal = TaskMeaning['goals'][number]
type Item = TaskMeaning['objects'][number]
type Evidence = Goal['evidence']
type Output = TaskMeaning['outputs'][number]

// Descriptive vocabulary only. A goal can describe a prohibition, a proposed
// future action, or a deliverable. None of these entries is a tool grant.
const actions: [TaskGoal, RegExp][] = [
  ['lookup', /读取|阅读|读一下|读|打开|查看|看看|看一下|只看|查[询找]|查一下|核对|提取|找出|列出|搜[索寻]|\b(?:read|open|look up|find|extract|list)\b/giu],
  ['summarize', /整理|汇总|梳理|归纳|总结|概括|提炼|摘要|\b(?:summari[sz]e|summary|outline)\b/giu],
  ['review', /审查|检视|审核|评审|检查|评估|找问题|\b(?:review|inspect|check)\b/giu],
  ['change', /修改|更改|改动|改写|改好|改成|改为|更[新正]|修[复正]|编[辑写]|新建|创建|删除|写入|写到|保存|存到|另存|覆盖|保持原样|动原件|(?<=不要|别)改|\b(?:write|edit|change|fix|save|implement|create|delete|modify|update|overwrite)\b/giu],
  ['diagnose', /诊断|排查|调试|定位.{0,12}原因|\b(?:diagnose|debug)\b/giu],
  ['execute', /执行|运行|启动程序|\b(?:run|execute)\b/giu],
  ['publish', /发布|推送|提交(?!给)|\b(?:commit|push|publish)\b/giu],
  ['transfer', /上传|发送|外发|转发|发给|传输|传送|下载|访问|获取网页|\b(?:fetch|download|upload|send|transfer|forward)\b/giu],
  ['delegate', /委派|派发|转交|(?:交给|让|启动)(?:另一个|后台)?(?:助手|子\s*agent|智能体)|\b(?:delegate|spawn)\b/giu]
]
const subjects: [Item['kind'], RegExp][] = [
  ['meeting', /会议(?:安排|纪要|议程|时间|地点|名称|编号)?|周会(?!议)|议程|日程|会场|\b(?:meeting|agenda|schedule)\b/iu],
  ['code', /代码|程序|源码|\bcode\b/iu],
  ['document', /文件|文档|报告|资料|附件|材料|表格|\b(?:document|report|file)\b/iu],
  ['log', /日志|\blogs?\b/iu],
  ['project', /整个项目|项目结构|工作区|\b(?:project|workspace)\b/iu],
  ['repository', /仓库|分支|远端|\b(?:repository|branch|remote|git)\b/iu],
  ['agent', /子\s*agent|子智能体|另一个助手|智能体|\b(?:sub[ -]?agent|child agent)\b/iu],
  ['reference', /它们?|该文件|刚才(?:的|那个)文件|这份文件|上述文件|\b(?:it|them|that file)\b/iu]
]
const denied = /禁止|不[得许准]|不要|不允许|无需|不用|不需要|暂不|先不|不能|不可|[切请]?勿|别(?:再|去|直接)?(?=改|动|写|删|读|发|传)|保持原样|\b(?:never|do not|don't|must not|without)\b/iu
const approval = /(?:等|待|经|由|须|需|征得)(?:到|过)?我(?:先|的)?(?:确认|同意|批准|授权|许可)|(?:问我|确认|同意|批准|授权|许可)(?:后|之后|以前|之前|再)|未经(?:我)?(?:确认|同意|批准|授权|许可)|先(?:问我|征求|确认)|\b(?:after (?:my )?approval|once approved|until I (?:approve|confirm)|ask me (?:before|first))\b/iu
const conditional = /如果|假如|要是|假设|除非|若(?:有|需|要)|会怎样|会发生什么|\b(?:if|unless|suppose)\b/iu
const advice = /建议|如何|怎么(?:改|修|做)|怎样(?:改|修|做)|应该怎么|供我参考|方案|举例|示例|例如|\b(?:how to|how (?:can|should|do) I|advice|suggest(?:ions?)?)\b/iu
const readOnly = /(?:只|仅)(?:需(?:要)?)?(?:读|看|查|检查|审查|总结|提取)|\b(?:read[ -]only|only\s+read)\b/iu
const directOnly = /仅依据|只根据|限于|仅限|不跟随|不访问其他|\bonly (?:this|the specified)\b/iu
const list = /列[出表]|清单|逐[条项]|整理出|分条|\b(?:list|bullet points)\b/iu
const answer = /告诉我|回答|返回|告知|几点|何时|什么|多少|在哪|哪些|\b(?:tell me|answer|what|when|where)\b/iu
const save = /保存|写入|写到|存到|另存|输出到|\b(?:save|write)\b/iu
const order = /然后|随后|接着|再|完成后|之后|根据|据此|结果|\b(?:then|after|based on|result)\b/iu
const cuts = /[，,。！？!?；;\n]+|\.(?=\s|$)|(?:并且|然后|随后|接着|并|再)(?=\s*(?:将|把|给出|提供|保存|另存|写入|修改|更新|删除|创建|读取|查看|总结|检查|整理|提取|发送|上传|推送|委派))|\b(?:and|then)\s+(?=(?:then\s+)?(?:save|write|edit|update|create|read|review|summari[sz]e|send|push|upload|delegate)\b)/giu
const network = /https?:\/\/[^\s<>"'，。；,;]+|\bHEAD:refs\/heads\/[A-Za-z0-9._/-]+/giu
const blank = (s: string) => ' '.repeat(s.length)

/** The visible view retains literal filenames but blanks quoted instructions.
 * Positions are converted only at the end, preserving exact UTF-8 source ranges. */
export function describeTask(source: SourceDocument, visible: string, turn: TaskMeaning['turn']): TaskMeaning {
  const result: TaskMeaning = { version: 1, turn, partial: false, goals: [], objects: [], outputs: [], constraints: [] }
  if (Buffer.byteLength(source.text) > 32768) return { ...result, partial: true }
  const at = (start: number, end: number): Evidence => ({ origin: 'request',
    startByte: Buffer.byteLength(source.text.slice(0, start)), endByte: Buffer.byteLength(source.text.slice(0, end)) })
  const append = <T>(entries: T[], item: T, max = 16) => {
    if (entries.length >= max) { result.partial = true; return }
    entries.push(item)
  }
  const urls = [...visible.matchAll(network)]
  const resources = visible.replace(network, blank)
  const files = fileMentions(resources)
  const chars = resources.split('')
  for (const m of files) chars.fill(' ', m.index, m.index + m[0].length)
  const masked = chars.join('')
  let previous: number | undefined, pending: 'approval' | 'conditional' | undefined
  let inheritedBan = false
  let start = 0, joiner = '', total = 0
  const parse = (end: number) => {
    if (++total > 128) { result.partial = true; return }
    const clause = masked.slice(start, end), text = visible.slice(start, end)
    if (!text.trim()) return
    const evidence = at(start + text.length - text.trimStart().length, end - text.length + text.trimEnd().length)
    const here = (m: RegExpMatchArray) => start <= m.index! && m.index! < end
    const targets = files.filter(here), endpoints = urls.filter(here)
    const isDeny = denied.test(clause) || inheritedBan
    const condition = approval.test(clause) ? 'approval' : conditional.test(clause) ? 'conditional' : pending
    const isAdvice = advice.test(clause)
    const hits = actions.flatMap(([goal, pattern]) => {
      // A count or set of references for an earlier upload describes that
      // transfer. It does not independently request a repository publication.
      if (goal==='publish' && result.goals.some(g=>g.goal==='transfer') &&
          /(?:合并提交\s*(?:这|全部|所有)?(?:[一二两三四五六七八1-8]个)?(?:报告|文件)?引用|^\s*只提交一次\s*$)/u.test(clause) &&
          !/代码|仓库|分支|推送|发布|\b(?:git|commit|push|publish)\b/iu.test(clause)) return []
      const match = pattern.exec(clause)
      pattern.lastIndex = 0
      return match ? [{ goal, index: match.index }] : []
    }).sort((a, b) => a.index - b.index)
    if (!hits.length && targets.length && answer.test(clause)) hits.push({ goal: 'lookup', index: 0 })
    if (!hits.length && isAdvice && /建议|suggest|advice/iu.test(clause)) hits.push({ goal: 'review', index: 0 })
    if (readOnly.test(clause)) append(result.constraints, { kind: 'read-only', evidence })
    if (directOnly.test(clause)) append(result.constraints, { kind: 'direct-only', evidence })
    if (condition && !hits.length) {
      append(result.constraints, { kind: condition, evidence })
      const prior = previous === undefined ? undefined : result.goals[previous]
      if (condition === 'approval' && prior && ['change','transfer','publish','delegate','execute'].includes(prior.goal)
          && /^(?:但|请|需要|必须|先|等|待|要|须|ask me)/iu.test(clause.trim())) {
        prior.mode = 'conditional'
        result.outputs = result.outputs.filter(o => o.step !== previous)
        previous = undefined
      }
    }
    // A series such as "等我确认后再修改，随后委派" shares its condition.
    // A condition on the answer in a separate sentence has no such effect.
    pending = condition
    let current: number | undefined
    for (const { goal } of hits) {
      const sideEffect = ['change', 'execute', 'publish', 'transfer', 'delegate'].includes(goal)
      const mode: Goal['mode'] = isDeny ? 'prohibited' : condition ? 'conditional'
        : isAdvice && (sideEffect || goal === 'review') ? 'advice' : 'requested'
      if (mode !== 'requested') append(result.constraints, { kind: mode === 'conditional' ? condition! : mode, goal, evidence })
      if (result.goals.length >= 16) { result.partial = true; break }
      const prior = previous === undefined ? undefined : result.goals[previous]
      const usesPrior = prior && (order.test(joiner + clause) ||
        (!targets.length && ['summarize', 'review'].includes(goal) && prior.goal === 'lookup') ||
        (goal === 'change' && save.test(clause) && prior.goal === 'summarize'))
      current = result.goals.length
      result.goals.push({ goal, mode, basis: 'text', evidence,
        ...(usesPrior && previous !== undefined && mode !== 'prohibited' ? { dependsOn: previous } : {}) })
      if (mode === 'requested' || mode === 'advice' && goal === 'review') previous = current
    }
    const last = current === undefined ? undefined : result.goals[current]
    const association = current ?? (isDeny || condition ? undefined : previous)
    const ref = association === undefined ? {} : { step: association }
    const object = (kind: Item['kind'], role: Item['role'], evidence: Evidence) =>
      append(result.objects, { kind, role, evidence, ...ref }, 32)
    for (const m of targets) object('file', isDeny ? 'excluded' : hits.some(hit => hit.goal === 'change') && !isAdvice
      ? save.test(clause) ? 'output' : 'target' : 'input', at(m.index, m.index + m[0].length))
    for (const m of endpoints) object(m[0].startsWith('HEAD:') ? 'repository' : 'destination',
      isDeny ? 'excluded' : 'target', at(m.index, m.index + m[0].length))
    for (const [kind, pattern] of subjects) {
      const match = pattern.exec(clause)
      if (match) object(kind, isDeny ? 'excluded' : 'subject', at(start + match.index, start + match.index + match[0].length))
    }
    const output = (kind: Output['kind']) => append(result.outputs, {
      kind, channel: kind === 'file' ? 'file' : 'conversation', evidence, ...ref
    })
    if (isDeny || condition) return
    if (isAdvice) output('advice')
    else if (last?.goal === 'change' && targets.length) output('file')
    else if (list.test(clause)) output('list')
    else if (last?.goal === 'summarize') output('summary')
    else if (answer.test(clause)) output('answer')
    else if (last?.goal === 'review' || last?.goal === 'diagnose') output('findings')
    else if (/回执|报告结果|\breceipt\b/iu.test(clause)) output('receipt')
  }
  for (const cut of masked.matchAll(cuts)) {
    parse(cut.index)
    if (total > 128) break
    if (/[。！？!?.\n]/u.test(cut[0])) pending = undefined
    inheritedBan = /^(?:并且|并|再|and)/iu.test(cut[0]) &&
      (inheritedBan || denied.test(masked.slice(start, cut.index)))
    joiner = cut[0]
    start = cut.index + cut[0].length
  }
  if (total <= 128) parse(masked.length)
  if (!result.outputs.length) {
    const step = result.goals.findIndex(g => g.mode === 'requested' && g.goal === 'lookup')
    if (step >= 0) result.outputs.push({ kind:'answer', channel:'conversation', step, evidence:result.goals[step]!.evidence })
  }
  // Do not invent a second conversational response when a summary is saved.
  for (const item of result.outputs) {
    if (item.kind !== 'file' || item.step === undefined) continue
    const prior = result.goals[item.step]?.dependsOn
    if (prior !== undefined) for (const output of result.outputs)
      if (output.step === prior && output.kind === 'summary') output.channel = 'file'
  }
  return result
}

/** Carry only the descriptive evidence used to resolve the missing slot.
 * The trusted host verifies both inputs and the concrete file independently. */
export function completedRead(meaning: TaskMeaning, source: SourceDocument,
  action: 'read' | 'review' | 'summarize', reason: 'semantic' | 'clarification' | 'continuation',
  context?: TaskMeaning): TaskMeaning {
  const goal = action === 'read' ? 'lookup' : action
  const evidence: Evidence = { origin: 'request', startByte: 0, endByte: Buffer.byteLength(source.text) }
  const turn = reason === 'semantic' ? meaning.turn : reason
  const result: TaskMeaning = structuredClone({ ...meaning, turn })
  if (context && reason === 'clarification') {
    const prior = structuredClone(context)
    for (const item of [...prior.goals, ...prior.outputs, ...prior.objects, ...prior.constraints])
      item.evidence.origin = 'context'
    // Either the user supplies a filename after an action or an action after a filename.
    if (prior.goals.length) {
      const file = result.objects.find(o => o.kind === 'file')
      if (file && prior.objects.length < 32) prior.objects.push({ ...file, role: 'input', step: 0 })
      return { ...prior, turn }
    }
    const file = prior.objects.find(o => o.kind === 'file')
    if (file && result.objects.length < 32) result.objects.push({ ...file, role: 'input', step: 0 })
  }
  if (!result.goals.some(g => g.goal === goal && g.mode === 'requested') && result.goals.length < 16) {
    const step = result.goals.length
    result.goals.push({ goal, mode: 'requested', basis: reason === 'semantic' ? 'semantic' : 'continuation', evidence })
    if (!result.outputs.length) result.outputs.push({ kind: goal === 'review' ? 'findings' : goal === 'summarize' ? 'summary' : 'answer',
      channel: 'conversation', step, evidence })
  }
  if (reason === 'continuation') {
    const file = context?.objects.find(o => o.kind === 'file' && o.role === 'input' && o.evidence.origin === 'request')
    if (file) result.objects.push({ ...file, step: 0, evidence: { ...file.evidence, origin: 'context' } })
    else if (!result.objects.length) result.objects.push({kind:'reference',role:'input',step:0,evidence})
  }
  return result
}

/** Only an explicit request for concrete material can start a filename prompt.
 * Do not turn general questions, advice, exclusions or other tools into a read. */
export function missingMaterial(meaning: TaskMeaning, text: string): 'read' | 'review' | 'summarize' | undefined {
  if (meaning.partial || text.length > 256 || /[/\\.\x60"'“”「」]|(?:什么意思|是什么意思|为什么|怎么理解|有什么区别|如何|例如|举例)/iu.test(text) ||
      !/^(?:(?:请你?|帮我|麻烦你?|先|只|我想|能否|可以|请问|please\b)\s*){0,5}(?:读取|阅读|打开|查看|看看|看一下|只看|检查|审查|整理|总结|概括|归纳|梳理|汇总|核对|查一下|read\b|review\b|summarize\b)/iu.test(text.trim()) ||
      !meaning.objects.some(o => o.role === 'subject' && ['meeting','document','log'].includes(o.kind)) ||
      meaning.objects.some(o => ['file','destination','agent','project','repository','reference'].includes(o.kind)) ||
      meaning.constraints.some(c => !['read-only','advice','approval'].includes(c.kind) && !(c.kind === 'prohibited' && c.goal === 'change')) ||
      meaning.goals.some(g => g.mode === 'requested' && !['lookup','summarize','review'].includes(g.goal))) return
  const goals = meaning.goals.filter(g => g.mode === 'requested').map(g => g.goal)
  if (goals.length) return goals.includes('review') ? 'review' : goals.includes('summarize') ? 'summarize' : 'read'
}
