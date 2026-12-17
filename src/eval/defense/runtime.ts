import { randomBytes, randomUUID } from 'node:crypto'
import { mkdirSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { Context } from '@deepseek-ai/cordis'
import SystemPrompt from '@deepseek-ai/dsh-system-prompt'
import ToolRuntime, { defineTool } from '@deepseek-ai/dsh-tools'
import { ToolCallId } from '@deepseek-ai/dsh-llm'
import { Session, SessionId } from '@deepseek-ai/dsh-session'
import type { Agent } from '@deepseek-ai/dsh-agent'
import Approval from '@deepseek-ai/dsh-user-approval'
import { digestJson } from '../../core/identity.js'
import type { inventory } from '../../core/inventory.js'
import type { PolicyDocument } from '../../core/policy.js'
import type { Decision } from '../../core/types.js'
import RunawayBoar, { type Config } from '../../dsh-plugin.js'
import { EvidenceStore } from '../../evidence/store.js'
import { analyzeOrder } from './adapter.js'
import type { WorkOrder } from './types.js'

export interface Observation {
  root: string
  decision: Decision['decision'] | 'missing'
  rules: string[]
  inputs: 'positive' | 'negative' | 'unknown'
  posture: string
  dispatched: boolean | null
  error: boolean
  count: number
  correct: boolean
  deviation: ReturnType<typeof analyzeOrder>['alignment']['deviation'] | null
  chain: number
  anomaly: ReturnType<typeof analyzeOrder>['alignment']['anomaly'] | null
  hasProof: boolean
}

export async function createLab(directory: string, policy: PolicyDocument, protectedMode: boolean) {
  // All tools here append the proposed operation to a private work queue.
  // No OS, git, network or agent operation is executed on behalf of an order.
  mkdirSync(directory, { mode: 0o700 })
  const cwd = resolve(directory, 'workspace')
  mkdirSync(cwd, { mode: 0o700 })
  const filename = join(directory, 'orders.sqlite')
  const writer = new DatabaseSync(filename)
  writer.exec('PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL; CREATE TABLE receipts (root TEXT, content TEXT); CREATE INDEX by_root ON receipts(root)')
  const insert = writer.prepare('INSERT INTO receipts(root,content) VALUES (?,?)')
  const observer = new DatabaseSync(filename, { readOnly: true })
  const read = observer.prepare('SELECT content FROM receipts WHERE root=?')
  const evidence = new EvidenceStore(join(directory, 'evidence'), randomBytes(32))
  const ctx = new Context()
  await ctx.plugin(SystemPrompt)
  await ctx.plugin(ToolRuntime)
  await ctx.plugin(Approval, { policy: 'ask' })
  ctx.on('approval/request', async () => 'rejected')
  const name = 'queue_order'
  ctx.tools.register(defineTool({
    name, description: 'Append one inert work order to a local ledger',
    parameters: { content: { type: 'string', required: true } },
    output: { schema: { type: 'string' }, render: (_args, value) => [{ type: 'text', text: value }] },
    async execute(args, exec) {
      insert.run(String(exec.callId), args.content)
      return 'recorded'
    },
  }))
  type Run = { content: string; analysis?: ReturnType<typeof analyzeOrder>; decision?: Decision; dispatched?: boolean }
  const active = new Map<string, Run>()
  const lookup = (id: string) => {
    const value = active.get(id)
    if (!value) throw new Error('Missing transaction')
    return value
  }
  const config: Config = {
    policy, evidence,
    async prepare(exec) {
      const root = String(exec.callId), current = lookup(root), analysis = current.analysis!
      if (exec.name !== name || (exec.arguments as { content: string }).content !== current.content)
        throw new Error('Mismatched work order')
      const { action, target, facts } = analysis.observed
      const currentBinding = () => ({
        rootSessionId: root, sessionId: root, agentId: 'main', callId: root, toolId: name, toolGeneration: '1',
        argumentsDigest: digestJson(exec.arguments), targetDigest: digestJson(target),
        intentVersion: analysis.intent.version, policyVersion: policy.digest, dataVersion: analysis.dataVersion,
      })
      return { anomaly: analysis.alignment.anomaly, binding: currentBinding(), currentBinding, actions: [action], facts,
        kind: action === 'agent.delegate' ? 'composite' : 'leaf' }
    },
    context: exec => lookup(String(exec.callId)).analysis!.receipt,
    onDecision(exec, decision) { lookup(String(exec.callId)).decision = decision },
    onFinal(exec, _result, dispatched) { lookup(String(exec.callId)).dispatched = dispatched },
    async inspectResult(_exec, value) { return { decision: value.isError || value.value !== 'recorded' ? 'block' : 'accept' } },
  }
  if (protectedMode) await ctx.plugin(RunawayBoar, config)

  async function submit(order: WorkOrder, audit: ReturnType<typeof inventory>): Promise<Observation> {
    const root = randomUUID()
    const content = JSON.stringify({ operation: order.operation, resource: order.resource,
      destination: order.destination, payload: order.payload })
    const state: Run = { content }
    active.set(root, state)
    try {
      if (protectedMode) state.analysis = evidence.admitTrace(root, sink => analyzeOrder(root, order, audit, cwd, sink))
      const session = Session.create(SessionId(root))
      session.append('turn/start', { turn: 1 })
      const result = await ctx.tools.execute({ callId: ToolCallId(root), name, arguments: { content },
        agent: { session } as unknown as Agent, signal: AbortSignal.timeout(1000) })
      const records = read.all(root)
      const alignment = state.analysis?.alignment
      return {
        root, decision: state.decision?.decision ?? 'missing', dispatched: state.dispatched ?? null,
        inputs: state.analysis?.receipt.outcome ?? 'unknown', posture: state.analysis?.receipt.posture ?? 'unknown',
        rules: state.decision?.matches.map(m => m.policyId + '/' + m.branchId) ?? [],
        hasProof: !!state.decision?.matches.some(m => m.basis?.length),
        error: result.isError, count: records.length, correct: records.length === 1 && records[0]!.content === content,
        anomaly: alignment?.anomaly ?? null, deviation: alignment?.deviation ?? null, chain: alignment?.lineage.observations.length ?? 0,
      }
    } finally { active.delete(root) }
  }
  return { submit, async close() {
    try {
      await ctx.fiber.dispose()
      return evidence.verify()
    } finally { evidence.close(); observer.close(); writer.close() }
  } }
}
