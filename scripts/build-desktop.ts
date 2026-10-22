import { build } from 'esbuild'
import { createHash } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import {
  readFileSync,
  writeFileSync,
  mkdirSync,
  copyFileSync,
  existsSync,
  statSync
} from 'node:fs'
import { join } from 'node:path'
import { deflateSync, gunzipSync } from 'node:zlib'
import { parseAllDocuments } from 'yaml'
import { renderReport, type SecurityReport } from '../src/report/report.js'
import {
  localManifest,
  localChildPath,
  localDigest
} from '../src/desktop/local.js'

const releaseTag = process.env.TIANPENG_RELEASE_TAG ?? null
if (releaseTag && !/^v\d+\.\d+\.\d+-desktop\.\d+$/.test(releaseTag))
  throw new Error('Invalid desktop release tag')
const sourceInputs = [
  'package.json',
  'pnpm-lock.yaml',
  'pnpm-workspace.yaml',
  'tsconfig.json',
  'tsconfig.build.json',
  'src',
  'scripts',
  'tests',
  'policies',
  'configs',
  'web',
  'deploy',
  '.github/workflows/desktop-preview.yml'
]
const git = (args: string[]) =>
  execFileSync('git', args, { encoding: 'utf8' }).trim()
const sourceCommit = git(['rev-parse', 'HEAD'])
const dirty = Boolean(
  git(['status', '--porcelain', '--untracked-files=all', '--', ...sourceInputs])
)
if (
  releaseTag &&
  (dirty || git(['rev-parse', `${releaseTag}^{commit}`]) !== sourceCommit)
)
  throw new Error('A release build requires a clean checkout of its exact tag')
const sourceFiles = execFileSync(
  'git',
  [
    'ls-files',
    '-z',
    '--cached',
    '--others',
    '--exclude-standard',
    '--',
    ...sourceInputs
  ],
  { encoding: 'utf8' }
)
  .split('\0')
  .filter((path) => path && existsSync(path))
const source = {
  commit: sourceCommit,
  releaseTag,
  dirty,
  sha256: Object.fromEntries(
    sourceFiles.map((path) => [
      path,
      createHash('sha256').update(readFileSync(path)).digest('hex')
    ])
  )
}
let localMaterials:
  | {
      platform: string
      buildId: string
      inputManifestSha256: string
      imageSha256: string
      guestSourceArchiveSha256: string
    }
  | undefined
