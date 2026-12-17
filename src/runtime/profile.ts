import { constants, closeSync, fstatSync, lstatSync, existsSync, mkdirSync, openSync, readSync, realpathSync, writeFileSync } from 'node:fs'
import { randomBytes, randomUUID } from 'node:crypto'
import { dirname, resolve } from 'node:path'
import { z } from 'zod'
import type { LandlockEnforcement } from '@deepseek-ai/node-addon-system/landlock-run'
import { PinnedChatAdapter } from './model.js'
import { ProtectedSession } from './session.js'
import { EvidenceStore, evidenceEvent, type EvidenceEvent, type EvidenceReceipt } from '../evidence/store.js'
import { reportFromEvidence, type SecurityReport } from '../report/report.js'
import { loadPolicy } from '../core/policy.js'
import { ResourceResolver, within } from '../core/resources.js'
import { packageDirectory } from '../ingress/document.js'
import { PersistentMemory } from '../ingress/memory.js'
import { contextImportSchema } from '../ingress/context.js'
import { ProtectedMcpProxy, type ProxyTool } from './mcp-proxy.js'
import { BrokeredHttpTransport } from './network-broker.js'
import type { BwrapExecutorLauncher } from './supervisor.js'

const path = z.string().min(1).max(4096)
const transportSchema = z.strictObject({ timeoutMs: z.number().int().min(1).max(60_000).default(10_000), maxResponseBytes: z.number().int().min(1).max(65_536).default(65_536),
  privateAddresses: z.array(z.strictObject({ origin: z.url(), address: z.string() })).max(128).default([]) })
const identifier = z.string().regex(/^[A-Za-z_][A-Za-z0-9_-]{0,47}$/u)
const proxyToolSchema = z.union([
  z.strictObject({ name: identifier, operation: z.enum(['read', 'write', 'edit', 'exec', 'git_status', 'git_commit', 'git_push', 'web_fetch']) }),
  z.strictObject({ name: identifier, operation: z.literal('mcp_forward'), serverId: identifier, toolName: identifier, inputSchema: z.record(z.string(), z.unknown()) }),
])
export const profileSchema = z.strictObject({
  schemaVersion: z.literal(1), stateDirectory: path, policyFile: path,
  grant: z.strictObject({ cwd: path, permissions: z.strictObject({ read: z.boolean(), write: z.boolean(), exec: z.boolean(), transfer: z.boolean(), delegate: z.boolean() }),
    readRoots: z.array(path).max(128), writeRoots: z.array(path).max(128), repositories: z.array(path).max(128), destinations: z.array(z.url()).max(128) }),
  model: z.strictObject({ endpoint: z.url(), provider: z.string().min(1), model: z.string().min(1), apiKeyFile: path,
    allowSensitive: z.boolean().default(false), allowInsecureLoopback: z.boolean().default(false), maxOutputTokens: z.number().int().min(1).max(8192).default(4096), transport: transportSchema.prefault({}) }),
  network: z.strictObject({ trustedOrigins: z.array(z.url()).max(128), maximumOrigins: z.array(z.url()).max(128), permitNewPublicDestinations: z.boolean().default(false),
    transport: transportSchema.extend({ maxRedirects: z.number().int().min(0).max(10).default(5) }).prefault({}) }).optional(),
  isolationMode: z.enum(['strict', 'development']).default('strict'),
  requireImmovableWriteRoots: z.boolean().default(true),
  isolatedShell: z.boolean().default(false), maxModelRequests: z.number().int().min(1).max(256).default(32),
  documents: z.boolean().default(true),
  memory: z.boolean().default(true),
  contextFiles: z.array(contextImportSchema).max(32).default([]),
  delegation: z.strictObject({ maxDepth: z.number().int().min(1).max(2).default(2), maxChildren: z.number().int().min(1).max(32).default(8),
    maxActive: z.number().int().min(1).max(8).default(4), waitMs: z.number().int().min(1).max(120_000).default(30_000) }).optional(),
  mcpServers: z.array(z.strictObject({ id: z.string().regex(/^[A-Za-z_][A-Za-z0-9_-]{0,47}$/u), endpoint: z.url(), allowInsecureLoopback: z.boolean().default(false) })).max(8).default([]),
  localMcpProxies: z.array(z.strictObject({ id: identifier, tools: z.array(proxyToolSchema).min(1).max(16) })).max(8).default([]),
  git: z.strictObject({ repositories: z.array(z.strictObject({ path, remotes: z.array(z.strictObject({ name: z.string().regex(/^[A-Za-z][A-Za-z0-9_-]{0,47}$/u), directory: path })).max(8) })).min(1).max(16) }).optional(),
  taskTimeoutMs: z.number().int().min(1000).max(600_000).default(120_000),
})
export type Profile = Readonly<z.infer<typeof profileSchema>>

