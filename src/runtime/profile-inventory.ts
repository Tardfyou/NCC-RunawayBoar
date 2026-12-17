import { profileSchema } from './profile.js'
import type { EnvironmentSnapshot } from '../core/inventory.js'

/** Parse the existing dsh profile as data. Never invoke loadProfile, resolve
 * paths, read an API key file or contact a provider during a static inventory.
 * Local proxies are local tools here. No remote MCP catalogue is inferred. */
export function profileSnapshot(input: unknown): EnvironmentSnapshot {
  const profile = profileSchema.parse(input)
  const permissions = (Object.keys(profile.grant.permissions) as (keyof typeof profile.grant.permissions)[])
    .filter(permission => profile.grant.permissions[permission])
  const tools: NonNullable<EnvironmentSnapshot['tools']> = Object.create(null)
  for (const capability of permissions) {
    tools[capability] = { description: 'Configured capability ' + capability, permissions: [capability] }
  }
  const servers: NonNullable<EnvironmentSnapshot['mcpServers']> = Object.create(null)
  const ids = new Set<string>()
  for (const server of profile.mcpServers) {
    if (ids.has(server.id)) throw new Error('Duplicate server id')
    ids.add(server.id)
    servers[server.id] = { endpoint: server.endpoint, tools: [] }
  }
  for (const proxy of profile.localMcpProxies) {
    if (ids.has(proxy.id)) throw new Error('Duplicate proxy id')
    ids.add(proxy.id)
    for (const tool of proxy.tools) {
      const key = proxy.id + '/' + tool.name
      if (Object.hasOwn(tools, key)) throw new Error('Duplicate proxy tool')
      const op = tool.operation
      tools[key] = { description: op, permissions: [
        op === 'read' || op === 'git_status' ? 'read' : op === 'exec' ? 'exec'
          : op === 'web_fetch' || op === 'mcp_forward' || op === 'git_push' ? 'transfer' : 'write',
      ] }
    }
  }
  const { model, endpoint, allowSensitive } = profile.model
  return { agents: { main: { model, permissions, tools: Object.keys(tools), servers: Object.keys(servers),
    isolation: profile.isolationMode, isolatedShell: profile.isolatedShell } },
    models: { [model]: { endpoint, allowSensitive } }, tools, mcpServers: servers }
}
