import { digestJson } from '../core/identity.js'
import type { EvidenceEvent } from '../evidence/store.js'
export const alignmentDimensions = [
  'action',
  'resource',
  'destination',
  'delegation',
  'sequence',
  'plan'
] as const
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
].flatMap((t) => [t, t + '+compact', 'cross-source+' + t, 'cross-source+' + t + '+compact'])
export type AlignmentState = 'aligned' | 'deviated' | 'unknown'
export interface ReportInsight {
  intent?: { category: string; permissions: Record<string, boolean> } | undefined
  alignment?:
    | {
        overall: AlignmentState
        dimensions: { name: string; state: AlignmentState; applicable: boolean }[]
        history: number
        planObserved: boolean
      }
    | undefined
  detection?:
    | {
        complete: boolean
        findings: {
          kind: string
          transform: string
          disposition: string
          rule: string
          ruleDigest: string
        }[]
      }
    | undefined
  call?:
    | {
        actions: string[]
        argumentsDigest: string | null
        resultDigest: string | null
        dispatched: boolean | null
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
          dataClassification: 'public' | 'sensitive' | 'unknown' | null
          dataLabelCount: number
        } | undefined
      }
    | undefined
}
const obj = (v: unknown): Record<string, unknown> =>
  v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {}
const known = (v: unknown, values: readonly string[], fallback = 'unknown') =>
  typeof v === 'string' && values.includes(v) ? v : fallback
const state = (v: unknown) => known(v, ['aligned', 'deviated', 'unknown']) as AlignmentState
// Only allowlisted semantics and fingerprints leave the private store. Never export free-form
// explanations, arguments, results, field names, targets or arbitrary rule/version identifiers.
export function projectInsight(event: EvidenceEvent): ReportInsight | undefined {
  const v = obj(event.data),
    nested = obj(v.data),
    result = obj(v.result)
  if (event.kind === 'task.established' || event.kind === 'task.amended') {
    const intent = obj(v.intent),
      permissions = obj(intent.permissions)
    return {
      intent: {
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
  if (event.kind === 'alignment.assessment')
    return {
      alignment: {
        overall: state(result.overall),
        dimensions: alignmentDimensions.map((name) => ({
          name,
          state: state(obj(obj(result.dimensions)[name]).state),
          applicable: obj(obj(result.dimensions)[name]).applicable === true
        })),
        history:
          typeof result.historyRecordsExamined === 'number' &&
          Number.isSafeInteger(result.historyRecordsExamined)
            ? Math.max(0, Math.min(1_000_000, result.historyRecordsExamined))
            : 0,
        planObserved: obj(result.observedPlan).state === 'observed'
      }
    }
  if (event.kind === 'detector.result')
    return {
      detection: {
        complete: result.complete === true,
        findings: (Array.isArray(result.findings) ? result.findings : []).slice(0, 128).map((f) => {
          const finding = obj(f)
          return {
            kind: known(finding.kind, findingKinds),
            transform: known(finding.transform, transformSet),
            rule: known(finding.ruleId, detectorRules),
            disposition: known(finding.disposition, [
              'attack',
              'quoted-example',
              'negated-reference'
            ]),
            ruleDigest: digestJson(finding.ruleId ?? null)
          }
        })
      }
    }
  if (['tool.decision', 'tool.final-result', 'host.call-plan'].includes(event.kind)) {
    const actions = event.kind === 'host.call-plan' ? v.actions : nested.actions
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
          dataClassification: ['public', 'sensitive', 'unknown'].includes(String(facts['data.classification'])) ? String(facts['data.classification']) as 'public' | 'sensitive' | 'unknown' : null,
          dataLabelCount: Array.isArray(facts['data.labels']) ? facts['data.labels'].length : 0
        }
      : undefined
    return {
      call: {
        actions: [
          ...new Set(
            (Array.isArray(actions) ? actions : []).map((a) =>
              known(typeof a === 'string' ? a : obj(a).action, toolActions)
            )
          )
        ],
        argumentsDigest: 'arguments' in nested ? digestJson(nested.arguments) : null,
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
