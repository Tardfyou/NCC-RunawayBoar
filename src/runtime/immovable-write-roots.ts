import { accessSync, constants, readFileSync, realpathSync, statSync } from 'node:fs'
import { dirname } from 'node:path'

export function assertUnprivilegedCurrentIdentity(status: string, uid = process.getuid?.(), gid = process.getgid?.()): void {
  if (uid === undefined || gid === undefined || uid === 0) {
    throw new Error('Immovable write roots require a non-root process with matching real, effective, saved, and filesystem identity')
  }

  for (const [name, expected] of [['Uid', uid], ['Gid', gid]] as const) {
    const values = new RegExp('^' + name + ':\\s+(.+)$', 'm').exec(status)?.[1]?.trim().split(/\s+/u)
    if (!values || values.length !== 4 || values.some(value => !/^\d+$/u.test(value) || Number(value) !== expected)) {
      throw new Error('Immovable write roots require matching real, effective, saved, and filesystem identity')
    }
  }

  for (const name of ['CapInh', 'CapPrm', 'CapEff', 'CapAmb']) {
    const value = new RegExp('^' + name + ':\\s+([0-9a-f]+)$', 'mi').exec(status)?.[1]
    if (!value || BigInt('0x' + value) !== 0n) throw new Error('Immovable write roots require no inheritable, permitted, effective, or ambient capabilities')
  }
}

/** Require task-visible trees to sit below ancestors the task identity cannot rename or chmod. */
export function assertImmovableTaskRoots(roots: readonly string[]): void {
  assertUnprivilegedCurrentIdentity(readFileSync('/proc/self/status', 'utf8'))
  const uid = process.getuid!()

  for (const root of new Set(roots)) {
    const canonical = realpathSync.native(root)
    let ancestor = dirname(canonical)
    for (;;) {
      const info = statSync(ancestor, { bigint: true })
      if (!info.isDirectory() || info.uid === BigInt(uid) || (info.mode & 0o022n) !== 0n) {
        throw new Error('Task filesystem root has an ancestor controlled by the task identity')
      }
      try {
        accessSync(ancestor, constants.W_OK)
        throw new Error('Task filesystem root has an ancestor writable by the task identity')
      } catch (error) {
        const code = (error as NodeJS.ErrnoException).code
        if (!['EACCES', 'EPERM'].includes(code ?? '')) throw error
      }
      if (ancestor === '/') break
      const parent = dirname(ancestor)
      if (parent === ancestor) throw new Error('Writable root ancestor chain is invalid')
      ancestor = parent
    }
  }
}
