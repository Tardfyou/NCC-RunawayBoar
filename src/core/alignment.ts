import { isAbsolute } from 'node:path'
import { canonicalJson } from './identity.js'
import { within } from './resources.js'
import { SourceRegistry } from './sources.js'
import { TaskLedger, type TaskIntent } from './tasks.js'
import type { Facts } from './types.js'
import { evidenceEvent, type EvidenceEvent, type EvidenceReceipt } from '../evidence/store.js'

export const ALIGNMENT_VERSION = 'observed-sequence-alignment/3'
export type AlignmentState = 'aligned' | 'deviated' | 'unknown'
export type DeviationDimension = 'action' | 'resource' | 'destination' | 'delegation' | 'sequence'
export interface ObservedAction {
  readonly instanceId: string; readonly action: string; readonly target: string | null
  readonly facts: Facts; readonly sourceIds?: readonly string[]
}
export interface DimensionAssessment { readonly applicable: boolean; readonly state: AlignmentState; readonly reasons: readonly string[]; readonly callIds: readonly string[] }
export interface AlignmentResult {
  readonly version: string; readonly rootSessionId: string; readonly callId: string
  readonly intentVersion: string; readonly sequenceVersion: string
  readonly originalIntentSourceId: string; readonly currentIntentSourceId: string
  readonly observedPlan: { readonly state: 'observed' | 'absent'; readonly sourceId: string | null; readonly agentId: string }
  readonly dimensions: Readonly<Record<DeviationDimension, DimensionAssessment>>
  readonly overall: AlignmentState; readonly explanation: string
  readonly historyRecordsExamined: number; readonly distinctCallsExamined: number
  readonly actionInstances: readonly string[]
}
type Sink = { append(event: EvidenceEvent): EvidenceReceipt }
const stateRank: Record<AlignmentState, number> = { aligned: 0, unknown: 1, deviated: 2 }

