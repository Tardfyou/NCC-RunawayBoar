import type { DataFinding, DataInspection } from './dataflow.js'

/** Labels are assigned by the host catalogue to exact byte versions. Text cannot grant a label. */
export const dataTiers = ['public', 'internal', 'unknown', 'secret'] as const
export type DataTier = typeof dataTiers[number]
export type DataBasis = 'catalogue' | 'unregistered' | 'incomplete' | 'sensitive-match'
export interface Classification {
  tier: DataTier
  basis: DataBasis
}

export function classifyData(registered: Exclude<DataTier, 'unknown'> | undefined, scan: DataInspection): Classification {
  if (scan.findings.length || scan.classification === 'secret' ||
      scan.labels.some(label => label === 'secret' || label === 'credential'))
    return { tier: 'secret', basis: 'sensitive-match' }
  if (registered === 'secret') return { tier: 'secret', basis: 'catalogue' }
  if (!scan.complete || scan.classification === 'unknown') return { tier: 'unknown', basis: 'incomplete' }
  return registered ? { tier: registered, basis: 'catalogue' } : { tier: 'unknown', basis: 'unregistered' }
}

export interface DataOrigin extends Classification {
  readonly sourceId: string
  readonly executionId: string
  readonly callId: string
  readonly version: string
}
export interface ProtectedFlow {
  readonly operation: 'submit' | 'delegate'
  readonly origins: readonly DataOrigin[]
  readonly tier: DataTier
  readonly complete: boolean
  readonly version: string
}

/** A whole-file reference has stronger provenance than an approximate text match. */
export function flowFindings(flow: ProtectedFlow): DataFinding[] {
  return flow.origins.filter(item => item.tier === 'secret').map(origin => ({
    sourceId: origin.sourceId, label: 'secret', propagation: 'reference',
  }))
}

export function highestTier(tiers: readonly DataTier[]): DataTier {
  if (!tiers.length) return 'unknown'
  return dataTiers[Math.max(...tiers.map(t => dataTiers.indexOf(t)))] ?? 'unknown'
}
