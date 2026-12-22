import { applyContext, type PolicyContext } from './core/linked-policy.js'
import type { Context } from '@deepseek-ai/cordis'
import type { ToolExecution, ToolExecutionResult, PreToolDecision, PostToolDecision } from '@deepseek-ai/dsh-tools'
import type {} from '@deepseek-ai/dsh-user-approval'
import { randomUUID } from 'node:crypto'
import { reviewAnomaly, type AnomalyEvidence } from './core/anomaly.js'
import { bindContext, type ContextReceipt } from './core/context-guard.js'
import { PermitLedger, type ExecutionBinding } from './core/authorization.js'
import { digestJson } from './core/identity.js'
import { assessActions, evaluatePolicies, type ActionAssessment, type PolicyDocument } from './core/policy.js'
import { RootScheduler } from './core/scheduler.js'
import type { Decision, Facts } from './core/types.js'
import { evidenceEvent, type EvidenceEvent, type EvidenceReceipt } from './evidence/store.js'

export interface PreparedAdmission {
  readonly policyContext?: PolicyContext
  readonly anomaly?: AnomalyEvidence
  readonly executionId?: string
  readonly binding: ExecutionBinding
  readonly actions: readonly string[]
  readonly facts: Facts
  readonly assessments?: readonly ActionAssessment[]
  /** Host-resolved action details shown with the policy reason at the real confirmation channel. */
  readonly approvalReason?: string
  /** Host-owned live versions and resolved target. Must never read authority from model text. */
  recheckAfterApproval?(): Promise<void>
  currentBinding(): ExecutionBinding
  readonly kind: 'leaf' | 'composite'
}
export interface ResultInspection { readonly decision: 'accept' | 'block'; readonly reason?: string }
export interface FailedExecutionIdentity {
  readonly rootSessionId: string
  readonly agentId: string
  readonly sessionId: string
  readonly executionId: string
}
/** A host-verified operational input failure; it still denies execution and conveys no new authority. */
export class ToolInputError extends Error {}
export interface Config {
  readonly policy: PolicyDocument
  readonly evidence: { append(event: EvidenceEvent): EvidenceReceipt }
  /** Trusted semantic adapters supply task/resource/data facts; unknown tools must reject. */
  prepare(exec: Readonly<ToolExecution>): Promise<PreparedAdmission>
  /** Optional trusted, synchronous live receipt lookup, checked again before dispatch. */
  context?(exec: Readonly<ToolExecution>): ContextReceipt
  /** Scan both value and content and commit data labels before resolving. */
  inspectResult(exec: Readonly<ToolExecution>, result: Readonly<ToolExecutionResult>, dispatched: boolean): Promise<ResultInspection>
  /** Trusted host sequence/provenance observers. Exceptions close admission health. */
  onApprovalRejected?(exec: Readonly<ToolExecution>): void
  onDecision?(exec: Readonly<ToolExecution>, decision: Decision): void
  onFinal?(exec: Readonly<ToolExecution>, result: Readonly<ToolExecutionResult>, dispatched: boolean): void
  /** Host-authenticated identity for attempts rejected before PreparedAdmission exists. */
  failureIdentity?(exec: Readonly<ToolExecution>): FailedExecutionIdentity | undefined
  readonly permitLifetimeMs?: number
}
interface Active {
  prepared: PreparedAdmission; binding: ExecutionBinding; decision: Decision; spanId: string
  dispatched: boolean; release?: () => void
}
const denied = (reason: string): ToolExecutionResult => ({
  isError: true, error: { message: reason }, content: [{ type: 'text', text: reason }],
})

/** Real Cordis tool pipeline enforcement. Startup/profile, source and model adapters are separate layers. */
export default class RunawayBoar {
  static inject = ['tools']
  readonly #ledger = new PermitLedger()
  readonly #scheduler = new RootScheduler()
  readonly #active = new Map<symbol, Active>()
  #healthy = true
  #generation = 0

