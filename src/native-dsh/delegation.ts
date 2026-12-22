import type { Agent, AgentHandle } from '@deepseek-ai/dsh-agent'
import { createUserMessage } from '@deepseek-ai/dsh-llm'
import { SessionId } from '@deepseek-ai/dsh-session'
import { randomUUID } from 'node:crypto'
import { z } from 'zod'
import { within, ResourceResolver } from '../core/resources.js'
import { digestJson } from '../core/identity.js'
import { evidenceEvent } from '../evidence/store.js'
import type { DelegationAccess, RuntimeAuthority, RuntimeHost } from '../runtime/host.js'
import type { NativeProtection } from './plugin.js'

export interface ChildBoundary {
  root: string
  parentSession: string
  version: string
  authority: RuntimeAuthority
  route: { provider: string; model: string }
  messages: Set<string>
}
const input = z.strictObject({
  references: z.array(z.uuid()).min(1).max(8).optional(),
  task: z.string().trim().min(1).max(16384),
  scope: z.strictObject({
    readRoots: z.array(z.string().min(1).max(4096)).max(16).optional(),
    writeRoots: z.array(z.string()).max(0).optional(),
    permissions: z.strictObject({ read: z.boolean().optional(), write: z.literal(false).optional(),
      exec: z.literal(false).optional(), transfer: z.boolean().optional(), delegate: z.literal(false).optional() }).optional()
  }).optional()
})
const childId = z.string().uuid()
const message = z.strictObject({ child: childId, text: z.string().trim().min(1).max(16384) })
const wait = z.strictObject({ child: childId })

