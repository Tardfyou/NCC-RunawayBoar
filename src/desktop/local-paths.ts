import { lstatSync, readdirSync, realpathSync } from 'node:fs'
import { join, resolve } from 'node:path'

function profilePath(path: string) {
  try {
    return realpathSync.native(path)
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
    return resolve(path)
  }
}

export function localEnvironmentPaths(
  userData: string,
  home: string,
  platform: NodeJS.Platform = process.platform,
  defaultUserData?: string
) {
  const legacy = join(userData, 'local-environment'),
    current =
      platform === 'darwin' ? join(home, 'Library', 'org.ncc.tianpeng') : legacy
  let directory = legacy,
    defaultProfile = false
  if (platform === 'darwin' && defaultUserData !== undefined) {
    try {
      defaultProfile = profilePath(userData) === profilePath(defaultUserData)
    } catch {
      // An unconfirmed profile keeps its own local state.
    }
  }
  if (defaultProfile) {
    directory = current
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