const localManifestPath = '.runtime/desktop-local/manifest.json'
if (releaseTag) {
  const bytes = readFileSync(localManifestPath)
  const material = localManifest.parse(JSON.parse(bytes.toString('utf8')))
  const platform = process.platform + '-' + process.arch
  const entries = Object.entries(material.platforms)
  const item =
    entries.length === 1 && entries[0]![0] === platform
      ? entries[0]![1]
      : undefined
  if (!item)
    throw new Error(
      'A complete native local kit is required for release builds'
    )
  for (const file of [item.image, ...item.tools]) {
    const path = localChildPath('.runtime/desktop-local', file.path)
    if (
      !existsSync(path) ||
      (await localDigest(path)) !== file.sha256 ||
      (file === item.image && statSync(path).size !== item.image.size)
    )
      throw new Error(
        'Offline release material is missing or changed: ' + file.path
      )
  }
  const guestSource = JSON.parse(
    readFileSync('deploy/desktop/guest-source.json', 'utf8')
  ) as {
    sourceArchiveSha256: string
    files: Record<string, string>
    runtimePackage: Record<string, unknown>
    runtimeLockSha256: string
  }
  const guestInputs = execFileSync(
    'git',
    [
      'ls-files',
      '-z',
      '--',
      'src',
      'deploy/service',
      'deploy/desktop/guest',
      'deploy/strict',
      'policies',
      'configs',
      'vendor',
      'scripts/build-native-rename.mjs',
      'scripts/parse-document.py',
      'tsconfig.build.json',
      'tsconfig.json',
      'pnpm-workspace.yaml'
    ],
    { encoding: 'utf8' }
  )
    .split('\0')
    .filter(
      (path) =>
        path &&
        !path.startsWith('src/desktop/') &&
        path !== 'src/report/ui-assets.ts' &&
        !path.endsWith('.md')
    )
  if (
    guestInputs.sort().join('\0') !==
      Object.keys(guestSource.files).sort().join('\0') ||
    guestInputs.some(
      (path) =>
        createHash('sha256').update(readFileSync(path)).digest('hex') !==
        guestSource.files[path]
    )
  )
    throw new Error(
      'The sealed guest source differs; rebuild and reverify the guest materials'
    )
  const currentPackage = JSON.parse(
    readFileSync('package.json', 'utf8')
  ) as Record<string, unknown>
  if (
    Object.entries(guestSource.runtimePackage).some(
      ([key, value]) =>
        JSON.stringify(currentPackage[key]) !== JSON.stringify(value)
    )
  )
    throw new Error(
      'The sealed guest runtime dependencies or toolchain metadata changed'
    )
  const lockDocuments = parseAllDocuments(
    readFileSync('pnpm-lock.yaml', 'utf8')
  )
  if (lockDocuments.some((document) => document.errors.length))
    throw new Error('Invalid lockfile YAML')
  const locks = lockDocuments.map((document) => document.toJS())
  // Only root dev references may differ; every resolved package/snapshot stays bound.
  for (const lock of locks) delete lock.importers?.['.']?.devDependencies
  const ordered = (value: unknown): unknown =>
    Array.isArray(value)
      ? value.map(ordered)
      : value && typeof value === 'object'
        ? Object.fromEntries(
            Object.entries(value)
              .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
              .map(([key, child]) => [key, ordered(child)])
          )
        : value
  if (
    createHash('sha256')
      .update(JSON.stringify(ordered(locks)))
      .digest('hex') !== guestSource.runtimeLockSha256
  )
    throw new Error(
      'The sealed guest resolved dependency graph changed; rebuild and reverify its materials'
    )
  if (!item.tools.some((tool) => tool.path === 'image-provenance.json'))
    throw new Error(
      'Guest source provenance must be included in the sealed local kit'
    )
  const provenance = JSON.parse(
    readFileSync(
      localChildPath('.runtime/desktop-local', 'image-provenance.json'),
      'utf8'
    )
  ) as {
    build: { sourceArchiveSha256: string }
  }
  if (provenance.build.sourceArchiveSha256 !== guestSource.sourceArchiveSha256)
    throw new Error(
      'The sealed guest source archive does not match the verified input record'
    )
  localMaterials = {
    platform,
    buildId: item.buildId,
    inputManifestSha256: createHash('sha256').update(bytes).digest('hex'),
    imageSha256: item.image.sha256,
    guestSourceArchiveSha256: guestSource.sourceArchiveSha256
  }
}

const directory = '.runtime/desktop-app'
mkdirSync(directory, { recursive: true, mode: 0o700 })
await build({
  entryPoints: ['src/desktop/main.ts'],
  outfile: join(directory, 'main.mjs'),
  platform: 'node',
  format: 'esm',
  target: 'node24',
  bundle: true,
  // Bundled CommonJS dependencies still need Node built-ins in the ESM main.
  banner: {
    js: "import { createRequire as createDesktopRequire } from 'node:module'; const require = createDesktopRequire(import.meta.url);"
  },
  external: ['electron'],
  sourcemap: true,
  legalComments: 'eof'
})
await build({
  entryPoints: ['src/desktop/preload.ts'],
  outfile: join(directory, 'preload.cjs'),
  platform: 'node',
  format: 'cjs',
  target: 'node24',
  bundle: true,
  external: ['electron'],
  legalComments: 'eof'
})
const exampleManifest = JSON.parse(
  readFileSync('deploy/desktop/example-report.manifest.json', 'utf8')
) as { gzipSha256: string; jsonSha256: string }
const exampleGzip = readFileSync('deploy/desktop/example-report.json.gz')
if (
  createHash('sha256').update(exampleGzip).digest('hex') !==
  exampleManifest.gzipSha256
)
  throw new Error('Frozen example archive digest mismatch')
const exampleJson = gunzipSync(exampleGzip, { maxOutputLength: 32 * 1024 ** 2 })
if (
  createHash('sha256').update(exampleJson).digest('hex') !==
  exampleManifest.jsonSha256
)
  throw new Error('Frozen example content digest mismatch')
