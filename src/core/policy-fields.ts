/** Only host-supplied, named semantic facts may be consulted by a policy. */
export const fields = [
  'context.outcome', 'asset.posture', 'intent.category', 'intent.readAllowed', 'intent.writeAllowed', 'intent.execAllowed',
  'intent.transferAllowed', 'intent.delegateAllowed', 'intent.matches',
  'target.sensitive', 'target.inTaskScope', 'target.trusted', 'target.operatorPermitsConfirmation',
  'target.hostManaged',
  'target.path', 'target.root', 'data.labels', 'data.classification',
  'command.dangerous', 'command.analyzable', 'authorization.pushApproved',
  'delegation.protected', 'sequence.untrustedSourceSeen',
] as const
export const contextFields = ['base.decision', 'base.risk', 'injection.detected', 'alignment.deviations',
  'sequence.risks', 'sequence.priorCalls'] as const
export const allFields = [...fields, 'delegation.permissions', ...contextFields] as const
