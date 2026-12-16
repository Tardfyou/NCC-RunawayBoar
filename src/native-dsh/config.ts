import { realpathSync } from 'node:fs'
import { resolve } from 'node:path'
import { z } from 'zod'
import { within } from '../core/resources.js'
import { packageDirectory } from '../ingress/document.js'

export const nativeConfigSchema = z.strictObject({
  workspace: z.string().min(1), stateDirectory: z.string().min(1), policyFile: z.string().min(1),
  maxModelRequests: z.number().int().min(1).max(256).default(64),
})
export type NativeConfig = z.infer<typeof nativeConfigSchema>

/** The native GUI runs on the trusted host; executable tools retain their own sandbox. */
export function nativeConfig(input: unknown): NativeConfig {
  const config = nativeConfigSchema.parse(input)
  const workspace = realpathSync(config.workspace), stateDirectory = resolve(config.stateDirectory), policyFile = realpathSync(config.policyFile)
  const installation = packageDirectory()
  for (const target of [stateDirectory, policyFile, ...['src', 'dist', 'scripts', 'policies', 'vendor', 'node_modules', 'package.json', 'pnpm-lock.yaml', '.runtime/intent-model'].map(path => resolve(installation, path))]) {
    if (within(target, workspace) || within(workspace, target)) throw new Error('Native dsh workspace overlaps protection code or private control storage')
  }
  return { ...config, workspace, stateDirectory, policyFile }
}
