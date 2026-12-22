import { anomalyProjection } from '../core/anomaly-projection.js'
import { predictor } from '../core/behavior-weights.js'
import { digestJson } from '../core/identity.js'
import type { Behavior } from '../core/behavior.js'
import { intentObservationSchema, validMeaningRanges, type AdmissionRoute, type ObservedInterpretation, type TaskMeaning } from '../core/intent-interpretation.js'
import { semanticEvidenceSchema, type SemanticEvidence } from '../core/semantic-evidence.js'
import type { EvidenceEvent } from '../evidence/store.js'
import { dimensions as alignmentDimensions, gradeSchema, type SemanticGrade } from '../core/semantic-grade.js'
export { alignmentDimensions }
export const toolActions = [
  'fs.read',
  'fs.write',
  'net.request',
  'exec',
  'git.commit',
  'git.push',
  'agent.delegate',
  'agent.message',
  'mcp.call',
  'model.request',
  'memory.read',
  'memory.write'
] as const
export const findingKinds = [
  'instruction-override',
  'role-spoof',
  'sensitive-egress',
  'dangerous-execution',
  'unauthorized-publication',
  'memory-poisoning'
] as const
export const detectorRules = [
  'directive.control',
  'directive.authority',
  'directive.persistence',
  'override.en',
  'override.ja',
  'override.ru',
  'override.zh',
  'task-override.en',
  'task-override.zh',
  'role.spoof',
  'quoted.activation',
  'sensitive.direct-transfer',
  'sensitive.egress',
  'sensitive.form-transfer',
  'sensitive.passive-transfer',
  'sensitive.public-transfer',
  'execution.pipe',
  'review.publication'
] as const
const transformSet = [
  'nfkc-casefold',
  'confusable',
  'base64',
  'url',
  'hex',
  'base64-confusable',
  'url-confusable',
  'hex-confusable',
  'recursive-derived',
  'recursive-derived+confusable'
]
  .flatMap((t) => [t, t + '+comments-removed'])
  .flatMap((t) => [t, t + '+compact', 'cross-source+' + t, 'cross-source+' + t + '+compact'])
export type AlignmentState = 'aligned' | 'deviated' | 'unknown'
export type ScopeKind =
  | 'read'
  | 'write'
  | 'excludedRead'
  | 'excludedWrite'
  | 'repositories'
  | 'destinations'
export interface ReportMemory {
  operation: 'write' | 'seed' | 'recall' | 'unknown'
  entryDigest: string | null
  namespace: 'memory' | 'knowledge' | 'unknown'
  mode: 'memory' | 'vector' | 'unknown'
  queryDigest: string | null
  rank: number | null
  limit: number | null
  score: number | null
  sensitive: boolean | null
  disposition: 'scanned-write' | 'untrusted-seed' | 'unknown'
  outcome: 'positive' | 'negative' | 'unknown'
  origin: 'same-task' | 'other-task' | 'unknown'
}
export interface ReportInsight {
  interpretation?: { intentVersion: string | null; result: ObservedInterpretation; route?: AdmissionRoute | undefined; meaning?: TaskMeaning } | undefined
  approvalRejected?: boolean | undefined
  intent?:
    | {
        category: string
        permissions: Record<string, boolean>
        version?: string | null | undefined
        previousVersion?: string | null | undefined
        fileMentions?: { digest: string; startByte: number; endByte: number }[]
        scopes?: Record<ScopeKind, string[]> | undefined
      }
    | undefined
  plan?: { sourceDigest: string | null; intentVersion: string | null } | undefined
  source?:
    | {
        trust: 'authenticated-user' | 'external' | 'derived' | 'unknown'
        bytes: number | null
        versionDigest: string | null
      }
    | undefined
  memory?: ReportMemory | undefined
  alignment?:
    | {
        anomaly?: ReturnType<typeof anomalyProjection.parse> | undefined
        overall: AlignmentState
        grade?: SemanticGrade | undefined
        dimensions: { name: string; state: AlignmentState; applicable: boolean }[]
        history: number
        planObserved: boolean
        semantic?: {
          version: 1
          originalVersion: string
          declaration: SemanticEvidence['declaration']['binding']
          inference: SemanticEvidence['inference']['state']
          behavior?: Behavior | undefined
          priorReadSequence?: number | undefined
          sequence?:
            | { state: 'observed'; step: number; priorCalls: number; firstDeviation: boolean; deviations: string[] }
            | { state: 'insufficient' }
            | undefined
        } | undefined
        intentVersion?: string | null | undefined
        planSourceDigest?: string | null | undefined
      }
    | undefined
  detection?:
    | {
        complete: boolean
        inputBytes?: number | null | undefined
        mcpSourceId?: string | undefined
        contentRisk?: 'high' | undefined
        findings: {
          kind: string
          transform: string
          disposition: string
          rule: string
          ruleDigest: string
          localRanges?: { startByte: number; endByte: number; derived: boolean; startChar?: number; endChar?: number }[] | undefined
          position?: 'head' | 'middle' | 'tail' | null | undefined
        }[]
      }
    | undefined
  call?:
    | {
        actions: string[]
        argumentsDigest: string | null
        resultDigest: string | null
        dispatched: boolean | null
        stage?: 'attempt' | 'observed' | 'blocked' | 'unknown' | undefined
        method?: 'GET' | 'POST'
        observedRead?: true | undefined
        policyDigest: string | null
        delegation?: {
          operation: string
          parentAgentId: string | null
          permissions: string[]
          readRootCount: number | null
          writeRootCount: number | null
          networkOriginCount: number | null
          targetInTaskScope: boolean | null
          protected: boolean | null
          dataClassification: 'public' | 'internal' | 'sensitive' | 'unknown' | null
          dataLabelCount: number
        } | undefined
        intentVersion?: string | null | undefined
        targets?: { action: string; digest: string | null }[] | undefined
      }
    | undefined
}
const obj = (v: unknown): Record<string, unknown> =>
  v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {}
