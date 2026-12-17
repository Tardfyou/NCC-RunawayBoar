/** JSON facts cross the tool/model boundary; undefined is represented by absence. */
export type Scalar = string | number | boolean | null
export type Fact = Scalar | readonly Scalar[]
export type Facts = Readonly<Record<string, Fact | undefined>>
export type DecisionKind = 'allow' | 'ask' | 'deny'
export type Risk = 'low' | 'medium' | 'high' | 'critical'

export interface Decision {
  readonly decision: DecisionKind
  readonly risk: Risk
  readonly policyVersion: string
  readonly matches: readonly { policyId: string; branchId: string; reason: string; basis?: readonly string[]; actionIndex?: number }[]
  readonly unknownFields: readonly string[]
  readonly reason: string
}
