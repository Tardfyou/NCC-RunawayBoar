import { lstatSync, realpathSync, statfsSync } from 'node:fs'
import { isAbsolute } from 'node:path'

/** Administrator-selected XDG runtime dir, with the same private tmpfs constraints as logind.
 * A system service can use its managed RuntimeDirectory without a login session. */
export function privateRuntimeDirectory(env: Readonly<NodeJS.ProcessEnv> = process.env): string {
  const uid = process.getuid?.()
  if (uid === undefined) throw new Error('Per-run scratch requires a runtime identity')
  const path = env.XDG_RUNTIME_DIR ?? `/run/user/${uid}`
  if (!isAbsolute(path) || path.includes('\0') || path.length > 4096)
    throw new Error('Invalid private runtime path')
  const stat = lstatSync(path)
  if (
    !stat.isDirectory() ||
    stat.isSymbolicLink() ||
    stat.uid !== uid ||
    (stat.mode & 0o777) !== 0o700 ||
    realpathSync.native(path) !== path ||
    statfsSync(path).type !== 0x01021994
  ) {
    throw new Error(
      'Per-run scratch requires a canonical current-user runtime tmpfs with mode 0700'
    )
  }
  return path
}
