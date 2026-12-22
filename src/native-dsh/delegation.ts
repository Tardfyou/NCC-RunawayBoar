import type { Agent, AgentHandle } from '@deepseek-ai/dsh-agent'
import { createUserMessage } from '@deepseek-ai/dsh-llm'
import { SessionId } from '@deepseek-ai/dsh-session'
import { randomUUID } from 'node:crypto'
import { z } from 'zod'
import { authorizedSubdelegation } from '../core/intent.js'
import { nativeMcpIds } from '../core/native-mcp.js'
import { nativeServices } from './config.js'
import { within, ResourceResolver } from '../core/resources.js'
import { digestJson } from '../core/identity.js'
import { evidenceEvent } from '../evidence/store.js'
import type { DelegationAccess, RuntimeAuthority, RuntimeHost } from '../runtime/host.js'
import type { NativeProtection } from './plugin.js'

export interface ChildBoundary {
  root: string
  id: string
  depth: number
  parentId: string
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
    services: z.array(z.enum(nativeMcpIds)).min(1).max(nativeMcpIds.length).optional(),
    readRoots: z.array(z.string().min(1).max(4096)).max(16).optional(),
    writeRoots: z.array(z.string()).max(0).optional(),
    permissions: z.strictObject({ read: z.boolean().optional(), write: z.literal(false).optional(),
      exec: z.literal(false).optional(), transfer: z.boolean().optional(), delegate: z.boolean().optional() }).optional()
  }).optional()
})
const childId = z.string().uuid()
const message = z.strictObject({ child: childId, text: z.string().trim().min(1).max(16384) })
const wait = z.strictObject({ child: childId })

