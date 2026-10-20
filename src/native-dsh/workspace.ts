import type { Context } from '@deepseek-ai/cordis'
import type { NativeProtection } from './plugin.js'

declare module '@deepseek-ai/cordis' {
  interface Context {
    nccProtection: NativeProtection
    nccNativeReady: boolean
  }
}

async function apply(ctx: Context): Promise<void> {
  const workspaces = ctx.get('workspaceRegistry') as { initializeDefault(resolve: () => Promise<string>): Promise<unknown>; create(path: string): Promise<unknown> }
  const { workspace } = ctx.nccProtection.config
  await workspaces.initializeDefault(async () => workspace)
  await workspaces.create(workspace)
  ctx.nccProtection.assertHealthy()
  ctx.provide('nccNativeReady', true)
}

export default { name: 'ncc-native-workspace', inject: ['nccProtection', 'workspaceRegistry'], apply }