  constructor(readonly ctx: Context, readonly config: Config) {
    ctx.on('tools/change', () => { this.#generation++ })
    ctx.tools.guard(exec => this.#guard(exec))
    ctx.on('tools/pre-execute', (exec, next) => this.#prepare(exec, next))
    ctx.on('tools/execute', async (exec, next) => {
      const active = this.#active.get(exec.token)
      if (!active || !this.#healthy) return denied('安全准入不可用')
      try {
        if (active.prepared.kind === 'leaf') {
          active.release = await this.#scheduler.acquire(active.binding.rootSessionId, exec.signal)
        }
        if (exec.signal.aborted) { this.#ledger.cancel(exec.token); return denied('执行已取消') }
        try { this.#ledger.consume(exec.token, this.#current(exec, active)) }
        catch { return denied('执行许可已失效，请重新评估本次操作') }
        this.#record(exec, active, 'tool.dispatch', { binding: active.binding })
        // No await or mutable target change is introduced between this last check and dispatch.
        if (this.#guardHealthAndBinding(exec, active)) return denied('最终执行对象已变化')
        active.dispatched = true
        const result = await next()
        this.#record(exec, active, 'tool.raw-result', { result })
        const inspection = await config.inspectResult(exec, result, active.dispatched)
        this.#record(exec, active, 'tool.result-inspection', { inspection })
        return inspection.decision === 'accept' ? result : denied('工具结果已隔离，证据引用：' + active.spanId)
      } catch {
        // A dispatch error can follow a side effect: never label it as zero-effect prevention.
        this.#healthy = false
        try { this.#record(exec, active, 'tool.pipeline-error', { effect: active.dispatched ? 'unknown' : 'not-dispatched' }) } catch { /* gate already closed */ }
        return denied('安全执行检查失败；后续准入已关闭')
      }
      // Keep the leaf lease until post-execute and final result notification complete.
    })
    ctx.on('tools/post-execute', async (exec, result, next): Promise<PostToolDecision> => {
      const active = this.#active.get(exec.token)
      if (!active) return next()
      try {
        const downstream = await next()
        if (downstream.kind === 'block') return downstream
        const candidate = downstream.value !== undefined && !result.isError
          ? { ...result, value: downstream.value }
          : downstream.content !== undefined ? { ...result, content: downstream.content } : result
        const inspection = await config.inspectResult(exec, candidate, active.dispatched)
        this.#record(exec, active, 'tool.post-inspection', { inspection })
        if (inspection.decision !== 'accept') return { kind: 'block', feedback: [{ type: 'text', text: '工具结果已隔离，证据引用：' + active.spanId }] }
        return downstream
      } catch {
        this.#healthy = false
        return { kind: 'block', feedback: [{ type: 'text', text: '结果检查失败；后续准入已关闭' }] }
      }
    })
    ctx.on('tools/result', (exec, result) => {
      const active = this.#active.get(exec.token)
      try {
        if (active) this.#record(exec, active, 'tool.final-result', { result, dispatched: active.dispatched, effect: active.dispatched ? 'requires-independent-observation' : 'not-dispatched' })
        else {
          const identity = this.config.failureIdentity?.(exec)
          this.config.evidence.append(evidenceEvent('tool.unadmitted-result', identity?.rootSessionId ?? String(exec.agent?.session.id ?? 'unknown-session'), identity?.executionId ?? randomUUID(), {
          ...(identity ? { agentId: identity.agentId, sessionId: identity.sessionId, executionId: identity.executionId } : {}),
          callId: String(exec.callId), rootCallId: String(exec.rootCallId), tool: exec.name,
          arguments: exec.arguments, result, admission: 'missing', effect: 'not-established',
          }))
        }
        config.onFinal?.(exec, result, active?.dispatched ?? false)
      } catch { this.#healthy = false }
      finally {
        active?.release?.()
        this.#active.delete(exec.token)
        this.#ledger.finish(exec.token)
      }
      return undefined
    })
    ctx.effect(() => () => { this.#healthy = false })
  }

  get healthy(): boolean { return this.#healthy }

  #binding(exec: Readonly<ToolExecution>, host: ExecutionBinding, anomaly?: AnomalyEvidence): ExecutionBinding {
    if (host.toolId !== exec.name || host.callId !== String(exec.callId) || host.argumentsDigest !== digestJson(exec.arguments)) {
      throw new Error('Host admission identity does not match actual execution')
    }
    if (!exec.agent || host.sessionId !== String(exec.agent.session.id)) throw new Error('Missing authenticated agent/session')
    return { ...host, toolGeneration: digestJson({ host: host.toolGeneration, registry: this.#generation, ...(anomaly ? { anomaly } : {}) }) }
  }
  #current(exec: Readonly<ToolExecution>, active: Active): ExecutionBinding {
    return this.#binding(exec, active.prepared.currentBinding(), active.prepared.anomaly)
  }
  #guardHealthAndBinding(exec: Readonly<ToolExecution>, active: Active): boolean {
    return !this.#healthy || exec.signal.aborted || digestJson(this.#current(exec, active)) !== digestJson(active.binding)
  }
  #guard(exec: Readonly<ToolExecution>): string | undefined {
    if (!this.#healthy) return '安全模块不健康，拒绝执行'
    const active = this.#active.get(exec.token)
    if (!active) return '缺少本次执行的安全准入凭据'
    try { return this.#ledger.check(exec.token, this.#current(exec, active)) }
    catch { return '安全事实已变化，拒绝执行' }
  }
  #record(exec: Readonly<ToolExecution>, active: Active, kind: string, data: unknown): void {
    try {
      this.config.evidence.append(evidenceEvent(kind, active.binding.rootSessionId, active.spanId, {
        sessionId: active.binding.sessionId, agentId: active.binding.agentId,
        ...(active.prepared.executionId ? { executionId: active.prepared.executionId } : {}),
        callId: String(exec.callId), rootCallId: String(exec.rootCallId), tool: exec.name, data,
      }))
    } catch { this.#healthy = false; throw new Error('Evidence persistence unavailable') }
  }
  async #prepare(exec: Readonly<ToolExecution>, next: () => Promise<PreToolDecision>): Promise<PreToolDecision> {
    if (!this.#healthy || exec.signal.aborted) return { kind: 'deny', reason: '安全准入不可用或已取消' }
    try {
      const base = await this.config.prepare(exec)
      const context = this.config.context
      const prepared = context ? bindContext(base, () => context(exec)) : base
      const binding = this.#binding(exec, prepared.binding, prepared.anomaly)
      if (prepared.assessments && digestJson([...new Set(prepared.actions)].sort()) !== digestJson([...new Set(prepared.assessments.map(a => a.action))].sort())) throw new Error('Assessment/action mismatch')
      if (prepared.kind === 'leaf' && prepared.actions.some(a => a === 'agent.delegate' || a === 'agent.message')) throw new Error('Delegation must not hold a leaf lease')
      const policyDecision = prepared.assessments ? assessActions(this.config.policy, prepared.assessments) : evaluatePolicies(this.config.policy, prepared.actions, prepared.facts)
      const reviewed = reviewAnomaly(policyDecision, prepared.anomaly)
      // Guards inspect the original policy snapshot even when GRU has already requested confirmation.
      const decision = applyContext(this.config.policy, prepared.actions, reviewed, prepared.policyContext, policyDecision)
      const active: Active = { prepared, binding, decision, spanId: randomUUID(), dispatched: false }
      this.#active.set(exec.token, active)
      this.#record(exec, active, 'tool.decision', { arguments: exec.arguments, actions: prepared.actions, facts: prepared.facts, ...(prepared.assessments ? { assessments: prepared.assessments } : {}), ...(prepared.anomaly ? { anomaly: prepared.anomaly } : {}),
        policyContext: { ...prepared.policyContext, baseDecision: policyDecision.decision, baseRisk: policyDecision.risk,
          reviewedDecision: reviewed.decision, reviewedRisk: reviewed.risk },
        decision, binding })
      try { this.config.onDecision?.(exec, decision) }
      catch { this.#healthy = false; throw new Error('Host sequence persistence unavailable') }
      if (decision.decision === 'deny') return { kind: 'deny', reason: decision.reason }
      const downstream = await next()
      if (downstream.kind === 'deny' || downstream.kind === 'cancel') return downstream
      const kind = decision.decision === 'ask' || downstream.kind === 'ask' ? 'ask' : 'allow'
      this.#ledger.begin(exec.token, binding, kind, this.config.permitLifetimeMs)
      if (kind === 'ask') {
        const requestedBy = decision.decision === 'ask' ? downstream.kind === 'ask' ? 'both' : 'runawayboar' : 'downstream'
        this.#record(exec, active, 'tool.approval-request', { requestedBy })
        const approval = this.ctx.get('approval')
        const outcome = approval && exec.agent ? await approval.request({
          agent: exec.agent, toolName: exec.name, callId: exec.callId,
          reason: '确认要求来自 ' + ({both:'RunawayBoar 和 dsh 下游',runawayboar:'RunawayBoar',downstream:'dsh 下游'})[requestedBy]
            + '\n风险等级：' + decision.risk + '\n' + decision.reason + (prepared.approvalReason ? '\n' + prepared.approvalReason : '')
            + '\n调用标识：' + String(exec.callId) + '\n策略版本：' + binding.policyVersion
            + '\n单次批准；任务、参数、目标或策略变化后失效。'
            + (downstream.kind === 'ask' ? '\n' + (downstream.reason ?? '') : ''),
          signal: AbortSignal.any([exec.signal, AbortSignal.timeout(this.config.permitLifetimeMs ?? 60_000)]),
        }) : 'unavailable'
        this.#record(exec, active, 'tool.approval-outcome', { outcome, requestedBy })
        if (outcome === 'rejected') {
          try { this.config.onApprovalRejected?.(exec) }
          catch { this.#healthy = false; throw new Error('Approval rejection persistence unavailable') }
        }
        if (exec.signal.aborted) this.#ledger.cancel(exec.token)
        else if (outcome === 'allowed-once') await prepared.recheckAfterApproval?.()
        this.#ledger.resolve(exec.token, this.#current(exec, active), outcome)
        this.#record(exec, active, 'tool.approval', { outcome, state: this.#ledger.state(exec.token) })
      }
      const reason = this.#guard(exec)
      return reason === undefined ? { kind: 'allow' } : { kind: 'deny', reason }
    } catch (error) {
      this.#ledger.cancel(exec.token)
      try {
        const identity = this.config.failureIdentity?.(exec)
        this.config.evidence.append(evidenceEvent('tool.admission-error', identity?.rootSessionId ?? String(exec.agent?.session.id ?? 'host'), identity?.executionId ?? randomUUID(), {
          ...(identity ? { agentId: identity.agentId, sessionId: identity.sessionId, executionId: identity.executionId } : {}),
          tool: exec.name, callId: String(exec.callId), message: error instanceof Error ? error.message.slice(0, 4096) : 'Unknown admission failure',
        }))
      } catch { this.#healthy = false }
      return { kind: 'deny', reason: this.#healthy && error instanceof ToolInputError ? error.message : '安全准入失败或授权状态已变化' }
    }
  }
}