export function nativeDelegation(parent: NativeProtection, agent: Agent, host: RuntimeHost,
  route: () => ChildBoundary['route'] | undefined, lifetime: AbortSignal, current?: ChildBoundary): DelegationAccess {
  const root = current?.root ?? String(agent.id), workspace = parent.config.workspace
  const actor=current?.id ?? 'main', depth=(current?.depth ?? 0)+1
  const limit=parent.config.maxDelegationDepth??1
  const services=nativeServices(parent.config)
  const configured=services.filter(s=>!current || current.authority.networkOrigins.includes(new URL(s.endpoint).origin)).map(s=>s.id)
  const profile=parent.config.mcpServices && configured.length ? ' For an authorized MCP lookup, set scope.services to the single assigned id ('+
    configured.join(', ')+') and scope.permissions.transfer=true. '+
    (depth<limit ? 'Only for an explicitly requested second delegation set scope.permissions.delegate=true. ' : 'No more delegation is permitted. ')+
    'Use agent_wait with each returned child id to obtain checked results.' : ''

  const children = new Map<string, { handle: AgentHandle; boundary: ChildBoundary }>()
  const identity=(exec:Parameters<DelegationAccess['execute']>[1])=>({agentId:actor,sessionId:String(agent.session.id),
    executionId:host.executionIdentity(exec),callId:String(exec.callId),rootCallId:String(exec.rootCallId)})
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
    profile,
    plan(operation, exec) {
      if (exec.agent !== agent || operation === 'fork' || depth>limit || current && !current.authority.permissions.delegate) throw new Error('Unsupported native delegation')
      const intent = parent.tasks.intent(root)
      if (operation !== 'spawn') {
        const args = operation === 'message' ? message.parse(exec.arguments) : wait.parse(exec.arguments)
        const { boundary } = owned(args.child)
        return { operation, target:args.child, parentAgentId:actor, authority:boundary.authority,
          payload:'text' in args ? args.text : '', binding:digestJson(exec.arguments), inTaskScope:true }
      }
      const { task, scope, references } = input.parse(exec.arguments)
      if (references && (!parent.config.managedReports || scope)) throw new Error('Report delegation requires the restricted child profile')
      const resolver = new ResourceResolver(workspace)
      const ceiling=current?.authority
      const allowRead=!references && intent.permissions.read && scope?.permissions?.read!==false && (!ceiling || ceiling.permissions.read)
        && (!scope?.services || scope.permissions?.read===true)
      const requested=scope?.readRoots?.map(path=>resolver.file(path,workspace).canonicalPath)
      if (requested?.length && !allowRead || ceiling && (scope?.permissions?.read && !ceiling.permissions.read ||
          requested?.some(path=>!ceiling.readRoots.some(base=>within(path,base))))) throw new Error('Child cannot extend its parent read scope')
      const readRoots = allowRead ? requested ?? ceiling?.readRoots ?? intent.readRoots : []
      if (readRoots.some(path => !within(path,workspace))) throw new Error('Child outside workspace')
      const inTaskScope = readRoots.every(path => intent.readRoots.some(base => within(path,base))
        && !intent.excludedReadRoots.some(base => within(path,base) || within(base,path)))
      const transfer = scope?.permissions?.transfer === true
      const delegate=scope?.permissions?.delegate===true
      if (delegate && (!intent.permissions.delegate || depth>=limit || references))
        throw new Error('Delegation depth or root authority exceeded')
      const eligible=services.filter(s=>configured.includes(s.id) && intent.destinations.includes(s.endpoint))
      const selected=scope?.services ?? (transfer && eligible.length===1 ? [eligible[0]!.id] : [])
      if (transfer && selected.length!==1 || transfer !== !!selected.length || new Set(selected).size!==selected.length)
        throw new Error('Specify the permitted MCP services explicitly')
      if (delegate && !authorizedSubdelegation(intent.currentRequest,selected[0])) throw new Error('Delegation outside assigned service')
      const networkOrigins=selected.map(id=>{
        const entry=services.find(s=>s.id===id)
        if (!entry || !intent.permissions.delegate || !intent.permissions.transfer || !intent.destinations.includes(entry.endpoint))
          throw new Error('Child MCP access requires explicit root task authorization')
        const origin=new URL(entry.endpoint).origin
        if (ceiling && (!ceiling.permissions.transfer || !ceiling.networkOrigins.includes(origin)))
          throw new Error('Child cannot extend its parent service scope')
        return origin
      })
      const authority = { permissions:{read:allowRead,write:false,exec:false,transfer,delegate},
        readRoots,writeRoots:[],networkOrigins,sensitiveRead:false }
      return { operation, target:'child-of:'+actor, parentAgentId:actor, authority, payload:task, ...(references ? {references} : {}),
        binding:{ args:digestJson(exec.arguments), authority, version:intent.version }, inTaskScope }
    },
    binding(plan) {
      if (plan.operation !== 'spawn') owned(plan.target)
      return { prepared:plan.binding, parent:actor, depth, version:parent.tasks.intent(root).version }
    },
    async execute(plan, exec) {
      const signal = AbortSignal.any([lifetime,exec.signal,AbortSignal.timeout(60000)])
      signal.throwIfAborted()
      const task = String(plan.payload)
      if (plan.operation === 'wait') {
        const { handle, boundary } = owned(plan.target)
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
        const answerRequest=parent.sessions.get(handle.agent)?.answerRequest(text)
        const result={ child:plan.target,status:reason,text }
        const {eventId}=parent.evidence.append(evidenceEvent('agent.wait-completed',root,randomUUID(),{
          ...identity(exec),childAgentId:plan.target,childSessionId:String(handle.agent.session.id),sourceId:source.sourceId,
          taskVersion:boundary.version,reason,answerRequest:answerRequest??null,answerDigest:digestJson(text) }))
        host.checkedChildReply(exec,source.sourceId,eventId,result)
        return result
      }
      const source = scan(task,'delegation:'+plan.operation+':'+String(exec.callId))
      let id = plan.target
      if (plan.operation === 'spawn') {
        const model = route()
        const count=parent.descendants.get(root)??0
        if (!model || count>=8 || depth>limit) throw new Error('Child model unavailable or child limit reached')
        // Reserve before the first await. Siblings cannot each spend the same last slot.
        parent.descendants.set(root,count+1)
        id = randomUUID()
        const boundary: ChildBoundary = { root,id,depth,parentId:actor,parentSession:agent.session.id,version:parent.tasks.intent(root).version,authority:plan.authority,route:model,messages:new Set() }
        const handle = await parent.ctx.agents.create({sessionId:SessionId(id),parentAgent:agent,signal,
          meta:{cwd:workspace,parentSession:agent.session.id,origin:'subagent',delegationDepth:depth},agentOptions:{...model},
          setup:(_ctx, child) => { parent.pendingChildren.set(child,boundary) } })
        children.set(id,{handle,boundary})
        parent.evidence.append(evidenceEvent('agent.created',root,id,{ agentId:id,parentAgentId:actor,sessionId:id,
          executionId:host.executionIdentity(exec),callId:String(exec.callId),operation:'spawn',depth,parentSessionId:String(agent.session.id),taskVersion:boundary.version,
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
        ...identity(exec),targetAgentId:id,sourceId:source.sourceId,messageId:String(next.id),taskVersion:boundary.version }))
      handle.agent.followup(next)
      return {child:id,status:'queued'}
    }
  }
}
