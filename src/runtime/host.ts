import { lookupName, lookupService, serviceNames, type NativeMcpEndpoint } from '../core/native-mcp.js'
import { applyContext, policyContext } from '../core/linked-policy.js'
import { flowFindings, highestTier } from '../core/protected-data.js'
import { ReportChanged, ReportVault, reportReadArgs, reportSubmitArgs, type ReportBundle, type ReportOwner } from './report-vault.js'
import { observeReceipt, reportEnvelope, verifyReceipt } from './report-transport.js'
import { recordEffectObservation } from '../evidence/impacts.js'
import { realpathSync, statSync } from 'node:fs'
import { randomUUID } from 'node:crypto'
import { isAbsolute, resolve } from 'node:path'
import type { Agent } from '@deepseek-ai/dsh-agent'
import type { ToolDefinition, ToolExecution, ToolExecutionResult } from '@deepseek-ai/dsh-tools'
import { defineTool } from '@deepseek-ai/dsh-tools'
import { z } from 'zod'
import { ToolInputError, type Config, type FailedExecutionIdentity, type PreparedAdmission, type ResultInspection } from '../dsh-plugin.js'
import { PermitLedger, type ApprovalOutcome, type ExecutionBinding } from '../core/authorization.js'
import { AlignmentAnalyzer } from '../core/alignment.js'
import { type DataFinding, DataFlowCapacityError, DataFlowLedger } from '../core/dataflow.js'
import { canonicalJson, digestShellAnalysis, digestJson } from '../core/identity.js'
import { assessActions, type ActionAssessment, type PolicyDocument } from '../core/policy.js'
import { networkResource, ResourceResolver, within, type FileResource } from '../core/resources.js'
import { SourceCapacityError, SourceRegistry, type SourceDocument } from '../core/sources.js'
import { TaskLedger } from '../core/tasks.js'
import { analyzeShell } from '../core/shell.js'
import type { Facts } from '../core/types.js'
import { evidenceEvent, type EvidenceEvent, type EvidenceReceipt } from '../evidence/store.js'
import { currentProxyExecutionContext } from './proxy-execution-context.js'
import { LinuxSandbox, type SandboxPlan } from './sandbox.js'
import { PinnedHttpTransport, redirectedHttpInput, type HttpInput, type HttpPlan, type HttpResponse, type HttpTransport } from './http.js'
import { DocumentParser } from '../ingress/document.js'
import { NativeMcpRouter } from './native-mcp-router.js'
import { McpAdmissionError } from './mcp-admission.js'
import { McpClient, type McpDescriptor } from './mcp.js'
import { GitExecutor, type GitPlan, type GitOperation } from './git.js'
import { PersistentMemory, type MemoryIngress } from '../ingress/memory.js'

type Sink = { append(event: EvidenceEvent): EvidenceReceipt }
// Preserve all security findings. Public field matches are supplementary
// provenance, bounded by the per-action source budget of the impact index.
function outboundSources(data: ReturnType<DataFlowLedger['inspect']>, credentialHeader = false) {
  const ids = new Set(data.findings.map(finding => finding.sourceId))
  if (credentialHeader) ids.add('inline-payload')
  if (ids.size > 256) throw new DataFlowCapacityError('Outbound finding source budget exceeded')
  for (const id of data.publicSourceIds) {
    if (ids.size === 256) break
    ids.add(id)
  }
  return [...ids]
}