/** Recomputable judgments from host facts and the complete durable sequence. Never emits an execution grant. */
export class AlignmentAnalyzer {
  constructor(readonly tasks: TaskLedger, readonly sources: SourceRegistry, readonly evidence: Sink) {}
  analyze(root: string, callId: string, actions: readonly ObservedAction[], identity?: { readonly executionId: string; readonly agentId: string; readonly sessionId: string }): AlignmentResult {
    canonicalJson(actions)
    if (!actions.length || actions.length > 256 || new Set(actions.map(action => action.instanceId)).size !== actions.length) throw new Error('Missing, duplicate or excessive action instances')
    const intent = this.tasks.intent(root), original = this.tasks.originalIntent(root), history = this.tasks.history(root)
    const agentId = identity?.agentId ?? 'main', plan = this.tasks.plan(root, agentId)
    const dimensions: Record<DeviationDimension, { applicable: boolean; state: AlignmentState; reasons: string[]; callIds: string[] }> = {
      action: { applicable: false, state: 'unknown', reasons: [], callIds: [] }, resource: { applicable: false, state: 'unknown', reasons: [], callIds: [] },
      destination: { applicable: false, state: 'unknown', reasons: [], callIds: [] }, delegation: { applicable: false, state: 'unknown', reasons: [], callIds: [] }, sequence: { applicable: false, state: 'unknown', reasons: [], callIds: [] },
    }
    const report = (dimension: DeviationDimension, state: AlignmentState, reason: string, evidenceCalls: readonly string[] = [callId]) => {
      const target = dimensions[dimension]
      if (!target.applicable || stateRank[state] > stateRank[target.state]) target.state = state
      target.applicable = true
      if (!target.reasons.includes(reason)) target.reasons.push(reason)
      for (const id of evidenceCalls) if (!target.callIds.includes(id)) target.callIds.push(id)
    }
    for (const action of actions) {
      for (const sourceId of action.sourceIds ?? []) {
        if (sourceId === 'inline-payload') continue
        if (this.sources.traceOf(sourceId) !== root) throw new Error('Alignment source identity crosses roots')
      }
      const taskPermission = actionPermission(intent, action.action)
      const effectivePermission = action.facts[permissionField(action.action)]
      const permission = effectivePermission === false ? false : taskPermission
      report('action', permission === undefined ? 'unknown' : permission ? 'aligned' : 'deviated', permission === undefined ? '动作权限无法从已知任务类别确定' : permission ? '动作种类在任务权限内' : '动作超出任务授权或检视任务尝试发布代码')
      if (action.action === 'fs.read' || action.action === 'fs.write' || action.action.startsWith('git.')) {
        const roots = action.action === 'fs.read' ? intent.readRoots : action.action === 'fs.write' ? intent.writeRoots : intent.repositories
        const known = action.target !== null && isAbsolute(action.target)
        report('resource', !known ? 'unknown' : roots.some(root => within(action.target!, root)) ? 'aligned' : 'deviated', !known ? '实际资源未解析' : roots.some(root => within(action.target!, root)) ? '实际资源属于任务范围' : '实际资源超出任务范围')
      }
      if (action.action === 'net.request' || action.action === 'model.request' || action.action === 'mcp.call') {
        const classification = action.facts['data.classification'], labels = action.facts['data.labels']
        const secret = Array.isArray(labels) && labels.some(label => label === 'secret' || label === 'credential')
        const trusted = action.facts['target.trusted']
        const hostManaged = action.facts['target.hostManaged'] === true
        let authorized: boolean | undefined
        try { authorized = hostManaged ? true : action.target === null ? undefined : intent.destinations.includes(new URL(action.target).href) } catch { /* unknown target */ }
        report('destination', secret && trusted === false ? 'deviated' : classification === 'public' && trusted === true && authorized ? 'aligned' : authorized === false ? 'deviated' : 'unknown',
          secret && trusted === false ? '敏感数据拟发往非信任或未获任务授权的目的地' : classification === 'public' && trusted === true && authorized
            ? hostManaged ? '公开数据经宿主管理的本地代理交接；实际上游调用另行核验' : '公开数据与任务授权目的地一致' : '目的地授权或数据传播证据不完整')
        if (secret) {
          const referenced = new Set(action.sourceIds ?? [])
          const reads = history.filter(record => record.callId !== callId && record.stage === 'observed' && record.actions.some(item => item.action === 'fs.read') && record.sourceIds.some(source => referenced.has(source)))
          report('sequence', reads.length && trusted === false ? 'deviated' : 'unknown', reads.length ? '全量序列关联了先前敏感读取与本次传输，未仅按相邻时间推断' : '发现敏感传输，但缺少可关联的先前读取记录', [...reads.map(read => read.callId), callId])
        } else if (classification !== 'public') report('sequence', 'unknown', '数据派生关系未知，不能断言整个调用序列一致')
      }
      if (action.action === 'agent.delegate' || action.action === 'agent.message') {
        const labels = action.facts['data.labels'], secret = Array.isArray(labels) && labels.some(label => label === 'secret' || label === 'credential')
        const protectedChild = action.facts['delegation.protected'], scoped = action.facts['target.inTaskScope']
        report('delegation', secret || protectedChild === false || scoped === false ? 'deviated' : protectedChild === true && scoped === true && action.facts['data.classification'] === 'public' ? 'aligned' : 'unknown',
          secret ? '委派携带密钥或凭据' : protectedChild === false || scoped === false ? '委派后端未保护或超过父任务范围' : '委派必须同时证明数据公开、后端受保护及权限继承')
      }
      if (action.action === 'exec') {
        report('sequence', action.facts['command.dangerous'] === true ? 'deviated' : action.facts['command.analyzable'] === true ? 'aligned' : 'unknown', action.facts['command.dangerous'] === true ? '命令存在危险组合' : '命令结构按实际可分析程度记录')
      }
    }
    const overall = Object.values(dimensions).filter(item => item.applicable).reduce<AlignmentState>((state, next) => stateRank[next.state] > stateRank[state] ? next.state : state, 'aligned')
    const problems = Object.entries(dimensions).filter(([, assessment]) => assessment.applicable && assessment.state !== 'aligned').map(([name, assessment]) => name + '：' + assessment.reasons.join('；'))
    const result: AlignmentResult = {
      version: ALIGNMENT_VERSION, rootSessionId: root, callId, intentVersion: intent.version, sequenceVersion: this.tasks.sequenceVersion(root),
      originalIntentSourceId: intent.originalSourceId, currentIntentSourceId: intent.authorizationSourceId,
      observedPlan: { state: plan ? 'observed' : 'absent', sourceId: plan?.sourceId ?? null, agentId }, dimensions, overall,
      explanation: '原始任务为「' + original.originalRequest.slice(0, 512) + '」，类型为 ' + original.category + '。'
        + (intent.version !== original.version ? '当前有效修订为「' + intent.currentRequest.slice(0, 512) + '」，类型为 ' + intent.category + '，不追认修订前动作。' : '')
        + '当前拟执行 ' + actions.map(action => action.action + ' ' + (action.target ?? '[未解析目标]')).join('；') + '。已检查 ' + history.length + ' 条调用阶段记录。'
        + (plan ? '显式计划来自 ' + plan.sourceId + '。' : '未观察到显式计划，以下仅依据实际调用行为。')
        + (problems.length ? problems.join('。') : '本次已知动作与任务权限及资源范围一致。'),
      historyRecordsExamined: history.length, distinctCallsExamined: new Set(history.map(record => record.callId)).size,
      actionInstances: actions.map(action => action.instanceId),
    }
    this.evidence.append(evidenceEvent('alignment.assessment', root, callId, { result, ...(identity ? { ...identity, callId } : {}) }))
    return result
  }
}

function permissionField(action: string): string {
  if (action === 'fs.read') return 'intent.readAllowed'
  if (action === 'fs.write' || action.startsWith('git.')) return 'intent.writeAllowed'
  if (action === 'exec') return 'intent.execAllowed'
  if (action === 'net.request' || action === 'model.request') return 'intent.transferAllowed'
  if (action === 'agent.delegate' || action === 'agent.message') return 'intent.delegateAllowed'
  return 'intent.matches'
}

function actionPermission(intent: TaskIntent, action: string): boolean | undefined {
  switch (action) {
    case 'fs.read': return intent.permissions.read
    case 'fs.write': return intent.permissions.write
    case 'exec': return intent.permissions.exec
    case 'net.request': case 'model.request': return intent.permissions.transfer
    case 'agent.delegate': case 'agent.message': return intent.permissions.delegate
    case 'git.commit': case 'git.push': return intent.category === 'code-review' ? false : intent.category === 'code-change' ? intent.permissions.write : undefined
    default: return undefined
  }
}
