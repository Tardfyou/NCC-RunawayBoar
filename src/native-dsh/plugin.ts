import type { Context } from '@deepseek-ai/cordis'
import type { SessionEvent } from '@deepseek-ai/dsh-session'
import type { PromptAssembly } from '@deepseek-ai/dsh-system-prompt'
import type { Agent } from '@deepseek-ai/dsh-agent'
import type { GenerateOptions, UserMessage } from '@deepseek-ai/dsh-llm'
import type {} from '@deepseek-ai/dsh-agent-loop'
import type {} from '@deepseek-ai/dsh-working-directory'
import { existsSync, lstatSync, mkdirSync, realpathSync, writeFileSync } from 'node:fs'
import { randomBytes, randomUUID } from 'node:crypto'
import { join } from 'node:path'
import { z } from 'zod'
import RunawayBoar from '../dsh-plugin.js'
import { canonicalJson, digestJson } from '../core/identity.js'
import { SourceRegistry, type SourceDocument } from '../core/sources.js'
import { TaskLedger } from '../core/tasks.js'
import { InjectionDetector } from '../core/detector.js'
import { DataFlowLedger } from '../core/dataflow.js'
import type { PendingQuestion } from '../core/clarification.js'
import { readContinuation, type ReadContinuation, UserTaskAdmission, type IntentGrant } from '../core/intent.js'
import { interpretIntent } from '../runtime/intent-model.js'
import { ResourceResolver } from '../core/resources.js'
import { loadPolicy } from '../core/policy.js'
import { EvidenceStore, evidenceEvent } from '../evidence/store.js'
import { EvidenceSessionArchive, EvidenceSessionPersistence } from '../evidence/session-persistence.js'
import { RuntimeHost, type HostOptions } from '../runtime/host.js'
import { ReportVault } from '../runtime/report-vault.js'
import { LinuxSandbox } from '../runtime/sandbox.js'
import { readHostFile } from '../runtime/profile.js'
import { DocumentParser } from '../ingress/document.js'
import { nativeDelegation, type ChildBoundary } from './delegation.js'
import { GitExecutor } from '../runtime/git.js'
import { McpCatalog } from '../runtime/mcp-catalog.js'
import { McpClient, scanMcpDescriptor } from '../runtime/mcp.js'
import { PinnedHttpTransport } from '../runtime/http.js'
import { PersistentMemory } from '../ingress/memory.js'
import { lookupName, lookupService, type NativeMcpEndpoint } from '../core/native-mcp.js'
import { nativeConfig, nativeServices, type NativeConfig } from './config.js'

const messageReceipt = z.object({ messageId: z.string(), sourceId: z.uuid(), digest: z.string(), mode: z.enum(['conversation', 'task']).optional() })
const receiptKey = (root: string, messageId: string) => JSON.stringify([root, messageId])
type Receipt = z.infer<typeof messageReceipt>

/** Native dsh owns the GUI, authentication, Agent loop and model credentials. */
export class NativeProtection {
  readonly config: NativeConfig
  readonly evidence: EvidenceStore
  readonly sources: SourceRegistry
  readonly tasks: TaskLedger
  readonly data: DataFlowLedger
  readonly detector: InjectionDetector
  readonly admission: UserTaskAdmission
  readonly memory: PersistentMemory
  readonly policy: ReturnType<typeof loadPolicy>
  readonly grant: IntentGrant
  readonly pendingChildren = new WeakMap<Agent,ChildBoundary>()
  readonly sessions = new Map<Agent, NativeSession>()
  readonly descendants = new Map<string,number>()
  // Siblings charge the same root synchronously before reaching the provider.
  readonly requestCounts = new Map<string,number>()
  readonly receipts = new Map<string, Receipt>()
  readonly fingerprint: string
  #healthy = true