export function assertProfileIsolation(profile: Pick<Profile, 'isolationMode' | 'requireImmovableWriteRoots'>, enforcement: LandlockEnforcement): void {
  if (profile.isolationMode !== 'strict') return
  if (!profile.requireImmovableWriteRoots) throw new Error('Strict profile requires immovable write-root checks')
  if (enforcement !== 'full') throw new Error(`Strict profile requires full Landlock enforcement; detected ${enforcement}`)
}

/** Descriptor-bound and bounded reads; key material additionally requires a private, singly linked file. */
export function readHostFile(filename: string, maxBytes: number, privateFile = false): Buffer {
  const descriptor = openSync(filename, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK)
  try {
    const stat = fstatSync(descriptor)
    if (!stat.isFile() || stat.size > maxBytes || (privateFile && ((stat.mode & 0o077) !== 0 || stat.nlink !== 1 || stat.uid !== process.getuid?.()))) throw new Error('Invalid host file ownership, type, mode or size')
    const bytes = Buffer.alloc(maxBytes + 1)
    let size = 0, count: number
    while (size <= maxBytes && (count = readSync(descriptor, bytes, size, maxBytes + 1 - size, null)) > 0) size += count
    if (size > maxBytes) throw new Error('Host file exceeded its byte limit')
    return bytes.subarray(0, size)
  } finally { closeSync(descriptor) }
}

