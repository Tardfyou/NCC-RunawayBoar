import { lstatSync, readdirSync } from 'node:fs'
import { join } from 'node:path'

export function localEnvironmentPaths(
  userData: string,
  home: string,
  platform: NodeJS.Platform = process.platform
) {
  const legacy = join(userData, 'local-environment'),
    current =
      platform === 'darwin' ? join(home, 'Library', 'org.ncc.tianpeng') : legacy
  let directory = current
  if (platform === 'darwin') {
    try {
      const stat = lstatSync(legacy)
      if (
        !stat.isDirectory() ||
        stat.isSymbolicLink() ||
        readdirSync(legacy).length !== 0
      )
        directory = legacy
    } catch (error) {
      // An unreadable or unexpected legacy root must never be bypassed.
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') directory = legacy
    }
  }
  return {
    directory,
    protectedPaths: current === legacy ? [legacy] : [legacy, current]
  }
}

export function assertLimaSocketPath(directory: string) {
  // Lima 2.2.1 reserves a dot plus a 16-byte suffix for its SSH socket.
  const socket = join(
      directory,
      'lima',
      'tianpeng',
      'ssh.sock.' + 'x'.repeat(16)
    ),
    bytes = Buffer.byteLength(socket, 'utf8')
  if (bytes >= 104)
    throw new Error(
      'Mac 本机环境目录过长，无法启动。原环境已保留；请先备份并核验保存位置，或使用 SSH 连接。'
    )
}