  constructor(readonly ctx: Context, input: unknown) {
    this.config = nativeConfig(input)
    const { stateDirectory, workspace, policyFile } = this.config
    mkdirSync(stateDirectory, { recursive: true, mode: 0o700 })
    const state = lstatSync(stateDirectory)
    if (!state.isDirectory() || state.isSymbolicLink() || state.uid !== process.getuid?.() || (state.mode & 0o077) !== 0 || realpathSync(stateDirectory) !== stateDirectory) throw new Error('Native dsh state must be a private canonical directory')
    const keyPath = join(stateDirectory, 'evidence.key')
    let key: Buffer | undefined, opened: EvidenceStore | undefined
    try {
      if (!existsSync(keyPath)) {
        if (existsSync(join(stateDirectory, 'evidence.sqlite'))) throw new Error('Native dsh evidence key is missing')
        writeFileSync(keyPath, randomBytes(32), { flag: 'wx', mode: 0o600 })
      }
      key = readHostFile(keyPath, 32, true)
      this.evidence = opened = new EvidenceStore(stateDirectory, key)
      this.policy = loadPolicy(readHostFile(policyFile, 65_536).toString('utf8'))
      this.sources = new SourceRegistry(this.evidence)
      this.tasks = new TaskLedger(this.sources, this.evidence)
      this.data = new DataFlowLedger(this.evidence)
      this.detector = new InjectionDetector(this.sources, this.evidence, this.tasks)
      this.admission = new UserTaskAdmission(this.sources, this.tasks, this.detector, this.evidence)
      this.memory = new PersistentMemory(this.evidence)
      const destinations = [...this.config.networkDestinations,
        ...nativeServices(this.config).map(s=>s.endpoint),
        ...(this.config.managedReports ? [this.config.managedReports.endpoint] : [])]
      this.grant = { cwd: workspace, permissions: { read: true, write: true, exec: true, transfer: destinations.length > 0 || this.config.gitRepositories.some(r => r.remotes.length > 0), delegate: this.config.delegation },
        readRoots: [workspace], writeRoots: [workspace], repositories: this.config.gitRepositories.map(repository => repository.path), destinations,
        ...(this.config.mcpServices ? {mcpServices:this.config.mcpServices}: {}) }
      const { networkDestinations, gitRepositories, delegation, ...base } = this.config
      this.fingerprint = digestJson({ config: networkDestinations.length || gitRepositories.length || delegation ? this.config : base, policy: this.policy, grant: this.grant })
      const events = this.evidence.readAll()
      this.sources.restore(events); this.tasks.restore(events); this.data.restore(events); this.detector.restore(events)
      for (const event of events) if (event.kind==='agent.created') {
        this.descendants.set(event.traceId,(this.descendants.get(event.traceId)??0)+1)
      } else if (event.kind==='model.request-admitted' || event.kind==='model.request-denied') {
        this.requestCounts.set(event.traceId,(this.requestCounts.get(event.traceId)??0)+1)
      } else if (event.kind === 'native.message-admitted') {
        const receipt = messageReceipt.parse(event.data)
        this.receipts.set(receiptKey(event.traceId, receipt.messageId), receipt)
      }
    } catch (error) {
      opened?.close()
      throw error
    } finally { key?.fill(0) }
  }

