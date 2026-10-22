import { spawnSync } from 'node:child_process'
import { chmodSync, mkdirSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

if (process.platform !== 'linux' || !['x64', 'arm64'].includes(process.arch)) {
  throw new Error('Atomic evidence publication requires Linux x64 or arm64')
}

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const source = resolve(root, 'src/evidence/native/renameat2.c')
const output = resolve(root, 'dist/native/renameat2')
mkdirSync(dirname(output), { recursive: true, mode: 0o755 })
const compiler = process.env.CC || 'cc'
const result = spawnSync(compiler, [
  '-std=c11', '-O2', '-D_FORTIFY_SOURCE=2', '-fstack-protector-strong', '-fPIE', '-pie',
  '-Wall', '-Wextra', '-Werror', '-Wl,-z,relro,-z,now', source, '-o', output,
], { stdio: 'inherit', windowsHide: true })
if (result.error) throw result.error
if (result.status !== 0) throw new Error(`Native evidence helper build failed with status ${result.status}`)
chmodSync(output, 0o755)