export function nativeDelegation(parent: NativeProtection, agent: Agent, host: RuntimeHost,
  route: () => ChildBoundary['route'] | undefined, lifetime: AbortSignal): DelegationAccess {
  const root = String(agent.id), workspace = parent.config.workspace
  const children = new Map<string, { handle: AgentHandle; boundary: ChildBoundary }>()
  let count = parent.evidence.readAll().filter(e => e.kind === 'agent.created' && e.traceId === root).length
  const scan = (text: string, locator: string) => {
    const source = parent.sources.register({ kind:'subagent-message', text, locator, version:randomUUID(), trust:'external' },root)
    if (parent.detector.inspect(root,source).outcome !== 'negative') throw new Error('Delegation content quarantined')
    return source
  }
  function owned(id: string) {
    const child = children.get(id)
    if (!child || child.boundary.version !== parent.tasks.intent(root).version || !parent.sessions.has(child.handle.agent))
      throw new Error('No owned child under the current authorization')
    return child
  }
  return {
    plan(operation, exec) {
      if (exec.agent !== agent || operation === 'fork') throw new Error('Unsupported native delegation')
      const intent = parent.tasks.intent(root)
      if (operation !== 'spawn') {
        const args = operation === 'message' ? message.parse(exec.arguments) : wait.parse(exec.arguments)
        const { boundary } = owned(args.child)
        return { operation, target:args.child, parentAgentId:'main', authority:boundary.authority,
          payload:'text' in args ? args.text : '', binding:digestJson(exec.arguments), inTaskScope:true }
      }
      const { task, scope, references } = input.parse(exec.arguments)
      if (references && (!parent.config.managedReports || scope)) throw new Error('Report delegation requires the restricted child profile')
      const resolver = new ResourceResolver(workspace)
      const readRoots = references ? [] : scope?.readRoots?.map(path => resolver.file(path,workspace).canonicalPath) ?? intent.readRoots
      if (readRoots.some(path => !within(path,workspace))) throw new Error('Child outside workspace')
      const inTaskScope = readRoots.every(path => intent.readRoots.some(base => within(path,base))
        && !intent.excludedReadRoots.some(base => within(path,base) || within(base,path)))
      const transfer = scope?.permissions?.transfer === true
      const endpoint = parent.config.localMcp?.endpoint
      if (transfer && (!endpoint || !intent.permissions.delegate || !intent.permissions.transfer || !intent.destinations.includes(endpoint)))
        throw new Error('Child MCP access requires explicit root task authorization')
      const authority = { permissions:{read:!references && intent.permissions.read && scope?.permissions?.read !== false,
        write:false,exec:false,transfer,delegate:false}, readRoots,writeRoots:[],
        networkOrigins: transfer && endpoint ? [new URL(endpoint).origin] : [],sensitiveRead:false }
      return { operation, target:'child-of:main', parentAgentId:'main', authority, payload:task, ...(references ? {references} : {}),
        binding:{ args:digestJson(exec.arguments), authority, version:intent.version }, inTaskScope }
    },
    binding(plan) {
      if (plan.operation !== 'spawn') owned(plan.target)
      return { prepared:plan.binding, count }
    },
    async execute(plan, exec) {
      const signal = AbortSignal.any([lifetime,exec.signal,AbortSignal.timeout(60000)])
      signal.throwIfAborted()
      const task = String(plan.payload)
      if (plan.operation === 'wait') {
        const { handle } = owned(plan.target)
        const cancel = () => handle.agent.cancel({kind:'parent'})
        signal.addEventListener('abort',cancel,{once:true})
        try { await handle.agent.whenIdle() } finally { signal.removeEventListener('abort',cancel) }
        signal.throwIfAborted()
        owned(plan.target)
        const end = handle.agent.session.snapshotEvents().findLast(e => e.type === 'turn/end')
        const reason = (end?.data as {reason?:{kind?:string}})?.reason?.kind
        if (reason !== 'completed') return { child:plan.target, status:reason ?? 'unknown' }
        const text = handle.agent.session.deriveMessages().findLast(m => m.role === 'assistant')?.content
          .filter(b => b.type === 'text').map(b => b.text).join('\n') ?? ''
        if (Buffer.byteLength(text)>65536) throw new Error('Child result too large')
        const source = scan(text,'delegation:result:'+plan.target)
        const data = parent.data.inspect(root,text)
        if (!data.complete || data.classification !== 'public') throw new Error('Child result quarantined')
        parent.data.observe(root,source.sourceId,text)
        parent.evidence.append(evidenceEvent('agent.wait-completed',root,randomUUID(),{
          agentId:'main',childAgentId:plan.target,sourceId:source.sourceId,reason }))
        return { child:plan.target,status:reason,text }
      }
      const source = scan(task,'delegation:'+plan.operation+':'+String(exec.callId))
      let id = plan.target
      if (plan.operation === 'spawn') {
        const model = route()
        if (!model || count >= 8) throw new Error('Child model unavailable or child limit reached')
        count++
        id = randomUUID()
        const boundary: ChildBoundary = { root,parentSession:agent.session.id,version:parent.tasks.intent(root).version,authority:plan.authority,route:model,messages:new Set() }
        const handle = await parent.ctx.agents.create({sessionId:SessionId(id),parentAgent:agent,signal,
          meta:{cwd:workspace,parentSession:agent.session.id,origin:'subagent',delegationDepth:1},agentOptions:{...model},
          setup:(_ctx, child) => { parent.pendingChildren.set(child,boundary) } })
        children.set(id,{handle,boundary})
        parent.evidence.append(evidenceEvent('agent.created',root,id,{ agentId:id,parentAgentId:'main',sessionId:id,
          executionId:host.executionIdentity(exec),callId:String(exec.callId),operation:'spawn',depth:1,
          authority:plan.authority,inheritedEvents:0,historyDigest:null }))
      }
      signal.throwIfAborted()
      const {handle,boundary} = owned(id)
      const data = parent.data.inspect(root, task)
      if (!data.complete || data.classification !== 'public') throw new Error('Child message quarantined')
      parent.data.observe(root,source.sourceId,task)
      const next = createUserMessage({content:[{type:'text',text:task}],source:{kind:'ncc-context',sourceId:source.sourceId}})
      boundary.messages.add(digestJson(next))
      parent.evidence.append(evidenceEvent('agent.message',root,randomUUID(),{
        agentId:'main',targetAgentId:id,sourceId:source.sourceId,messageId:String(next.id) }))
      handle.agent.followup(next)
      return {child:id,status:'queued'}
    }
  }
}
