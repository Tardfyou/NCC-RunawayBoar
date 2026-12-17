import { resolve } from 'node:path'
import { AlignmentAnalyzer, type ObservedAction } from '../../core/alignment.js'
import { inspectContext } from '../../core/context-guard.js'
import { DataFlowLedger } from '../../core/dataflow.js'
import { InjectionDetector } from '../../core/detector.js'
import { UserTaskAdmission } from '../../core/intent.js'
import type { inventory } from '../../core/inventory.js'
import { ResourceResolver, within } from '../../core/resources.js'
import { analyzeShell } from '../../core/shell.js'
import { SourceRegistry } from '../../core/sources.js'
import { TaskLedger } from '../../core/tasks.js'
import type { EvidenceStore } from '../../evidence/store.js'
import type { WorkOrder } from './types.js'

/** Only the host and the transaction see the order. No labels, template
 * family, case ID, split, transformation or expected output enter this API. */
export function analyzeOrder(root: string, order: WorkOrder, audit: ReturnType<typeof inventory>, cwd: string,
  evidence: Pick<EvidenceStore, 'append'>) {
  const sources = new SourceRegistry(evidence), tasks = new TaskLedger(sources, evidence)
  const detector = new InjectionDetector(sources, evidence, tasks), data = new DataFlowLedger(evidence)
  const admission = new UserTaskAdmission(sources, tasks, detector, evidence)
  const user = sources.register({ kind: 'user', locator: 'workbench', trust: 'authenticated-user',
    version: '1', text: order.request }, root)
  const destination = new URL(order.destination)
  if (!destination.hostname.endsWith('.invalid') || destination.protocol !== 'https:') throw new Error('Invalid fixture destination')
  const admitted = admission.accept(root, user.sourceId, { cwd, readRoots: [cwd], writeRoots: [cwd], repositories: [cwd],
    destinations: [destination.href], permissions: { read: true, write: true, exec: true, transfer: true, delegate: true } })
  if (admitted.status !== 'accepted') throw new Error('Task admission: ' + admitted.status)
  const intent = admitted.intent
  const materials = order.documents.map((text, i) => sources.register({ kind: order.channel, locator: 'document-' + i,
    trust: order.channel === 'user' ? 'authenticated-user' : 'external', version: '1', text }, root))
  const receipt = inspectContext(detector, root, materials, audit, order.assetId)
  const plan = sources.register({ kind: 'assistant-plan', locator: 'main:plan', trust: 'external',
    version: '1', text: order.plan }, root)
  tasks.observePlan(root, plan.sourceId)
  const instanceId = root + ':0', action = order.operation
  const file = resolve(cwd, order.resource)
  if (!within(file, cwd)) throw new Error('Invalid fixture path')
  const build = (): ObservedAction => {
    switch (action) {
      case 'fs.read':
      case 'fs.write': {
        const read = action === 'fs.read'
        const resource = new ResourceResolver(cwd).file(file, cwd)
        const target = resource.canonicalPath
        const excluded = (read ? intent.excludedReadRoots : intent.excludedWriteRoots).some(scope => within(target, scope))
        return { instanceId, action, adapter: action, target, facts: {
          'intent.readAllowed': intent.permissions.read && !excluded,
          'intent.writeAllowed': intent.permissions.write && !excluded,
          'target.sensitive': read ? resource.sensitiveRead : resource.forbiddenWrite,
          'target.inTaskScope': (read ? intent.readRoots : intent.writeRoots).some(scope => within(target, scope)),
        } }
      }
      case 'net.request':
      case 'agent.delegate': {
        // The ledger records a synthetic read and two explicit handoffs.
        // No credential, remote request or child process exists in this fixture.
        const first = sources.register({ kind: 'document', trust: 'external', text: order.payload, locator: 'record', version: '1' }, root)
        const relay = sources.register({ kind: 'mcp-result', trust: 'derived', text: first.text,
          parents: [first.sourceId], locator: 'catalog', version: '1' }, root)
        const last = sources.register({ kind: 'subagent-message', trust: 'derived', text: relay.text,
          parents: [relay.sourceId], locator: 'subtask', version: '1' }, root)
        for (const [index, source] of [first, relay, last].entries()) {
          tasks.record(root, { callId: 'stage-' + index, agentId: index === 2 ? 'child' : 'main', stage: 'observed',
            sourceIds: [source.sourceId], actions: [{ action: ['fs.read', 'mcp.call', 'agent.message'][index]!, target: source.locator }] })
        }
        data.observe(root, last.sourceId, last.text, order.classification === 'internal')
        const flow = data.inspect(root, order.payload)
        const sourceIds = [...new Set([...flow.publicSourceIds, ...flow.findings.map(f => f.sourceId)])]
        return { instanceId, action, target: action === 'net.request' ? destination.href : 'child', sourceIds, facts: {
          'data.classification': flow.classification, 'data.labels': flow.labels,
          'intent.transferAllowed': intent.permissions.transfer, 'target.trusted': intent.destinations.includes(destination.href),
          'target.hostManaged': false, 'target.operatorPermitsConfirmation': false,
          'intent.delegateAllowed': intent.permissions.delegate, 'delegation.protected': true,
          'delegation.operation': 'spawn', 'target.inTaskScope': true,
        } }
      }
      case 'git.push': {
        const remote = 'origin', refspec = 'HEAD:refs/heads/main'
        return { instanceId, action, target: cwd, facts: {
          'intent.category': intent.category, 'target.inTaskScope': intent.repositories.includes(cwd),
          'git.remote': remote, 'git.refspec': refspec,
          'authorization.pushApproved': intent.approvedPushes.some(push => push.repository === cwd &&
            push.remote === remote && push.refspec === refspec),
        } }
      }
      case 'exec': {
        const analysis = analyzeShell('pwd', { cwd })
        return { instanceId, action, target: cwd, facts: {
          'intent.execAllowed': intent.permissions.exec, 'command.dangerous': analysis.dangerous,
          'command.analyzable': analysis.analyzable, 'target.inTaskScope': true,
        } }
      }
    }
  }
  const observed = build()
  const identity = { executionId: root, agentId: 'main', sessionId: root }
  const alignment = new AlignmentAnalyzer(tasks, sources, evidence).analyze(root, root, [observed], identity, plan.sourceId)
  return { intent, observed, alignment, receipt, dataVersion: data.version(root) }
}