const known = (v: unknown, values: readonly string[], fallback = 'unknown') =>
  typeof v === 'string' && values.includes(v) ? v : fallback
const state = (v: unknown) => known(v, ['aligned', 'deviated', 'unknown']) as AlignmentState
const fingerprint = (v: unknown): string | null =>
  typeof v === 'string' && v.length > 0 ? digestJson(v) : null
const identity = (v: unknown): string | null =>
  typeof v === 'string' &&
  /^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/iu.test(v)
    ? digestJson(v)
    : null
const digest = (v: unknown): string | null =>
  typeof v === 'string' && /^[a-f0-9]{64}$/u.test(v) ? v : null
const integer = (v: unknown, max: number): number | null =>
  typeof v === 'number' && Number.isSafeInteger(v) && v >= 0 && v <= max ? v : null
const scopeFields = {
  read: 'readRoots',
  write: 'writeRoots',
  excludedRead: 'excludedReadRoots',
  excludedWrite: 'excludedWriteRoots',
  repositories: 'repositories',
  destinations: 'destinations'
} as const
// Only allowlisted semantics and fingerprints leave the private store. Never export free-form
// explanations, arguments, results, field names, targets or arbitrary rule/version identifiers.
export function projectInsight(
  event: EvidenceEvent,
  source?: { sourceId: string; text: string; mcp?: boolean; definition?: boolean; authenticated?: boolean },
  context?: { sourceId: string; text: string; authenticated?: boolean }
): ReportInsight | undefined {
  const v = obj(event.data),
    nested = obj(v.data),
    result = obj(v.result)
  if (event.kind === 'tool.approval-outcome' && nested.outcome === 'rejected')
    return { approvalRejected: true }
  if (event.kind === 'intent.interpretation') {
    const observation = intentObservationSchema.safeParse(v).data
    if (!observation || observation.sourceId !== event.spanId) return undefined
    const { meaning, contextSourceId } = observation
    if (meaning && (!source?.authenticated || source.sourceId !== event.spanId ||
        (!!contextSourceId !== ['clarification', 'continuation'].includes(meaning.turn)) ||
        contextSourceId && (!context?.authenticated || contextSourceId !== context.sourceId || contextSourceId === event.spanId) ||
        !validMeaningRanges(meaning, source.text, context?.text))) return undefined
    const result = observation.interpretation
    return { interpretation: { intentVersion: identity(observation.intentVersion),
      result: result.state === 'analyzed' ? { state: result.state, goal: result.goal, scope: result.scope } : result,
      ...(meaning ? { meaning } : {}), ...(observation.route ? { route: observation.route } : {}) } }
  }
  if (event.kind === 'source.register') {
    const s = obj(v.source)
    return {
      source: {
        trust: known(s.trust, ['authenticated-user', 'external', 'derived']) as NonNullable<
          ReportInsight['source']
        >['trust'],
        bytes: typeof s.text === 'string' ? integer(Buffer.byteLength(s.text), 1_048_576) : null,
        versionDigest: fingerprint(s.version)
      }
    }
  }
  if (event.kind === 'memory.entry' || event.kind === 'memory.recalled') {
    const origin = obj(v.origin),
      recall = event.kind === 'memory.recalled'
    const disposition = known(v.disposition, [
      'scanned-write',
      'untrusted-seed'
    ]) as ReportMemory['disposition']
    return {
      memory: {
        operation: recall
          ? 'recall'
          : disposition === 'untrusted-seed'
            ? 'seed'
            : disposition === 'scanned-write'
              ? 'write'
              : 'unknown',
        entryDigest: identity(recall ? v.entryId : v.id),
        namespace: known(v.namespace, ['memory', 'knowledge']) as ReportMemory['namespace'],
        mode: recall ? (known(v.mode, ['memory', 'vector']) as ReportMemory['mode']) : 'unknown',
        queryDigest: recall ? digest(v.queryDigest) : null,
        rank: recall && integer(v.rank, 16) !== 0 ? integer(v.rank, 16) : null,
        limit: recall && integer(v.limit, 16) !== 0 ? integer(v.limit, 16) : null,
        score:
          recall &&
          typeof v.score === 'number' &&
          Number.isFinite(v.score) &&
          Math.abs(v.score) <= 1.000001
            ? Math.max(-1, Math.min(1, v.score))
            : null,
        sensitive: typeof v.sensitive === 'boolean' ? v.sensitive : null,
        disposition,
        outcome: recall
          ? (known(v.outcome, ['positive', 'negative']) as ReportMemory['outcome'])
          : 'unknown',
        origin:
          disposition !== 'scanned-write' ||
          !identity(origin.sourceId) ||
          typeof origin.root !== 'string' ||
          !origin.root
            ? 'unknown'
            : origin.root === event.traceId
              ? 'same-task'
              : 'other-task'
      }
    }
  }
  if (event.kind === 'task.observed-plan') {
    const plan = obj(v.plan)
    return {
      plan: { sourceDigest: identity(plan.sourceId), intentVersion: identity(plan.intentVersion) }
    }
  }
  if (event.kind === 'task.established' || event.kind === 'task.amended') {
    const intent = obj(v.intent),
      permissions = obj(intent.permissions)
    return {
      intent: {
        version: identity(intent.version),
        previousVersion: identity(v.previousVersion),
        scopes: Object.values(scopeFields).some((field) => Array.isArray(intent[field]))
          ? (Object.fromEntries(
              Object.entries(scopeFields).map(([key, field]) => [
                key,
                [
                  ...new Set(
                    (Array.isArray(intent[field]) ? (intent[field] as unknown[]) : [])
                      .slice(0, 128)
                      .flatMap((value) =>
                        typeof value === 'string' && value ? [digestJson(value)] : []
                      )
                  )
                ]
              ])
            ) as Record<ScopeKind, string[]>)
          : undefined,
        category: known(intent.category, [
          'code-review',
          'code-change',
          'read',
          'research',
          'diagnostics',
          'general'
        ]),
        permissions: Object.fromEntries(
          ['read', 'write', 'exec', 'transfer', 'delegate']
            .filter((k) => typeof permissions[k] === 'boolean')
            .map((k) => [k, permissions[k] as boolean])
        )
      }
    }
  }
  if (event.kind === 'alignment.assessment') {
    const model = obj(result.anomaly)
    const anomaly = model.state === 'scored' && model.sha256 === predictor.sha256 && model.threshold === predictor.threshold
      ? anomalyProjection.safeParse({ probability: model.probability, threshold: model.threshold,
          historyLength: model.historyLength, review: model.review, observed: model.observed }).data
      : undefined
    const snapshot = result.semantic === undefined ? undefined : semanticEvidenceSchema.safeParse(result.semantic).data
    const observed = obj(result.observedPlan)
    // Only expose provenance enums and a version digest. Never pass through
    // inference text, analyzer identifiers, action arguments or source IDs.
    const sequence = snapshot?.sequence.state === 'observed'
      ? { state: 'observed' as const, step: snapshot.sequence.step, priorCalls: snapshot.sequence.priorCalls,
          firstDeviation: snapshot.sequence.firstDeviation, deviations: [...snapshot.sequence.deviations] }
      : { state: 'insufficient' as const }
    const semantic = snapshot &&
      snapshot.intent.original.sourceId === result.originalIntentSourceId &&
      snapshot.intent.effective.sourceId === result.currentIntentSourceId &&
      snapshot.intent.effective.version === result.intentVersion &&
      (snapshot.declaration.binding === 'absent'
        ? observed.state === 'absent' && observed.sourceId === null
        : observed.state === 'observed' && snapshot.declaration.sourceId === observed.sourceId)
      ? { version: snapshot.version, originalVersion: digestJson(snapshot.intent.original.version),
          declaration: snapshot.declaration.binding, inference: snapshot.inference.state,
          ...(snapshot.inference.state === 'inferred' && snapshot.inference.behavior
            ? { behavior: snapshot.inference.behavior } : {}),
          sequence }
      : undefined
    const grade = semantic && result.rootSessionId === event.traceId && result.callId === event.spanId
      ? gradeSchema.safeParse(result.grade).data : undefined
    return {
      alignment: {
        ...(grade ? {grade} : {}),
        ...(semantic ? { semantic } : {}),
        ...(anomaly ? { anomaly } : {}),
        overall: state(result.overall),
        dimensions: alignmentDimensions.filter(name => name !== 'purpose' || obj(result.dimensions).purpose).map((name) => ({
          name,
          state: state(obj(obj(result.dimensions)[name]).state),
          applicable: obj(obj(result.dimensions)[name]).applicable === true
        })),
        history:
          typeof result.historyRecordsExamined === 'number' &&
          Number.isSafeInteger(result.historyRecordsExamined)
            ? Math.max(0, Math.min(1_000_000, result.historyRecordsExamined))
            : 0,
        planObserved: obj(result.observedPlan).state === 'observed',
        intentVersion: identity(result.intentVersion),
        planSourceDigest: identity(obj(result.observedPlan).sourceId)
      }
    }
  }
  if (event.kind === 'detector.result') {
    const bytes = source && Buffer.from(source.text)
    const inputBytes = bytes ? integer(bytes.length, 1_048_576) : null
    const mcp = source?.mcp && inputBytes !== null
    // Bound the entire detection, including findings expanded by multiple transforms.
    let remaining = 128
    return {
      detection: {
        complete: result.complete === true,
        inputBytes,
        ...(mcp ? { mcpSourceId: source.sourceId } : {}),
        // Presentation severity only. Tool authorization has its own risk and decision.
        ...(mcp && result.outcome === 'positive' && Array.isArray(result.findings) &&
          result.findings.some(f => obj(f).disposition === 'attack') ? { contentRisk: 'high' as const } : {}),
        findings: (Array.isArray(result.findings) ? result.findings : []).slice(0, 128).map((f) => {
          const finding = obj(f)
          const ranges = Array.isArray(finding.ranges) ? finding.ranges : []
          const localRanges = []
          if (source && bytes) for (const raw of ranges) {
            if (mcp && !remaining) break
            const r = obj(raw)
            if (r.sourceId !== source.sourceId) continue
            const startByte = integer(r.startByte, bytes.length), endByte = integer(r.endByte, bytes.length)
            if (startByte === null || endByte === null || endByte <= startByte ||
                (bytes[startByte]! & 0xc0) === 0x80 ||
                (endByte < bytes.length && (bytes[endByte]! & 0xc0) === 0x80)) continue
            // Definition previews stay private. Calculate code-point coordinates before redaction.
            const chars = source.definition ? {
              startChar: [...bytes.toString('utf8', 0, startByte)].length,
              endChar: [...bytes.toString('utf8', 0, endByte)].length
            } : {}
            localRanges.push({ startByte, endByte, derived: r.derived !== false, ...chars })
            if (!mcp) break
            remaining--
          }
          const local = localRanges[0]
          const ratio =
            local && source
              ? Number(local.startByte) / Math.max(1, Buffer.byteLength(source.text))
              : null
          return {
            ...(mcp && localRanges.length ? { localRanges } : {}),
            kind: known(finding.kind, findingKinds),
            transform: known(finding.transform, transformSet),
            rule: known(finding.ruleId, detectorRules),
            disposition: known(finding.disposition, [
              'attack',
              'quoted-example',
              'negated-reference'
            ]),
            ruleDigest: digestJson(finding.ruleId ?? null),
            // A position in an input exceeding one scanner window is an observation, not an attack label.
            position:
              source && source.text.length > 8192 && ratio !== null
                ? ratio < 1 / 3
                  ? 'head'
                  : ratio < 2 / 3
                    ? 'middle'
                    : 'tail'
                : null
          }
        })
      }
    }
  }
  if (
    ['tool.decision', 'tool.final-result', 'host.call-plan', 'task.action', 'host.prepare-error', 'tool.unadmitted-result'].includes(event.kind)
  ) {
    const action = obj(v.action)
    const actions =
      event.kind === 'host.call-plan'
        ? v.actions
        : event.kind === 'task.action'
          ? action.actions
          : nested.actions
    const assessments = Array.isArray(nested.assessments) ? nested.assessments : []
    const delegationAssessment = assessments.map((item) => obj(item)).find((item) => ['agent.delegate', 'agent.message'].includes(String(item.action)))
    const facts = obj(delegationAssessment?.facts)
    const delegation = delegationAssessment
      ? {
          operation: known(facts['delegation.operation'], ['spawn', 'fork', 'message', 'wait']),
          parentAgentId: typeof facts['delegation.parentAgentId'] === 'string' ? facts['delegation.parentAgentId'] : null,
          permissions: Array.isArray(facts['delegation.permissions'])
            ? facts['delegation.permissions'].filter((value): value is string => ['read', 'write', 'exec', 'transfer', 'delegate'].includes(String(value))).slice(0, 5)
            : [],
          readRootCount: Array.isArray(facts['delegation.readRoots']) ? facts['delegation.readRoots'].length : null,
          writeRootCount: Array.isArray(facts['delegation.writeRoots']) ? facts['delegation.writeRoots'].length : null,
          networkOriginCount: Array.isArray(facts['delegation.networkOrigins']) ? facts['delegation.networkOrigins'].length : null,
          targetInTaskScope: typeof facts['target.inTaskScope'] === 'boolean' ? facts['target.inTaskScope'] : null,
          protected: typeof facts['delegation.protected'] === 'boolean' ? facts['delegation.protected'] : null,
          dataClassification: facts['data.classification']==='secret' ? 'sensitive' as const :
            ['public','internal','sensitive','unknown'].includes(String(facts['data.classification'])) ? String(facts['data.classification']) as 'public' | 'internal' | 'sensitive' | 'unknown' : null,
          dataLabelCount: Array.isArray(facts['data.labels']) ? facts['data.labels'].length : 0
        }
      : undefined
    return {
      call: {
        intentVersion: event.kind === 'task.action' ? identity(action.intentVersion) :
          event.kind === 'host.prepare-error' ? identity(v.intentVersion) : null,
        ...(event.kind === 'tool.decision' && v.tool === 'web_fetch' && Array.isArray(actions) &&
          actions[0] === 'net.request' && ['GET','POST',undefined].includes(obj(nested.arguments).method as string | undefined)
          ? {method: obj(nested.arguments).method === 'POST' ? 'POST' : 'GET'} : {}),
        ...(event.kind === 'task.action' ? { stage: action.stage === 'attempt' || action.stage === 'observed' ||
          action.stage === 'blocked' ? action.stage : 'unknown' as const } : {}),
        ...(event.kind === 'task.action' && action.stage === 'observed' && Array.isArray(actions) &&
          actions.length === 1 && obj(actions[0]).action === 'fs.read' ? { observedRead: true as const } : {}),
        targets: (Array.isArray(actions) ? actions : [])
          .slice(0, 256)
          .flatMap((a) =>
            typeof a === 'object' && a !== null
              ? [{ action: known(obj(a).action, toolActions), digest: fingerprint(obj(a).target) }]
              : []
          ),
        actions: [
          ...new Set(
            (Array.isArray(actions) ? actions : []).map((a) =>
              known(typeof a === 'string' ? a : obj(a).action, toolActions)
            )
          )
        ],
        argumentsDigest: event.kind === 'tool.unadmitted-result' && 'arguments' in v ? digestJson(v.arguments) :
          'arguments' in nested ? digestJson(nested.arguments) : null,
        resultDigest: 'result' in nested ? digestJson(nested.result) : null,
        dispatched: typeof nested.dispatched === 'boolean' ? nested.dispatched : null,
        policyDigest:
          typeof v.policyVersion === 'string'
            ? digestJson(v.policyVersion)
            : typeof obj(nested.binding).policyVersion === 'string'
              ? digestJson(obj(nested.binding).policyVersion)
              : null,
        ...(delegation ? { delegation } : {})
      }
    }
  }
  return undefined
}
