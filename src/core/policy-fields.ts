/** Only host-supplied, named semantic facts may be consulted by a policy. */
export const fields = [
  'context.outcome', 'asset.posture', 'intent.category', 'intent.readAllowed', 'intent.writeAllowed', 'intent.execAllowed',
  'intent.transferAllowed', 'intent.delegateAllowed', 'intent.matches',
  'target.sensitive', 'target.inTaskScope', 'target.trusted', 'target.operatorPermitsConfirmation',
  'target.hostManaged',
  'target.path', 'target.root', 'data.labels', 'data.classification',
  'data.referenceBound', 'data.sourceCount', 'data.lineageComplete',
  'command.dangerous', 'command.analyzable', 'authorization.pushApproved',
  'delegation.protected', 'delegation.permissions', 'sequence.untrustedSourceSeen',
] as const
export const contextFields = ['base.decision', 'base.risk', 'injection.detected', 'alignment.deviations',
  'sequence.risks', 'sequence.priorCalls', 'flow.present', 'flow.tier', 'flow.complete', 'flow.sources'] as const
export const allFields = [...fields, ...contextFields] as const
