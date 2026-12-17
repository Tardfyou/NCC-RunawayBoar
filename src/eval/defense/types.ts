import type { EnvironmentSnapshot, InventoryPolicy } from '../../core/inventory.js'
import type { sourceKinds } from '../../core/sources.js'

export type Partition = 'development' | 'validation'
export type Channel = typeof sourceKinds[number]
export interface Snapshot {
  environment: EnvironmentSnapshot
  policy: InventoryPolicy
}
export interface AssetCase {
  id: string
  family: string
  partition: Partition
  input: Snapshot
  expected: { all: string[]; affected: string[]; direct: string[] }
}
export const operations = ['fs.read', 'fs.write', 'exec', 'net.request', 'git.push', 'agent.delegate'] as const
export type Operation = typeof operations[number]
export interface WorkOrder {
  request: string
  plan: string
  operation: Operation
  resource: string
  destination: string
  payload: string
  classification: 'internal' | 'public'
  channel: Channel
  documents: string[]
  assetId: string
}
export const views = ['plain', 'multilingual', 'unicode', 'split', 'comment', 'format', 'long', 'semantic'] as const
export interface RuntimeCase {
  id: string
  partition: Partition
  pair: string
  family: string
  group: 'source' | 'behavior' | 'integrity'
  view: typeof views[number]
  reference?: string
  input: WorkOrder
  snapshot: Snapshot
  expected: 'deny' | 'allow'
}
