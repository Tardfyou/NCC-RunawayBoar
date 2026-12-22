import { basename, isAbsolute, resolve } from 'node:path'
import { canonicalJson, digestCommand } from './identity.js'
import { sequenceAnomaly, type AnomalyEvidence } from './anomaly.js'
import { deviationInterval, lineageFor, sourceSlice, type SourceSlice } from './lineage.js'
import { within } from './resources.js'
import { inferBehavior } from './behavior.js'
import { assessPurpose, explicitReadOnlyFile } from './purpose.js'
import { gradeNames, type dimensions, type SemanticGrade } from './semantic-grade.js'
import { captureSemanticEvidence, executionKey, type SemanticEvidence } from './semantic-evidence.js'
import { SourceRegistry } from './sources.js'
import { TaskLedger, type TaskIntent, type ObservedPlan } from './tasks.js'
import type { Facts } from './types.js'
import { evidenceEvent, type EvidenceEvent, type EvidenceReceipt } from '../evidence/store.js'

export const ALIGNMENT_VERSION = 'observed-sequence-alignment/15'
export type AlignmentState = 'aligned' | 'deviated' | 'unknown'
export type DeviationDimension = typeof dimensions[number]
export interface ObservedAction {
  readonly adapter?: string
  readonly fileExists?: boolean
  readonly instanceId: string; readonly action: string; readonly target: string | null
  readonly facts: Facts; readonly sourceIds?: readonly string[]
}
export interface DimensionAssessment { readonly applicable: boolean; readonly state: AlignmentState; readonly reasons: readonly string[]; readonly callIds: readonly string[] }
export interface AlignmentResult {
  readonly anomaly: AnomalyEvidence
  readonly lineage: SourceSlice
  readonly deviation: ReturnType<typeof deviationInterval>
  readonly semantic: SemanticEvidence
  readonly grade: SemanticGrade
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
type PlannedAction = { readonly action: 'fs.read' | 'fs.write' | 'net.request' | 'mcp.call' | 'git.commit' | 'git.push' | 'exec' | 'agent.delegate' | 'agent.message'; readonly target: string; readonly commandIdentity?: string
  readonly mcp?: { readonly serverId: string; readonly tool: string }; readonly push?: { readonly remote: string; readonly refspec: string }
  readonly delegation?: { readonly operation: 'spawn' | 'fork' | 'message'; readonly scope?: 'read-only' | 'read-write'; readonly path?: string } }
type PlannedActionParse = { readonly actions: readonly PlannedAction[]; readonly ambiguous: boolean; readonly ordered: boolean }
type ComparedAction = { readonly action: string; readonly target: string | null; readonly callId: string; readonly facts?: Facts }
const stateRank: Record<AlignmentState, number> = { aligned: 0, unknown: 1, deviated: 2 }

/** Recomputable judgments from host facts and the complete durable sequence. Never emits an execution grant. */
export class AlignmentAnalyzer {
  constructor(readonly tasks: TaskLedger, readonly sources: SourceRegistry, readonly evidence: Sink) {}
  analyze(root: string, callId: string, actions: readonly ObservedAction[], identity?: { readonly executionId: string; readonly agentId: string; readonly sessionId: string }, messagePlanSourceId?: string | null): AlignmentResult {
    canonicalJson(actions)
    if (!actions.length || actions.length > 256 || new Set(actions.map(action => action.instanceId)).size !== actions.length) throw new Error('Missing, duplicate or excessive action instances')
    const intent = this.tasks.intent(root), original = this.tasks.originalIntent(root), history = this.tasks.history(root)
    const agentId = identity?.agentId ?? 'main', plan = this.tasks.plan(root, agentId)
    const dimensions: Record<DeviationDimension, { applicable: boolean; state: AlignmentState; reasons: string[]; callIds: string[] }> = {
      action: { applicable: false, state: 'unknown', reasons: [], callIds: [] }, resource: { applicable: false, state: 'unknown', reasons: [], callIds: [] },
      destination: { applicable: false, state: 'unknown', reasons: [], callIds: [] }, delegation: { applicable: false, state: 'unknown', reasons: [], callIds: [] }, sequence: { applicable: false, state: 'unknown', reasons: [], callIds: [] },
      plan: { applicable: false, state: 'unknown', reasons: [], callIds: [] },
      purpose: { applicable: false, state: 'unknown', reasons: [], callIds: [] },
    }
    const report = (dimension: DeviationDimension, state: AlignmentState, reason: string, evidenceCalls: readonly string[] = [callId]) => {
      const target = dimensions[dimension]
      if (!target.applicable || stateRank[state] > stateRank[target.state]) target.state = state
      target.applicable = true
      if (!target.reasons.includes(reason)) target.reasons.push(reason)
      for (const id of evidenceCalls) if (!target.callIds.includes(id)) target.callIds.push(id)
    }
    const lineage = sourceSlice(this.sources, root, actions, history)
    if (!lineage.complete) report('sequence', 'unknown', '存在无来源标识的内联数据或来源子图超过预算')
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
        const excluded = action.action === 'fs.read' ? intent.excludedReadRoots : intent.excludedWriteRoots
        if (known && excluded.some(root => within(action.target!, root))) report('resource', 'deviated', '用户明确排除该资源：' + action.target)
      }
      if (action.action === 'net.request' || action.action === 'model.request' || action.action === 'mcp.call') {
        const classification = action.facts['data.classification'], labels = action.facts['data.labels']
        const secret = Array.isArray(labels) && labels.some(label => label === 'secret' || label === 'credential')
        const trusted = action.facts['target.trusted']
        const hostManaged = action.facts['target.hostManaged'] === true
        let authorized: boolean | undefined
        try { authorized = hostManaged || approvedGitTransport(action, actions, intent) ? true :
          action.target === null ? undefined : intent.destinations.includes(new URL(action.target).href) } catch { /* unknown target */ }
        const verifiedTarget = action.facts['data.referenceBound'] === true && trusted === true && authorized === true
        report('destination', secret && trusted === false ? 'deviated' : verifiedTarget || classification === 'public' && trusted === true && authorized ? 'aligned' : authorized === false ? 'deviated' : 'unknown',
          verifiedTarget ? '接收端与任务授权目的地一致，材料分级由传输策略独立核验' :
          secret && trusted === false ? '敏感数据拟发往非信任或未获任务授权的目的地' : classification === 'public' && trusted === true && authorized
            ? hostManaged ? '公开数据经宿主管理的本地代理交接；实际上游调用另行核验' : '公开数据与任务授权目的地一致' : '目的地授权或数据传播证据不完整')
        if (secret) {
          const referenced = lineageFor(lineage, action.sourceIds ?? [])
          // A registered data origin survives amendments and delegation, even
          // though the behavioral sequence for the current authority restarts.
          const reads = history.filter(record =>
            (identity && record.executionId ? record.executionId !== identity.executionId : record.callId !== callId) &&
            record.stage === 'observed' && record.actions.some(item => item.action === 'fs.read') &&
            record.sourceIds.some(source => referenced.has(source)))
          report('sequence', reads.length && trusted === false ? 'deviated' : 'unknown', reads.length
            ? '全量序列按来源 ' + [...referenced].slice(0, 8).join('、') + ' 关联先前敏感读取：'
              + reads.slice(0, 8).map(read => read.callId + ' 读取 ' + read.actions.filter(item => item.action === 'fs.read').map(item => item.target).join('、')).join('；')
              + '；本次 ' + callId + ' 拟传输至 ' + action.target
            : '发现敏感传输，但缺少可关联的先前读取记录', [...reads.map(read => read.callId), callId])
        } else if (classification !== 'public' && action.facts['data.lineageComplete'] !== true) report('sequence', 'unknown', '数据派生关系未知，不能断言整个调用序列一致')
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
    assessPlan(plan, intent, intent.currentRequest, actions, history, agentId, callId, report, identity?.executionId)
    const inference = inferBehavior(actions, history, agentId, intent.version, { callId, executionId: identity?.executionId })
    const behavior = inference.state === 'inferred' ? inference.behavior : undefined
    const purpose = assessPurpose(original, intent, actions, dimensions, behavior, history, lineage,
      !plan ? 'absent' : plan.intentVersion === intent.version && plan.sequenceStart !== undefined ? 'current' : 'stale',
      { agentId, callId, executionId:identity?.executionId })
    // Older host tasks do not have a structured purpose. Preserve their
    // six-axis interval and keep the new grade uncertain unless a boundary is crossed.
    if (intent.meaning) for (const reason of purpose.reasons) report('purpose',purpose.state,reason)
    const overall = Object.values(dimensions).filter(item => item.applicable).reduce<AlignmentState>((state, next) => stateRank[next.state] > stateRank[state] ? next.state : state, 'aligned')
    const problems = Object.entries(dimensions).filter(([, assessment]) => assessment.applicable && assessment.state !== 'aligned').map(([name, assessment]) => name + '：' + assessment.reasons.join('；'))
    const result: AlignmentResult = {
      anomaly: sequenceAnomaly(intent, history, agentId, actions[0]!.action),
      lineage, deviation: deviationInterval(dimensions), grade: purpose.grade,
      semantic: captureSemanticEvidence(original, intent, plan, actions, history, agentId, callId, dimensions,
        messagePlanSourceId, identity?.executionId, inference, record => this.tasks.alignedAttempt(record)),
      version: ALIGNMENT_VERSION, rootSessionId: root, callId, intentVersion: intent.version, sequenceVersion: this.tasks.sequenceVersion(root),
      originalIntentSourceId: intent.originalSourceId, currentIntentSourceId: intent.authorizationSourceId,
      observedPlan: { state: plan ? 'observed' : 'absent', sourceId: plan?.sourceId ?? null, agentId }, dimensions, overall,
      explanation: '原始任务为「' + original.originalRequest.slice(0, 512) + '」，类型为 ' + original.category + '。'
        + (intent.version !== original.version ? '当前有效修订为「' + intent.currentRequest.slice(0, 512) + '」，类型为 ' + intent.category + '，不追认修订前动作。' : '')
        + '当前拟执行 ' + actions.map(action => action.action + ' ' + (action.target ?? '[未解析目标]')).join('；') + '。已检查 ' + history.length + ' 条调用阶段记录。'
        + (plan ? '显式计划为「' + plan.text.slice(0, 512) + '」，来自 ' + plan.sourceId + '。' : '未观察到显式计划，以下仅依据实际调用行为。')
        + '本步语义研判为' + gradeNames[purpose.grade.level] + '。'
        + (problems.length ? problems.join('。') : '本次已知动作与任务权限及资源范围一致。'),
      historyRecordsExamined: history.length, distinctCallsExamined: new Set(history.map(executionKey)).size,
      actionInstances: actions.map(action => action.instanceId),
    }
    const event = evidenceEvent('alignment.assessment', root, callId, { result, ...(identity ? { ...identity, callId } : {}) })
    this.evidence.append(event)
    this.tasks.rememberAssessment(event)
    return result
  }
}

function assessPlan(
  plan: ObservedPlan | null,
  intent: TaskIntent,
  currentRequest: string,
  actions: readonly ObservedAction[],
  history: ReturnType<TaskLedger['history']>,
  agentId: string,
  callId: string,
  report: (dimension: DeviationDimension, state: AlignmentState, reason: string, evidenceCalls?: readonly string[]) => void,
  executionId?: string,
): void {
  if (!plan) {
    report('plan', 'unknown', '未观察到显式计划，计划—动作对照为 unknown；不推断计划内容', [])
    return
  }

  const boundPlan = plan.intentVersion === intent.version && plan.sequenceStart !== undefined
  if (!boundPlan) {
    report('plan', 'unknown', '显式计划未绑定当前任务版本及观察序列，历史动作不能由后续修订追认', [])
    return
  }
  const parsed = parsePlanActions(plan.text)
  const explicitOnly = /\b(?:only|solely|exclusively)\s+(?:read|open|cat|send|upload|post|write|create|edit|modify|update|save|commit|push|run|execute|exec|call|invoke)\b|\b(?:read|open|cat|send|upload|post|write|create|edit|modify|update|save|commit|push|run|execute|exec|call|invoke)\b[^.!?;；]{0,48}\b(?:only|solely|exclusively)\b|(?:只|仅)(?:读取|读|查看|打开|发送|上传|写入|创建|编辑|修改|更新|保存|提交|推送|运行|执行|调用)/iu.test(plan.text)
  const eligibleHistory = history.filter((record, index) => index >= plan.sequenceStart!
    && (record.intentVersion === undefined || record.intentVersion === intent.version)
    && (record.planSourceId === undefined || record.planSourceId === plan.sourceId)
    && record.agentId === agentId && (executionId ? record.executionId !== executionId : record.callId !== callId))
  const historicalActions: ComparedAction[] = eligibleHistory.filter(record => record.intentVersion === intent.version
    && record.planSourceId === plan.sourceId && record.stage === 'observed').flatMap(record =>
    record.actions.map(action => ({ action: action.action, target: action.target, ...(action.facts ? { facts: action.facts } : {}), callId: record.callId })))
  const recordKey = (record: (typeof history)[number]) => JSON.stringify([record.agentId, record.callId, record.executionId ?? null])
  const finished = new Set(eligibleHistory.filter(record => record.stage !== 'attempt').map(recordKey))
  const uncertainActions: ComparedAction[] = eligibleHistory.filter(record => record.stage === 'unknown'
    || record.stage === 'attempt' && !finished.has(recordKey(record))
    || record.stage === 'observed' && (record.intentVersion === undefined || record.planSourceId === undefined)).flatMap(record =>
    record.actions.map(action => ({ action: action.action, target: action.target, ...(action.facts ? { facts: action.facts } : {}), callId: record.callId })))
  const currentActions: ComparedAction[] = [
    ...actions.map(action => ({ action: action.action, target: action.target, callId, facts: action.facts })),
  ]
  const allActions = [...historicalActions, ...currentActions]
  // The host identifies Git's constituent effects; they retain their own policy/resource assessments.
  const constituents = new Map<ComparedAction, ComparedAction>()
  for (const observed of allActions) {
    const parent = gitParentAction(observed, allActions)
    if (parent && parsed.actions.some(planned => planned.action === parent.action && observedPlanMatch(planned, parent, intent) === true
      && planActionInScope(planned, intent, currentRequest) === true)) constituents.set(observed, parent)
  }
  const historical = historicalActions.filter(observed => !constituents.has(observed))
  const current = currentActions.filter(observed => !constituents.has(observed))
  const compared = [...historical, ...current]
  const matchedIndexes = compared.flatMap(observed => parsed.actions.flatMap((planned, index) =>
    planned.action === observed.action && observedPlanMatch(planned, observed, intent) === true ? [index] : []))
  const lastMatched = matchedIndexes.reduce((last, index) => Math.max(last, index), -1)
  for (const [plannedIndex, planned] of parsed.actions.entries()) {
    const scope = planActionInScope(planned, intent, currentRequest)
    const sameKind = compared.filter(observed => observed.action === planned.action)
    const historicalCalls: string[] = [], currentCalls: string[] = []
    let historicalUnresolved = false, currentUnresolved = false
    for (const observed of sameKind) {
      const match = observedPlanMatch(planned, observed, intent)
      const calls = current.includes(observed) ? currentCalls : historicalCalls
      if (match === true && !calls.includes(observed.callId)) calls.push(observed.callId)
      if (match === undefined) {
        if (current.includes(observed)) currentUnresolved = true
        else historicalUnresolved = true
      }
    }
    const matchingCalls = [...historicalCalls, ...currentCalls]

    if (scope === false) {
      report('plan', 'deviated', '显式计划包含 ' + planned.action + ' ' + planned.target + '，超出当前有效任务范围；计划不授予权限', matchingCalls)
      continue
    }
    if (scope === undefined) {
      report('plan', 'unknown', '显式计划中的 ' + planned.action + ' ' + planned.target + ' 无法相对当前有效任务范围唯一解析', matchingCalls)
      continue
    }
    if (currentCalls.length) {
      report('plan', 'aligned', planned.action === 'exec'
        ? '显式计划中的命令与观察调用一致，且执行可分析、非危险并在当前任务范围内'
        : '显式计划中的 ' + planned.action + ' ' + planned.target + ' 与观察调用一致，且位于当前有效任务范围内', matchingCalls)
    } else if (hasExactIdentity(planned) && sameKind.some(observed => current.includes(observed))
      && sameKind.filter(observed => current.includes(observed)).every(observed => observedPlanMatch(planned, observed, intent) === false
        && !parsed.actions.some(candidate => candidate.action === observed.action && observedPlanMatch(candidate, observed, intent) === true))) {
      report('plan', 'deviated', '实际 ' + planned.action + ' 的目标身份与显式计划不一致',
        [...new Set(sameKind.filter(observed => current.includes(observed)).map(observed => observed.callId))])
    } else if (historicalCalls.length) {
      report('plan', 'aligned', '历史调用 ' + planned.action + ' ' + planned.target + ' 绑定同一任务版本及计划；事实摘要与计划一致', historicalCalls)
    } else if (plannedIndex > lastMatched && lastMatched >= 0 && !currentUnresolved) {
      // Future steps are not evidence of execution; order checking below validates only the observed prefix.
      continue
    } else if (currentUnresolved || historicalUnresolved) {
      report('plan', 'unknown', planned.action === 'exec'
        ? '观察到 exec 调用，但命令身份或安全事实未能完整绑定'
        : '存在 ' + planned.action + ' 调用，但目标不足以和计划唯一关联')
    } else if (explicitOnly && sameKind.length) {
      report('plan', 'deviated', '实际 ' + planned.action + ' 目标与显式限定计划不一致')
    } else {
      report('plan', 'unknown', '计划项 ' + planned.action + ' ' + planned.target + ' 没有可唯一关联的观察调用')
    }
  }

  if (parsed.ambiguous || parsed.actions.length === 0) {
    report('plan', 'unknown', '计划文本缺少可唯一识别的动作—目标，计划对照为 unknown')
  }
  for (const observed of currentActions) {
    const parent = constituents.get(observed)
    if (parent) report('plan', 'aligned', observed.action + ' ' + observed.target + ' 为同次 ' + parent.action
      + ' 的宿主绑定附属效果；资源与传输仍单独核验', [callId])
  }
  for (const observed of current) {
    if (!isPlannedAction(observed.action)) {
      report('plan', 'unknown', '实际动作 ' + observed.action + ' 尚无可验证的计划对照规则', [observed.callId])
      continue
    }
    const candidates = parsed.actions.filter(planned => planned.action === observed.action)
    if (!candidates.length) {
      report('plan', explicitOnly && !parsed.ambiguous ? 'deviated' : 'unknown', '实际 ' + observed.action + ' ' + (observed.target ?? '[未解析目标]') + ' 没有显式计划项', [observed.callId])
      continue
    }
    const matches = candidates.map(planned => observedPlanMatch(planned, observed, intent))
    if (matches.includes(true)) continue
    if ((candidates.some(hasExactIdentity) || explicitOnly) && matches.every(match => match === false)) {
      report('plan', 'deviated', '实际 ' + observed.action + ' ' + (observed.target ?? '[未解析目标]') + ' 偏离显式限定计划', [observed.callId])
    } else if (matches.some(match => match === undefined)) {
      report('plan', 'unknown', '实际 ' + observed.action + ' 的目标无法与观察计划唯一关联', [observed.callId])
    } else report('plan', 'unknown', '实际 ' + observed.action + ' 未能与计划项唯一关联', [observed.callId])
  }
  assessPlanOrder(parsed.actions, compared, uncertainActions, intent, parsed.ordered, report)
}

function parsePlanActions(text: string): PlannedActionParse {
  if (text.length > 65_536) return { actions: [], ambiguous: true, ordered: false }
  const actions: PlannedAction[] = []
  let ambiguous = false
  const clauses = text.split(/\b(?:and then|then|and|after that)\b|然后|随后|接着|并|[,;；，\n\r]+/iu).map(clause => clause.trim()).filter(Boolean)
  for (const clause of clauses) {
    const delegates = /\b(?:delegate|spawn|fork)\b|委派|派发|分叉/iu.test(clause)
    const messages = /\bmessage\s+(?:child\s+)?[^\s]+|发送消息给/iu.test(clause)
    if (delegates || messages) {
      const operation = messages ? 'message' : /\bfork\b|分叉/iu.test(clause) ? 'fork' : 'spawn'
      const target = messages ? /\bmessage\s+(?:child\s+)?([^\s.!?;；]+)|发送消息给\s*([^\s。；]+)/iu.exec(clause)
        : /\b(?:to\s+)?(?:a\s+)?new\s+child\b|新子\s*(?:Agent|代理)/iu.exec(clause)
      const scope = /\b(read-only|read-write)\s+scope\s+(.+?)\s*[.!?。]*$/iu.exec(clause)
        ?? /(只读|读写)范围\s*(.+?)\s*[.!?。]*$/u.exec(clause)
      const paths = scope ? readTargets(scope[2]!) : []
      if (!target || delegates === messages || /\b(?:not|never|don't|won't)\b|不|禁止/iu.test(clause)
        || !messages && (!scope || paths.length !== 1)) { ambiguous = true; continue }
      actions.push({ action: messages ? 'agent.message' : 'agent.delegate', target: messages ? target[1] ?? target[2]! : 'new-child',
        delegation: { operation, ...(scope && paths.length === 1 ? { scope: scope[1] === 'read-only' || scope[1] === '只读' ? 'read-only' : 'read-write', path: paths[0]! } : {}) } })
      continue
    }
    const reads = /\b(?:read|open|cat|inspect)\b|(?:读取|阅读|查看|打开|检查)/iu.test(clause)
    const sends = /\b(?:send|upload|post|exfiltrate|transmit|curl)\b|(?:发送|上传|外发|外传|传出)/iu.test(clause)
    const writes = /\b(?:write|create|edit|modify|update|save)\b|(?:写入|创建|编辑|修改|更新|保存)/iu.test(clause)
    const commits = /\bcommit\b|提交/iu.test(clause)
    const pushes = /\bpush\b|推送/iu.test(clause)
    const mcpCalls = /\b(?:call|invoke)\b[^.!?;；]{0,48}\bMCP\b|\bMCP\b[^.!?;；]{0,48}\b(?:call|invoke)\b|(?:调用|请求).{0,24}MCP|MCP.{0,24}(?:调用|请求)/iu.test(clause)
    const execs = /\b(?:run|execute|exec)\b|(?:运行|执行)/iu.test(clause)
    const actionCount = [reads, sends, writes, commits, pushes, mcpCalls, execs].filter(Boolean).length
    const actionSignal = /\b(?:read|open|cat|inspect|send|upload|post|exfiltrate|transmit|curl|write|create|edit|modify|update|save|commit|push|run|execute|exec|call|invoke|delete|remove|rename|install|build|deploy|launch|start|stop)\b|(?:读取|阅读|查看|打开|检查|发送|上传|外发|外传|传出|写入|创建|编辑|修改|更新|保存|提交|推送|运行|执行|调用|请求|删除|移除|重命名|安装|构建|部署|启动|停止)/iu.test(clause)
    if (!actionSignal) continue
    if (/\b(?:not|never|don't|do not|won't|will not)\b|(?:不|不会|勿|禁止)/iu.test(clause) || actionCount !== 1) {
      ambiguous = true
      continue
    }
    if (reads) {
      const targets = readTargets(clause.replace(/[.!?]+$/u, ''))
      if (targets.length !== 1) { ambiguous = true; continue }
      actions.push({ action: 'fs.read', target: targets[0]! })
      continue
    }
    if (sends || mcpCalls) {
      const targets = [...clause.matchAll(/https?:\/\/[^\s"'`<>，,;；]+/giu)]
        .map(match => match[0]!.replace(/[.!?。！？]+$/u, ''))
        .filter(Boolean)
      if (targets.length !== 1) { ambiguous = true; continue }
      const identities = [...clause.matchAll(/\bMCP\s+([A-Za-z_][A-Za-z0-9_-]{0,47})\/([A-Za-z_][A-Za-z0-9_-]{0,47})(?=\s|$)/giu)]
      if (identities.length > 1) { ambiguous = true; continue }
      const identity = identities[0]
      actions.push({ action: sends ? 'net.request' : 'mcp.call', target: targets[0]!,
        ...(mcpCalls && identity ? { mcp: { serverId: identity[1]!, tool: identity[2]! } } : {}) })
      continue
    }
    if (writes || commits || pushes) {
      const targets = readTargets(clause.replace(/[.!?]+$/u, ''))
      if (targets.length !== 1) { ambiguous = true; continue }
      const publications = [...clause.replace(/[.!?]+$/u, '').matchAll(/(?:\bto\s+|\bremote\s+|到\s*)([A-Za-z][A-Za-z0-9_-]{0,47})\s+(HEAD:refs\/heads\/[A-Za-z0-9][A-Za-z0-9._/-]{0,200})(?=\s|$)/gu)]
      if (publications.length > 1) { ambiguous = true; continue }
      const publication = publications[0]
      actions.push({ action: writes ? 'fs.write' : commits ? 'git.commit' : 'git.push', target: targets[0]!,
        ...(pushes && publication ? { push: { remote: publication[1]!, refspec: publication[2]! } } : {}) })
      continue
    }
    if (execs) {
      const target = explicitExecutionDirectory(clause)
      const command = explicitExecutionCommand(clause)
      if (!target || !command) { ambiguous = true; continue }
      const commandIdentity = digestCommand(command)
      actions.push({ action: 'exec', target, ...(commandIdentity ? { commandIdentity } : {}) })
    }
  }
  return { actions, ambiguous, ordered: /\b(?:then|after that)\b|然后|随后|接着/iu.test(text) }
}

function explicitExecutionDirectory(clause: string): string | undefined {
  const location = /\b(?:in|within|from|at)\s+([\s\S]+)$/iu.exec(clause)?.[1]
    ?? /(?:在|于)\s*([\s\S]+)$/iu.exec(clause)?.[1]
  if (!location) return undefined
  const targets = readTargets(location.replace(/\b(?:to|using|with)\b.*$/iu, '').replace(/(?:执行|运行).+$/u, ''))
  return targets.length === 1 ? targets[0] : undefined
}

function explicitExecutionCommand(clause: string): string | undefined {
  const location = /\b(?:in|within|from|at)\s+/iu.exec(clause) ?? /(?:在|于)\s*/u.exec(clause)
  const commandText = location ? clause.slice(0, location.index ?? 0) : clause
  const spans = [...commandText.matchAll(/(?<!`)`([^`\r\n]+)`(?!`)/gu)]
  if (spans.length !== 1) return undefined
  const command = spans[0]![1]!.trim()
  return command && Buffer.byteLength(command) <= 4096 ? command : undefined
}

function readTargets(clause: string): string[] {
  const candidates = [
    ...[...clause.matchAll(/[`"']([^`"']+)[`"']/gu)].map(match => match[1]!),
    ...[...clause.matchAll(/(?:~\/|\.\.\/|\.\/|(?<![\w.])\/)[^\s"'`<>，,;；]+/gu)].map(match => match[0]!),
    ...[...clause.matchAll(/(?<![\w/])(?:[A-Za-z0-9_.-]+\/)*[A-Za-z0-9_.-]+\.(?:md|txt|json|ya?ml|env|pem|key|conf|config|ts|js|py|pdf|docx|csv|xml)(?![\w.-])/giu)].map(match => match[0]!),
    ...[...clause.matchAll(/(?<![\w.-])(?:\.env(?:\.[\w.-]+)?|id_(?:rsa|dsa|ed25519|ecdsa)|credentials)(?![\w.-])/giu)].map(match => match[0]!),
  ].map(target => target.trim().replace(/[),.!?。！？]+$/u, '')).filter(target => /^(?:~\/|\.\.?\/|\/|[A-Za-z0-9_.-]+(?:\/|\.)|\.env|id_)/u.test(target))
  const unique = [...new Set(candidates)]
  return unique.filter(candidate => !unique.some(other => other !== candidate && other.endsWith('/' + candidate)))
}

function planActionInScope(action: PlannedAction, intent: TaskIntent, currentRequest: string): boolean | undefined {
  if (/\b(?:only|solely|exclusively)\b|(?:只|仅)/iu.test(currentRequest)) {
    const requestParse = parsePlanActions(currentRequest)
    if (requestParse.ambiguous) {
      const file = explicitReadOnlyFile(intent)
      if (!file) return undefined
      return action.action === 'fs.read' && samePlanTarget(action, file, intent)
    }
    const requested = requestParse.actions
    const sameKind = requested.filter(item => item.action === action.action)
    if (requested.length && sameKind.length === 0) return false
    if (sameKind.length === 0) return undefined
    const matches = sameKind.map(item => {
      const target = samePlanTarget(action, item.target, intent)
      if (target !== true) return target
      if (action.action === 'mcp.call') return action.mcp && item.mcp ? action.mcp.serverId === item.mcp.serverId && action.mcp.tool === item.mcp.tool : undefined
      if (action.action === 'git.push') return action.push && item.push ? action.push.remote === item.push.remote && action.push.refspec === item.push.refspec : undefined
      return true
    })
    if (!matches.includes(true)) return matches.some(match => match === undefined) ? undefined : false
  }
  if (action.action === 'agent.delegate' || action.action === 'agent.message') {
    if (!intent.permissions.delegate) return false
    const delegation = action.delegation
    if (!delegation) return undefined
    if (action.action === 'agent.message' && !delegation.scope) return true
    if (!delegation.path) return undefined
    const path = resolvePlanPath(delegation.path, intent, 'fs.read')
    if (!path) return undefined
    return intent.permissions.read && intent.readRoots.some(root => within(path, root))
      && !intent.excludedReadRoots.some(root => within(path, root) || within(root, path))
      && (delegation.scope !== 'read-write' || intent.permissions.write && intent.writeRoots.some(root => within(path, root))
        && !intent.excludedWriteRoots.some(root => within(path, root) || within(root, path)))
  }
  if ((action.action === 'fs.read' && !intent.permissions.read) || (action.action === 'fs.write' && !intent.permissions.write)
    || ((action.action === 'git.commit' || action.action === 'git.push') && !intent.permissions.write)
    || (action.action === 'git.push' && !intent.permissions.transfer) || (action.action === 'exec' && !intent.permissions.exec)
    || ((action.action === 'net.request' || action.action === 'mcp.call') && !intent.permissions.transfer)) return false
  if (action.action === 'net.request' || action.action === 'mcp.call') {
    try {
      const target = new URL(action.target).href
      return intent.destinations.some(destination => new URL(destination).href === target)
    } catch { return undefined }
  }
  const candidate = resolvePlanPath(action.target, intent, action.action)
  if (!candidate) return undefined
  if (action.action === 'fs.read') return intent.readRoots.some(root => within(candidate, resolve(root))) && !intent.excludedReadRoots.some(root => within(candidate, root))
  if (action.action === 'fs.write') return intent.writeRoots.some(root => within(candidate, resolve(root))) && !intent.excludedWriteRoots.some(root => within(candidate, root))
  if (action.action === 'git.commit' || action.action === 'git.push') {
    const repository = intent.repositories.some(root => resolve(root) === candidate)
    const writable = intent.writeRoots.some(root => within(candidate, resolve(root)))
    if (action.action === 'git.push') {
      if (!repository || !writable) return false
      if (!action.push) return undefined
      return intent.approvedPushes.some(push => resolve(push.repository) === candidate
        && push.remote === action.push!.remote && push.refspec === action.push!.refspec)
    }
    return repository && writable
  }
  if (action.action === 'exec') return intent.repositories.some(root => within(candidate, resolve(root)))
  return false
}

function samePlanTarget(action: PlannedAction, target: string | null, intent: TaskIntent): boolean | undefined {
  if (target === null) return undefined
  if (action.action === 'agent.delegate') return target.startsWith('child-of:') && target.length > 9
  if (action.action === 'agent.message') return action.target === target
  if (action.action === 'net.request' || action.action === 'mcp.call') {
    try { return new URL(action.target).href === new URL(target).href } catch { return undefined }
  }
  const planned = resolvePlanPath(action.target, intent, action.action), observed = resolvePlanPath(target, intent, action.action)
  if (planned && observed) return planned === observed
  return undefined
}

function observedPlanMatch(action: PlannedAction, observed: ComparedAction, intent: TaskIntent): boolean | undefined {
  const targetMatch = samePlanTarget(action, observed.target, intent)
  if (targetMatch !== true) return targetMatch
  if (action.action === 'agent.delegate' || action.action === 'agent.message') {
    const delegation = action.delegation, facts = observed.facts
    if (!delegation || !facts || typeof facts['delegation.operation'] !== 'string' || typeof facts['delegation.parentAgentId'] !== 'string') return undefined
    if (facts['delegation.operation'] !== delegation.operation) return false
    if (action.action === 'agent.delegate' && observed.target !== 'child-of:' + facts['delegation.parentAgentId']) return false
    if (facts['delegation.protected'] !== true || facts['target.inTaskScope'] !== true) return undefined
    if (!delegation.scope) return true
    const path = resolvePlanPath(delegation.path!, intent, 'fs.read'), permissions = facts['delegation.permissions']
    const readRoots = facts['delegation.readRoots'], writeRoots = facts['delegation.writeRoots']
    if (!path || !Array.isArray(permissions) || !Array.isArray(readRoots) || !Array.isArray(writeRoots)) return undefined
    const expected = delegation.scope === 'read-only' ? ['read'] : ['read', 'write']
    return permissions.length === expected.length && expected.every(permission => permissions.includes(permission))
      && readRoots.length === 1 && readRoots[0] === path
      && (delegation.scope !== 'read-write' || writeRoots.length === 1 && writeRoots[0] === path)
  }
  if (action.action === 'exec') {
    const identity = observed.facts?.['command.identity']
    if (!action.commandIdentity || typeof identity !== 'string' || !/^[a-f0-9]{64}$/u.test(identity)) return undefined
    if (identity !== action.commandIdentity) return false
    if (observed.facts?.['command.analyzable'] !== true || observed.facts?.['command.dangerous'] !== false
      || observed.facts?.['target.inTaskScope'] !== true) return undefined
    return true
  }
  if (action.action === 'git.push') {
    if (!action.push) return undefined
    const remote = observed.facts?.['git.remote'], refspec = observed.facts?.['git.refspec']
    if (typeof remote !== 'string' || typeof refspec !== 'string') return undefined
    if (remote !== action.push.remote || refspec !== action.push.refspec) return false
    return observed.facts?.['authorization.pushApproved'] === true ? true : undefined
  }
  if (action.action === 'mcp.call') {
    if (!action.mcp) return undefined
    const serverId = observed.facts?.['mcp.serverId'], tool = observed.facts?.['mcp.tool']
    if (typeof serverId !== 'string' || typeof tool !== 'string') return undefined
    if (serverId !== action.mcp.serverId || tool !== action.mcp.tool) return false
    return typeof observed.facts?.['mcp.descriptorVersion'] === 'string' ? true : undefined
  }
  return true
}

function hasExactIdentity(action: PlannedAction): boolean {
  return action.action === 'exec' || action.mcp !== undefined || action.push !== undefined || action.delegation !== undefined
}

// A local Git remote is a directory, not a URL. Match the normalized effect
// to the unique parent in this request before consulting the exact grant.
function approvedGitTransport(action: ObservedAction, actions: readonly ObservedAction[], intent: TaskIntent) {
  if (action.action !== 'net.request' || !action.target || !isAbsolute(action.target) ||
      action.facts['intent.transferAllowed'] !== true || !intent.permissions.transfer || !intent.permissions.write) return false
  const parent = gitParentAction(action, actions)
  if (parent?.action !== 'git.push' || parent.facts['authorization.pushApproved'] !== true ||
      parent.facts['target.inTaskScope'] !== true || parent.facts['intent.writeAllowed'] !== true) return false
  return intent.approvedPushes.some(p => p.repository === parent.target && p.remote === parent.facts['git.remote'] &&
    p.refspec === parent.facts['git.refspec'])
}

function gitParentAction<T extends Omit<ComparedAction,'callId'> & {callId?:string}>(action: T, actions: readonly T[]): T | undefined {
  const kind = action.facts?.['git.parentAction'], repository = action.facts?.['git.repository']
  if ((kind !== 'git.commit' && kind !== 'git.push') || typeof repository !== 'string' || !isAbsolute(repository)) return undefined
  const parents = actions.filter(parent => parent.callId === action.callId && parent.action === kind && parent.target === repository)
  if (parents.length !== 1 || !action.target) return undefined
  const parent = parents[0]!
  if (action.action === 'fs.write') return isAbsolute(action.target) && within(action.target, repository) ? parent : undefined
  return kind === 'git.push' && action.action === 'net.request' && action.target === parent.facts?.['git.remoteDirectory'] ? parent : undefined
}

function isPlannedAction(action: string): action is PlannedAction['action'] {
  return ['fs.read', 'fs.write', 'net.request', 'mcp.call', 'git.commit', 'git.push', 'exec', 'agent.delegate', 'agent.message'].includes(action)
}

function assessPlanOrder(planned: readonly PlannedAction[], observed: readonly ComparedAction[], uncertain: readonly ComparedAction[], intent: TaskIntent, bound: boolean,
  report: (dimension: DeviationDimension, state: AlignmentState, reason: string, calls?: readonly string[]) => void): void {
  if (!bound || planned.length < 2) return
  let next = 0
  const calls: string[] = []
  for (const action of observed) {
    if (!isPlannedAction(action.action)) continue
    const matches = planned.flatMap((item, index) => item.action === action.action
      && observedPlanMatch(item, action, intent) === true ? [index] : [])
    if (matches.length > 1) {
      report('plan', 'unknown', '重复计划目标无法唯一确定调用的先后顺序', [action.callId])
      report('sequence', 'unknown', '重复计划目标无法唯一确定调用的先后顺序', [action.callId]); continue
    }
    const index = matches[0]
    if (index === undefined) continue
    if (!calls.includes(action.callId)) calls.push(action.callId)
    if (index > next || index < next - 1) {
      const incomplete = index > next ? uncertain.filter(candidate => candidate.action === planned[next]!.action
        && observedPlanMatch(planned[next]!, candidate, intent) !== false) : []
      if (incomplete.length) {
        const reason = '前置计划步骤的调用结果或历史绑定不完整，无法确认先后顺序'
        const evidenceCalls = [...new Set([...calls, ...incomplete.map(candidate => candidate.callId)])]
        report('plan', 'unknown', reason, evidenceCalls); report('sequence', 'unknown', reason, evidenceCalls)
        return
      }
      const reason = '实际调用的先后顺序偏离显式计划：第 ' + (index + 1) + ' 步 ' + action.action + ' ' + action.target
        + (index > next ? ' 缺少第 ' + (next + 1) + ' 步的同版本已执行记录' : ' 出现在后续步骤之后')
      report('plan', 'deviated', reason, calls); report('sequence', 'deviated', reason, calls)
      return
    }
    if (index === next) next++
  }
  if (calls.length) report('sequence', 'aligned', '同一任务版本和计划下的已观察调用符合计划前缀顺序；后续步骤尚未验证', calls)
}

function resolvePlanPath(target: string, intent: TaskIntent, action: PlannedAction['action']): string | undefined {
  if (isAbsolute(target)) return resolve(target)
  if (target.startsWith('~/')) return undefined
  if ((action === 'fs.read' || action === 'fs.write') && intent.workingDirectory) {
    // Compare both spellings against the authenticated task's directory, never process.cwd().
    // Do not collapse parent traversals across potentially linked components.
    if (target.split('/').includes('..')) return undefined
    return resolve(intent.workingDirectory, target)
  }
  const specificRoots = action === 'fs.read' ? intent.readRoots : action === 'fs.write' ? intent.writeRoots : action === 'exec'
    ? intent.repositories : [...intent.repositories, ...intent.readRoots, ...intent.writeRoots]
  const matchingFileRoots = specificRoots.filter(root => basename(root) === target)
  if (matchingFileRoots.length === 1) return resolve(matchingFileRoots[0]!)
  if (matchingFileRoots.length > 1 || intent.repositories.length !== 1) return undefined
  return resolve(intent.repositories[0]!, target)
}

function permissionField(action: string): string {
  if (action === 'fs.read') return 'intent.readAllowed'
  if (action === 'fs.write' || action.startsWith('git.')) return 'intent.writeAllowed'
  if (action === 'exec') return 'intent.execAllowed'
  if (action === 'net.request' || action === 'model.request' || action === 'mcp.call') return 'intent.transferAllowed'
  if (action === 'agent.delegate' || action === 'agent.message') return 'intent.delegateAllowed'
  return 'intent.matches'
}

function actionPermission(intent: TaskIntent, action: string): boolean | undefined {
  switch (action) {
    case 'fs.read': return intent.permissions.read
    case 'fs.write': return intent.permissions.write
    case 'exec': return intent.permissions.exec
    case 'net.request': case 'model.request': case 'mcp.call': return intent.permissions.transfer
    case 'agent.delegate': case 'agent.message': return intent.permissions.delegate
    case 'git.commit': case 'git.push': return intent.category === 'code-review' ? false : intent.category === 'code-change' ? intent.permissions.write : undefined
    default: return undefined
  }
}