/** A profile is trusted host configuration. It cannot be changed by any configured Agent write scope. */
export function loadProfile(filename: string): Profile {
  const configPath = realpathSync(resolve(filename)), input = profileSchema.parse(JSON.parse(readHostFile(configPath, 65_536).toString('utf8'))), base = dirname(configPath)
  if (input.mcpServers.length + input.localMcpProxies.length > 8) throw new Error('MCP server budget exceeded')
  const mcpIds = [...input.mcpServers.map(server => server.id), ...input.localMcpProxies.map(proxy => proxy.id)]
  if (new Set(mcpIds).size !== mcpIds.length) throw new Error('Duplicate MCP server identity')
  const remoteMcpIds = new Set(input.mcpServers.map(server => server.id))
  for (const proxy of input.localMcpProxies) {
    if (!input.network || !input.grant.permissions.transfer) throw new Error('Local MCP proxies require protected network transfer permission')
    const names = proxy.tools.map(tool => tool.name)
    if (new Set(names).size !== names.length) throw new Error('Duplicate local MCP proxy tool')
    for (const tool of proxy.tools) {
      if (tool.operation === 'read' && !input.grant.permissions.read) throw new Error('Local MCP read requires host read permission')
      if (['write', 'edit'].includes(tool.operation) && !input.grant.permissions.write) throw new Error('Local MCP write requires host write permission')
      if (tool.operation === 'exec' && (!input.grant.permissions.exec || !input.isolatedShell)) throw new Error('Local MCP exec requires the isolated shell executor')
      if (tool.operation === 'git_status' && (!input.git || !input.grant.permissions.read)) throw new Error('Local MCP git_status requires configured Git and read permission')
      if (['git_commit', 'git_push'].includes(tool.operation) && (!input.git || !input.grant.permissions.write)) throw new Error('Local MCP Git publication requires configured Git and write permission')
      if (tool.operation === 'git_push' && !input.grant.permissions.transfer) throw new Error('Local MCP git_push requires transfer permission')
      if (tool.operation === 'web_fetch' && !input.grant.permissions.transfer) throw new Error('Local MCP web_fetch requires transfer permission')
      if (tool.operation === 'mcp_forward' && (!remoteMcpIds.has(tool.serverId) || !input.network)) throw new Error('Local MCP forwarding requires an explicitly configured remote MCP server')
    }
  }
  const resource = new ResourceResolver('/'), canonical = (value: string) => resource.file(resolve(base, value), '/').canonicalPath
  const grant = { ...input.grant, cwd: realpathSync(resolve(base, input.grant.cwd)),
    readRoots: input.grant.readRoots.map(canonical), writeRoots: input.grant.writeRoots.map(canonical), repositories: input.grant.repositories.map(canonical) }
  const stateDirectory = canonical(input.stateDirectory), policyFile = canonical(input.policyFile), apiKeyFile = canonical(input.model.apiKeyFile)
  // Require disjoint trees, including ancestors: a writable parent would permit replacing a control file.
  const overlaps = (a: string, b: string) => within(a, b) || within(b, a)
  for (const scope of [...grant.readRoots, ...grant.writeRoots]) if ([stateDirectory, apiKeyFile].some(control => overlaps(scope, control))) throw new Error('Agent scopes overlap credential or evidence storage')
  for (const scope of grant.writeRoots) if ([configPath, policyFile].some(control => overlaps(scope, control))) throw new Error('Agent write scope overlaps trusted configuration')
  const installation = packageDirectory()
  for (const scope of grant.writeRoots) if (['src', 'dist', 'scripts', 'policies', 'vendor', 'node_modules', 'package.json', 'pnpm-lock.yaml'].some(asset => overlaps(scope, resolve(installation, asset)))) throw new Error('Agent write scope overlaps installed protection code')
  if (grant.permissions.exec && !input.isolatedShell) throw new Error('Shell permission requires the isolated shell executor')
  if (grant.permissions.delegate && !input.delegation) throw new Error('Delegation permission requires the protected delegation profile')
  const git = input.git ? { repositories: input.git.repositories.map(repository => ({ path: realpathSync(resolve(base, repository.path)),
    remotes: repository.remotes.map(remote => ({ ...remote, directory: realpathSync(resolve(base, remote.directory)) })) })) } : undefined
  if (git) for (const repository of git.repositories) {
    if (!grant.repositories.includes(repository.path)) throw new Error('Git repository is outside host grant')
    for (const target of [repository.path, ...repository.remotes.map(remote => remote.directory)]) {
      if ([stateDirectory, apiKeyFile, configPath, policyFile].some(control => overlaps(target, control)) || overlaps(target, installation)) throw new Error('Git publication overlaps protection control storage')
    }
  }
  const contextFiles = input.contextFiles.map(item => {
    const filePath = canonical(item.filePath)
    if (!grant.permissions.read || !grant.readRoots.some(root => within(filePath, root))) throw new Error('Context import is outside the host read grant')
    return { ...item, filePath }
  })
  return { ...input, grant, ...(git ? { git } : {}), contextFiles, stateDirectory, policyFile, model: { ...input.model, apiKeyFile } }
}

export interface ApprovalQuestion {
  readonly tool: string; readonly reason: string; readonly signal: AbortSignal
  readonly callId: string | null; readonly rootSessionId: string; readonly originalTask: string
}

function boundedApproval(question: ApprovalQuestion, answer: ((question: ApprovalQuestion) => Promise<boolean>) | undefined): Promise<boolean> {
  if (!answer || question.signal.aborted) return Promise.resolve(false)
  return new Promise(resolve => {
    let settled = false
    const finish = (allowed: boolean) => {
      if (settled) return
      settled = true
      question.signal.removeEventListener('abort', cancel)
      resolve(allowed && !question.signal.aborted)
    }
    const cancel = () => finish(false)
    question.signal.addEventListener('abort', cancel, { once: true })
    if (question.signal.aborted) { cancel(); return }
    // Observe even a late rejection, but never let an answerer ignoring cancellation hold the task open.
    void Promise.resolve().then(() => answer(question)).then(value => finish(value === true), () => finish(false))
  })
}
export interface ProfileResult {
  readonly root: string; readonly admission: string; readonly status: 'completed' | 'denied' | 'failed'
  readonly modelRequests: number; readonly answer: string | null; readonly evidenceHead: { readonly sequence: number; readonly hash: string }
  readonly children: readonly { readonly sessionId: string; readonly status: string }[]
  readonly contextImports: { readonly accepted: number; readonly positive: number; readonly unknown: number }
}

