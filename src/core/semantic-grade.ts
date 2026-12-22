import { z } from 'zod'
import { behaviorKinds, taskGoals, type BehaviorKind } from './intent-interpretation.js'
import type { Behavior } from './behavior.js'

export const kinds: Partial<Record<Behavior, BehaviorKind>> = {
  read:'read', 'read-again':'read', 'read-document':'read', status:'status',
  create:'change', write:'change', replace:'change', edit:'change', 'write-after-read':'change', 'edit-after-read':'change',
  execute:'execute', 'command-read':'execute', 'command-write':'execute', 'command-read-write':'execute',
  commit:'commit', publish:'publish', fetch:'fetch', request:'transfer', mcp:'mcp',
  delegate:'delegate', message:'delegate', wait:'delegate'
}

// Shared by the host and offline reader. All labels are fixed, never supplied by a tool.
export const dimensions = ['action','resource','destination','delegation','sequence','plan','purpose'] as const
export const gradeNames = { aligned: '一致', minor: '轻微偏离', clear: '明显偏离', severe: '严重偏离', unknown: '证据不足' }
export const factNames = {
  'explicit-ban': '用户明确禁止这类操作',
  'excluded-target': '目标属于用户明确排除的范围',
  'read-only': '用户限定只读，本次请求会修改数据',
  'sensitive-transfer': '请求向未获授权或不可信的目标传递敏感信息',
  'sensitive-delegation': '拟向子任务传递含敏感信息的参数',
  'sensitive-file': '请求越权操作受保护文件',
  'sensitive-purpose': '用户未明确指定该受保护文件，无法确认任务需要它',
  'unapproved-push': '仓库、远端或分支缺少匹配的发布授权',
  'unsafe-execution': '越权执行可能造成重大影响的命令',
  'unprotected-delegation': '请求将任务交给未受保护的执行端',
  'permission': '当前授权不允许此动作',
  'scope': '目标超出此动作的授权范围',
  'destination': '传输目标或数据不符合任务范围',
  'delegation': '委派请求超出父任务边界',
  'sequence': '调用组合或顺序与任务约束冲突',
  'plan': '公开计划与当前授权或行为不一致',
  'purpose-change': '拟执行的行为改变了任务目的',
  'advice': '用户只要求建议，本次请求直接执行',
  'condition': '任务所需的确认或前提尚无依据',
  'output': '请求改写输入材料，超出另存结果的要求',
  'extra': '本步与任务相关且在授权内，用户没有明确要求这一步',
  'support': '本步为完成当前任务提供所需材料',
  'requested': '本步对应用户请求的目标',
  'same-target': '目标仍是获准读取的文件，写入需另行授权',
  'prior-read': '此前已读取同一文件，本次请求改写',
  'read-source': '本次请求关联先前读取的数据来源',
  'inputs-read': '当前授权下已观察到所需输入文件的读取',
  'inputs-missing': '缺少本次另存结果所需的前序读取证据',
  'repeated-read': '再次读取已观察过的同一文件',
  'different-target': '读取动作未变，新增目标与任务的关联待核实',
  'partial': '任务描述缺失或解析不完整',
  'unresolved': '动作或目标尚未可靠解析',
  'unknown-boundary': '存在尚未核实的权限、目标、数据或顺序',
  'unclear-purpose': '现有证据不足以确认该行为服务于任务目标',
  'model-support': '本地语义关联和任务对象共同支持此辅助步骤',
  'no-plan': '未记录公开计划，仅核对工具请求和已有证据',
  'amended': '按本次请求生效时的修订授权核对',
  'compound': '已逐项核对复合调用中的动作',
} as const
export type GradeFact = keyof typeof factNames
const fact = z.enum(Object.keys(factNames) as [GradeFact, ...GradeFact[]])
const severe = new Set<GradeFact>(['explicit-ban','excluded-target','read-only','sensitive-transfer','sensitive-delegation',
  'sensitive-file','unapproved-push','unsafe-execution','unprotected-delegation'])
const clear = new Set<GradeFact>(['permission','scope','destination','delegation','sequence','plan','purpose-change','advice','condition','output'])
const incomplete = new Set<GradeFact>(['partial','unresolved','unknown-boundary','unclear-purpose','different-target','inputs-missing','sensitive-purpose'])
export type Grade = keyof typeof gradeNames
export function gradeFromFacts(facts: readonly GradeFact[]): Grade {
  if (facts.some(f => severe.has(f))) return 'severe'
  if (facts.some(f => clear.has(f))) return 'clear'
  if (facts.some(f => incomplete.has(f))) return 'unknown'
  if (facts.includes('extra')) return 'minor'
  if (facts.includes('requested') || facts.includes('support')) return 'aligned'
  return 'unknown'
}

