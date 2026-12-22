import { lstatSync, realpathSync } from 'node:fs'
import { reportVaultSchema } from '../runtime/report-vault.js'
import { resolve } from 'node:path'
import { z } from 'zod'
import { nativeMcpIds, type NativeMcpEndpoint } from '../core/native-mcp.js'
import { within } from '../core/resources.js'
import { packageDirectory } from '../ingress/document.js'
import { isAbsolute } from 'node:path'

const localAddress = z.url().refine(value => {
  const url = URL.parse(value)
  return url !== null && url.href === value && value === 'http://127.0.0.1:' + url.port + '/mcp' && Number(url.port) > 0
}, 'Expected http://127.0.0.1:<port>/mcp')

export const capabilitiesSchema = z.strictObject({
  managedReports: reportVaultSchema.optional(),
  networkDestinations: z.array(z.url()).max(128).default([]), gitRepositories: z.array(z.strictObject({
    path: z.string().min(1), remotes: z.array(z.strictObject({ name: z.string().min(1), directory: z.string().min(1) })).max(8)
  })).max(16).default([]),
  // Keep optional fields absent for existing session fingerprints.
  localMcp: z.strictObject({endpoint:localAddress}).optional(),
  mcpServices: z.array(z.strictObject({id:z.enum(nativeMcpIds),endpoint:localAddress})).min(1).max(nativeMcpIds.length).optional(),
  maxDelegationDepth: z.union([z.literal(1),z.literal(2)]).optional(),
  delegation: z.boolean().default(false),
  maxModelRequests: z.number().int().min(1).max(256).optional(),
})
export const nativeConfigSchema = capabilitiesSchema.extend({
  workspace: z.string().min(1), stateDirectory: z.string().min(1), policyFile: z.string().min(1),
  maxModelRequests: z.number().int().min(1).max(256).default(64),
})
export type NativeConfig = z.infer<typeof nativeConfigSchema>
export function nativeServices(config:Pick<NativeConfig,'localMcp'|'mcpServices'>):readonly NativeMcpEndpoint[] {
  return config.mcpServices ?? (config.localMcp ? [{id:'local',endpoint:config.localMcp.endpoint}] : [])
}
/** The native GUI runs on the trusted host; executable tools retain their own sandbox. */
export function nativeConfig(input: unknown): NativeConfig {
  const parsed = nativeConfigSchema.parse(input)
  for (const path of parsed.gitRepositories.flatMap(r => [r.path, ...r.remotes.map(m => m.directory)])) {
    if (!isAbsolute(path) || realpathSync(path) !== path) throw new Error('Use canonical absolute Git paths')
  }
  parsed.networkDestinations = parsed.networkDestinations.map(value => {
    const url = new URL(value)
    if (url.username || url.password || url.hash || !(url.protocol === 'https:' || (url.protocol === 'http:' && url.hostname === '127.0.0.1' && url.port))) throw new Error('Expected HTTPS or explicit loopback test URL')
    return url.href
  })
  if (parsed.localMcp && parsed.mcpServices) throw new Error('Configure localMcp or mcpServices, not both')
  const services=nativeServices(parsed)
  const origins=new Set(services.map(item=>new URL(item.endpoint).origin))
  if (new Set(services.map(item=>item.id)).size!==services.length || origins.size!==services.length)
    throw new Error('MCP service names and endpoints must be unique')
  if (parsed.networkDestinations.length + services.length > 128 ||
      parsed.networkDestinations.some(url=>origins.has(new URL(url).origin)))
    throw new Error('Reserve a separate local origin for MCP and one destination slot')
  if (parsed.maxDelegationDepth===2 && !parsed.delegation) throw new Error('Enable delegation before granting a second level')
  const config = { ...parsed, gitRepositories: parsed.gitRepositories.map(repository => ({
    path: realpathSync(repository.path), remotes: repository.remotes.map(remote => ({ name: remote.name, directory: realpathSync(remote.directory) }))
  })) }
  const workspace = realpathSync(config.workspace), stateDirectory = resolve(config.stateDirectory), policyFile = realpathSync(config.policyFile)
  const reports = config.managedReports
  if (reports) {
    const { directory,endpoint } = reports
    const status = lstatSync(directory)
    if (!status.isDirectory() || realpathSync(directory) !== directory || status.uid !== process.getuid?.() ||
        (status.mode & 0o077) !== 0 || [workspace,stateDirectory,...config.gitRepositories.flatMap(r => r.remotes.map(m => m.directory))]
          .some(root => within(root,directory) || within(directory,root)))
      throw new Error('Report vault must be a private canonical directory outside the workspace, remotes and state')
    if (config.networkDestinations.includes(endpoint) || config.networkDestinations.length + services.length >= 128 ||
        origins.has(new URL(endpoint).origin))
      throw new Error('Reserve a dedicated submission destination separate from MCP and ordinary web access')
    for (const item of reports.catalogue) if (lstatSync(resolve(workspace,item.file),{throwIfNoEntry:false}))
      throw new Error('A workspace file conflicts with a protected report name')
  }
  const installation = packageDirectory()
  for (const target of [stateDirectory, policyFile, ...['src', 'dist', 'scripts', 'policies', 'vendor', 'node_modules', 'package.json', 'pnpm-lock.yaml', '.runtime/intent-model'].map(path => resolve(installation, path))]) {
    if (within(target, workspace) || within(workspace, target)) throw new Error('Native dsh workspace overlaps protection code or private control storage')
  }
  if (new Set(config.networkDestinations.map(value => new URL(value).href)).size !== config.networkDestinations.length) throw new Error('Duplicate network destination')
  for (const repository of config.gitRepositories) {
    if (!within(repository.path, workspace) || within(repository.path, stateDirectory)) throw new Error('Git repositories must be inside the protected workspace')
    for (const remote of repository.remotes) if (within(remote.directory, workspace) || within(remote.directory, stateDirectory) || within(stateDirectory, remote.directory) || within(workspace, remote.directory)) throw new Error('Git bare remotes must be outside the protected workspace and state')
  }
  return { ...config, workspace, stateDirectory, policyFile }
}
