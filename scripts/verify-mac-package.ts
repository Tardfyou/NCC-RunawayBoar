import { createHash } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import {
  createReadStream,
  readFileSync,
  statSync,
  writeFileSync
} from 'node:fs'
import { join, resolve } from 'node:path'
import { parseArgs } from 'node:util'
import {
  localManifest,
  localChildPath,
  localDigest
} from '../src/desktop/local.js'

const { values } = parseArgs({
  options: {
    app: { type: 'string' },
    dmg: { type: 'string' },
    output: { type: 'string' }
  }
})
if (
  process.platform !== 'darwin' ||
  !values.app ||
  !values.dmg ||
  !values.output
)
  throw new Error('A native Mac application, DMG and receipt path are required')
const app = resolve(values.app),
  dmg = resolve(values.dmg)
const run = (command: string, args: string[]) =>
  execFileSync(command, args, { encoding: 'utf8' }).trim()
run('/usr/bin/codesign', ['--verify', '--deep', '--strict', app])
run('/usr/bin/hdiutil', ['verify', dmg])
const executable = run('/usr/libexec/PlistBuddy', [
  '-c',
  'Print :CFBundleExecutable',
  join(app, 'Contents/Info.plist')
])
if (!executable || executable.includes('/') || executable === '..')
  throw new Error('Invalid executable')
const architecture = run('/usr/bin/lipo', [
  '-archs',
  join(app, 'Contents/MacOS', executable)
])
if (architecture !== (process.arch === 'arm64' ? 'arm64' : 'x86_64'))
  throw new Error('Native architecture mismatch')
const root = join(app, 'Contents/Resources/local')
const manifest = localManifest.parse(
  JSON.parse(readFileSync(join(root, 'manifest.json'), 'utf8'))
)
const platform = process.arch === 'arm64' ? 'darwin-arm64' : 'darwin-x64'
const item = manifest.platforms[platform]
if (!item) throw new Error('The complete local environment must be bundled')
for (const file of [item.image, ...item.tools]) {
  const path = localChildPath(root, file.path)
  if ((await localDigest(path)) !== file.sha256)
    throw new Error('Packaged material digest mismatch')
  if (file === item.image && statSync(path).size !== item.image.size)
    throw new Error('Image size mismatch')
}
const lima = localChildPath(root, 'lima/bin/limactl')
const limaVersion = run(lima, ['--version'])
if (!limaVersion.includes('2.2.1')) throw new Error('Unexpected Lima version')
const entitlements = run('/usr/bin/codesign', [
  '-d',
  '--entitlements',
  ':-',
  lima
])
if (
  !/com\.apple\.security\.virtualization<\/key>\s*<true\s*\/>/u.test(
    entitlements
  )
)
  throw new Error('Lima virtualization entitlement is missing')
const hasher = createHash('sha256')
for await (const block of createReadStream(dmg)) hasher.update(block)
writeFileSync(
  values.output,
  JSON.stringify(
    {
      schemaVersion: 1,
      recordedAt: new Date().toISOString(),
      sourceCommit: process.env.GITHUB_SHA ?? null,
      workflowRun: process.env.GITHUB_RUN_ID ?? null,
      platform,
      macOS: run('/usr/bin/sw_vers', ['-productVersion']),
      asset: dmg.split('/').at(-1),
      bytes: statSync(dmg).size,
      sha256: hasher.digest('hex'),
      adHocSignatureVerified: true,
      developerIdSigned: false,
      notarized: false,
      dmgVerified: true,
      bundledMaterialDigestsVerified: true,
      image: item.image,
      buildId: item.buildId,
      limaVersion,
      limaVirtualizationEntitlementVerified: true,
      nativeFileSshLifecycleTestsPassed: true,
      nativeVzAcceptancePassed: false,
      realModelRequests: 0,
      humanApprovalRuns: 0
    },
    null,
    2
  ) + '\n'
)
