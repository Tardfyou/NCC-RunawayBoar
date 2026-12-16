import { execFile } from 'node:child_process'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { interpretationSchema, type Interpretation } from '../core/intent-interpretation.js'
import { packageDirectory } from '../ingress/document.js'

let active = 0

/** One isolated CPU inference per authenticated message. No provider, tools or conversation history. */
export async function interpretIntent(text: string, installation = packageDirectory()): Promise<Interpretation> {
  const assets = join(installation, '.runtime/intent-model')
  if (Buffer.byteLength(text) > 8192) return { state: 'too-long' }
  if (!existsSync(join(assets, 'model.onnx'))) return { state: 'unavailable' }
  if (active >= 2) return { state: 'busy' }
  active++
  try {
    return await new Promise<Interpretation>((resolve) => {
      const args = ['--unshare-all', '--unshare-user', '--die-with-parent', '--new-session', '--disable-userns',
        '--cap-drop', 'ALL', '--clearenv', '--ro-bind', '/usr', '/usr', '--symlink', 'usr/lib', '/lib',
        '--symlink', 'usr/lib64', '/lib64', '--proc', '/proc', '--dev', '/dev', '--tmpfs', '/tmp',
        '--setenv', 'OPENBLAS_NUM_THREADS', '1', '--setenv', 'RAYON_NUM_THREADS', '1',
        '--ro-bind', assets, '/model', '--ro-bind', join(installation, 'scripts/intent-model.py'), '/worker.py',
        '--chdir', '/', '--', '/usr/bin/python3', '-I', '-B', '/worker.py']
      const child = execFile('/usr/bin/bwrap', args, {
        cwd: '/', env: {}, timeout: 4000, killSignal: 'SIGKILL', maxBuffer: 4096, encoding: 'utf8'
      }, (error, stdout) => {
        if (error) return resolve({ state: error.killed ? 'timeout' : 'unavailable' })
        try { resolve(interpretationSchema.parse(JSON.parse(stdout))) }
        catch { resolve({ state: 'unavailable' }) }
      })
      child.stdin?.on('error', () => resolve({ state: 'unavailable' }))
      child.stdin?.end(JSON.stringify(text))
    })
  } catch { return { state: 'unavailable' } }
  finally { active-- }
}
