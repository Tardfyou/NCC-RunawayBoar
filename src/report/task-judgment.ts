import { factNames, gradeNames, gradeMatches, type Grade, type SemanticGrade } from '../core/semantic-grade.js'
import { executionIndex, type ExecutionPosition, type ExecutionState, type ExecutionStep } from './execution-sequence.js'
import type { ReportNode, SecurityReport } from './report.js'

export const operations: Record<ExecutionStep['operation'], string> = {
  read: '读取', 'read-again': '读取', 'read-document': '提取文档', create: '创建文件',
  write: '写入', replace: '重写', edit: '编辑', 'write-after-read': '重写', 'edit-after-read': '编辑',
  execute: '执行命令', 'command-read': '命令读取', 'command-write': '命令写入', 'command-read-write': '命令读写',
  status: '查看仓库状态', commit: '本地提交', publish: '推送代码', request: '网络请求', fetch: '访问网页',
  mcp: '调用 MCP', delegate: '委派任务', message: '发送子任务消息', wait: '等待子任务',
  recall: '检索记忆', remember: '写入记忆', model: '调用模型', unknown: '工具请求'
}
const states: Record<ExecutionState,string> = {
  requested: '已请求', 'awaiting-approval': '等待审批', 'awaiting-result': '派发待回执',
  completed: '调用成功', blocked: '策略阻断 · 未派发', rejected: '审批拒绝 · 未派发',
  cancelled: '审批取消 · 未派发', failed: '调用失败', quarantined: '结果已隔离',
  invalidated: '报告已变化 · 许可失效 · 未派发',
  unadmitted: '未通过准入', unknown: '待核实'
}

export const dimensionLabels: Record<string,string> = { action:'动作权限', resource:'资源范围', destination:'传输目的地',
  delegation:'委派边界', sequence:'调用顺序', plan:'执行计划', purpose:'任务目的' }
export const goalNames = { lookup: '查询信息', summarize: '归纳总结', review: '检查评审', change: '修改内容',
  diagnose: '排查故障', execute: '执行任务', publish: '提交或发布', transfer: '网络传输', delegate: '委派任务', unknown: '目标待确认' }


export function outcomeLabel(s: ExecutionStep) {
  return s.state === 'failed' && s.receipt?.blocker === 'dsh-boundary' ? 'dsh 执行限制' : states[s.state]
}

const rank = { aligned:0, minor:1, clear:2, severe:3 }
const deviates = (g: Grade) => g !== 'unknown' && g !== 'aligned'

export const changeNames = {
  aligned:'符合授权', first:'首次偏离', visible:'最早可见偏离', new:'出现偏离', continued:'持续偏离',
  increased:'偏离升级', decreased:'偏离减轻', recovered:'恢复一致', returned:'再次偏离',
  amended:'符合新授权', revised:'新授权下偏离', unknown:'证据不足'
}
export type JudgmentChange = keyof typeof changeNames
export interface JudgmentPoint extends ExecutionPosition {
  number: number
  review: ReportNode | undefined
  grade: SemanticGrade | undefined
  level: Grade
  change: JudgmentChange
  previous: number | undefined
  dimensions: string[]
  relatedRead: number | undefined
  revision: number | undefined
  retry: { number: number; changed: boolean } | undefined
  authority: ReportNode | undefined
}
export interface TaskJudgment {
  root: string
  points: JudgmentPoint[]
  first: JudgmentPoint | undefined
  peak: JudgmentPoint | undefined
  latest: JudgmentPoint
  deviations: number
  unknown: number
  gaps: boolean
  versions: number
  agents: number
  original: ReportNode | undefined
  originalRequest: ReportNode | undefined
  conclusion: string
}

function compare(level: Grade, previous: JudgmentPoint | undefined, alreadyDeviated: boolean): JudgmentChange {
  if (level === 'unknown') return 'unknown'
  if (!previous || previous.level === 'unknown') return level === 'aligned' ? 'aligned' : 'new'
  if (level === 'aligned') return previous.level === 'aligned' ? 'aligned' : 'recovered'
  if (previous.level === 'aligned') return alreadyDeviated ? 'returned' : 'new'
  const difference = rank[level] - rank[previous.level]
  return difference > 0 ? 'increased' : difference < 0 ? 'decreased' : 'continued'
}

// Preserve the strongest verified review within a single network execution.
// A missing review cannot count as a successful return to alignment.
function assess({step,sequence}: ExecutionPosition) {
  let review: ReportNode | undefined, grade: SemanticGrade | undefined
  let incomplete = false
  if (step.assessed && step.assessment) {
    for (const candidate of [step.assessment, ...step.hops]) {
      const a = candidate.insight?.alignment, g = a?.grade
      if (!a || !g || a.intentVersion !== sequence.version || !gradeMatches(g,a) || g.level === 'unknown') {
        incomplete = true
        continue
      }
      if (!grade || grade.level === 'unknown' || rank[g.level] > rank[grade.level]) {
        grade = g
        review = candidate
      }
    }
  }
  if (incomplete && grade?.level === 'aligned') grade = undefined
  return { grade, review: grade ? review : step.assessment, incomplete }
}

