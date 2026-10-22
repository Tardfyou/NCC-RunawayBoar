import { build } from 'esbuild'
import { createHash } from 'node:crypto'
import { readFileSync, writeFileSync, mkdirSync, copyFileSync } from 'node:fs'
import { join } from 'node:path'
import { deflateSync, gunzipSync } from 'node:zlib'
import { renderReport, type SecurityReport } from '../src/report/report.js'

const directory = '.runtime/desktop-app'
mkdirSync(directory, { recursive: true, mode: 0o700 })
await build({
  entryPoints: ['src/desktop/main.ts'],
  outfile: join(directory, 'main.mjs'),
  platform: 'node',
  format: 'esm',
  target: 'node24',
  bundle: true,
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
writeFileSync(
  join(directory, 'package.json'),
  JSON.stringify({
    name: 'tianpeng-desktop',
    productName: '天蓬巡迹',
    version: metadata.version,
    description: '智能体安全防护与行为溯源平台',
    main: 'main.mjs',
    author: 'NCC在逃野猪',
    license: 'UNLICENSED',
    private: true,
    dependencies: {}
  })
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
      version: metadata.version,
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