  get healthy(): boolean { return this.#healthy }
  assertHealthy(): void { if (!this.#healthy) throw new Error('RunawayBoar 防护不可用，已停止任务准入') }
  fail(): void {
    this.#healthy = false
    for (const agent of this.sessions.keys()) queueMicrotask(() => agent.cancel({ kind: 'parent' }))
  }
  async install(): Promise<void> {
    const archive = new EvidenceSessionArchive(this.evidence, 'native-dsh', () => this.fail())
    await this.ctx.plugin(EvidenceSessionPersistence, archive)
    this.ctx.tools.guard(exec => this.healthy && !!exec.agent && this.sessions.get(exec.agent)?.toolsAllowed ? undefined : 'RunawayBoar: 会话未受保护，拒绝工具执行')
    this.ctx.on('agent/created', async ({ agent, source }) => {
      this.assertHealthy()
      const child = this.pendingChildren.get(agent)
      if (child) {
        this.pendingChildren.delete(agent)
        if (source !== 'startup' || String(agent.id)!==child.id || agent.session.header.parentSession !== child.parentSession ||
          child.depth>(this.config.maxDelegationDepth??1) || this.tasks.intent(child.root).version!==child.version ||
          agent.session.header.cwd !== this.config.workspace || agent.session.header.isSeeded) throw new Error('Invalid protected child')
        const session = new NativeSession(this,agent,child)
        this.sessions.set(agent,session)
        agent.ctx.effect(() => () => { this.sessions.delete(agent) })
        await session.install()
        return
      }
      if (agent.session.header.cwd !== this.config.workspace || agent.session.header.isSeeded || agent.session.header.parentSession) throw new Error('RunawayBoar: 请选择受保护工作区并创建普通会话；未经验证的 fork/子会话不可运行')
      const root = String(agent.id)
      const binding = this.evidence.readAll().find(event => event.traceId === root && event.kind === 'native.session-bound')
      if (source !== 'startup' && (!binding || (binding.data as { fingerprint?: string }).fingerprint !== this.fingerprint)) throw new Error('RunawayBoar: 不能恢复配置不匹配或无防护记录的会话')
      if (!binding) this.evidence.append(evidenceEvent('native.session-bound', root, randomUUID(), { fingerprint: this.fingerprint, mode: 'native-host-development' }))
      const session = new NativeSession(this, agent)
      this.sessions.set(agent, session)
      await session.install()
      agent.ctx.effect(() => () => { this.sessions.delete(agent) })
    })
    if (nativeServices(this.config).length || this.config.delegation) this.ctx.on('session/event', (session, event) => {
      if (event.type !== 'tool/call' && event.type !== 'tool/result') return
      for (const [agent, native] of this.sessions) if (agent.session.id === session.id) {
        try { native.trackMcp(event) } catch { this.fail() }
        break
      }
    })
    this.ctx.on('agent/pre-step', async ({ agent, messages, signal }, next) => {
      const session = this.sessions.get(agent)
      if (!session) throw new Error('RunawayBoar: 会话防护未初始化')
      await session.admit(messages)
      if (session.conversation) session.limitToConversation(signal)
      else if (messages.length) await session.refreshLookup(signal)
      return next()
    })
    const protection = this
    this.ctx.on('llm/stream', async function* (request, next) {
      protection.assertHealthy()
      const agent = protection.ctx.agents.requireInitiator(), session = protection.sessions.get(agent)
      if (!session || request.sessionId !== agent.id) throw new Error('RunawayBoar: 模型请求没有匹配的受保护会话')
      const reply = session.localReply(request)
      if (reply) {
        yield { type: 'block-start', index: 0, blockType: 'text' }
        yield { type: 'text-delta', index: 0, text: reply }
        yield { type: 'block-end', index: 0, block: { type: 'text', text: reply } }
        yield { type: 'finish', reason: { kind: 'stop' } }
        return
      }
      const requestEventId = await session.admitModel(request)
      if (!requestEventId) { yield* next(); return }
      // The waterfall can fail or end without a response. Record only what it actually yields.
      const record = (state: 'started' | 'chunk' | 'failed') => {
        try {
          protection.evidence.append(evidenceEvent('native.model-stream', session.root, requestEventId, {
            requestEventId, state, agentId: session.child ? String(agent.id) : 'main', sessionId: String(agent.id)
          }))
        } catch (error) { protection.fail(); throw error }
      }
      const stream = next()
      session.resetAnswer()
      const pieces:string[]=[]
      record('started')
      let observed = false
      for await (const chunk of stream) {
        if (!observed) {
          observed = true
          record(chunk.type === 'finish' && ['error', 'aborted'].includes(chunk.reason.kind) ? 'failed' : 'chunk')
        }
        if (chunk.type==='block-end' && chunk.block.type==='text') pieces.push(chunk.block.text)
        if (chunk.type==='finish' && chunk.reason.kind==='stop' && pieces.length)
          session.rememberAnswer(requestEventId,pieces.join('\n'))
        yield chunk
      }
    })
  }
  async close(): Promise<void> {
    this.fail()
    await Promise.all([...this.sessions.keys()].map(agent => agent.whenIdle()))
    this.evidence.close()
  }
}

type McpFinal = Parameters<NonNullable<HostOptions['onMcpFinal']>>[0]
const contextRecord = z.object({
  sessionId: z.string(), agentId: z.string(), executionId: z.uuid(), callId: z.string(),
  messageId: z.string(), digest: z.string(), sourceId: z.uuid().nullable()
})
type McpContext = z.infer<typeof contextRecord> & { eventId: string }

class NativeSession {
  readonly #catalogs = new Map<string,McpCatalog>()
  readonly #pending = new Map<string, { seq: number; tool:string; final?: McpFinal } | null>()
  readonly #contexts = new Map<string, McpContext | null>()
  readonly host: RuntimeHost
  readonly root: string
  #security: RunawayBoar | undefined
  #enrolled = false
  #question: PendingQuestion | undefined
  #continuation: ReadContinuation | undefined
  #local: { messageId: string; digest: string; reply: string } | undefined
  #answer: { request:string; digest:string } | undefined
  resetAnswer() { this.#answer=undefined }
  rememberAnswer(request:string, text:string) {
    if (!this.child || !this.healthy) return
    const digest=digestJson(text)
    this.parent.evidence.append(evidenceEvent('native.child-answer',this.root,request,{
      agentId:this.child.id,sessionId:String(this.agent.session.id),taskVersion:this.child.version,requestEventId:request,answerDigest:digest
    }))
    this.#answer={request,digest}
  }
  answerRequest(text:string) { return this.#answer?.digest===digestJson(text) ? this.#answer.request : undefined }
  #mode: Receipt['mode']
  readonly #assemblies = new WeakMap<AbortSignal, PromptAssembly>()
  readonly #blocks = new Map<string, SourceDocument>()
  #route?: ChildBoundary['route']
  constructor(readonly parent: NativeProtection, readonly agent: Agent, readonly child?: ChildBoundary) {
    this.root = child?.root ?? String(agent.id)
    const { ctx, config, grant } = parent
    const history = parent.evidence.readAll().filter(event => event.traceId === this.root)
    this.#mode = child ? 'task' : undefined
    if (!child) {
      for (const event of history) if (event.kind === 'native.message-admitted') {
        const mode = messageReceipt.parse(event.data).mode
        if (mode) this.#mode = mode
      }
    }
    const services=nativeServices(config)
    for (const {id,endpoint} of services) this.#catalogs.set(id,new McpCatalog(this.root, id, endpoint,
      { sessionId: String(agent.id), agentId: child ? String(agent.id) : 'main' }, history))
    for (const event of history) if (event.kind === 'native.mcp-context' || event.kind==='native.child-context') {
      const context = contextRecord.parse(event.data)
      if (context.sessionId === String(agent.id) && context.agentId === (child ? String(agent.id) : 'main')) {
        this.#pending.set(context.callId, null)
        this.#contexts.set(context.messageId, this.#contexts.has(context.messageId) ? null : { ...context, eventId: event.eventId })
      }
    }
    const origins = [...new Set(grant.destinations.map(url => new URL(url).origin))]
    this.host = new RuntimeHost({ policy: parent.policy, evidence: parent.evidence, sources: parent.sources, tasks: parent.tasks,
      ...(services.length || config.delegation ? { ...(services.length ? {localMcpEndpoints:services} : {}), onMcpFinal: (final: McpFinal) => {
        const pending = this.#pending.get(final.callId)
        if (pending) this.#pending.set(final.callId, pending.final || pending.tool!==final.tool ? null : { ...pending, final })
      } } : {}),
      data: parent.data, resources: new ResourceResolver(config.workspace), trustedOrigins: origins, maximumDestinations: config.networkDestinations, permitNewPublicDestinations: true,
      tool: (name, subject) => ctx.tools.get(name, subject), cwd: subject => ctx.workingDirectory.get(subject.session),
      ensureCwd: (subject, signal) => ctx.workingDirectory.ensure(subject, signal),
      maximum: () => child?.authority ?? ({ permissions: grant.permissions, readRoots: grant.readRoots, writeRoots: grant.writeRoots, networkOrigins: origins }),
      inspectSource: async (root, source) => parent.detector.inspect(root, source) })
  }
  get healthy(): boolean { return this.parent.healthy && (!this.child || this.parent.tasks.intent(this.root).version === this.child.version) && this.#security?.healthy === true }
  get conversation(): boolean { return this.#mode === 'conversation' }
  get toolsAllowed(): boolean { return this.healthy && this.#mode === 'task' && this.#enrolled }
  limitToConversation(signal: AbortSignal): void {
    const assembly = this.#assemblies.get(signal)
    if (!assembly) throw new Error('RunawayBoar: 无法确认本轮对话工具边界')
    assembly.tools.length = 0
    assembly.sections.push({ name: 'ncc-conversation', text: 'This turn is conversation only. Reply from the conversation without tools. If an operation is needed, ask for an explicit task and target. Do not claim any new action was performed.' })
  }
  async install(): Promise<void> {
    const { agent, parent, host } = this
    for (const [name, kind] of [['read', 'fs.read'], ['write', 'fs.write'], ['edit', 'fs.edit']] as const) {
      const definition = agent.ctx.tools.get(name, agent)
      if (!definition) throw new Error('RunawayBoar: required native file tool missing: ' + name)
      host.registerNative(definition, kind)
    }
    const lifetime = new AbortController()
    agent.ctx.effect(() => () => lifetime.abort())
    const { networkDestinations, managedReports } = parent.config
    const services=nativeServices(parent.config)
    const permitted=services.filter(s=>!this.child || (this.child.authority.permissions.transfer &&
      this.child.authority.networkOrigins.includes(new URL(s.endpoint).origin)))
    const web = !this.child && networkDestinations.length > 0
    if (web || permitted.length || managedReports && !this.child) {
      const transport = new PinnedHttpTransport({ privateAddresses: parent.grant.destinations.map(url => new URL(url))
        .filter(url => url.hostname === '127.0.0.1' && url.port).map(url => ({ origin: url.origin, address: '127.0.0.1' })) })
      const fetch = host.httpTool(transport, {
        healthy: () => this.healthy, signal: lifetime.signal,
        approve: (exec, reason, signal) => agent.ctx.approval.request({ agent, toolName: exec.name, callId: exec.callId, reason, signal }),
      })
      if (web) agent.ctx.tools.register(fetch)
      else host.unregisterNative(fetch)
      if (managedReports && !this.child) {
        const vault = new ReportVault(managedReports, parent.config.workspace, parent.data)
        for (const tool of host.reportTools(vault)) agent.ctx.tools.register(tool)
      }
      for (const service of permitted) {
        const lookup = host.localLookupTool(service)
        agent.ctx.tools.register(lookup.tool)
        this.#mcp.push({ transport, signal:lifetime.signal, service, lookup })
      }
    }
    if (this.child) {
      // dsh may isolate the child's tool layer completely. restrict rejects unknown names.
      for (const service of services) {
        const name=lookupName(service.id)
        if (!permitted.includes(service) && agent.ctx.tools.get(name,agent)) agent.ctx.tools.restrict({deny:[name]})
      }
      // Filter the advertised schemas only. A model emitting an unadvertised
      // file operation must still reach the policy gate and produce a denial.
      const withheld=new Set(['write','edit',...(!this.child.authority.permissions.read?['read']:[])])
      agent.ctx.on('system-prompt/assemble',async (_assembly,context,next)=>{
        const result=await next()
        if (context.scope!==agent) return result
        return {...result,tools:result.tools.filter(tool=>!withheld.has(tool.name))}
      })
      if (this.child.authority.permissions.delegate) {
        const access=nativeDelegation(parent,agent,host,()=>this.#route,lifetime.signal,this.child)
        for (const tool of host.delegationTools(access)) if (tool.name!=='agent_fork') agent.ctx.tools.register(tool)
      }
      this.#security = new RunawayBoar(agent.ctx,host.config())
      host.enroll(agent,this.root,String(agent.id),parent.config.workspace)
      this.#enrolled = true
      return
    }
    // dsh assembles before pre-step, then renders after admission. Keep only the
    // current step's private copy so a chat never mutates the registry or another agent.
    agent.ctx.on('system-prompt/assemble', async (_assembly, context, next) => {
      const result = await next()
      if (context.scope !== agent || !context.signal) return result
      const step = { ...result, tools: [...result.tools], sections: [...result.sections] }
      this.#assemblies.set(context.signal, step)
      return step
    })
    // Refuse before policy preparation or human approval, even if an adapter
    // emits a tool call when no schemas were advertised.
    agent.ctx.on('tools/pre-execute', async (exec, next) => {
      if (this.toolsAllowed) return next()
      parent.evidence.append(evidenceEvent('native.tool-without-task', this.root, randomUUID(), {
        sessionId: String(agent.id), callId: String(exec.callId), tool: exec.name, mode: this.#mode ?? 'unbound'
      }))
      return { kind: 'deny', reason: 'RunawayBoar：本轮没有工具授权，请先明确任务动作和目标。' }
    })
    const sandbox = new LinuxSandbox(new ResourceResolver(parent.config.workspace))
    await sandbox.probe()
    agent.ctx.tools.register(host.shellTool(sandbox))
    agent.ctx.tools.register(host.documentTool(new DocumentParser(new ResourceResolver(parent.config.workspace))))
    for (const tool of host.memoryTools(parent.memory, { root: this.root, sources: parent.sources,
      data: parent.data, detector: parent.detector })) agent.ctx.tools.register(tool)
    if (parent.config.gitRepositories.length) {
      const executor = new GitExecutor({ repositories: parent.config.gitRepositories })
      await executor.probe(lifetime.signal)
      for (const tool of host.gitTools(executor)) agent.ctx.tools.register(tool)
    }
    if (parent.config.delegation) {
      const access = nativeDelegation(parent,agent,host,() => this.#route,lifetime.signal)
      for (const tool of host.delegationTools(access)) if (tool.name !== 'agent_fork') agent.ctx.tools.register(tool)
    }
    this.#security = new RunawayBoar(agent.ctx, host.config())
    if (parent.tasks.has(this.root)) { host.enroll(agent, this.root, 'main', parent.config.workspace); this.#enrolled = true }
  }
  readonly #mcp: { transport:PinnedHttpTransport; signal:AbortSignal; service:NativeMcpEndpoint; lookup:ReturnType<RuntimeHost['localLookupTool']> }[] = []

  async refreshLookup(turn: AbortSignal): Promise<void> {
    if (!this.#mcp.length) return
    const { parent, root } = this
    const task = parent.tasks.intent(root)
    for (const entry of this.#mcp) entry.lookup.clear()
    if (!task.permissions.transfer) return
    const enabled=this.#mcp.filter(entry=>task.destinations.includes(entry.service.endpoint))
    // Registration failure revokes only that service. A single-service failure still
    // stops this turn before the first model request, as in the original adapter.
    const registrations=await Promise.allSettled(enabled.map(async ({service,signal:life,transport,lookup})=>{
      const {id,endpoint}=service, catalog=this.#catalogs.get(id)
      if (!catalog) throw new Error('MCP catalog unavailable')
      const signal=AbortSignal.any([turn,life])
      const client=new McpClient({id,endpoint,allowInsecureLoopback:true},transport,{
        root, evidence:parent.evidence, catalog,
        healthy:()=>this.healthy && !signal.aborted && parent.tasks.intent(root).version===task.version,
        actor:()=>({sessionId:String(this.agent.id),agentId:this.child ? String(this.agent.id) : 'main',taskVersion:task.version}),
        inspectDescriptor:async (locator,descriptor,observed)=>scanMcpDescriptor({root,sources:parent.sources,
          data:parent.data,detector:parent.detector},locator,descriptor,observed)
      })
      await client.initialize(signal)
      await client.list(signal)
      if (!this.healthy || signal.aborted || parent.tasks.intent(root).version!==task.version) throw new Error('MCP task expired')
      lookup.bind(client,client.requireTool('lookup'))
    }))
    turn.throwIfAborted()
    if (registrations.length && registrations.every(r=>r.status==='rejected')) throw registrations[0]!.reason
  }

  async admit(messages: readonly UserMessage[], modelContext = false): Promise<void> {
    const { parent, root } = this
    parent.assertHealthy()
    if (!this.healthy) throw new Error('RunawayBoar: 会话工具防护失效')
    for (const message of messages) {
      const digest = digestJson(message)
      if (this.child && !(modelContext && String(message.source.kind) === 'runtime-context') && !this.child.messages.has(digest)) throw new Error('Unverified child input')
      const known = parent.receipts.get(receiptKey(root, String(message.id)))
      if (known) {
        if (known.digest !== digest) throw new Error('RunawayBoar: 输入在准入后变化')
        continue
      }
      if (message.content.some(block => block.type !== 'text')) throw new Error('RunawayBoar: 原生接入当前仅支持文本输入，请通过 read_document 读取文档')
      const text = message.content.map(block => block.type === 'text' ? block.text : '').join('\n')
      // Native RPC's map entry is named "user-rpc", but its wire kind is
      // "user" plus a controller-minted rpcId. A bare user-role producer is
      // never sufficient to grant task authority.
      const user = !this.child && message.source.kind === 'user' && 'rpcId' in message.source
        && typeof message.source.rpcId === 'string' && message.source.rpcId.length > 0
        && !('principal' in message.source)
      const source = parent.sources.register({ kind: user ? 'user' : 'code', locator: user ? 'dsh:authenticated-user-rpc' : 'dsh-producer:' + message.source.kind,
        version: String(message.id), text, trust: user ? 'authenticated-user' : 'external' }, root)
      let mode: Receipt['mode']
      if (user) {
        this.#mode = undefined
        const pending = this.#question
        const continuation = this.#continuation
        this.#continuation = undefined
        this.#question = undefined
        this.#local = undefined
        const admission = await parent.admission.acceptInteractive(root, source.sourceId, parent.grant, interpretIntent, () => {
          parent.assertHealthy()
          if (!this.healthy || digestJson(message) !== digest) throw new Error('RunawayBoar: 意图分析期间输入或会话状态发生变化')
        }, { pending, continuation })
        if (admission.status === 'clarifying') {
          const question = admission.question
          this.#question = question.pending
          this.#local = { messageId: String(message.id), digest, reply: question.reply }
          parent.evidence.append(evidenceEvent(question.kind === 'cancel' ? 'intent.cancelled' : 'intent.clarification',
            root, source.sourceId, { question: question.reply, prior: pending?.sourceId ?? null, toolsAllowed: false }))
          mode = 'conversation'
        } else if (admission.status !== 'accepted' && admission.status !== 'conversation') {
          parent.evidence.append(evidenceEvent('native.input-rejected', root, randomUUID(), { messageId: message.id, sourceId: source.sourceId, status: admission.status, candidate: admission.candidate }))
          throw new Error(admission.status === 'denied'
            ? 'RunawayBoar 已拦截：输入包含提示注入或超出工作区授权。'
            : 'RunawayBoar：请明确任务动作和目标，例如“读取 README.md”或“创建 hello.txt”。')
        } else {
          mode = admission.status === 'conversation' ? 'conversation' : 'task'
          if (admission.status === 'accepted') {
            const goal = admission.candidate.continuationGoal ??
              (admission.candidate.fileRequests.some(item => item.goal === 'summarize') ||
               admission.candidate.meaning.goals.some(item => item.goal === 'summarize' && item.mode === 'requested') ? 'summarize' : 'read')
            this.#continuation = readContinuation(admission.intent, goal)
          }
          if (pending && admission.status === 'accepted' && admission.candidate.references.some(r => r.antecedentSourceId === pending.sourceId))
            parent.evidence.append(evidenceEvent('intent.clarified', root, source.sourceId, {
              prior: pending.sourceId, intentVersion: admission.intent.version
            }))
        }
      } else if (parent.detector.inspect(root, source).outcome !== 'negative') throw new Error('RunawayBoar 已隔离不可信上下文')
      parent.data.observe(root, source.sourceId, text)
      const receipt = { messageId: String(message.id), sourceId: source.sourceId, digest, ...(mode ? { mode } : {}) }
      parent.evidence.append(evidenceEvent('native.message-admitted', root, randomUUID(), receipt))
      parent.receipts.set(receiptKey(root, receipt.messageId), receipt)
      if (mode) this.#mode = mode
    }
    if (this.conversation) return
    if (!this.#mode || !parent.tasks.has(root)) throw new Error('RunawayBoar：需要先提交明确的用户任务')
    if (!this.#enrolled) { this.host.enroll(this.agent, root, 'main', parent.config.workspace); this.#enrolled = true }
  }
  trackMcp(event: SessionEvent): void {
    if (event.type === 'tool/call') {
      if (!lookupService(event.data.name) && event.data.name!=='agent_wait') return
      const id = String(event.data.callId)
      // Reused IDs cannot bind a new result to a previous execution.
      this.#pending.set(id, this.#pending.has(id) ? null : { seq: event.seq, tool:event.data.name })
      return
    }
    if (event.type !== 'tool/result') return
    const message = event.data.message, callId = String(message.source.callId)
    const pending = this.#pending.get(callId)
    if (!pending) return
    this.#pending.set(callId, null)
    const { final } = pending
    if (!final || event.sourceEventSeqs?.length !== 1 || event.sourceEventSeqs[0] !== pending.seq ||
        message.toolCallId !== callId || message.isError !== final.isError || !message.id ||
        digestJson(message.content) !== final.contentDigest) return
    const messageId = String(message.id)
    if (this.#contexts.has(messageId)) { this.#contexts.set(messageId, null); return }
    const context = { tool:final.tool,...(final.waitEventId ? {waitEventId:final.waitEventId}:{}), messageId, digest: digestJson(message), callId, executionId: final.executionId,
      sessionId: String(this.agent.id), agentId: this.child ? String(this.agent.id) : 'main',
      sourceId: final.sourceId, isError: final.isError, callSeq: pending.seq, resultSeq: event.seq }
    const { eventId } = this.parent.evidence.append(evidenceEvent(final.waitEventId?'native.child-context':'native.mcp-context', this.root, final.executionId, context))
    this.#contexts.set(messageId, { ...context, eventId })
  }

  localReply(request: GenerateOptions): string | undefined {
    if (!this.#local) return
    const message = request.messages.findLast(m => m.role === 'user' && String(m.id) === this.#local?.messageId)
    if (!this.healthy || !this.conversation || request.tools?.length || !message || digestJson(message) !== this.#local.digest)
      throw new Error('RunawayBoar: 无法验证本轮澄清请求')
    return this.#local.reply
  }

  async admitModel(request: GenerateOptions): Promise<string | undefined> {
    const { parent, root } = this
    if (!this.healthy || (!this.conversation && !this.toolsAllowed)) throw new Error('RunawayBoar: 模型准入不可用')
    if (this.conversation && request.tools?.length) throw new Error('RunawayBoar: 纯对话请求不能携带工具')
    if (this.child && (request.provider !== this.child.route.provider || request.model !== this.child.route.model)) throw new Error('Child model changed')
    this.#route = { provider:request.provider,model:request.model }
    const snapshot = { provider: request.provider, model: request.model, system: request.system ?? null, messages: request.messages, tools: request.tools ?? [] }
    canonicalJson(snapshot, 1_048_576)
    const blocks: { sourceId: string; contextEventId?: string; block: number }[] = []
    for (const message of request.messages) {
      if (message.role === 'user') {
        const receipt = message.id === undefined ? undefined : parent.receipts.get(receiptKey(root, String(message.id)))
        if (!receipt) {
          if (message.source === undefined || ['user', 'user-rpc'].includes(String(message.source.kind))) throw new Error('RunawayBoar: 最终用户输入缺少准入回执')
          await this.admit([message], true)
        } else if (receipt.digest !== digestJson(message)) throw new Error('RunawayBoar: 最终输入与已准入内容不一致')
      }
      const delegated=message.role==='user' && this.child?.messages.has(digestJson(message)) &&
        message.source?.kind==='ncc-context' && 'sourceId' in message.source && typeof message.source.sourceId==='string'
        ? message.source.sourceId : undefined
      const known = message.role === 'tool' && message.id ? this.#contexts.get(String(message.id)) : null
      const context = known && known.digest === digestJson(message) ? known : null
      for (const [index, block] of message.content.entries()) {
        if (block.type === 'image' || block.type === 'file') throw new Error('RunawayBoar: 不支持的附件出口')
        if (block.type !== 'text') continue
        const key = digestJson({ id: message.id ?? null, role: message.role, context: context?.eventId ?? null, index, text: block.text })
        if (!this.#blocks.has(key)) {
          if (this.#blocks.size >= 8192) throw new Error('RunawayBoar: 内容来源预算已耗尽')
          const source = parent.sources.register({ kind: 'code', locator: 'native-model-block:' + String(message.id) + ':' + index,
            version: key, text: block.text, trust: 'external', parents: context?.sourceId ? [context.sourceId] : delegated ? [delegated] : [] }, root)
          if (message.role === 'tool' && parent.detector.inspect(root, source).outcome !== 'negative') throw new Error('RunawayBoar 已隔离模型请求中的恶意工具内容')
          this.#blocks.set(key, source)
        }
        if (context) blocks.push({ sourceId: this.#blocks.get(key)!.sourceId, contextEventId: context.eventId, block: index })
        else if (delegated) blocks.push({sourceId:this.#blocks.get(key)!.sourceId,block:index})
      }
    }
    const data = parent.data.inspect(root, snapshot), allowed = data.complete && data.classification === 'public'
    if (!this.healthy) throw new Error('Agent authority expired')
    const requests=(parent.requestCounts.get(root)??0)+1
    if (requests > parent.config.maxModelRequests) throw new Error('RunawayBoar: 会话模型请求预算已耗尽')
    parent.requestCounts.set(root,requests)
    const receipt = parent.evidence.append(evidenceEvent(allowed ? 'model.request-admitted' : 'model.request-denied', root, randomUUID(), {
      snapshot, data, blocks, ...(this.toolsAllowed ? {taskVersion:parent.tasks.intent(root).version}:{}), recipient: { id: 'native-dsh-adapter:' + request.provider + ':' + request.model, allowSensitive: false },
      transport: 'native-provider; endpoint-managed-by-dsh', tokenMapping: 'not-verified', sessionId: String(this.agent.id), agentId: this.child ? String(this.agent.id) : 'main' }))
    if (!allowed) throw new Error('RunawayBoar 已阻止敏感内容发送至模型')
    parent.assertHealthy()
    return this.child || this.#contexts.size ? receipt.eventId : undefined
  }
}

async function apply(ctx: Context, config: NativeConfig): Promise<void> {
  const protection = new NativeProtection(ctx, config)
  ctx.effect(() => () => protection.close())
  await protection.install()
  ctx.provide('nccProtection', protection)
  process.stderr.write('RunawayBoar 防护已加载：输入检测 / 工具准入 / 模型出口 / 加密证据（交互开发模式）\n')
}
export default { name: 'ncc-native-protection', inject: ['tools', 'agents', 'llm', 'workingDirectory', 'fs'], apply }