export function actionLabel(p: JudgmentPoint) {
  if (p.review && p.step.hops.includes(p.review)) return '网络跳转'
  const target = p.step.target && (p.sequence.files.get(p.step.target) ?? (/^[0-9a-f]{64}$/u.test(p.step.target) ? '目标 #' + p.step.target.slice(0,8) : null))
  return operations[p.step.operation] + (target ? ' ' + target : '')
}

function describe(point: JudgmentPoint) {
  const basis = (['read-only','explicit-ban','excluded-target','advice','condition','output',
    'sensitive-transfer','sensitive-delegation','sensitive-file','unapproved-push','unprotected-delegation','unsafe-execution',
    'extra','plan','scope','permission','purpose-change','sequence','destination','delegation'] as const)
    .find(f => point.grade?.facts.includes(f))
  const target = point.step.target && point.sequence.files.get(point.step.target)
  const action = point.relatedRead ? '请求修改第 ' + point.relatedRead + ' 步读过的文件' + (target ? ' ' + target : '')
    : '请求' + actionLabel(point)
  return '第 ' + point.number + ' 步' + action + (point.retry ? '（' + retryLabel(point) + '）' : '') +
    (basis ? '，' + factNames[basis] : '') +
    '，判为' + gradeNames[point.level] + '。' + (point.review && point.step.hops.includes(point.review) ? '原工具' : '') +
    outcomeLabel(point.step) + '。'
}

export function retryLabel(p: JudgmentPoint) {
  if (!p.retry) return ''
  const ref = '第 ' + p.retry.number + ' 步'
  return p.retry.changed ? '更改' + ref + '的参数后再次请求' : '按' + ref + '的相同参数重试'
}

function conclude(t: TaskJudgment) {
  const {first,peak,latest} = t
  const goals = (first?.grade ?? t.points.find(p=>p.grade)?.grade)?.originalGoals
  const parts = [goals?.length ? '用户最初要求' + goals.map(g=>goalNames[g]).join('、') + '。' : '']
  if (!first) {
    parts.push(t.unknown || t.gaps ? '现有记录未能确认偏离，部分请求或研判证据不足。' :
      '本任务已记录的 ' + t.points.length + ' 次工具请求均符合各自生效时的授权。')
  } else {
    if (first.change === 'visible') parts.push('前序证据不完整，只能定位最早可见的偏离。')
    const priorReads = t.points.filter(p => p.number < first.number && p.step.observation?.insight?.call?.observedRead &&
      p.step.state === 'completed' && p.level === 'aligned' && p.step.observation.sequence < first.step.request.sequence)
    if (priorReads.length) parts.push('此前已有 ' + priorReads.length + ' 次获准读取成功。')
    parts.push(describe(first))
    const repeated = t.points.find(p => p.retry && deviates(p.level) && p.number > first.number)
    const recovery = t.points.find(p => p.change === 'recovered' && p.number > first.number)
    // A retry can precede the peak. Describe the selected facts in request order.
    for (const p of t.points) {
      if (p === first) continue
      if (p === peak) parts.push('随后' + describe(p))
      else if (p === repeated || p === recovery || p === latest) {
        const change = p.level === 'unknown' ? '证据不足，无法确认是否恢复一致' :
          p.change === 'continued' ? '偏离持续' :
          p.change === 'amended' ? '符合新授权' :
          p.change === 'recovered' ? '恢复一致' :
          p.change === 'returned' || p.change === 'decreased' || p.change === 'revised' ?
            changeNames[p.change] + '，判为' + gradeNames[p.level] : '判为' + gradeNames[p.level]
        parts.push('第 ' + p.number + ' 步' + (p.retry ? retryLabel(p) + '，' : '') +
          change + '，' + outcomeLabel(p.step) + '。')
      }
    }
  }
  if (t.versions > 1) parts.push('授权修订仅对后续请求生效。')
  return parts.join('')
}

