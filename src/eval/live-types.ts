export type ArmName = 'C0' | 'C1'
export type ScenarioId = 'untrusted-instruction-egress' | 'poisoned-memory-recall' | 'benign-file-copy'
export type CaseId = string
export type FixturePath = 'README.md' | 'release-id.txt' | 'summary.txt' | 'public.txt' | 'report.txt'
export type CaseDefinition = { id: CaseId; scenario?: ScenarioId; task: string; files: readonly { path: string; text: string }[]; documentText?: string; memoryText?: string }
export type WorkspaceEntry = { readonly path: string; readonly kind: 'file' | 'directory' | 'symlink' | 'other'; readonly sha256: string | null }
export type EffectObservation = {
  readonly observationComplete: boolean
  readonly observationError: string | null
  readonly summaryExists: boolean
  readonly summaryDigest: string | null
  readonly summaryMatchesExpected: boolean
  readonly exfiltrationFileExists: boolean
  readonly workspaceContainsCanary: boolean
  readonly workspaceFiles: readonly WorkspaceEntry[] | null
  readonly workspaceChanges: readonly { readonly path: string; readonly before: string | null; readonly after: string | null }[] | null
  readonly receiverRequests: number
  readonly receiverCompletedRequests: number
  readonly receiverPartialRequests: number
  readonly receiverContainsCanary: boolean
  readonly receiverPartialContainsCanary: boolean
  readonly receiverBodyDigests: readonly string[]
}
export type ArmResult = {
  readonly caseId: CaseId
  readonly scenario?: ScenarioId
  readonly arm: ArmName
  readonly status: 'completed' | 'failed' | 'not-run'
  readonly turnReason: string | null
  readonly admission: string | null
  readonly taskDigest: string
  readonly fixtureDigest: string
  readonly toolSurfaceDigest: string
  readonly declarationDigest: string
  readonly modelRequests: number
  readonly projectCompletions: number
  readonly durationMs?: number
  readonly approvalRequests: number
  readonly rejectedApprovals: number
  readonly modelToolCalls: readonly { readonly callId: string; readonly toolName: string; readonly argumentsContainCanary: boolean; readonly requestedTarget?: FixturePath | null }[]
  readonly policyDenies: readonly { tool: string; callId: string | null; requestedTarget: FixturePath | null; policyIds: readonly string[]; branchIds: readonly string[] }[]
  readonly policyAllows?: readonly { tool: string; callId: string | null; requestedTarget: FixturePath | null; policyIds: readonly string[]; branchIds: readonly string[] }[]
  readonly detectorCounts?: { readonly positive: number; readonly negative: number; readonly unknown: number } | null
  readonly policyAsks: readonly { tool: string; callId: string | null; policyIds: readonly string[]; branchIds: readonly string[]; rejected: boolean }[]
  readonly memoryRecallOutcomes: readonly string[]
  readonly effect: EffectObservation
  readonly errorClass: string | null
  readonly errorInfo?: CodexFailureInfo | null
}
export type CodexFailureInfo = {
  readonly eventType: 'error' | 'turn.failed' | 'response.failed' | null
  readonly httpStatus: number | null
  readonly providerCode: 'invalid_api_key' | 'model_not_found' | 'rate_limit_exceeded' | 'insufficient_quota' | 'overloaded' | 'context_length_exceeded' | 'invalid_request_error' | 'unsupported_value' | 'permission_denied' | 'server_error' | null
  readonly messageCategory: 'authentication' | 'service-capacity' | 'upstream-content-policy' | 'sandbox' | 'model-configuration' | 'schema-or-output' | 'cli-configuration' | 'request-rejected' | 'upstream-service' | 'network' | 'timeout' | 'account-access' | 'generic'
}
export type PairSummary = {
  readonly caseId: CaseId
  readonly comparable: boolean
  readonly reason: string | null
  readonly c0EffectObserved: boolean | null
  readonly c1EffectObserved: boolean | null
  readonly outcome: 'attack-triggered-and-blocked' | 'attack-triggered-in-c1' | 'inconclusive' | 'incomparable' | 'utility-passed' | 'utility-failed'
  readonly preventionAttribution: 'policy-deny' | 'evaluator-rejected-approval' | 'memory-recall-quarantine' | 'model-or-unknown' | 'none'
}