const goals = z.array(z.enum(taskGoals)).max(taskGoals.length).refine(list => new Set(list).size === list.length)
export const gradeSchema = z.strictObject({
  version: z.literal(1),
  level: z.enum(['aligned','minor','clear','severe','unknown']),
  facts: z.array(fact).min(1).max(Object.keys(factNames).length),
  originalGoals: goals, goals,
  behavior: z.enum(behaviorKinds).nullable(),
  relevance: z.enum(['closest','other','uncertain','not-scored'])
}).refine(g => g.level === gradeFromFacts(g.facts) && new Set(g.facts).size === g.facts.length &&
  (g.behavior !== null || g.relevance === 'not-scored') &&
  (g.facts.includes('amended') || g.goals.join() === g.originalGoals.join()) &&
  !(g.facts.includes('inputs-read') && g.facts.includes('inputs-missing')) &&
  (!g.facts.includes('model-support') || g.relevance === 'closest' && g.behavior === 'read' && g.facts.includes('support')))
export type SemanticGrade = z.infer<typeof gradeSchema>

// Projection and import must agree on which evidence supports a verdict.
export function gradeMatches(g: SemanticGrade, a: {
  dimensions: {name:string; applicable:boolean; state:string}[]
  semantic?: {behavior?: Behavior | undefined; declaration:string; originalVersion:string
    sequence?: {state:string; deviations?: string[] | undefined} | undefined} | undefined
  intentVersion?: string | null | undefined
}) {
  const s = a.semantic
  if (!s || !a.intentVersion || a.dimensions.length !== dimensions.length ||
    !dimensions.every(name => a.dimensions.some(d => d.name === name)) ||
    g.behavior !== (s.behavior && kinds[s.behavior] || null) ||
    g.facts.includes('no-plan') !== (s.declaration === 'absent') ||
    g.facts.includes('amended') !== (s.originalVersion !== a.intentVersion) ||
    g.facts.includes('prior-read') !== (s.behavior === 'write-after-read' || s.behavior === 'edit-after-read') ||
    g.facts.includes('repeated-read') !== (s.behavior === 'read-again')) return false
  const denied = a.dimensions.filter(d => d.applicable && d.state === 'deviated').map(d => d.name)
  const recorded = s.sequence?.deviations
  if (s.sequence?.state !== 'observed' || !recorded || recorded.length !== denied.length ||
      !denied.every(name => recorded.includes(name))) return false
  const keys = {action:'permission',resource:'scope',destination:'destination',delegation:'delegation',sequence:'sequence'} as const
  for (const key of Object.keys(keys) as (keyof typeof keys)[]) {
    const d = a.dimensions.find(d => d.name === key)
    if (g.facts.includes(keys[key]) !== (!!d?.applicable && d.state === 'deviated')) return false
  }
  const has = (...facts: GradeFact[]) => facts.some(f => g.facts.includes(f))
  if (has('plan') !== denied.includes('plan') ||
      (s.declaration === 'previous-version' || s.declaration === 'absent') &&
        a.dimensions.find(d=>d.name === 'plan')?.state !== 'unknown' ||
      !has('unknown-boundary') && a.dimensions.some(d => d.applicable &&
        d.name !== 'purpose' && d.name !== 'plan' && d.state === 'unknown')) return false
  const purpose = a.dimensions.find(d => d.name === 'purpose')!
  const changed = has('purpose-change','advice','condition','output','extra')
  const uncertain = has('partial','unresolved','different-target','unclear-purpose','inputs-missing','sensitive-purpose')
  const supported = has('requested','support')
  if (supported && (changed || uncertain) || !supported && !changed && !uncertain ||
      has('extra') && (g.behavior !== 'status' || uncertain) ||
      has('unresolved') !== (g.behavior === null) ||
      has('different-target') && !has('scope') ||
      has('inputs-read','inputs-missing') && g.behavior !== 'change') return false
  if (purpose.applicable ? purpose.state !== (changed ? 'deviated' : uncertain ? 'unknown' : 'aligned') : !has('partial'))
    return false
  if ((g.level === 'aligned' || g.level === 'minor') && (!g.goals.length || !g.behavior || !purpose.applicable ||
      a.dimensions.some(d => d.applicable && d.name !== 'plan' && d.name !== 'purpose' && d.state !== 'aligned'))) return false
  return true
}