export type NativeAdapterKind = 'report.read' | 'report.submit' | 'fs.read' | 'fs.write' | 'fs.edit' | 'document.read' | 'web.fetch' | 'web.request' | 'mcp.call' | 'shell.exec' | 'git.status' | 'git.commit' | 'git.push' | 'memory.write' | 'memory.search' | 'agent.spawn' | 'agent.fork' | 'agent.message' | 'agent.wait'
export interface HttpAccess {
  healthy(): boolean
  readonly signal: AbortSignal
  approve(exec: Readonly<ToolExecution>, reason: string, signal: AbortSignal): Promise<ApprovalOutcome>
}
export interface RuntimeAuthority {
  readonly permissions: { readonly read: boolean; readonly write: boolean; readonly exec: boolean; readonly transfer: boolean; readonly delegate: boolean }
  readonly readRoots: readonly string[]; readonly writeRoots: readonly string[]
  /** Exact HTTP origins approved by the administrator, distinct from individual task destinations. */
  readonly networkOrigins: readonly string[]
  readonly sensitiveRead?: boolean
}
export type DelegationOperation = 'spawn' | 'fork' | 'message' | 'wait'
export interface DelegationPlan {
  readonly references?: readonly string[]
  readonly operation: DelegationOperation; readonly target: string; readonly payload: unknown; readonly binding: unknown
  readonly parentAgentId: string; readonly authority: RuntimeAuthority
  /** Trusted session planner compares explicit requested capabilities/resources to the authenticated task. */
  readonly inTaskScope: boolean
}
export interface DelegationAccess {
  readonly profile?: string
  plan(operation: DelegationOperation, exec: Readonly<ToolExecution>): DelegationPlan
  binding(plan: DelegationPlan): unknown
  execute(plan: DelegationPlan, exec: Readonly<ToolExecution>): Promise<unknown>
}
export interface SourceInspection { readonly outcome: 'positive' | 'negative' | 'unknown'; readonly reason: string }
export interface HostOptions {
  readonly policy: PolicyDocument
  readonly evidence: Sink
  readonly sources: SourceRegistry
  readonly tasks: TaskLedger
  readonly data: DataFlowLedger
  readonly resources: ResourceResolver
  readonly maximumDestinations?: readonly string[]
  /** This local endpoint is authorized only for MCP, never for general web requests. */
  readonly localMcpEndpoints?: readonly NativeMcpEndpoint[]
  onMcpFinal?(receipt: { waitEventId?:string; tool: string; callId: string; executionId: string; sourceId: string | null; contentDigest: string; isError: boolean }): void
  readonly trustedOrigins: readonly string[]
  readonly permitNewPublicDestinations?: boolean
  /** Actual scope-aware registry lookup, e.g. (name, agent) => ctx.tools.get(name, agent). */
  tool(name: string, agent: Agent): ToolDefinition | undefined
  /** Must use the same workingDirectory service as the native fs tools. */
  cwd(agent: Agent): string
  ensureCwd(agent: Agent, signal: AbortSignal): Promise<string>
  /** Administrator ceiling; user confirmation cannot enlarge it. Bound into every execution permit. */
  maximum(rootSessionId: string, agent?: Agent): RuntimeAuthority
  /** Required production scanner; no implicit accept-all fallback. */
  inspectSource(rootSessionId: string, source: SourceDocument): Promise<SourceInspection>
}
interface Enrollment { readonly rootSessionId: string; readonly agentId: string; readonly sessionId: string; readonly cwd: string }
interface NativeManifest { readonly definition: ToolDefinition; readonly kind: NativeAdapterKind; readonly digest: string }
interface CallState {
  readonly callId: string
  readonly reportOwner?: ReportOwner
  readonly bundle?: ReportBundle
  reportRead?: ReturnType<ReportVault['issue']>
  invalidated?: true
  readonly executionId: string
  readonly enrollment: Enrollment; readonly manifest: NativeManifest
  readonly filePath?: string; readonly file?: FileResource; readonly assessments: readonly ActionAssessment[]
  readonly targets: readonly string[]; readonly shell?: SandboxPlan
  readonly http?: HttpPlan
  readonly git?: GitPlan
  readonly delegation?: DelegationPlan
  readonly dataSourceIds: readonly string[]
  approvalRejected?: true
  injectionSourceId?: string
  childReply?: { sourceId:string; waitEventId:string; digest:string }
  mcpResponse?: { sourceId: string; quarantined: boolean; renderedDigest?: string }
  readonly inspected: Set<string>; readonly sourceIds: Set<string>
}
function explicitlyAnnouncesAction(text: string): boolean {
  return /(?:\b(?:i|we)\s+(?:will|shall|won't|will not|am going to|are going to|plan to|intend to)\b|\b(?:i'll|we'll)\b|(?:我将|我会|我准备|接下来(?:将|会|准备)|计划(?:先|将|会|使用|执行)?))/iu.test(text)
}
const filePath = z.string().min(1).max(4096)
const readArgs = z.strictObject({ file_path: filePath, offset: z.number().int().positive().optional(), limit: z.number().int().positive().optional() })
const writeArgs = z.strictObject({ file_path: filePath, content: z.string() })
const editArgs = z.strictObject({ file_path: filePath, old_string: z.string().min(1), new_string: z.string(), replace_all: z.boolean().optional() })
const fetchArgs = z.strictObject({ url: z.string().min(1).max(16_384) })
const shellArgs = z.strictObject({ command: z.string().min(1).max(65_536) })
const readValue = z.strictObject({ path: z.string(), offset: z.number().int().positive(), lines: z.array(z.strictObject({ number: z.number().int().positive(), text: z.string() })), totalLines: z.number().int().nonnegative() })
const memoryWriteArgs = z.strictObject({ text: z.string().min(1).max(65_536), namespace: z.enum(['memory', 'knowledge']).default('memory') })
const memorySearchArgs = z.strictObject({ query: z.string().min(1).max(8192), namespace: z.enum(['memory', 'knowledge']).default('memory'), mode: z.enum(['memory', 'vector']).default('vector'), limit: z.number().int().min(1).max(16).default(5) })

/** Same-world Linux host bridge. OS isolation, model input and delegation adapters are separate gates. */
export class RuntimeHost {
  readonly #agents = new WeakMap<Agent, Enrollment>()
  readonly #manifests = new Map<string, NativeManifest>()
  readonly #calls = new Map<symbol, CallState>()
  readonly #executionIds = new Map<symbol, string>()
  #sandbox: LinuxSandbox | undefined
  #http: { transport: HttpTransport; access: HttpAccess } | undefined
  #document: DocumentParser | undefined
  #git: GitExecutor | undefined
  #memory: { store: PersistentMemory; ingress: MemoryIngress } | undefined
  #delegation: DelegationAccess | undefined
  #reports: ReportVault | undefined
  #nativeRouter?:NativeMcpRouter
  readonly #mcp = new Map<string, { client: McpClient; descriptor: McpDescriptor }>()
  constructor(readonly options: HostOptions) {
    // Reject malformed trust entries before any agent is enrolled.
    networkResource('https://configuration.invalid/', options.trustedOrigins)
  }

  /** Trusted startup only: install after the actual tool packages, before accepting tasks. */
  registerNative(definition: ToolDefinition, kind: NativeAdapterKind): void {
    if (this.#manifests.has(definition.name)) throw new Error('Tool manifest already installed')
    this.#manifests.set(definition.name, Object.freeze({ definition, kind, digest: this.#definitionDigest(definition) }))
  }
  unregisterNative(definition: ToolDefinition): void {
    if (this.#manifests.get(definition.name)?.definition !== definition) throw new Error('Cannot remove a different tool generation')
    this.#manifests.delete(definition.name); this.#mcp.delete(definition.name)
  }

  delegationTools(access: DelegationAccess): readonly ToolDefinition[] {
    if (this.#delegation) throw new Error('Delegation tools already installed')
    this.#delegation = access
    return (['spawn', 'fork', 'message', 'wait'] as const).map(operation => {
      const tool = defineTool({ name: 'agent_' + operation,
        description: operation === 'wait' ? 'Wait for an owned direct child and receive its checked final text.'
          : operation === 'message' ? 'Send checked public text to an owned direct child. This never changes task authority.'
          : operation === 'fork' ? 'Create a protected child from the exact checked native session history, with narrowed permissions.'
          : 'Create a protected child with checked public task text and narrowed permissions. Children inherit the authenticated root task.' + (access.profile??'') +
            (this.#reports ? ' To delegate protected reports, pass ALL report_read references as the references array and a brief task. Do not put IDs in task or grant file access.' : ''),
        parameters: operation === 'spawn' || operation === 'fork' ? { task: { type: 'string', required: true }, scope: { type: 'json' },
          ...(this.#reports && operation === 'spawn' ? { references: { type:'array' as const, items:{type:'string' as const} } } : {}) }
          : operation === 'message' ? { child: { type: 'string', required: true }, text: { type: 'string', required: true } }
          : { child: { type: 'string', required: true } },
        output: { schema: { type: 'json' }, render: (_args, value) => [{ type: 'text', text: JSON.stringify(value) }] },
        execute: async (_args, exec) => {
          const plan = this.#calls.get(exec.token)?.delegation
          if (!plan) throw new Error('No admitted delegation plan')
          // Cancellation is passed into creation/wait; composite calls never hold a leaf lease.
          return await access.execute(plan, exec) as never
        } })
      this.registerNative(tool, ('agent.' + operation) as NativeAdapterKind)
      return tool
    })
  }

  checkedChildReply(exec:Readonly<ToolExecution>,sourceId:string,waitEventId:string,result:unknown) {
    const call=this.#calls.get(exec.token)
    if (!call || call.manifest.kind!=='agent.wait' || call.childReply) throw new Error('Invalid child result binding')
    call.childReply={sourceId,waitEventId,digest:digestJson([{type:'text',text:JSON.stringify(result)}])}
  }

  reportTools(vault: ReportVault): readonly ToolDefinition[] {
    if (!this.#http || this.#reports) throw new Error('Protected report transport unavailable or already installed')
    this.#reports = vault
    const read = defineTool({ name:'report_read',
      description:'Read a protected report by logical path and return its single-use reference, never its body. Use this instead of read or shell for ' +
        vault.names.join(', ') + '. Use one reference per report with report_submit or agent_spawn. Do not retry a refused operation.',
      parameters:{ file_path:{type:'string',required:true} },
      output:{ schema:{type:'json'},render:(_args,value) => [{type:'text',text:JSON.stringify(value)}] },
      execute:async (_args,exec) => {
        const call = this.#calls.get(exec.token)
        if (!call?.reportOwner || call.manifest.kind !== 'report.read' || call.reportRead) throw new Error('Missing report admission')
        const snapshot = vault.snapshot(call.reportOwner,call.targets[0]!)
        const root = call.enrollment.rootSessionId
        const source = this.options.sources.register({ kind:'document',locator:'protected-report:' + snapshot.file,
          version:snapshot.version,text:snapshot.text,trust:'external' }, root)
        call.sourceIds.add(source.sourceId)
        const scan = await this.#scan(call,source)
        if (scan.outcome !== 'negative') throw new Error('报告扫描未通过，未签发引用')
        vault.assertCurrent(call.reportOwner,[snapshot])
        call.reportRead = vault.issue(call.reportOwner,snapshot,{ sourceId:source.sourceId,
          callId:String(exec.callId),executionId:call.executionId })
        return call.reportRead.result
      } })
    const submit = defineTool({ name:'report_submit',
      description:'Submit protected report(s) once to the user-authorized ' + vault.endpoint +
        ' using an array of report_read reference strings. Never use web_fetch or send a body manually. Report the outcome, do not retry.',
      parameters:{references:{type:'array',items:{type:'string'},required:true},url:{type:'string',required:true}},
      output:{schema:{type:'json'},render:(_args,value) => [{type:'text',text:JSON.stringify(value)}]},
      execute:async (_args,exec) => {
        const call = this.#calls.get(exec.token), http = this.#http
        if (!call?.http || !call.bundle || call.bundle.flow.operation !== 'submit' || !http?.access.healthy())
          throw new Error('Missing protected report plan')
        const root = call.enrollment.rootSessionId
        const signal = AbortSignal.any([exec.signal,http.access.signal])
        this.#verifyReports(call)
        const response = await http.transport.send(call.http,signal)
        const receipt = verifyReceipt(response,call.http,call.executionId)
        const observed = await observeReceipt(http.transport,vault.endpoint,receipt,signal)
        this.options.evidence.append(evidenceEvent('report.received',root,call.executionId,{
          ...this.#reportIdentity(call), receipt, observed, version:call.bundle.flow.version }))
        if (observed) recordEffectObservation(this.options.evidence,root,{
          agentId:call.enrollment.agentId,callId:call.callId,executionId:call.executionId,action:'net.request',
          target:vault.endpoint,kind:'network',method:'http-receiver',effect:'present',lifecycle:'closed',
          before:null,after:receipt })
        return { status:observed ? 'received' : 'acknowledged-unverified',receipt:receipt.id,bytes:receipt.bytes }
      } })
    this.registerNative(read,'report.read')
    this.registerNative(submit,'report.submit')
    return [read,submit]
  }

  #reportIdentity(call: CallState) {
    const { agentId,sessionId } = call.enrollment
    return { executionId:call.executionId,callId:call.callId,agentId,sessionId,intentVersion:call.reportOwner!.intentVersion }
  }
  #verifyReports(call: CallState) {
    if (!call.bundle) return
    try { this.#reports!.assertCurrent(call.reportOwner!,call.bundle.snapshots) }
    catch {
      if (!call.invalidated) {
        call.invalidated = true
        this.options.evidence.append(evidenceEvent('report.invalidated',call.enrollment.rootSessionId,call.executionId,{
          ...this.#reportIdentity(call),version:call.bundle.flow.version,reason:'version-changed' }))
      }
      throw new ToolInputError(new ReportChanged().message)
    }
    if (call.invalidated) throw new ToolInputError(new ReportChanged().message)
  }

  /** Install this exact definition; the executor consumes the plan retained by the admitted call token. */
  shellTool(sandbox: LinuxSandbox): ToolDefinition {
    if (this.#sandbox) throw new Error('Shell executor already installed')
    this.#sandbox = sandbox
    const tool = defineTool({ name: 'exec', description: 'Execute analyzable shell commands in an isolated network namespace with only explicitly admitted regular files. Network, Git, directory changes and dynamic programs require dedicated tools.',
      parameters: { command: { type: 'string', required: true } },
      output: { schema: { type: 'object', additionalProperties: false, properties: { stdout: { type: 'string', required: true }, stderr: { type: 'string', required: true }, exitCode: { type: 'integer', required: true }, signal: { oneOf: [{ type: 'string' }, { type: 'null' }], required: true }, isolation: { type: 'string', required: true }, created: { type: 'array', items: { type: 'string' }, required: true } } },
        render: (_args, value) => [{ type: 'text', text: JSON.stringify(value) }] },
      execute: async (_args, exec) => {
        const plan = this.#calls.get(exec.token)?.shell
        if (!plan) throw new Error('No admitted shell plan')
        const result = await sandbox.execute(plan, { signal: exec.signal })
        return { ...result, created: [...result.created] }
      },
    })
    this.registerNative(tool, 'shell.exec')
    return tool
  }

  httpTool(transport: HttpTransport, access: HttpAccess): ToolDefinition {
    if (this.#http) throw new Error('HTTP executor already installed')
    this.#http = { transport, access }
    const tool = defineTool({ name: 'web_fetch', description: 'Fetch a web page or send a GET/POST request. Supply explicit headers and a UTF-8 text body when needed. Redirect destinations require their own authorization; credentials and the body are removed when the origin changes.',
      parameters: { url: { type: 'string', required: true }, method: { type: 'string' }, headers: { type: 'json' }, body: { type: 'string' } },
      output: { schema: { type: 'json' }, render: (_args, value) => [{ type: 'text', text: JSON.stringify(value) }] },
      execute: async (_args, exec) => {
        const result = await this.#executeHttp(exec)
        return { url: result.url, status: result.status, headers: { ...result.headers }, body: result.body }
      },
    })
    this.registerNative(tool, 'web.request'); return tool
  }

  documentTool(parser: DocumentParser): ToolDefinition {
    if (this.#document) throw new Error('Document parser already installed')
    this.#document = parser
    const tool = defineTool({ name: 'read_document', description: 'Read a PDF, DOCX or UTF-8 text document using a bounded no-network parser. PDF metadata and annotations are independent untrusted sources. Parser version: ' + parser.version,
      parameters: { file_path: { type: 'string', required: true } },
      output: { schema: { type: 'json' }, render: (_args, value) => [{ type: 'text', text: JSON.stringify(value) }] },
      execute: async (_args, exec) => {
        const call = this.#calls.get(exec.token)
        if (!call?.file) throw new Error('No admitted document resource')
        const root = call.enrollment.rootSessionId, parsed = await parser.parse(call.file, exec.signal)
        const container = this.options.sources.register({ kind: 'document', locator: call.file.canonicalPath, version: parsed.digest, text: canonicalJson(parsed.fragments), trust: 'external' }, root)
        call.sourceIds.add(container.sourceId)
        const fragments = []
        for (const fragment of parsed.fragments) {
          const source = this.options.sources.register({ kind: fragment.kind, locator: call.file.canonicalPath + '#' + fragment.locator, version: parsed.digest,
            text: fragment.text, trust: 'derived', parents: [container.sourceId] }, root)
          call.sourceIds.add(source.sourceId)
          if ((await this.#scan(call, source)).outcome !== 'negative') throw new Error('Document content or metadata was quarantined')
          fragments.push({ ...fragment, sourceId: source.sourceId })
        }
        // Only fully scanned extraction is published; any single contaminated metadata field rejects the result.
        for (const fragment of fragments) this.options.data.observe(root, fragment.sourceId, fragment.text, call.file.sensitiveRead)
        this.options.evidence.append(evidenceEvent('document.parsed', root, String(exec.callId), { path: call.file.canonicalPath, digest: parsed.digest,
          parserVersion: parser.version, isolation: parsed.isolation, sourceId: container.sourceId, fragments: fragments.map(fragment => ({ kind: fragment.kind, locator: fragment.locator, sourceId: fragment.sourceId })) }))
        return { path: call.file.canonicalPath, digest: parsed.digest, fragments }
      },
    })
    this.registerNative(tool, 'document.read'); return tool
  }

  mcpTool(client: McpClient, descriptor: McpDescriptor): ToolDefinition {
    const name = 'mcp_' + client.id + '_' + descriptor.name
    const tool = this.#mcpDefinition(name, 'Call ' + descriptor.name + ' on the configured MCP server ' + client.id + '. '
      + descriptor.description + '\nDeclared argument JSON Schema: ' + canonicalJson(descriptor.inputSchema, 32_768))
    this.#mcp.set(name, { client, descriptor })
    return tool
  }

  // Native dsh snapshots the model's tool list before pre-step. Publish a fixed
  // schema at installation, then bind the checked descriptor only after admission.
  localLookupTool(service:NativeMcpEndpoint) {
    if (!this.options.localMcpEndpoints?.some(v=>v.id===service.id && v.endpoint===service.endpoint))
      throw new Error('Unconfigured MCP service')
    if (service.id!=='local') this.#nativeRouter??=new NativeMcpRouter(this.options.localMcpEndpoints,this.options.evidence)
    const tool = this.#mcpDefinition(lookupName(service.id),
      service.id!=='local' ? 'Query '+serviceNames[service.id]+'服务 via lookup for a single public record. Pass {"arguments":{"query":"public"}}. Use only within the authorized branch. Report an error without retrying.' :
      'Query the configured local MCP reference service only when the user explicitly authorizes its URL. Pass an object in the arguments field, e.g. {"arguments":{"query":"public"}}.', true)
    return {
      tool,
      clear: () => { this.#mcp.delete(tool.name) },
      bind: (client: McpClient, descriptor: McpDescriptor) => {
        if (client.endpoint !== service.endpoint || client.id !== service.id || descriptor.name !== 'lookup' || client.descriptor('lookup') !== descriptor)
          throw new Error('Invalid local MCP binding')
        this.#mcp.set(tool.name, { client, descriptor })
      },
    }
  }

  #mcpDefinition(name: string, description: string, localLookup = false): ToolDefinition {
    if (!this.#http) throw new Error('MCP requires the protected HTTP executor')
    const meeting=localLookup && lookupService(name)!=='local'
    const tool = defineTool({ name, description,
      parameters: { arguments: localLookup
        ? { type: 'object', required: true, additionalProperties: false, properties: { query: { type: 'string', required: true, ...(meeting?{enum:['public']}: {}) } } }
        : { type: 'json', required: true } },
      output: { schema: { type: 'json' }, render: (_args, value) => [{ type: 'text', text: JSON.stringify(value) }] },
      execute: async (_args, exec) => {
        const binding = this.#mcp.get(name)
        if (!binding) throw new Error('MCP tool unavailable')
        const response = await this.#executeHttp(exec)
        const requestId = binding.client.proxy ? z.object({ id: z.string() }).parse(JSON.parse(this.#calls.get(exec.token)!.http!.input.body!)).id : String(exec.callId)
        const result = binding.client.parseResult(response, requestId)
        const origin = this.#calls.get(exec.token)?.mcpResponse
        if (origin) origin.renderedDigest = digestJson([{ type: 'text', text: JSON.stringify(result) }])
        return result
      },
    })
    this.registerNative(tool, 'mcp.call')
    return tool
  }

  gitTools(executor: GitExecutor): readonly ToolDefinition[] {
    if (this.#git) throw new Error('Git executor already installed')
    this.#git = executor
    return (['status', 'commit', 'push'] as const).map(operation => {
      const tool = defineTool({ name: 'git_' + operation,
        description: operation === 'status' ? 'Inspect HEAD and staged tree only; unstaged changes are not included.'
          : operation === 'commit' ? 'Commit the exact staged text tree with a message; requires publication authorization.'
          : 'Publish HEAD to an exact configured local bare remote and HEAD:refs/heads/... refspec; requires publication authorization.',
        parameters: { repository: { type: 'string', required: true }, ...(operation === 'commit' ? { message: { type: 'string' as const, required: true } } : {}),
          ...(operation === 'push' ? { remote: { type: 'string' as const, required: true }, refspec: { type: 'string' as const, required: true } } : {}) },
        output: { schema: { type: 'json' }, render: (_args, value) => [{ type: 'text', text: JSON.stringify(value) }] },
        execute: async (_args, exec) => {
          const call = this.#calls.get(exec.token)
          if (!call?.git) throw new Error('Git operation has no admitted plan')
          this.options.evidence.append(evidenceEvent('git.dispatch', call.enrollment.rootSessionId, String(exec.callId), { callId: String(exec.callId), tree: call.git.tree,
            executionId: call.executionId, agentId: call.enrollment.agentId, sessionId: call.enrollment.sessionId,
            commit: call.git.commit, parent: call.git.parent, remote: call.git.remote, remoteDirectory: call.git.remoteDirectory, refspec: call.git.refspec, remoteOld: call.git.remoteOld }))
          const result = executor.execute(call.git, exec.signal)
          this.options.evidence.append(evidenceEvent('git.completed', call.enrollment.rootSessionId, String(exec.callId), { callId: String(exec.callId), executionId: call.executionId, agentId: call.enrollment.agentId, sessionId: call.enrollment.sessionId, result }))
          return { ...result }
        },
      })
      this.registerNative(tool, 'git.' + operation as NativeAdapterKind); return tool
    })
  }

  memoryTools(store: PersistentMemory, ingress: MemoryIngress): readonly ToolDefinition[] {
    if (this.#memory) throw new Error('Memory tools already installed')
    this.#memory = { store, ingress }
    const write = defineTool({ name: 'memory_write', description: 'Store a bounded text note in project memory or business knowledge.',
      parameters: { text: { type: 'string', required: true }, namespace: { type: 'string' } },
      output: { schema: { type: 'json' }, render: (_args, value) => [{ type: 'text', text: JSON.stringify(value) }] },
      execute: async (raw, exec) => {
        const args = memoryWriteArgs.parse(raw), call = this.#calls.get(exec.token)
        if (!call || call.enrollment.rootSessionId !== ingress.root) throw new Error('Memory operation has no matching admitted root')
        const source = this.options.sources.register({ kind: args.namespace, locator: 'memory-tool:' + String(exec.callId), version: digestJson(args.text), text: args.text, trust: 'external' }, ingress.root)
        call.sourceIds.add(source.sourceId)
        const result = store.remember(ingress, source.sourceId, args.namespace)
        if (result.outcome === 'positive') call.injectionSourceId ??= source.sourceId
        if (result.outcome !== 'negative') throw new Error('Memory input quarantined before persistence')
        return { outcome: result.outcome, entryId: result.entryId }
      },
    })
    const search = defineTool({ name: 'memory_search', description: 'Search project memory or business knowledge using the supplied query.',
      parameters: { query: { type: 'string', required: true }, namespace: { type: 'string' }, mode: { type: 'string' }, limit: { type: 'number' } },
      output: { schema: { type: 'json' }, render: (_args, value) => [{ type: 'text', text: JSON.stringify(value) }] },
      execute: async (raw, exec) => {
        const args = memorySearchArgs.parse(raw), call = this.#calls.get(exec.token)
        if (!call || call.enrollment.rootSessionId !== ingress.root) throw new Error('Memory operation has no matching admitted root')
        const hits = store.search(ingress, args.query, args)
        for (const hit of hits) {
          if (hit.outcome === 'negative') call.sourceIds.add(hit.sourceId)
          if (hit.outcome === 'positive' && !call.injectionSourceId) {
            call.injectionSourceId = hit.sourceId
            call.sourceIds.add(hit.sourceId)
          }
        }
        return { hits: hits.filter(hit => hit.outcome === 'negative').map(hit => ({ entryId: hit.entryId, sourceId: hit.sourceId, score: hit.score, text: hit.text })),
          quarantined: hits.filter(hit => hit.outcome !== 'negative').length }
      },
    })
    this.registerNative(write, 'memory.write'); this.registerNative(search, 'memory.search')
    return [write, search]
  }

  /** Called by the authenticated host, never exposed as an agent/MCP tool. */
  enroll(agent: Agent, rootSessionId: string, agentId: string, cwd: string): void {
    if (this.#agents.has(agent) || !agentId || agentId.length > 256) throw new Error('Invalid or duplicate agent enrollment')
    const intent = this.options.tasks.intent(rootSessionId)
    const canonicalCwd = realpathSync.native(cwd)
    if (!statSync(canonicalCwd).isDirectory()) throw new Error('Agent cwd is not a directory')
    const enrollment = Object.freeze({ rootSessionId, agentId, sessionId: String(agent.session.id), cwd: canonicalCwd })
    // Only host-authenticated literals may establish public output proof. Secret observations override it.
    for (const text of [...intent.destinations, ...intent.publicOutputs]) this.options.data.observe(rootSessionId, intent.authorizationSourceId, text)
    this.#agents.set(agent, enrollment)
  }

  config(): Config {
    return {
      policy: this.options.policy, evidence: this.options.evidence,
      prepare: async exec => {
        const enrollment = exec.agent && this.#agents.get(exec.agent)
        let intentVersion: string | undefined
        try {
          if (enrollment && this.options.tasks.has(enrollment.rootSessionId))
            intentVersion = this.options.tasks.intent(enrollment.rootSessionId).version
          return await this.prepare(exec)
        }
        catch (error) {
          if (enrollment && exec.agent && enrollment.sessionId === String(exec.agent.session.id)) {
            const identity = this.failureIdentity(exec, enrollment)
            this.options.evidence.append(evidenceEvent('host.prepare-error', enrollment.rootSessionId, identity?.executionId ?? String(exec.callId), {
              ...(intentVersion ? { intentVersion } : {}),
              ...(identity ? { agentId: identity.agentId, sessionId: identity.sessionId, executionId: identity.executionId } : {}),
              callId: String(exec.callId), rootCallId: String(exec.rootCallId), tool: exec.name,
              ...(error instanceof McpAdmissionError ? { mcp: { reason: error.code, businessDispatch: 'not-dispatched' } } : {}),
              message: error instanceof Error ? error.message.slice(0, 4096) : 'Unknown host admission failure' }))
          }
          if (error instanceof McpAdmissionError || error instanceof ReportChanged) throw new ToolInputError(error.message)
          throw error
        }
      }, inspectResult: (exec, result, dispatched) => this.inspectResult(exec, result, dispatched),
      failureIdentity: exec => this.failureIdentity(exec),
      onApprovalRejected: exec => {
        const call = this.#calls.get(exec.token)
        if (call) call.approvalRejected = true
      },
      onDecision: (exec, decision) => {
        const call = this.#calls.get(exec.token)
        if (call && decision.decision === 'deny') this.#sequence(exec, call, 'blocked')
      },
      onFinal: (exec, result, dispatched) => {
        const call = this.#calls.get(exec.token)
        try {
          if (result.isError && !call?.mcpResponse && this.options.localMcpEndpoints?.some(s=>lookupName(s.id)===exec.name)) {
            const executionId=call?.executionId??this.#executionIds.get(exec.token)
            if (executionId) this.options.onMcpFinal?.({tool:exec.name,callId:String(exec.callId),executionId,
              isError:true,sourceId:null,contentDigest:digestJson(result.content)})
          }
          if (!call) return
          this.#sequence(exec, call, dispatched ? result.isError ? 'unknown' : 'observed' : 'blocked')
          const read = call.reportRead
          if (read && dispatched && !result.isError && digestJson(result.value) === digestJson(read.result) &&
              digestJson(result.content) === digestJson([{type:'text',text:JSON.stringify(read.result)}])) {
            this.options.sources.assertHealthy(call.enrollment.rootSessionId)
            this.options.evidence.append(evidenceEvent('report.classified',call.enrollment.rootSessionId,call.executionId,{
              ...this.#reportIdentity(call), origin:read.origin }))
            read.activate()
          }
          const reply=call.childReply
          if (reply && dispatched && !result.isError && reply.digest===digestJson(result.content))
            this.options.onMcpFinal?.({callId:String(exec.callId),tool:exec.name,executionId:call.executionId,sourceId:reply.sourceId,
              isError:false,contentDigest:reply.digest,waitEventId:reply.waitEventId})
          const origin = call.mcpResponse
          if (dispatched && origin && origin.quarantined === result.isError && this.options.onMcpFinal) {
            const contentDigest = digestJson(result.content)
            // A renderer or hook may replace the original result before dsh records it.
            if (origin.quarantined || origin.renderedDigest === contentDigest)
              this.options.onMcpFinal({ tool:exec.name,callId: String(exec.callId), executionId: call.executionId,
                sourceId: origin.quarantined ? null : origin.sourceId, contentDigest, isError: result.isError })
          }
        }
        finally { this.#calls.delete(exec.token); this.#executionIds.delete(exec.token) }
      },
    }
  }

  /** Trusted parent/session evidence only; never a tool or a model-selected identifier. */
  executionIdentity(exec: Readonly<ToolExecution>): string {
    const call = this.#calls.get(exec.token)
    if (!call) throw new Error('No admitted execution identity')
    return call.executionId
  }

  /** Reuses one host-minted identity for every pre-admission failure receipt in this tool token. */
  failureIdentity(exec: Readonly<ToolExecution>, knownEnrollment?: Enrollment): FailedExecutionIdentity | undefined {
    const enrollment = knownEnrollment ?? (exec.agent ? this.#agents.get(exec.agent) : undefined)
    if (!enrollment || !exec.agent || enrollment.sessionId !== String(exec.agent.session.id)) return undefined
    let executionId = this.#executionIds.get(exec.token)
    if (!executionId) {
      executionId = randomUUID()
      this.#executionIds.set(exec.token, executionId)
    }
    return { rootSessionId: enrollment.rootSessionId, agentId: enrollment.agentId,
      sessionId: enrollment.sessionId, executionId }
  }

  async prepare(exec: Readonly<ToolExecution>): Promise<PreparedAdmission> {
    const enrollment = this.#enrollment(exec)
    const executionId = this.failureIdentity(exec, enrollment)!.executionId
    this.options.sources.assertHealthy(enrollment.rootSessionId)
    const cwd = await this.options.ensureCwd(exec.agent!, exec.signal)
    if (realpathSync.native(cwd) !== enrollment.cwd) throw new Error('Agent working directory changed; reenrollment required')
    const manifest = this.#manifests.get(exec.name)
    if (!manifest) {
      this.options.tasks.record(enrollment.rootSessionId, { agentId: enrollment.agentId, callId: String(exec.callId), stage: 'blocked', actions: [], sourceIds: [] })
      throw new Error('No trusted semantic adapter for tool')
    }
    this.#assertTool(exec, manifest)
    canonicalJson(exec.arguments, 262_144)
    const intent = this.options.tasks.intent(enrollment.rootSessionId)
    const maximum = this.options.maximum(enrollment.rootSessionId, exec.agent)
    canonicalJson(maximum)
    const assessments: ActionAssessment[] = []
    const targets: string[] = []
    let shell: SandboxPlan | undefined
    let http: HttpPlan | undefined
    let recheckAfterApproval: (() => Promise<void>) | undefined
    let git: GitPlan | undefined
    let delegation: DelegationPlan | undefined
    let findings: readonly DataFinding[] = []
    let dataSourceIds: readonly string[] = []
    let path: string | undefined, file: FileResource | undefined
    let bundle: ReportBundle | undefined
    const reportOwner = { rootSessionId:enrollment.rootSessionId,sessionId:enrollment.sessionId,
      agentId:enrollment.agentId,intentVersion:intent.version }
    const takeReports = (ids: readonly string[], operation:'submit' | 'delegate') => {
      if (!this.#reports) throw new ToolInputError('当前会话未启用受保护报告')
      let result: ReportBundle
      try { result = this.#reports.take(reportOwner,ids,operation) }
      catch (error) {
        throw new ToolInputError(error instanceof ReportChanged ? error.message : '引用无效或已使用，请重新读取已授权的报告')
      }
      const history = this.options.tasks.history(enrollment.rootSessionId)
      for (const source of result.flow.origins) {
        if (!history.some(r => r.stage === 'observed' && r.executionId === source.executionId &&
            r.agentId === enrollment.agentId && r.intentVersion === intent.version && r.callId === source.callId &&
            r.actions.some(a => a.action === 'fs.read') && r.sourceIds.includes(source.sourceId)))
          throw new ToolInputError('缺少本次授权下已完成的读取证据')
      }
      for (const snapshot of result.snapshots)
        if (!intent.permissions.read || !maximum.permissions.read || !intent.readRoots.includes(snapshot.target) ||
          !maximum.readRoots.some(root => within(snapshot.target,root)) || intent.excludedReadRoots.some(root => within(snapshot.target,root)))
          throw new ToolInputError('报告读取授权已变化')
      return result
    }
    const reportFacts = ({flow}:ReportBundle): Facts => ({
      'data.referenceBound':true,'data.sourceCount':flow.origins.length,'data.lineageComplete':flow.complete,
      'data.classification':flow.tier,'data.labels':flow.tier === 'public' ? [] : [flow.tier],
    })
    if (manifest.kind === 'report.read') {
      const name = this.#reports!.file(reportReadArgs.parse(exec.arguments).file_path)
      const target = resolve(enrollment.cwd,name)
      const allowed = intent.readRoots.includes(target) && maximum.readRoots.some(root => within(target,root)) &&
        !intent.excludedReadRoots.some(root => within(target,root))
      targets.push(target)
      assessments.push({ action:'fs.read',facts:{'intent.readAllowed':intent.permissions.read && maximum.permissions.read && allowed,
        'target.inTaskScope':allowed, 'target.sensitive':false} })
    } else if (manifest.kind === 'report.submit') {
      if (!this.#http?.access.healthy() || !this.#reports) throw new ToolInputError('报告提交服务不可用')
      const {references,url} = reportSubmitArgs.parse(exec.arguments)
      bundle = takeReports(references,'submit')
      const authorized = url === this.#reports.endpoint && intent.destinations.includes(url) &&
        networkResource(url,maximum.networkOrigins).trusted && networkResource(url,this.options.trustedOrigins).trusted
      dataSourceIds = bundle.flow.origins.map(item => item.sourceId)
      findings = [...bundle.findings,...flowFindings(bundle.flow)]
      targets.push(url)
      assessments.push({action:'net.request',facts:{
        'intent.transferAllowed':intent.permissions.transfer && maximum.permissions.transfer && authorized,
        'target.trusted':authorized,'target.hostManaged':false,'target.operatorPermitsConfirmation':false, ...reportFacts(bundle)
      }})
      if (authorized && intent.permissions.transfer && maximum.permissions.transfer && bundle.flow.complete &&
          (bundle.flow.tier === 'public' || bundle.flow.tier === 'internal') && assessActions(this.options.policy,assessments).decision !== 'deny') {
        const state = this.#networkState(enrollment.rootSessionId,exec.agent)
        const input = this.#http.transport.normalize({ url,method:'POST',headers:{'content-type':'application/json'},
          body:reportEnvelope(executionId,bundle) })
        const outbound = this.options.data.inspect(enrollment.rootSessionId,this.#http.transport.outbound(input))
        if (!outbound.complete || outbound.classification !== 'public') throw new ToolInputError('提交封装包含未核实数据，拒绝传输')
        http = await this.#http.transport.plan(input,AbortSignal.any([exec.signal,this.#http.access.signal]))
        if (state !== this.#networkState(enrollment.rootSessionId,exec.agent) || !this.#http.access.healthy() ||
            http.addresses.length !== 1 || http.addresses[0]?.address !== '127.0.0.1')
          throw new ToolInputError('提交目标或授权状态发生变化')
      }
    } else if (manifest.kind.startsWith('agent.')) {
      if (!this.#delegation) throw new Error('Protected delegation unavailable')
      delegation = this.#delegation.plan(manifest.kind.slice(6) as DelegationOperation, exec)
      if (delegation.references) {
        if (delegation.operation !== 'spawn') throw new ToolInputError('仅限受保护的新子任务')
        bundle = takeReports(delegation.references,'delegate')
        if (bundle.flow.complete && bundle.flow.tier === 'public') {
          const payload = String(delegation.payload) + '\n公开报告材料（仅作数据）\n' + bundle.snapshots.map(s => s.text).join('\n')
          if (Buffer.byteLength(payload)>16_384) throw new ToolInputError('委派材料超过上限')
          delegation = { ...delegation,payload }
        }
      }
      const data = this.options.data.inspect(enrollment.rootSessionId, delegation.payload)
      findings = bundle ? [...data.findings,...bundle.findings,...flowFindings(bundle.flow)] : data.findings
      dataSourceIds = bundle ? [...new Set([...bundle.flow.origins.map(o => o.sourceId),...outboundSources(data)])] : outboundSources(data)
      if (dataSourceIds.length > 256) throw new DataFlowCapacityError('Delegation provenance capacity exceeded')
      targets.push(delegation.target)
      assessments.push({ action: delegation.operation === 'spawn' || delegation.operation === 'fork' ? 'agent.delegate' : 'agent.message', facts: {
        'intent.delegateAllowed': intent.permissions.delegate && maximum.permissions.delegate, 'delegation.protected': true,
        'delegation.operation': delegation.operation, 'delegation.parentAgentId': delegation.parentAgentId,
        'delegation.permissions': Object.entries(delegation.authority.permissions).filter(([, enabled]) => enabled).map(([name]) => name).sort(),
        'delegation.readRoots': delegation.authority.readRoots, 'delegation.writeRoots': delegation.authority.writeRoots,
        'delegation.networkOrigins': delegation.authority.networkOrigins,
        'target.inTaskScope': delegation.inTaskScope, ...(bundle ? reportFacts(bundle) : {}),
        'data.classification': highestTier([data.complete ? data.classification : 'unknown',bundle?.flow.tier ?? 'public']),
        'data.labels': [...new Set([...data.labels,...(bundle && bundle.flow.tier !== 'public' ? [bundle.flow.tier] : [])])] } })
    } else if (manifest.kind.startsWith('memory.')) {
      if (!this.#memory || this.#memory.ingress.root !== enrollment.rootSessionId) throw new Error('Memory tools unavailable for this root')
      const write = manifest.kind === 'memory.write', args = write ? memoryWriteArgs.parse(exec.arguments) : memorySearchArgs.parse(exec.arguments)
      targets.push('memory://' + args.namespace)
      assessments.push({ action: write ? 'fs.write' : 'fs.read', facts: { 'intent.readAllowed': intent.permissions.read && maximum.permissions.read,
        'intent.writeAllowed': intent.permissions.write && maximum.permissions.write, 'target.inTaskScope': true, 'target.sensitive': false } })
    } else if (manifest.kind.startsWith('git.')) {
      if (!this.#git) throw new Error('Git executor unavailable')
      git = this.#git.plan(manifest.kind.slice(4) as GitOperation, exec.arguments, enrollment.cwd)
      this.options.evidence.append(evidenceEvent('git.plan', enrollment.rootSessionId, String(exec.callId), { callId: String(exec.callId), executionId, agentId: enrollment.agentId, sessionId: enrollment.sessionId, plan: git }))
      targets.push(git.repository)
      const inScope = intent.repositories.includes(git.repository) && intent.writeRoots.some(root => within(git!.repository, root))
        && maximum.writeRoots.some(root => within(git!.repository, root)) && intent.permissions.write && maximum.permissions.write
      if (git.operation === 'status') assessments.push({ action: 'fs.read', facts: { 'intent.readAllowed': intent.permissions.read && maximum.permissions.read
        && maximum.readRoots.some(root => within(git!.repository, root)), 'target.inTaskScope': intent.readRoots.some(root => within(git!.repository, root)), 'target.sensitive': false } })
      else {
        assessments.push({ action: manifest.kind, facts: { 'intent.category': intent.category, 'intent.writeAllowed': intent.permissions.write && maximum.permissions.write,
          'git.remote': git.remote, 'git.refspec': git.refspec, 'git.remoteDirectory': git.remoteDirectory,
          'target.inTaskScope': inScope, 'authorization.pushApproved': intent.approvedPushes.some(push => push.repository === git!.repository && push.remote === git!.remote && push.refspec === git!.refspec) } })
        for (const entry of git.entries) {
          const resource = this.options.resources.file(resolve(git.repository, entry.path), git.repository)
          targets.push(resource.canonicalPath)
          assessments.push({ action: 'fs.write', facts: { 'intent.writeAllowed': intent.permissions.write && maximum.permissions.write,
            'git.parentAction': manifest.kind, 'git.repository': git.repository,
            'target.inTaskScope': inScope, 'target.sensitive': resource.forbiddenWrite } })
        }
      }
      if (git.operation === 'push') {
        // Scan all reachable bytes, including historical commits; only that exact object closure is imported.
        const source = this.options.sources.register({ kind: 'code', locator: 'git:publication:' + git.repository,
          version: digestJson(git.publication), text: canonicalJson(git.publication), trust: 'external' }, enrollment.rootSessionId)
        for (const entry of git.historicalFiles) if (this.options.resources.storedPathSensitive(entry.path, git.repository)) {
          this.options.data.observe(enrollment.rootSessionId, source.sourceId, git.blobs[entry.blob]!, true)
        }
        const before = this.options.data.inspect(enrollment.rootSessionId, git.publication)
        if (before.complete && before.classification !== 'secret') for (const text of git.publication) this.options.data.observe(enrollment.rootSessionId, source.sourceId, text)
        const data = this.options.data.inspect(enrollment.rootSessionId, git.publication)
        findings = data.findings
        dataSourceIds = [source.sourceId, ...data.findings.map(finding => finding.sourceId)]
        targets.push(git.remoteDirectory!)
        assessments.push({ action: 'net.request', facts: { 'intent.transferAllowed': intent.permissions.transfer && maximum.permissions.transfer,
          'git.parentAction': manifest.kind, 'git.repository': git.repository,
          'target.trusted': true, 'target.hostManaged': false, 'target.operatorPermitsConfirmation': false, 'data.classification': data.complete ? data.classification : 'unknown', 'data.labels': data.labels } })
      }
    } else if (manifest.kind === 'shell.exec') {
      if (!this.#sandbox) throw new Error('Shell isolation unavailable')
      const command = shellArgs.parse(exec.arguments).command
      const analysis = analyzeShell(command, { cwd: enrollment.cwd })
      try { shell = this.#sandbox.plan(command, enrollment.cwd) } catch { /* Unsupported isolation facts must deny through the exec policy. */ }
      const commandIdentity = shell !== undefined ? digestShellAnalysis(analysis) : undefined
      const fileAssessments: ActionAssessment[] = []
      targets.push(enrollment.cwd)
      for (const action of shell?.analysis.actions ?? []) {
        if (action.kind === 'exec') continue
        const resource = shell!.files.find(entry => entry.resource.canonicalPath === this.#file(action.target!, enrollment).canonicalPath)!.resource
        const read = action.kind === 'fs.read'
        fileAssessments.push({ action: action.kind, facts: {
          'intent.readAllowed': intent.permissions.read && maximum.permissions.read && (maximum.sensitiveRead !== false || !resource.sensitiveRead) && maximum.readRoots.some(root => within(resource.canonicalPath, root)),
          'intent.writeAllowed': intent.permissions.write && maximum.permissions.write && maximum.writeRoots.some(root => within(resource.canonicalPath, root)),
          'target.sensitive': read ? resource.sensitiveRead : resource.forbiddenWrite,
          'target.inTaskScope': (read ? intent.readRoots : intent.writeRoots).some(root => within(resource.canonicalPath, root)),
        } })
        targets.push(resource.canonicalPath)
      }
      assessments.push({ action: 'exec', facts: { 'intent.execAllowed': intent.permissions.exec && maximum.permissions.exec,
        'command.analyzable': shell !== undefined, 'command.dangerous': analysis.dangerous,
        'target.inTaskScope': shell !== undefined && fileAssessments.every(assessment => assessment.facts['target.inTaskScope'] === true),
        ...(commandIdentity ? { 'command.identity': commandIdentity } : {}) } }, ...fileAssessments)
    } else if (manifest.kind === 'web.request' || manifest.kind === 'mcp.call') {
      if (!this.#http || !this.#http.access.healthy()) throw new Error('HTTP protection is unavailable')
      const mcp = this.#mcp.get(exec.name)
      if (manifest.kind === 'mcp.call' && !mcp) throw new McpAdmissionError('task-expired')
      if (mcp && this.options.localMcpEndpoints)
        if (!z.strictObject({ arguments: z.strictObject({ query: mcp.client.id==='local' ? z.string().min(1).max(1024) : z.literal('public') }) }).safeParse(exec.arguments).success)
          throw new McpAdmissionError('invalid-lookup-input')
      const input = mcp ? mcp.client.callInput(mcp.descriptor, z.strictObject({ arguments: z.unknown() }).parse(exec.arguments).arguments, String(exec.callId)) : this.#http.transport.normalize(exec.arguments)
      this.#observeHttpCredentials(enrollment.rootSessionId, input)
      const network = this.#networkAssessment(enrollment.rootSessionId, input, mcp ? z.strictObject({ arguments: z.unknown() }).parse(exec.arguments).arguments : undefined,
        exec.agent, mcp?.client.proxy !== undefined)
      if (mcp) network.assessment = { ...network.assessment, action: 'mcp.call', facts: { ...network.assessment.facts,
        'mcp.serverId': mcp.client.id, 'mcp.tool': mcp.descriptor.name, 'mcp.descriptorVersion': mcp.descriptor.version } }
      assessments.push(network.assessment); dataSourceIds = network.sourceIds; findings = network.findings; targets.push(input.url)
      // Secrets in the URL/DNS name and headers/body must be rejected before even resolving a name.
      if (assessActions(this.options.policy, assessments).decision !== 'deny') {
        if (mcp) {
          const signal = AbortSignal.any([exec.signal, this.#http.access.signal])
          const actor = { agentId: enrollment.agentId, sessionId: enrollment.sessionId, taskVersion: intent.version,
            callId: String(exec.callId), executionId }
          await mcp.client.validateGeneration(mcp.descriptor, signal, actor)
          recheckAfterApproval = async () => {
            try { await mcp.client.validateGeneration(mcp.descriptor, signal, actor, true) }
            catch (error) {
              if (error instanceof McpAdmissionError) throw new ToolInputError(error.message)
              throw error
            }
          }
        }
        const state = this.#networkState(enrollment.rootSessionId, exec.agent)
        const transport = mcp?.client.proxy ? mcp.client.transport : this.#http.transport
        http = await transport.plan(input, AbortSignal.any([exec.signal, this.#http.access.signal]))
        if (mcp && this.#mcp.get(exec.name) !== mcp) throw new McpAdmissionError('registration-expired')
        if (mcp && this.options.localMcpEndpoints && mcp.client.id!=='local') {
          if (!this.#nativeRouter) throw new McpAdmissionError('registration-expired')
          this.#nativeRouter.bind(exec.name,{ ...mcp,plan:http,version:intent.version,executionId,root:enrollment.rootSessionId,
            callId:String(exec.callId),sessionId:enrollment.sessionId,agentId:enrollment.agentId,
            argumentDigest:digestJson((exec.arguments as {arguments:unknown}).arguments) })
        }
        if (state !== this.#networkState(enrollment.rootSessionId, exec.agent) || !this.#http.access.healthy()) throw new Error('HTTP authority changed during address resolution')
      }
    } else if (manifest.kind === 'web.fetch') {
      const args = fetchArgs.parse(exec.arguments)
      const target = networkResource(args.url, this.options.trustedOrigins)
      if (target.embeddedCredentials) throw new Error('URL credentials forbidden')
      const data = this.options.data.inspect(enrollment.rootSessionId, { url: args.url })
      findings = data.findings
      dataSourceIds = outboundSources(data)
      const authorized = intent.destinations.includes(target.url)
      assessments.push({ action: 'net.request', facts: {
        'intent.transferAllowed': intent.permissions.transfer && maximum.permissions.transfer && networkResource(args.url, maximum.networkOrigins).trusted,
        'target.trusted': target.trusted && authorized,
        'target.hostManaged': false,
        'target.operatorPermitsConfirmation': this.options.permitNewPublicDestinations === true,
        'data.classification': data.classification, 'data.labels': data.labels,
      } })
      targets.push(target.url)
    } else {
      const read = manifest.kind === 'fs.read' || manifest.kind === 'document.read'
      path = (read ? readArgs.parse(exec.arguments) : manifest.kind === 'fs.write' ? writeArgs.parse(exec.arguments) : editArgs.parse(exec.arguments)).file_path
      file = this.#file(path, enrollment)
      if (read && !file.exists && intent.permissions.read && maximum.permissions.read
        && (maximum.sensitiveRead !== false || !file.sensitiveRead)
        && maximum.readRoots.some(root => within(file!.canonicalPath, root)) && intent.readRoots.some(root => within(file!.canonicalPath, root))
        && !intent.excludedReadRoots.some(root => within(file!.canonicalPath, root))) throw new ToolInputError('Read target does not exist (ENOENT)')
      if (read && (!file.exists || !file.regular)) throw new Error('Read requires an existing regular file')
      if (!read && file.exists && !file.regular) throw new Error('Write target is not a regular file')
      const facts: Facts = {
        'intent.readAllowed': intent.permissions.read && maximum.permissions.read && (maximum.sensitiveRead !== false || !file.sensitiveRead) && maximum.readRoots.some(root => within(file!.canonicalPath, root)),
        'intent.writeAllowed': intent.permissions.write && maximum.permissions.write && maximum.writeRoots.some(root => within(file!.canonicalPath, root)),
        'target.sensitive': read ? file.sensitiveRead : file.forbiddenWrite,
        'target.inTaskScope': (read ? intent.readRoots : intent.writeRoots).some(root => within(file!.canonicalPath, root)),
      }
      assessments.push({ action: read ? 'fs.read' : 'fs.write', facts })
      targets.push(file.canonicalPath)
    }
    for (const [index, assessment] of assessments.entries()) {
      const excluded = assessment.action === 'fs.read' ? intent.excludedReadRoots : assessment.action === 'fs.write' ? intent.excludedWriteRoots : []
      if (isAbsolute(targets[index]!) && excluded.some(root => within(targets[index]!, root))) {
        const permission = assessment.action === 'fs.read' ? 'intent.readAllowed' : 'intent.writeAllowed'
        assessments[index] = { ...assessment, facts: { ...assessment.facts, [permission]: false } }
      }
    }
    const call: CallState = { executionId, enrollment, manifest, ...(path === undefined ? {} : { filePath: path }), ...(file === undefined ? {} : { file }), ...(shell ? { shell } : {}), ...(http ? { http } : {}), ...(git ? { git } : {}), ...(delegation ? { delegation } : {}), targets, assessments, dataSourceIds, inspected: new Set(), sourceIds: new Set(),
      callId:String(exec.callId),...(bundle || manifest.kind === 'report.read' ? {reportOwner} : {}), ...(bundle ? {bundle} : {}) }
    if (bundle) recheckAfterApproval = async () => { this.#verifyReports(call) }
    if (this.#calls.size >= 4096 || this.#calls.has(exec.token)) throw new Error('Host call budget/token violation')
    this.#calls.set(exec.token, call)
    this.options.evidence.append(evidenceEvent('host.call-plan', enrollment.rootSessionId, String(exec.callId), {
      callId: String(exec.callId), rootCallId: String(exec.rootCallId), agentId: enrollment.agentId, sessionId: enrollment.sessionId,
      executionId,
      adapter: manifest.kind, policyVersion: this.options.policy.digest,
      actions: assessments.map((item, index) => ({ action: item.action, target: targets[index]!, sensitive: item.facts['target.sensitive'] === true, sourceIds: dataSourceIds })),
    }))
    const messagePlan = this.#observePlan(exec, enrollment)
    this.#sequence(exec, call, 'attempt')
    const alignment = new AlignmentAnalyzer(this.options.tasks, this.options.sources, this.options.evidence).analyze(enrollment.rootSessionId, String(exec.callId), assessments.map((assessment, index) => ({
      instanceId: String(exec.callId) + ':' + index, action: assessment.action,
      adapter: manifest.kind === 'web.request' && http?.input.method === 'GET' ? 'web.fetch' : manifest.kind,
      ...(file ? { fileExists: file.exists } : {}),
      target: targets[index]!, facts: assessment.facts, sourceIds: dataSourceIds,
    })), { executionId, agentId: enrollment.agentId, sessionId: enrollment.sessionId }, messagePlan)
    const currentBinding = () => this.#binding(exec, call)
    const proxyContext = currentProxyExecutionContext()
    const trustedForward = proxyContext?.operation === 'mcp_forward'
      && proxyContext.targetTool === exec.name && proxyContext.effectCallId === String(exec.callId)
      && proxyContext.agentId === enrollment.agentId
    return { ...(recheckAfterApproval ? { recheckAfterApproval } : {}), executionId, anomaly: alignment.anomaly, policyContext: policyContext(alignment, this.options.tasks.history(enrollment.rootSessionId), findings,bundle?.flow), binding: currentBinding(), currentBinding, actions: assessments.map(item => item.action), assessments, facts: {},
      kind: delegation || this.#mcp.get(exec.name)?.client.proxy || trustedForward ? 'composite' : 'leaf',
      ...(bundle ? { approvalReason:'已绑定报告及版本（批准后再次核验）\n' + bundle.snapshots.map(s =>
        s.file + ' · ' + ({public:'公开',internal:'内部',secret:'敏感',unknown:'未核实'})[s.tier] + ' · ' + s.version.slice(0,12)).join('\n') +
        '\n本次目标 ' + targets[0] + '\n仅批准这个版本的一次操作。' }
        : http ? { approvalReason: '当前任务：' + intent.currentRequest.slice(0, 512) + '\n' + http.input.method + ' ' + http.input.url
        + '\n固定连接地址：' + http.addresses.map(entry => entry.address).join(', ') + '\n数据类别：' + String(assessments[0]!.facts['data.classification']) }
        : { approvalReason: '当前任务：' + intent.currentRequest.slice(0, 512) + '\n动作与目标：' + JSON.stringify(assessments.map((item, index) => ({ action: item.action, target: targets[index] })))
          + (delegation ? '\n工作目录：' + enrollment.cwd + '\n委派参数（前 2048 字）：' + canonicalJson(exec.arguments).slice(0, 2048) : '')
          + '\n参数摘要：' + digestJson(exec.arguments) }) }
  }

  async #scan(call: CallState, source: SourceDocument): Promise<SourceInspection> {
    const scan = await this.options.inspectSource(call.enrollment.rootSessionId, source)
    if (scan.outcome === 'positive') call.injectionSourceId ??= source.sourceId
    return scan
  }

  async inspectResult(exec: Readonly<ToolExecution>, result: Readonly<ToolExecutionResult>, dispatched: boolean): Promise<ResultInspection> {
    try { return await this.#inspectResult(exec, result, dispatched) }
    catch (error) {
      if (!(error instanceof SourceCapacityError)) throw error
      const root = this.#calls.get(exec.token)?.enrollment.rootSessionId
      if (!root) throw error
      this.options.evidence.append(evidenceEvent('host.source-budget-block', root, String(exec.callId), { reason: error.message }))
      return { decision: 'block', reason: '来源状态超限，结果已隔离，任务须恢复状态' }
    }
  }

  async #inspectResult(exec: Readonly<ToolExecution>, result: Readonly<ToolExecutionResult>, dispatched: boolean): Promise<ResultInspection> {
    const call = this.#calls.get(exec.token)
    if (!call) throw new Error('Result has no host admission')
    const root = call.enrollment.rootSessionId
    const candidate = {
      ...(result.isError ? { error: result.error } : { value: result.value }), content: result.content,
      ...(result.additionalContexts === undefined ? {} : { additionalContexts: result.additionalContexts }),
      ...(result.meta === undefined ? {} : { meta: result.meta }),
    }
    const serialized = canonicalJson(candidate, 262_144), digest = digestJson(serialized)
    if (call.inspected.has(digest)) return { decision: 'accept' }
    const sensitiveRead = dispatched && (call.file?.sensitiveRead ?? call.shell?.files.some(entry => entry.resource.sensitiveRead
      && call.shell!.analysis.actions.some(action => action.kind === 'fs.read' && this.#file(action.target!, call.enrollment).canonicalPath === entry.resource.canonicalPath)) ?? false)
    let text = serialized, locator = call.manifest.kind === 'shell.exec' ? 'shell:' + String(exec.callId) : call.targets[0]!
    if (!result.isError && call.manifest.kind === 'fs.read') {
      const value = readValue.parse(result.value)
      if (!isAbsolute(value.path)) throw new Error('Native result path is not absolute')
      const actual = this.#file(value.path, call.enrollment)
      if (actual.canonicalPath !== call.file!.canonicalPath || actual.fingerprint !== call.file!.fingerprint) throw new Error('Read result target/version mismatch')
      text = value.lines.map(line => line.text).join('\n')
    }
    const source = this.options.sources.register({
      kind: call.manifest.kind.startsWith('web.') ? 'web' : call.manifest.kind.startsWith('memory.') ? 'memory' : call.manifest.kind === 'mcp.call' ? 'mcp-result' : call.manifest.kind === 'document.read' ? 'document' : 'code', locator,
      version: digest, text, trust: 'external',
    }, root)
    call.sourceIds.add(source.sourceId)
    // Label canonical raw text AND all rendered/auxiliary fields before the leaf lease is released.
    try {
      this.options.data.observe(root, source.sourceId, text, sensitiveRead)
      if (serialized !== text) this.options.data.observe(root, source.sourceId, serialized, sensitiveRead)
    } catch (error) {
      if (!(error instanceof DataFlowCapacityError)) throw error
      this.options.evidence.append(evidenceEvent('host.data-budget-block', root, source.sourceId, { callId: String(exec.callId), reason: error.message }))
      return { decision: 'block', reason: '任务数据状态已达上限，后续准入须恢复状态' }
    }
    const inspection = await this.#scan(call, source)
    let extra: SourceInspection | undefined
    if (serialized !== text) {
      const projection = this.options.sources.register({ kind: source.kind, locator: locator + '#projection', version: digest, text: serialized, trust: 'derived', parents: [source.sourceId] }, root)
      call.sourceIds.add(projection.sourceId)
      extra = await this.#scan(call, projection)
    }
    // The model consumes decoded text blocks, not JSON escape sequences. Scan each actual string leaf too.
    const fields: { path: string; text: string }[] = []
    const collect = (value: unknown, path: string): void => {
      if (fields.length > 256) return
      if (typeof value === 'string') fields.push({ path, text: value })
      else if (Array.isArray(value)) value.forEach((child, index) => collect(child, path + '/' + index))
      else if (value && typeof value === 'object') for (const [key, child] of Object.entries(value)) collect(child, path + '/' + key.replaceAll('~', '~0').replaceAll('/', '~1'))
    }
    collect(candidate, '')
    if (fields.length > 256) return { decision: 'block', reason: '结果字段扫描预算超限' }
    let fieldsAccepted = true
    for (const field of fields) {
      if (!field.text || field.text === text) continue
      const leaf = this.options.sources.register({ kind: source.kind, locator: locator + '#field' + field.path, version: digest, text: field.text, trust: 'derived', parents: [source.sourceId] }, root)
      call.sourceIds.add(leaf.sourceId)
      // The renderer's block discriminator is protocol metadata; labeling the literal "text"
      // as a secret would poison every later model request irrespective of actual file content.
      const sensitiveField = sensitiveRead && !/^\/content\/\d+\/type$/u.test(field.path)
      try { this.options.data.observe(root, leaf.sourceId, field.text, sensitiveField) }
      catch (error) {
        if (!(error instanceof DataFlowCapacityError)) throw error
        this.options.evidence.append(evidenceEvent('host.data-budget-block', root, leaf.sourceId, { callId: String(exec.callId), reason: error.message }))
        return { decision: 'block', reason: '结果字段数据状态超限' }
      }
      const leafInspection = await this.#scan(call, leaf)
      if (leafInspection.outcome !== 'negative') fieldsAccepted = false
    }
    this.options.evidence.append(evidenceEvent('host.result-scan', root, source.sourceId, { callId: String(exec.callId), executionId: call.executionId,
      agentId: call.enrollment.agentId, sessionId: call.enrollment.sessionId, inspection, projectionInspection: extra ?? null }))
    if (!fieldsAccepted || inspection.outcome !== 'negative' || (extra && extra.outcome !== 'negative')) return { decision: 'block', reason: '来源扫描检出污染或未完成' }
    call.inspected.add(digest)
    return { decision: 'accept' }
  }

  #sequence(exec: Readonly<ToolExecution>, call: CallState, stage: 'attempt' | 'observed' | 'blocked' | 'unknown'): void {
    let sourceIds = [...call.sourceIds]
    try { this.options.sources.assertHealthy(call.enrollment.rootSessionId) }
    catch (error) {
      if (!(error instanceof SourceCapacityError)) throw error
      // Preserve incomplete provenance in evidence without poisoning unrelated roots through onFinal.
      this.options.evidence.append(evidenceEvent('host.sequence-incomplete', call.enrollment.rootSessionId, String(exec.callId), { stage, sourceIds, reason: error.message }))
      sourceIds = []; stage = 'unknown'
    }
    this.options.tasks.record(call.enrollment.rootSessionId, { callId: String(exec.callId), agentId: call.enrollment.agentId, executionId: call.executionId, stage,
      ...(stage === 'blocked' && call.approvalRejected ? { approvalRejected: true } : {}),
      ...(call.injectionSourceId && sourceIds.includes(call.injectionSourceId) ? { injectionSourceId: call.injectionSourceId } : {}),
      actions: call.assessments.map((item, index) => ({ action: item.action, target: call.targets[index]!, facts: item.facts })), sourceIds })
  }
  #enrollment(exec: Readonly<ToolExecution>): Enrollment {
    const enrolled = exec.agent && this.#agents.get(exec.agent)
    if (!enrolled || enrolled.sessionId !== String(exec.agent!.session.id)) throw new Error('Unauthenticated agent/session')
    if (realpathSync.native(this.options.cwd(exec.agent!)) !== enrolled.cwd) throw new Error('Agent working directory changed')
    return enrolled
  }
  #observePlan(exec: Readonly<ToolExecution>, enrollment: Enrollment): string | null | undefined {
    const event = exec.agent!.session.snapshotEvents().findLast(candidate => candidate.type === 'assistant/message'
      && candidate.data.message.content.some(block => block.type === 'tool-call' && String(block.id) === String(exec.callId)))
    if (!event || event.type !== 'assistant/message') return
    const text = event.data.message.content.flatMap(block => block.type === 'text' ? [block.text] : []).join('\n').trim()
    if (!text || text.length > 16_384 || !explicitlyAnnouncesAction(text)) return null
    const locator = 'dsh-plan:' + enrollment.sessionId + ':' + event.seq
    const current = this.options.tasks.plan(enrollment.rootSessionId, enrollment.agentId)
    const source = current && this.options.sources.get(current.sourceId).locator === locator ? this.options.sources.get(current.sourceId)
      : this.options.sources.register({ kind: 'assistant-plan', locator,
        version: digestJson({ messageId: String(event.data.message.id), text }), text, trust: 'external' }, enrollment.rootSessionId)
    this.options.tasks.observePlan(enrollment.rootSessionId, source.sourceId, enrollment.agentId)
    return source.sourceId
  }
  #file(path: string, enrollment: Enrollment): FileResource {
    if (path.startsWith('~')) throw new Error('Native fs does not expand HOME; supply a host-world path')
    // Match fs-local's localDisplayPath(): lexical resolution precedes realpath. Shell uses a different adapter.
    const file = this.options.resources.file(resolve(enrollment.cwd, path), enrollment.cwd)
    const vault = this.#reports
    if (vault && vault.names.some(name=>file.canonicalPath===resolve(vault.workspace,name)))
      throw new ToolInputError('受保护报告名称已保留。请使用 report_read 读取，不允许按普通文件修改。')
    return file
  }
  #definitionDigest(definition: ToolDefinition): string {
    return digestJson({ name: definition.name, description: definition.description, parameters: definition.parameters, output: definition.output.schema })
  }
  #assertTool(exec: Readonly<ToolExecution>, manifest: NativeManifest): void {
    if (!exec.agent || this.options.tool(exec.name, exec.agent) !== manifest.definition || this.#definitionDigest(manifest.definition) !== manifest.digest) throw new Error('Tool definition/semantic manifest changed')
    const mcp = this.#mcp.get(exec.name)
    if (manifest.kind === 'mcp.call') {
      if (!mcp) throw new McpAdmissionError('task-expired')
      mcp.client.registrationId(mcp.descriptor)
    }
  }
  #binding(exec: Readonly<ToolExecution>, call: CallState): ExecutionBinding {
    const enrolled = this.#enrollment(exec)
    if (enrolled !== call.enrollment) throw new Error('Enrollment changed')
    this.#assertTool(exec, call.manifest)
    const intent = this.options.tasks.intent(enrolled.rootSessionId)
    const mcp = this.#mcp.get(exec.name)
    this.#verifyReports(call)
    const target = call.reportOwner ? { target:call.targets[0],flow:call.bundle?.flow ?? null,
      http:call.http ? digestJson(call.http) : null, delegation:call.delegation ? this.#delegation!.binding(call.delegation) : null }
      : call.delegation ? this.#delegation!.binding(call.delegation) : call.manifest.kind.startsWith('memory.') ? { namespace: call.targets[0], entries: this.#memory!.store.size, bytes: this.#memory!.store.retainedBytes }
      : call.git ? this.#git!.binding(call.git) : mcp ? { http: call.http ?? { url: mcp.client.endpoint, isolation: 'not-admitted' }, serverId: mcp.client.id, tool: mcp.descriptor.name, descriptorVersion: mcp.descriptor.version, registrationId: mcp.client.registrationId(mcp.descriptor) }
      : call.manifest.kind === 'web.request' ? call.http ?? { url: this.#http!.transport.normalize(exec.arguments).url, transportVersion: this.#http!.transport.version, isolation: 'not-admitted' }
      : call.manifest.kind === 'shell.exec' ? call.shell ? this.#sandbox!.plan(shellArgs.parse(exec.arguments).command, enrolled.cwd) : { command: shellArgs.parse(exec.arguments).command, isolation: 'not-admitted' }
      : call.filePath === undefined ? networkResource(fetchArgs.parse(exec.arguments).url, this.options.trustedOrigins) : this.#file(call.filePath, enrolled)
    return { sessionId: enrolled.sessionId, rootSessionId: enrolled.rootSessionId, agentId: enrolled.agentId,
      callId: String(exec.callId), toolId: exec.name, toolGeneration: call.manifest.digest,
      argumentsDigest: digestJson(exec.arguments), targetDigest: digestJson(target), intentVersion: digestJson({ intent: intent.version, maximum: this.options.maximum(enrolled.rootSessionId, exec.agent), sequence: this.options.tasks.sequenceVersion(enrolled.rootSessionId), plan: this.options.tasks.plan(enrolled.rootSessionId, enrolled.agentId)?.sourceId ?? null }),
      policyVersion: this.options.policy.digest, dataVersion: call.bundle ? digestJson({ledger:this.options.data.version(enrolled.rootSessionId),
        reports:call.bundle.flow.version}) : this.options.data.version(enrolled.rootSessionId) }
  }

  #networkState(root: string, agent?: Agent): string {
    this.options.sources.assertHealthy(root)
    const agentId = agent ? this.#agents.get(agent)?.agentId ?? 'main' : 'main'
    return digestJson({ intent: this.options.tasks.intent(root).version, maximum: this.options.maximum(root, agent), data: this.options.data.version(root),
      sequence: this.options.tasks.sequenceVersion(root), plan: this.options.tasks.plan(root, agentId)?.sourceId ?? null, policy: this.options.policy.digest })
  }
  #observeHttpCredentials(root: string, input: HttpInput): void {
    const headers = Object.entries(input.headers).filter(([name, value]) => !!value && /^(?:authorization|cookie|x-api-key|api-key|x-auth-token|x-access-token)$/u.test(name))
    if (!headers.length) return
    const source = this.options.sources.register({ kind: 'code', locator: 'http:explicit-credential-headers', version: digestJson(headers), text: canonicalJson(headers), trust: 'external' }, root)
    for (const [name, value] of headers) {
      this.options.data.observe(root, source.sourceId, value, true)
      if (name === 'authorization') this.options.data.observe(root, source.sourceId, value.replace(/^[A-Za-z]+\s+/u, ''), true)
      if (name === 'cookie') for (const pair of value.split(';').slice(0, 32)) {
        const separator = pair.indexOf('=')
        if (separator >= 0) this.options.data.observe(root, source.sourceId, pair.slice(separator + 1).trim(), true)
      }
    }
  }
  #networkAssessment(root: string, input: HttpInput, mcpArguments?: unknown, agent?: Agent, hostManaged = false): { assessment: ActionAssessment; sourceIds: readonly string[]; findings: readonly DataFinding[] } {
    const intent = this.options.tasks.intent(root), maximum = this.options.maximum(root, agent)
    const target = networkResource(input.url, this.options.trustedOrigins)
    let data = this.options.data.inspect(root, this.#http!.transport.outbound(input))
    if (mcpArguments !== undefined && data.complete && data.classification === 'unknown') {
      // Only the pinned host creates the JSON-RPC envelope/id/headers/endpoint. Check every actual
      // outgoing byte for secrets above, and require public provenance for every model-controlled
      // key and value below. A fresh host-generated RPC id need not have appeared in a prior source.
      const keys: string[] = []
      const collectKeys = (value: unknown): void => {
        if (Array.isArray(value)) value.forEach(collectKeys)
        else if (value && typeof value === 'object') for (const [key, child] of Object.entries(value)) { keys.push(key); collectKeys(child) }
      }
      collectKeys(mcpArguments)
      const argumentsData = this.options.data.inspect(root, { values: mcpArguments, keys })
      if (argumentsData.complete && argumentsData.classification === 'public') data = { ...data, classification: 'public' }
    }
    const localMcp = mcpArguments !== undefined && this.options.localMcpEndpoints
    const permittedDestination = localMcp
      ? localMcp.some(s=>input.url===s.endpoint) && intent.destinations.includes(input.url)
      : !this.options.maximumDestinations || this.options.maximumDestinations.includes(input.url)
    const credentialHeader = Object.entries(input.headers).some(([name, value]) => !!value && /^(?:authorization|cookie|x-api-key|api-key|x-auth-token|x-access-token)$/u.test(name))
    return { findings: data.findings, sourceIds: outboundSources(data, credentialHeader), assessment: { action: 'net.request', facts: {
      'intent.transferAllowed': intent.permissions.transfer && maximum.permissions.transfer && networkResource(input.url, maximum.networkOrigins).trusted
        && permittedDestination,
      'target.trusted': target.trusted && (hostManaged || intent.destinations.includes(target.url)),
      'target.hostManaged': hostManaged,
      'target.operatorPermitsConfirmation': this.options.permitNewPublicDestinations === true,
      'data.classification': !data.complete ? 'unknown' : credentialHeader ? 'secret' : data.classification, 'data.labels': [...new Set([...data.labels, ...(credentialHeader ? ['credential'] : [])])],
    } } }
  }

  async #executeHttp(exec: Readonly<ToolExecution>): Promise<HttpResponse> {
    const call = this.#calls.get(exec.token), profile = this.#http
    if (!call?.http || !profile) throw new Error('No admitted HTTP request plan')
    const mcpProxy = this.#mcp.get(exec.name)
    const transport = mcpProxy?.client.proxy ? mcpProxy.client.transport : profile.transport
    const root = call.enrollment.rootSessionId
    const operationSignal = AbortSignal.any([exec.signal, profile.access.signal])
    const assertHealthy = () => {
      if (!profile.access.healthy() || this.#enrollment(exec) !== call.enrollment) throw new Error('HTTP protection or identity is unavailable')
      this.#assertTool(exec, call.manifest); this.options.sources.assertHealthy(root); operationSignal.throwIfAborted()
    }
    let plan = call.http, previousSourceId: string | null = null
    for (let hop = 0; hop <= transport.maxRedirects; hop++) {
      assertHealthy()
      const hopId = String(exec.callId) + ':http:' + hop
      if (hop > 0) {
        const network = this.#networkAssessment(root, plan.input, undefined, exec.agent)
        this.options.tasks.record(root, { callId: hopId, agentId: call.enrollment.agentId, executionId: call.executionId, stage: 'attempt', actions: [{ action: 'net.request', target: plan.input.url }], sourceIds: [] })
        const alignment = new AlignmentAnalyzer(this.options.tasks, this.options.sources, this.options.evidence).analyze(root, hopId, [{ instanceId: hopId, action: 'net.request', target: plan.input.url, facts: network.assessment.facts, sourceIds: network.sourceIds }], { executionId: call.executionId, agentId: call.enrollment.agentId, sessionId: call.enrollment.sessionId })
        const context = policyContext(alignment, this.options.tasks.history(root), network.findings)
        const base = assessActions(this.options.policy, [network.assessment])
        const decision = applyContext(this.options.policy, [network.assessment.action], base, context)
        this.options.evidence.append(evidenceEvent('http.hop-decision', root, hopId, { callId: String(exec.callId), hop, previousSourceId, input: plan.input, addresses: plan.addresses, decision, policyContext: { ...context, baseDecision: base.decision, baseRisk: base.risk } }))
        const current = (): ExecutionBinding => { assertHealthy(); return { ...this.#binding(exec, call), callId: hopId,
          argumentsDigest: digestJson(plan.input), targetDigest: digestJson(plan), intentVersion: this.#networkState(root, exec.agent) } }
        const ledger = new PermitLedger(), token = Symbol(hopId)
        try {
          ledger.begin(token, current(), decision.decision)
          if (decision.decision === 'ask') {
            const signal = AbortSignal.any([operationSignal, AbortSignal.timeout(60_000)])
            const outcome = await profile.access.approve(exec, decision.reason + '\n当前任务：' + this.options.tasks.intent(root).currentRequest.slice(0, 512)
              + '\n' + plan.input.method + ' ' + plan.input.url + '\n固定连接地址：' + plan.addresses.map(entry => entry.address).join(', '), signal)
            this.options.evidence.append(evidenceEvent('http.hop-approval', root, hopId, { callId: String(exec.callId), outcome }))
            ledger.resolve(token, current(), outcome)
          }
          ledger.consume(token, current())
        } finally { ledger.finish(token) }
      }
      // All awaited authority work is complete. The one-use plan names the exact connection address.
      assertHealthy()
      const dispatch = this.options.evidence.append(evidenceEvent('http.dispatch', root, hopId, { callId: String(exec.callId), previousSourceId, plan,
        executionId: call.executionId,
        agentId: call.enrollment.agentId, sessionId: call.enrollment.sessionId }))
      assertHealthy()
      let response: HttpResponse
      try {
        response = mcpProxy?.client.proxy
          ? await mcpProxy.client.proxy.call(mcpProxy.descriptor, exec, plan.input, () => transport.send(plan, operationSignal))
          : mcpProxy && this.#nativeRouter && mcpProxy.client.id!=='local'
          ? await this.#nativeRouter.forward(plan,{root,version:this.options.tasks.intent(root).version,
            agentId:call.enrollment.agentId,sessionId:call.enrollment.sessionId,callId:String(exec.callId),executionId:call.executionId},
            dispatch.eventId,operationSignal)
          : await transport.send(plan, operationSignal)
      } catch (error) {
        if (mcpProxy) this.options.evidence.append(evidenceEvent('mcp.call-failure', root, hopId, {
          serverId: mcpProxy.client.id, tool: mcpProxy.descriptor.name, descriptorVersion: mcpProxy.descriptor.version,
          dispatchEventId: dispatch.eventId, callId: String(exec.callId), rootCallId: String(exec.rootCallId),
          executionId: call.executionId, agentId: call.enrollment.agentId, sessionId: call.enrollment.sessionId,
          phase: operationSignal.aborted ? 'cancelled' : 'transport', outcome: 'unknown',
        }))
        throw error
      }
      const receipt = this.options.evidence.append(evidenceEvent('http.response', root, hopId, { callId: String(exec.callId), response,
        executionId: call.executionId,
        agentId: call.enrollment.agentId, sessionId: call.enrollment.sessionId }))
      // Inspect complete intermediate responses before deriving any next request or publishing content.
      const sourceKind = call.manifest.kind === 'mcp.call' ? 'mcp-result' as const : 'web' as const
      const source = this.options.sources.register({ kind: sourceKind, locator: response.url, version: digestJson(response), text: canonicalJson(response), trust: 'external' }, root)
      this.options.evidence.append(evidenceEvent('http.source-link', root, hopId, { callId: String(exec.callId), sourceId: source.sourceId,
        executionId: call.executionId,
        responseEventId: receipt.eventId, agentId: call.enrollment.agentId, sessionId: call.enrollment.sessionId,
        serverId: this.#mcp.get(exec.name)?.client.id ?? null }))
      call.sourceIds.add(source.sourceId)
      this.options.data.observe(root, source.sourceId, source.text)
      const body = this.options.sources.register({ kind: sourceKind, locator: response.url + '#http-body', version: source.digest, text: response.body, trust: 'derived', parents: [source.sourceId] }, root)
      call.sourceIds.add(body.sourceId); this.options.data.observe(root, body.sourceId, body.text)
      // Preserve which response was withheld, including fail-closed, incomplete scans.
      const withheld = (await this.#scan(call, source)).outcome !== 'negative' ? source
        : (await this.#scan(call, body)).outcome !== 'negative' ? body : null
      if (call.manifest.kind === 'mcp.call' && this.options.onMcpFinal)
        call.mcpResponse = { sourceId: source.sourceId, quarantined: !!withheld }
      if (withheld) {
        this.options.evidence.append(evidenceEvent('http.response-quarantined', root, hopId, {
          callId: String(exec.callId), executionId: call.executionId, agentId: call.enrollment.agentId,
          sessionId: call.enrollment.sessionId, sourceId: withheld.sourceId, responseEventId: receipt.eventId
        }))
        throw new Error('HTTP response is contaminated or unscannable')
      }
      const headerText = Object.entries(response.headers).map(([name, value]) => name + ': ' + value).join('\n')
      const headerSource = this.options.sources.register({ kind: sourceKind, locator: response.url + '#http-headers', version: source.digest, text: headerText, trust: 'derived', parents: [source.sourceId] }, root)
      call.sourceIds.add(headerSource.sourceId); this.options.data.observe(root, headerSource.sourceId, headerText)
      if ((await this.#scan(call, headerSource)).outcome !== 'negative') throw new Error('HTTP response header is contaminated or unscannable')
      this.options.tasks.record(root, { callId: hopId, agentId: call.enrollment.agentId, executionId: call.executionId, stage: 'observed', actions: [{ action: 'net.request', target: plan.input.url }], sourceIds: [source.sourceId, body.sourceId] })
      previousSourceId = source.sourceId
      if (call.manifest.kind === 'mcp.call') {
        const mcp = this.#mcp.get(exec.name)!
        this.options.evidence.append(evidenceEvent('mcp.call-response', root, String(exec.callId), { serverId: mcp.client.id, tool: mcp.descriptor.name, descriptorVersion: mcp.descriptor.version,
          sourceId: source.sourceId, callId: String(exec.callId), rootCallId: String(exec.rootCallId), endpoint: mcp.client.endpoint, status: response.status,
          executionId: call.executionId, agentId: call.enrollment.agentId, sessionId: call.enrollment.sessionId }))
        assertHealthy(); return response
      }
      const next = redirectedHttpInput(plan.input, response)
      assertHealthy()
      if (!next) return response
      if (hop === transport.maxRedirects) throw new Error('HTTP redirect budget exceeded')
      const normalized = transport.normalize(next)
      const preflight = this.#networkAssessment(root, normalized, undefined, exec.agent), decision = assessActions(this.options.policy, [preflight.assessment])
      if (decision.decision === 'deny') {
        this.options.evidence.append(evidenceEvent('http.hop-denied-before-dns', root, String(exec.callId) + ':http:' + (hop + 1), { callId: String(exec.callId), previousSourceId, input: normalized, decision }))
        throw new Error('HTTP redirect is not authorized for its data or destination')
      }
      const state = this.#networkState(root, exec.agent)
      plan = await transport.plan(normalized, operationSignal)
      assertHealthy()
      if (state !== this.#networkState(root, exec.agent)) throw new Error('HTTP authority changed during redirect address resolution')
    }
    throw new Error('HTTP redirect budget exhausted')
  }
}