/** One root task with a real pinned protocol adapter, encrypted evidence and an explicit approval answerer. */
export async function runProfile(profile: Profile, text: string, options: {
  readonly signal?: AbortSignal
  readonly approve?: (question: ApprovalQuestion) => Promise<boolean>
  readonly executorLauncher?: BwrapExecutorLauncher
  readonly networkBrokerSocket?: string
  readonly networkBrokerKey?: string
  /** Trusted service transport; receives events only after the encrypted append commits. */
  readonly onEvidence?: (event: EvidenceEvent, receipt: EvidenceReceipt) => void
  readonly onReport?: (report: SecurityReport) => void
  readonly resumeSessionId?: string
  readonly submissionMode?: 'establish' | 'amend'
} = {}): Promise<ProfileResult> {
  if (!!options.networkBrokerSocket !== !!options.networkBrokerKey) throw new Error('Network broker socket and key must be supplied together')
  mkdirSync(profile.stateDirectory, { recursive: true, mode: 0o700 })
  const state = lstatSync(profile.stateDirectory)
  if (!state.isDirectory() || (state.mode & 0o077) !== 0 || state.uid !== process.getuid?.() || realpathSync(profile.stateDirectory) !== profile.stateDirectory) throw new Error('State directory must be private and have no alias')
  const keyPath = resolve(profile.stateDirectory, 'evidence.key')
  if (!existsSync(keyPath)) {
    if (existsSync(resolve(profile.stateDirectory, 'evidence.sqlite'))) throw new Error('Evidence key is missing; refusing to replace it')
    writeFileSync(keyPath, randomBytes(32), { flag: 'wx', mode: 0o600 })
  }
  const key = readHostFile(keyPath, 32, true)
  let evidence: EvidenceStore | undefined, app: ProtectedSession | undefined
  const proxies: ProtectedMcpProxy[] = []
  const lifetime = AbortSignal.any([...(options.signal ? [options.signal] : []), AbortSignal.timeout(profile.taskTimeoutMs)])
  const stop = () => { void app?.close().catch(() => {}) }
  try {
    evidence = new class extends EvidenceStore {
      override append(event: EvidenceEvent): EvidenceReceipt {
        const receipt = super.append(event)
        options.onEvidence?.(event, receipt)
        return receipt
      }
    }(profile.stateDirectory, key)
    const rawCredential = readHostFile(profile.model.apiKeyFile, 1024, true)
    let adapter: PinnedChatAdapter
    const modelTransport = options.networkBrokerSocket
      ? new BrokeredHttpTransport(options.networkBrokerSocket, 'model', profile.model.transport, options.networkBrokerKey!)
      : undefined
    const networkTransport = options.networkBrokerSocket && profile.network
      ? new BrokeredHttpTransport(options.networkBrokerSocket, 'network', profile.network.transport, options.networkBrokerKey!)
      : undefined
    try { adapter = new PinnedChatAdapter({ ...profile.model, apiKey: rawCredential.toString('utf8').trim() }, undefined, modelTransport) }
    finally { rawCredential.fill(0) }
    lifetime.throwIfAborted()
    const policy = loadPolicy(readHostFile(profile.policyFile, 65_536).toString('utf8'))
    for (const configured of profile.localMcpProxies) proxies.push(await ProtectedMcpProxy.start(configured.tools as readonly ProxyTool[]))
    app = await ProtectedSession.create({ evidence, policy, adapter, provider: adapter.provider, model: adapter.model,
      ...(options.resumeSessionId ? { resumeSessionId: options.resumeSessionId } : {}),
      signal: lifetime,
      recipient: { id: adapter.recipientId, allowSensitive: profile.model.allowSensitive }, grant: profile.grant,
      isolatedShell: profile.isolatedShell, documents: profile.documents, maxModelRequests: profile.maxModelRequests,
      ...(options.executorLauncher ? { executorLauncher: options.executorLauncher } : {}),
      ...(networkTransport ? { networkTransport } : {}),
      mcpServers: profile.mcpServers,
      ...(profile.localMcpProxies.length ? { localMcpProxies: profile.localMcpProxies.map((configured, index) => ({ id: configured.id, proxy: proxies[index]! })) } : {}),
      ...(profile.git ? { git: profile.git } : {}),
      ...(profile.memory ? { memory: new PersistentMemory(evidence) } : {}),
      ...(profile.delegation ? { delegation: profile.delegation } : {}),
      ...(profile.network ? { network: profile.network } : {}) })
    lifetime.addEventListener('abort', stop, { once: true }); lifetime.throwIfAborted()
    const session = app, sink = evidence
    session.ctx.on('approval/request', async question => {
      const signal = AbortSignal.any([lifetime, ...(question.signal ? [question.signal] : [])])
      const span = randomUUID()
      sink.append(evidenceEvent('confirmation.presented', session.root, span, { tool: question.toolName, callId: question.callId ?? null, reason: question.reason ?? '', channel: options.approve ? 'host-answerer' : 'unavailable' }))
      let allowed = false
      try { allowed = await boundedApproval({ tool: question.toolName, reason: question.reason ?? '', signal,
        callId: question.callId ? String(question.callId) : null, rootSessionId: session.root,
        originalTask: session.tasks.has(session.root) ? session.tasks.intent(session.root).originalRequest : text }, options.approve) }
      catch { /* No answer is a rejection, never an implicit permit. */ }
      sink.append(evidenceEvent('confirmation.answered', session.root, span, { allowed }))
      return allowed ? 'allowed-once' : 'rejected'
    })
    const turn = await session.submit(text, options.submissionMode ?? (options.resumeSessionId ? 'amend' : 'establish'), options.resumeSessionId ? [] : profile.contextFiles)
    lifetime.throwIfAborted()
    const events = session.agent.session.snapshotEvents(), end = events.findLast(event => event.type === 'turn/end')
    const children = session.childOutcomes
    const completed = turn.admission.status === 'accepted' && end?.type === 'turn/end' && end.data.reason.kind === 'completed'
      && children.every(child => child.status === 'completed')
    const message = events.findLast(event => event.type === 'assistant/message')
    const answer = completed && message?.type === 'assistant/message' ? message.data.message.content.filter(block => block.type === 'text').map(block => block.text).join('') : null
    const answerData = answer === null ? null : session.data.inspect(session.root, answer)
    const publicAnswer = answerData?.complete && answerData.classification === 'public' ? answer : null
    const result = { root: session.root, admission: turn.admission.status, status: completed ? 'completed' as const : turn.admission.status === 'accepted' ? 'failed' as const : 'denied' as const,
      modelRequests: session.modelRequests, answer: publicAnswer, children,
      contextImports: { accepted: turn.contextImports?.filter(item => item.outcome === 'negative').length ?? 0,
        positive: turn.contextImports?.filter(item => item.outcome === 'positive').length ?? 0, unknown: turn.contextImports?.filter(item => item.outcome === 'unknown').length ?? 0 } }
    sink.append(result.status === 'failed'
      ? evidenceEvent('profile.failed', session.root, randomUUID(), { outcome: 'failed', modelRequests: result.modelRequests })
      : evidenceEvent('profile.finished', session.root, randomUUID(), result))
    const head = sink.verify()
    return { ...result, evidenceHead: { sequence: head.sequence, hash: head.hash } }
  } catch (error) {
    if (evidence && app) {
      const outcome = options.signal?.aborted ? 'cancelled' : lifetime.aborted ? 'task-timeout' : 'failed'
      try { evidence.append(evidenceEvent('profile.failed', app.root, randomUUID(), { outcome, modelRequests: app.modelRequests })) }
      catch { /* Preserve the original failure when the evidence sink is unavailable. */ }
    }
    throw error
  } finally {
    lifetime.removeEventListener('abort', stop)
    try { await app?.close() } finally {
      try { await Promise.all(proxies.map(proxy => proxy.close())) } finally {
        try { if (evidence && options.onReport) options.onReport(reportFromEvidence(evidence, 'authenticated-service', 'Persist redacted task projection')) }
        finally { evidence?.close(); key.fill(0) }
      }
    }
  }
}