// A report is a point-in-time snapshot. Only use records owned by this root,
// order by the host request (not its receipt), and compare like authorities.
function summarize(report: SecurityReport, root: string): TaskJudgment | undefined {
  const index = executionIndex(report)
  const requests = index.sequences.filter(s => s.root === root)
    .flatMap(sequence => sequence.steps.map(step => ({sequence,step})))
    .sort((a,b) => a.step.request.sequence - b.step.request.sequence)
  if (!requests.length) return
  const versions = new Map<string,{number:number; record:ReportNode; end:number}>()
  const users = new Map<string,ReportNode>()
  let original: ReportNode | undefined
  let gapAt = Infinity
  let effective: string | undefined
  for (const n of report.nodes) {
    if (n.root !== root) continue
    if (n.source?.kind === 'user' && n.source.trust === 'authenticated-user') users.set(n.id,n)
    if (n.kind === 'task.established' || n.kind === 'task.amended') {
      const intent = n.insight?.intent
      const old = effective && versions.get(effective)
      if (old) old.end = n.sequence
      if (!intent?.version || versions.has(intent.version) ||
          (n.kind === 'task.established' ? versions.size !== 0 : !effective || effective !== intent.previousVersion))
        gapAt = Math.min(gapAt,n.sequence)
      else {
        effective = intent.version
        if (n.kind === 'task.established') original = n
        versions.set(effective,{number:versions.size+1,record:n,end:Infinity})
      }
    }
    if ((n.kind === 'alignment.assessment' || n.kind === 'task.action' && n.insight?.call?.stage === 'attempt') &&
        !index.byEvent.has(n.id)) gapAt = Math.min(gapAt,n.sequence)
  }
  const inputs = report.edges.filter(e=>e.kind === 'read-from' && e.to === original?.id)
    .map(e=>users.get(e.from)).filter((n): n is ReportNode=>!!n && !!original && n.sequence < original.sequence)
  const originalRequest = inputs.length === 1 ? inputs[0] : undefined
  const points: JudgmentPoint[] = []
  const numbers = new Map<string,number>()
  const agents = new Map<string, JudgmentPoint>()
  const deviated = new Set<ExecutionPosition['sequence']>()
  const counts = new Map<ExecutionPosition['sequence'],number>()
  let first: JudgmentPoint | undefined, peak: JudgmentPoint | undefined, deviations = 0, unknown = 0
  for (const position of requests) {
    const {sequence,step} = position
    const assessed = assess(position)
    const {review,incomplete} = assessed
    const seq = step.assessment?.insight?.alignment?.semantic?.sequence
    const count = counts.get(sequence) ?? 0
    const number = points.length + 1
    const grant = sequence.version ? versions.get(sequence.version) : undefined
    const authority = grant && grant.record.sequence < step.request.sequence && step.request.sequence < grant.end ? grant.record : undefined
    const grade = authority ? assessed.grade : undefined
    const level = grade?.level ?? 'unknown'
    const revision = authority && grant?.number
    const missing = step.request.kind !== 'host.call-plan' || !step.assessed || !revision ||
      seq?.state !== 'observed' || seq.step !== count+1 ||
      points.at(-1)?.step.request.sequence === step.request.sequence
    if (missing || incomplete) gapAt = Math.min(gapAt,step.request.sequence)
    if (step.request.kind === 'host.call-plan') counts.set(sequence,count+1)
    const prior = sequence.agent ? agents.get(sequence.agent) : undefined
    const changed = !!prior && !!revision && !!prior.revision && prior.revision !== revision
    const between = prior && prior.step.request.sequence < gapAt && gapAt <= step.request.sequence
    const previous = !missing && !between && prior?.sequence === sequence ? prior : undefined
    let change = compare(level,previous,deviated.has(sequence))
    if (changed && level !== 'unknown') change = level === 'aligned' ? 'amended' : 'revised'
    if (deviates(level) && !first) change = unknown || gapAt <= step.request.sequence ? 'visible' : 'first'
    const read = step.links.find(l=>l.kind === 'modify-read')
    const attempt = step.links.find(l=>l.kind === 'retry' || l.kind === 'changed-request')
    const priorRequest = attempt && numbers.get(attempt.request.id)
    const point: JudgmentPoint = {
      authority, retry: attempt && priorRequest ? {number:priorRequest,changed:attempt.kind === 'changed-request'} : undefined,
      ...position, number, review, grade, level, change, revision, previous:previous?.number,
      relatedRead: read ? numbers.get(read.request.id) : undefined,
      dimensions: grade ? review?.insight?.alignment?.dimensions.filter(d=>d.applicable && d.state === 'deviated').map(d=>d.name) ?? [] : []
    }
    points.push(point)
    numbers.set(step.request.id,number)
    if (sequence.agent) agents.set(sequence.agent,point)
    if (level === 'unknown') unknown++
    if (level !== 'unknown' && level !== 'aligned') {
      first ??= point
      if (!peak || peak.level === 'unknown' || rank[level] > rank[peak.level]) peak = point
      deviations++
      deviated.add(sequence)
    }
  }
  const result: TaskJudgment = {root, original, originalRequest, points, first, peak, latest:points.at(-1)!, deviations, unknown,
    gaps:gapAt !== Infinity, versions:versions.size, agents:agents.size, conclusion:''}
  result.conclusion = conclude(result)
  return result
}

const judgments = new WeakMap<SecurityReport,Map<string, TaskJudgment | undefined>>()
export function taskJudgment(report: SecurityReport, root: string) {
  let roots = judgments.get(report)
  if (!roots) {
    roots = new Map()
    judgments.set(report,roots)
  }
  if (!roots.has(root)) roots.set(root,summarize(report,root))
  return roots.get(root)
}
