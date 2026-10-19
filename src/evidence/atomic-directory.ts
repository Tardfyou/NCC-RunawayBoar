import { constants, closeSync, fstatSync, lstatSync, openSync, realpathSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import { basename, dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

export function publishDirectoryNoReplace(source: string, destination: string): void {
  const sourcePath = resolve(source), destinationPath = resolve(destination), parent = dirname(sourcePath)
  const sourceName = basename(sourcePath), destinationName = basename(destinationPath)
  if (dirname(destinationPath) !== parent || sourcePath === destinationPath || !sourceName || !destinationName) {
    throw new Error('Evidence publication requires distinct names in one parent directory')
  }
  const parentStat = lstatSync(parent)
  if (!parentStat.isDirectory() || parentStat.isSymbolicLink() || (parentStat.mode & 0o077) !== 0
    || parentStat.uid !== process.getuid?.() || realpathSync.native(parent) !== parent) {
    throw new Error('Evidence publication parent must be private and canonical')
  }

  const parentFd = openSync(parent, constants.O_RDONLY | constants.O_DIRECTORY | constants.O_NOFOLLOW)
  try {
    const pinnedParent = fstatSync(parentFd)
    if (!pinnedParent.isDirectory() || pinnedParent.dev !== parentStat.dev || pinnedParent.ino !== parentStat.ino
      || pinnedParent.uid !== process.getuid?.()) throw new Error('Evidence publication parent changed')
    const packageEntry = fileURLToPath(import.meta.resolve('@ncc/runawayboar'))
    const helper = resolve(dirname(packageEntry), '../native/renameat2')
    const result = spawnSync(helper, [sourceName, destinationName], {
      cwd: parent,
      env: { PATH: '/usr/bin:/bin', LANG: 'C.UTF-8' },
      stdio: ['ignore', 'ignore', 'ignore', parentFd],
      timeout: 5_000,
      windowsHide: true,
    })
    if (result.error || result.signal || result.status === null) throw new Error('Atomic evidence publication helper failed')
    if (result.status === 17) throw new Error('Evidence destination already exists')
    if (result.status !== 0) throw new Error('Atomic evidence publication failed')
  } finally { closeSync(parentFd) }
}
