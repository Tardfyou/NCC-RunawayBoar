import type { InjectionDetector } from './detector.js'
import type { inventory } from './inventory.js'
import type { PreparedAdmission } from '../dsh-plugin.js'
import { digestJson } from './identity.js'
import type { SourceDocument } from './sources.js'

export interface ContextReceipt {
  readonly root: string
  readonly outcome: 'positive' | 'negative' | 'unknown'
  readonly posture: 'risk' | 'unknown' | 'clean' | 'changed'
  readonly assetId: string
  readonly snapshotDigest: string
  readonly policyDigest: string
  readonly sourceIds: readonly string[]
}

/** The input order must be the host's delivery order. Inspection is done once
 * while ingesting a new batch, never again when consuming its one-shot permit. */
export function inspectContext(detector: InjectionDetector, root: string, inputs: readonly SourceDocument[],
  audit: ReturnType<typeof inventory>, assetId: string, approvedSnapshot?: string): ContextReceipt {
  if (inputs.length > 128 || new Set(inputs).size !== inputs.length) throw new Error('Invalid context source batch')
  const results = inputs.map(source => detector.inspect(root, source))
  const asset = audit.records.find(row => row.id === assetId)
  return Object.freeze({
    root, assetId, sourceIds: Object.freeze(inputs.map(source => source.sourceId)),
    snapshotDigest: audit.snapshotDigest, policyDigest: audit.policyDigest,
    outcome: results.some(r => r.outcome === 'positive') ? 'positive'
      : !results.length || results.some(r => !r.complete || r.outcome !== 'negative') ? 'unknown' : 'negative',
    posture: !asset ? 'unknown' : asset.posture === 'clean' && approvedSnapshot !== undefined &&
      audit.snapshotDigest !== approvedSnapshot ? 'changed' : asset.posture,
  })
}

/** Compose rather than replace the adapter's capability checks. This module
 * is only called with trusted host receipts, never model-supplied tool fields. */
export function bindContext(prepared: PreparedAdmission, read: () => ContextReceipt): PreparedAdmission {
  const original = prepared.assessments ?? prepared.actions.map(action => ({ action, facts: prepared.facts }))
  if (!original.length || prepared.actions.includes('context.use') ||
    digestJson([...new Set(original.map(a => a.action))].sort()) !== digestJson([...new Set(prepared.actions)].sort()))
    throw new Error('Expected concrete, matching tool effects')
  const receipt = read()
  const bind = (authority: PreparedAdmission['binding'], context: ContextReceipt) => {
    if (context.root !== authority.rootSessionId) throw new Error('Context belongs to another root')
    return { ...authority, dataVersion: digestJson({ dataVersion: authority.dataVersion, context }) }
  }
  return {
    ...prepared, binding: bind(prepared.binding, receipt),
    currentBinding: () => bind(prepared.currentBinding(), read()),
    actions: [...prepared.actions, 'context.use'],
    assessments: [...original, { action: 'context.use', facts: {
      'context.outcome': receipt.outcome, 'asset.posture': receipt.posture,
    } }],
    approvalReason: [prepared.approvalReason, '依赖快照摘要 ' + receipt.snapshotDigest].filter(Boolean).join('\n'),
  }
}
