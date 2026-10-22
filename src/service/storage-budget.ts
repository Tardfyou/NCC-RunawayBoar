import {
  constants,
  closeSync,
  fstatSync,
  lstatSync,
  openSync,
  readdirSync,
  statfsSync
} from 'node:fs'
import { ServiceError } from './store.js'

/** Descriptor-relative walk: a replaced child symlink cannot turn quota inspection into an outside traversal. */
export function treeBytes(directory: string, maximumEntries = 100_000): number {
  const root = openSync(
    directory,
    constants.O_RDONLY | constants.O_DIRECTORY | constants.O_NOFOLLOW
  )
  let count = 0
  const visit = (fd: number, depth: number): number => {
    if (depth > 32) throw new ServiceError(507, '存储目录深度超过限制。')
    let bytes = 0
    for (const entry of readdirSync('/proc/self/fd/' + fd)) {
      if (++count > maximumEntries)
        throw new ServiceError(507, '存储条目配额已满。')
      const path = '/proc/self/fd/' + fd + '/' + entry,
        stat = lstatSync(path)
      if (stat.isSymbolicLink() || (!stat.isFile() && !stat.isDirectory()))
        throw new ServiceError(507, '存储中存在不支持的链接或对象。')
      if (stat.isDirectory()) {
        const child = openSync(
          path,
          constants.O_RDONLY | constants.O_DIRECTORY | constants.O_NOFOLLOW
        )
        try {
          const pinned = fstatSync(child)
          if (pinned.dev !== stat.dev || pinned.ino !== stat.ino)
            throw new ServiceError(507, '存储目录正在变化。')
          bytes += visit(child, depth + 1)
        } finally {
          closeSync(child)
        }
      } else {
        if (stat.nlink !== 1)
          throw new ServiceError(507, '存储中存在文件别名。')
        bytes += Math.max(stat.size, stat.blocks * 512)
      }
    }
    return bytes
  }
  try {
    return visit(root, 0)
  } finally {
    closeSync(root)
  }
}
export function assertStorageBudget(
  directory: string,
  maximum: number,
  reservation: number,
  minimumFree = 256 * 1024 ** 2
) {
  const space = statfsSync(directory)
  if (
    space.bavail * space.bsize < reservation + minimumFree ||
    treeBytes(directory) + reservation > maximum
  )
    throw new ServiceError(
      507,
      '存储剩余空间或保存配额不足。请先备份，不会删除旧证据继续执行。'
    )
}
