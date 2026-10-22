import { spawn } from 'node:child_process'
import { closeSync, constants, fstatSync, openSync } from 'node:fs'
import { join } from 'node:path'
import { privateDirectory } from './store.js'

/** The kernel releases this lock even after SIGKILL; a leftover pathname grants no ownership. */
export async function acquireServiceLease(directory: string) {
  privateDirectory(directory)
  const path = join(directory, 'service.lock')
  const fd = openSync(
    path,
    constants.O_CREAT | constants.O_RDWR | constants.O_NOFOLLOW,
    0o600
  )
  try {
    const stat = fstatSync(fd)
    if (
      !stat.isFile() ||
      stat.nlink !== 1 ||
      stat.uid !== process.getuid?.() ||
      stat.mode & 0o077
    )
      throw new Error('Invalid service lock')
  } finally {
    closeSync(fd)
  }
  const child = spawn(
    '/usr/bin/flock',
    [
      '--exclusive',
      '--nonblock',
      path,
      '/bin/sh',
      '-c',
      'printf "locked\\n"; exec /usr/bin/cat >/dev/null'
    ],
    {
      stdio: ['pipe', 'pipe', 'ignore'],
      env: { PATH: '/usr/bin:/bin' }
    }
  )
  let released = false
  let onLost: (() => void) | undefined
  child.stdin.on('error', () => {})
  const lost = () => {
    if (!released) onLost?.()
  }
  child.on('close', lost)
  try {
    await new Promise<void>((resolve, reject) => {
      const timeout = setTimeout(() => {
        child.kill()
        reject(new Error('Service lease unavailable'))
      }, 3000)
      const fail = () => {
        clearTimeout(timeout)
        reject(new Error('This service directory already has an active owner'))
      }
      child.once('error', fail)
      child.once('close', fail)
      child.stdout.once('data', (bytes: Buffer) => {
        clearTimeout(timeout)
        child.removeListener('error', fail)
        child.removeListener('close', fail)
        if (bytes.toString() !== 'locked\n') {
          child.kill()
          reject(new Error('Invalid service lease receipt'))
        } else resolve()
      })
    })
  } catch (error) {
    child.stdin.end()
    throw error
  }
  return {
    onLost(callback: () => void) {
      onLost = callback
      if (child.exitCode !== null) callback()
    },
    async release() {
      if (released) return
      released = true
      if (child.exitCode !== null) return
      const ended = new Promise<void>((resolve) =>
        child.once('close', () => resolve())
      )
      child.stdin.end()
      await ended
    }
  }
}
