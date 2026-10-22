import { parseArgs } from 'node:util'
import {
  copyFileSync,
  existsSync,
  lstatSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  renameSync,
  rmSync,
  chmodSync,
  writeFileSync
} from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import {
  localManifest,
  localChildPath,
  localDigest
} from '../src/desktop/local.js'

const { values } = parseArgs({
  options: {
    manifest: { type: 'string' },
    source: { type: 'string' },
    platform: { type: 'string' }
  }
})
const manifestPath = resolve(values.manifest!),
  source = resolve(values.source ?? dirname(manifestPath))
const manifest = localManifest.parse(
  JSON.parse(readFileSync(manifestPath, 'utf8'))
)
const platform = values.platform ?? process.platform + '-' + process.arch
if (!['win32-x64', 'darwin-arm64', 'darwin-x64'].includes(platform))
  throw new Error('Specify one supported native platform')
const item = manifest.platforms[platform as keyof typeof manifest.platforms]
if (!item)
  throw new Error('Local kit has no image for the requested architecture')
if (platform.startsWith('darwin')) {
  if (
    !item.tools.some((tool) => tool.path === 'lima/bin/limactl') ||
    !item.minimumMacOS
  )
    throw new Error(
      'Lima binary and its minimum macOS version must be recorded'
    )
  const provenance = join(source, 'lima-materials.json')
  if (existsSync(provenance)) {
    const lima = JSON.parse(readFileSync(provenance, 'utf8'))
    if (lima.minimumMacOS !== item.minimumMacOS || lima.platform !== platform)
      throw new Error(
        'Declared Lima compatibility differs from the material provenance'
      )
  }
}
if (
  item.image.format !==
  (platform.startsWith('win32') ? 'wsl-rootfs-tar-gz' : 'qcow2')
)
  throw new Error('Incorrect image format for the platform')
const target = resolve('.runtime/desktop-local'),
  temporary = target + '.staging'
if (existsSync(temporary))
  throw new Error(
    'Inspect the previous local-kit staging directory before retrying'
  )
mkdirSync(temporary, { recursive: true, mode: 0o700 })
try {
  for (const entry of [item.image, ...item.tools]) {
    const input = localChildPath(source, entry.path)
    if (!existsSync(input) && entry === item.image && item.image.url) continue
    if (
      (await localDigest(input)) !== entry.sha256 ||
      (entry === item.image && lstatSync(input).size !== item.image.size)
    )
      throw new Error('Local material digest or size mismatch: ' + entry.path)
    const output = localChildPath(temporary, entry.path)
    mkdirSync(dirname(output), { recursive: true, mode: 0o755 })
    copyFileSync(input, output)
    chmodSync(output, lstatSync(input).mode & 0o111 ? 0o755 : 0o644)
  }
  writeFileSync(
    join(temporary, 'manifest.json'),
    JSON.stringify({ ...manifest, platforms: { [platform]: item } }, null, 2) +
      '\n',
    { mode: 0o644 }
  )
  writeFileSync(
    join(temporary, '.ncc-local-kit'),
    'ncc-generated-local-kit/1\n',
    { mode: 0o600 }
  )
  if (existsSync(target)) {
    if (
      readdirSync(target).length &&
      (!existsSync(join(target, '.ncc-local-kit')) ||
        readFileSync(join(target, '.ncc-local-kit'), 'utf8') !==
          'ncc-generated-local-kit/1\n')
    )
      throw new Error('Refusing to replace an unrecognized local-kit directory')
    rmSync(target, { recursive: true })
  }
  renameSync(temporary, target)
  console.log('Verified local kit staged for ' + platform + ': ' + target)
} catch (error) {
  rmSync(temporary, { recursive: true, force: true })
  throw error
}
