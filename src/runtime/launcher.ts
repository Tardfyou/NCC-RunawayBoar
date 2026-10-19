import { createHash } from 'node:crypto'
import { readFileSync, realpathSync, statSync } from 'node:fs'
import { z } from 'zod'

/** Trusted host transport for an already configured supervisor, never an Agent-selected executable. */
export interface BwrapLauncher { readonly executable: string; readonly sha256: string }
export function bwrapExecutable(launcher?: BwrapLauncher): string {
  if (!launcher) return '/usr/bin/bwrap'
  const parsed = z.strictObject({ executable: z.string().min(1).max(4096), sha256: z.string().regex(/^[a-f0-9]{64}$/u) }).parse(launcher)
  const path = realpathSync.native(parsed.executable)
  if (path !== parsed.executable || !statSync(path).isFile() || createHash('sha256').update(readFileSync(path)).digest('hex') !== parsed.sha256) throw new Error('Pinned supervisor launcher identity changed')
  return path
}
