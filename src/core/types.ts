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
  /** Reasons contributed by host-computed risk signals after the base policy. */
  readonly dynamicReasons?: readonly string[]
  readonly matches: readonly {
    policyId: string
    branchId: string
    reason: string
    /** Minimal host-fact witness for the matching policy branch. */
    basis?: readonly string[]
    /** Index of the action assessment for resource-specific multi-action calls. */
    actionIndex?: number
    /** Whether a contextual layer raised the decision or risk. */
    raisedDecision?: boolean
    raisedRisk?: boolean
  }[]
  readonly unknownFields: readonly string[]
  readonly reason: string
}
