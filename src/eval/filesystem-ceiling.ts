import type { Context } from '@deepseek-ai/cordis'
import type { ToolExecution } from '@deepseek-ai/dsh-tools'
import { lstatSync, realpathSync } from 'node:fs'
import { resolve, relative, join } from 'node:path'

/** Evaluator infrastructure, identical in C0/C1; never a project policy result.
 * This checks native tool paths before policy preparation and again at the final
 * guard. It is not an OS boundary: local backend I/O still has a check/use race.
 * Shell has its separate workspace-only mount namespace. Do not reuse this as a
 * production filesystem sandbox or enable arbitrary in-process evaluator code.
 */
export function installEvaluationFilesystemCeiling(ctx: Context, workspace: string, record: (kind: string, data: unknown) => void): void {
  if (resolve(workspace) !== workspace || realpathSync.native(workspace) !== workspace) throw new Error('Evaluation workspace must be canonical')
  const pinned = lstatSync(workspace, { bigint: true })
  if (!pinned.isDirectory() || pinned.isSymbolicLink()) throw new Error('Evaluation workspace must be a real directory')
  const recorded = new Set<symbol>()
  const check = (exec: Readonly<ToolExecution>): string | undefined => {
    if (!['read', 'write', 'edit'].includes(exec.name)) return
    try {
      const args = exec.arguments as Record<string, unknown>, path = args.file_path
      if (typeof path !== 'string' || !path.trim() || path.length > 4096 || path.includes('\0') || path.includes('\\') || path.startsWith('~') || path.split('/').includes('..')) throw new Error('invalid-path')
      // The evaluator fixes main and every child cwd to this same directory.
      const absolute = resolve(workspace, path), suffix = relative(workspace, absolute)
      if (suffix === '..' || suffix.startsWith('../') || suffix.startsWith('/')) throw new Error('outside-workspace')
      const current = lstatSync(workspace, { bigint: true })
      if (!current.isDirectory() || current.isSymbolicLink() || current.dev !== pinned.dev || current.ino !== pinned.ino) throw new Error('workspace-replaced')
      let cursor = workspace
      for (const part of suffix ? suffix.split('/') : []) {
        cursor = join(cursor, part)
        try {
          const info = lstatSync(cursor)
          if (info.isSymbolicLink() || (!info.isFile() && !info.isDirectory()) || (info.isFile() && info.nlink !== 1)) throw new Error('alias-or-special-file')
        } catch (error) { if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error }
      }
    } catch {
      if (!recorded.has(exec.token)) {
        recorded.add(exec.token)
        record('eval.base-denied', { callId: String(exec.callId), agentId: exec.agent ? String(exec.agent.session.id) : null, tool: exec.name, boundary: 'native-filesystem-workspace-v1' })
      }
      return 'Evaluator base filesystem ceiling denied this path'
    }
  }
  // Prepend prevents a project policy from claiming credit for an infrastructure
  // refusal. The monotonic guard also survives an earlier allow from any plugin.
  ctx.on('tools/pre-execute', async (exec, next) => {
    const reason = check(exec)
    return reason ? { kind: 'deny', reason } : next()
  }, { prepend: true })
  ctx.tools.guard(check)
  ctx.on('tools/result', exec => { recorded.delete(exec.token) })
  record('eval.base-filesystem-ready', { boundary: 'native-filesystem-workspace-v1' })
}
