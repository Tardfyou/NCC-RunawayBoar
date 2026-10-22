#!/usr/bin/env node
import { spawnSync } from 'node:child_process'
import {
  constants,
  openSync,
  closeSync,
  fstatSync,
  lstatSync,
  realpathSync,
  mkdirSync,
  writeFileSync,
  chmodSync,
  chownSync,
  existsSync
} from 'node:fs'
import { randomBytes } from 'node:crypto'
import { z } from 'zod'
import { readHostFile } from '../runtime/profile.js'
import { systemId } from './identity.js'

const node = '/opt/ncc/runtime/bin/node',
  main = '/opt/ncc/app/dist/src/service/main.js'
const nonceDirectory = '/var/lib/ncc-local',
  noncePath = nonceDirectory + '/installation-id'
function root() {
  if (process.getuid?.() !== 0)
    throw new Error('Administrative local operation required')
}
function execute(executable: string, args: string[]) {
  const result = spawnSync(executable, args, {
    stdio: 'inherit',
    env: { PATH: '/usr/bin:/bin', LANG: 'C.UTF-8' },
    timeout: 90_000
  })
  if (result.status !== 0) throw new Error('Local service operation failed')
}
function trusted(path: string) {
  const stat = lstatSync(path)
  if (
    !stat.isFile() ||
    stat.uid !== 0 ||
    stat.nlink !== 1 ||
    stat.mode & 0o022 ||
    realpathSync.native(path) !== path
  )
    throw new Error('Untrusted local control record')
}
async function mainEntry() {
  const [operation, value, ...extra] = process.argv.slice(2)
  if (extra.length || (operation !== 'own' && value !== undefined))
    throw new Error('Invalid local control arguments')
  if (operation === 'relay') {
    await import('./stdio-relay.js')
    return
  }
  if (operation === 'identify') {
    trusted('/etc/ncc/desktop-image.json')
    const identity = z
      .object({
        buildId: z.uuid(),
        architecture: z.enum(['x64', 'arm64']),
        version: z.string().max(64)
      })
      .parse(
        JSON.parse(
          readHostFile('/etc/ncc/desktop-image.json', 65_536).toString('utf8')
        )
      )
    let installationId: string | null = null
    if (existsSync(noncePath)) {
      trusted(noncePath)
      installationId = z
        .uuid()
        .parse(readHostFile(noncePath, 64).toString('utf8').trim())
    }
    process.stdout.write(JSON.stringify({ ...identity, installationId }) + '\n')
    return
  }
  root()
  switch (operation) {
    case 'init': {
      const path = '/srv/ncc-control/model.key'
      const uid = systemId('user', 'ncc-agent'),
        gid = systemId('group', 'ncc-agent')
      if (!existsSync(path)) {
        writeFileSync(path, randomBytes(32).toString('hex'), {
          flag: 'wx',
          mode: 0o600,
          flush: true
        })
        chownSync(path, uid, gid)
      }
      const fd = openSync(
        path,
        constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK
      )
      try {
        const stat = fstatSync(fd)
        if (
          !stat.isFile() ||
          stat.nlink !== 1 ||
          stat.uid !== uid ||
          stat.mode & 0o077
        )
          throw new Error('Invalid initial credential')
      } finally {
        closeSync(fd)
      }
      return
    }
    case 'own': {
      const id = z.uuid().parse(value)
      if (!existsSync(nonceDirectory)) {
        mkdirSync(nonceDirectory, { mode: 0o755 })
        chmodSync(nonceDirectory, 0o755)
      }
      const directory = lstatSync(nonceDirectory)
      if (
        !directory.isDirectory() ||
        directory.uid !== 0 ||
        directory.mode & 0o022 ||
        realpathSync.native(nonceDirectory) !== nonceDirectory
      )
        throw new Error('Untrusted installation directory')
      if (!existsSync(noncePath))
        writeFileSync(noncePath, id + '\n', {
          flag: 'wx',
          mode: 0o644,
          flush: true
        })
      trusted(noncePath)
      if (readHostFile(noncePath, 64).toString('utf8').trim() !== id)
        throw new Error('Local guest belongs to another installation')
      chmodSync(noncePath, 0o644)
      return
    }
    case 'pair':
      execute('/usr/sbin/runuser', [
        '-u',
        'ncc-access',
        '--',
        node,
        main,
        '--pair',
        '--user',
        'owner',
        '--role',
        'operator'
      ])
      return
    case 'start':
      execute('/usr/bin/systemctl', [
        'start',
        'ncc-local-init.service',
        'ncc-access.service'
      ])
      return
    case 'stop':
      execute('/usr/bin/systemctl', ['stop', 'ncc-access.service'])
      execute('/usr/sbin/runuser', [
        '-u',
        'ncc-access',
        '--',
        node,
        main,
        '--cancel-queued'
      ])
      return
    default:
      throw new Error('Unknown local control operation')
  }
}
void mainEntry().catch(() => {
  process.stderr.write('Local environment operation refused.\n')
  process.exitCode = 1
})
