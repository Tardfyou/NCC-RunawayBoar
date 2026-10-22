import { z } from 'zod'
import { name } from './protocol.js'
import { readHostFile } from '../runtime/profile.js'

export const serviceConfig = z.strictObject({
  schemaVersion: z.literal(1),
  dataDirectory: z.string().startsWith('/'),
  port: z.number().int().min(1024).max(65535).default(4180),
  // Direct web access must be terminated by an explicitly configured HTTPS proxy.
  browserOrigins: z.array(z.url()).max(8).default([]),
  workspaces: z
    .array(
      z.strictObject({
        id: name,
        label: z.string().min(1).max(80),
        userId: name,
        models: z
          .array(
            z.strictObject({
              id: name,
              label: z.string().min(1).max(80),
              profileFile: z.string().startsWith('/'),
              requireConfiguration: z.boolean().default(false),
              configuration: z
                .strictObject({
                  publicHttps: z.boolean().default(false),
                  loopback: z.boolean().default(false)
                })
                .optional()
            })
          )
          .min(1)
          .max(16)
      })
    )
    .min(1)
    .max(64)
})
export type ServiceConfig = z.infer<typeof serviceConfig>
export function loadServiceConfig(path: string): ServiceConfig {
  const config = serviceConfig.parse(
    JSON.parse(readHostFile(path, 65_536).toString('utf8'))
  )
  if (
    new Set(config.workspaces.map((w) => w.id)).size !==
    config.workspaces.length
  )
    throw new Error('Duplicate workspace')
  for (const workspace of config.workspaces)
    if (
      new Set(workspace.models.map((m) => m.id)).size !==
      workspace.models.length
    )
      throw new Error('Duplicate model')
  for (const origin of config.browserOrigins)
    if (
      new URL(origin).protocol !== 'https:' ||
      new URL(origin).origin !== origin
    )
      throw new Error('Browser origins require exact HTTPS origins')
  return config
}