const sample = JSON.parse(exampleJson.toString('utf8')) as SecurityReport
mkdirSync('.runtime/desktop-local', { recursive: true, mode: 0o700 })
writeFileSync(
  join(directory, 'index.html'),
  renderReport(sample, { online: true, modelLabel: '示例归档' }).replace(
    "connect-src 'self'",
    "connect-src 'none'"
  )
)
writeFileSync(
  join(directory, 'example.html'),
  renderReport(sample, { modelLabel: '示例归档' }).replace(
    "connect-src 'self'",
    "connect-src 'none'"
  )
)
const metadata = JSON.parse(readFileSync('package.json', 'utf8')) as {
  version: string
}
const version = releaseTag ? releaseTag.slice(1) : metadata.version
writeFileSync(
  join(directory, 'package.json'),
  JSON.stringify(
    {
      name: 'tianpeng-desktop',
      productName: '天蓬巡迹',
      version,
      description: '智能体安全防护与行为溯源平台',
      main: 'main.mjs',
      author: 'NCC在逃野猪',
      license: 'UNLICENSED',
      private: true,
      dependencies: {}
    },
    null,
    2
  )
)
copyFileSync('deploy/desktop/NOTICE.md', join(directory, 'NOTICE.md'))
// A code-drawn application mark; no downloaded image or new design system.
function crc32(bytes: Buffer) {
  let crc = 0xffffffff
  for (const byte of bytes) {
    crc ^= byte
    for (let bit = 0; bit < 8; bit++)
      crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0)
  }
  return (crc ^ 0xffffffff) >>> 0
}
function chunk(kind: string, bytes: Buffer) {
  const name = Buffer.from(kind),
    size = Buffer.alloc(4),
    crc = Buffer.alloc(4)
  size.writeUInt32BE(bytes.length)
  crc.writeUInt32BE(crc32(Buffer.concat([name, bytes])))
  return Buffer.concat([size, name, bytes, crc])
}
function iconPng(width: number): Buffer {
  const scale = width / 512,
    rgba = Buffer.alloc((width * 4 + 1) * width)
  for (let y = 0; y < width; y++)
    for (let x = 0; x < width; x++) {
      const offset = y * (width * 4 + 1) + 1 + x * 4,
        xAt = x / scale,
        yAt = y / scale,
        r = Math.hypot(xAt - 255.5, yAt - 255.5)
      const line =
        (r > 164 && r < 185) ||
        (Math.abs(xAt - 255.5) < 12 && yAt > 166 && yAt < 346) ||
        (Math.abs(yAt - 176) < 12 && xAt > 190 && xAt < 322)
      rgba.set(
        line ? [18, 204, 216, 255] : [19, 25, 28, r < 245 ? 255 : 0],
        offset
      )
    }
  const ihdr = Buffer.alloc(13)
  ihdr.writeUInt32BE(width, 0)
  ihdr.writeUInt32BE(width, 4)
  ihdr[8] = 8
  ihdr[9] = 6
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(rgba)),
    chunk('IEND', Buffer.alloc(0))
  ])
}
const png = iconPng(512),
  windowsPng = iconPng(256)
writeFileSync(join(directory, 'icon.png'), png)
const ico = Buffer.alloc(22)
ico.writeUInt16LE(1, 2)
ico.writeUInt16LE(1, 4)
ico.writeUInt16LE(1, 10)
ico.writeUInt16LE(32, 12)
ico.writeUInt32LE(windowsPng.length, 14)
ico.writeUInt32LE(22, 18)
writeFileSync(join(directory, 'icon.ico'), Buffer.concat([ico, windowsPng]))
const icnsHead = Buffer.alloc(16)
icnsHead.write('icns', 0)
icnsHead.writeUInt32BE(16 + png.length, 4)
icnsHead.write('ic09', 8)
icnsHead.writeUInt32BE(8 + png.length, 12)
writeFileSync(join(directory, 'icon.icns'), Buffer.concat([icnsHead, png]))
const files = [
  'main.mjs',
  'preload.cjs',
  'index.html',
  'example.html',
  'icon.png',
  'package.json',
  'NOTICE.md'
]
writeFileSync(
  join(directory, 'build-manifest.json'),
  JSON.stringify(
    {
      schemaVersion: 1,
      version,
      source,
      ...(localMaterials ? { localMaterials } : {}),
      generatedAt: new Date().toISOString(),
      signed: false,
      notarized: false,
      files: Object.fromEntries(
        files.map((file) => [
          file,
          createHash('sha256')
            .update(readFileSync(join(directory, file)))
            .digest('hex')
        ])
      )
    },
    null,
    2
  ) + '\n'
)
console.log('Desktop application built at ' + directory)
