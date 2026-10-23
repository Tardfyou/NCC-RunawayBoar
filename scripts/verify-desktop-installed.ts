import { createHash, randomBytes } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { readFileSync, realpathSync, writeFileSync } from 'node:fs'
import { basename, join, resolve } from 'node:path'
import { parseArgs } from 'node:util'
import { localManifest, localChildPath } from '../src/desktop/local.js'
import {
  createNativePackageProfile,
  hashFile,
  verifyEmbeddedBuild,
  verifyNativeApplication
} from './verify-desktop-package.js'

const { values } = parseArgs({
  options: {
    app: { type: 'string' },
    installer: { type: 'string' },
    'source-checkout': { type: 'string' },
    'original-receipt': { type: 'string' },
    'release-tag': { type: 'string' },
    output: { type: 'string' }
  }
})
if (
  process.env.GITHUB_ACTIONS !== 'true' ||
  !['darwin', 'win32'].includes(process.platform) ||
  !values.app || !values.installer || !values['source-checkout'] ||
  !values['original-receipt'] || !values['release-tag'] || !values.output
) throw new Error('Native ephemeral CI, installed application, immutable source, original receipt and output are required')

const app = realpathSync.native(resolve(values.app)),
  installer = realpathSync.native(resolve(values.installer)),
  source = realpathSync.native(resolve(values['source-checkout'])),
  originalBytes = readFileSync(values['original-receipt']),
  original = JSON.parse(originalBytes.toString('utf8')),
  platform = process.platform + '-' + process.arch,
  resources = process.platform === 'darwin'
    ? join(app, 'Contents/Resources') : join(app, 'resources'),
  archive = join(resources, 'app.asar'),
  embedded = verifyEmbeddedBuild(archive, source, values['release-tag']),
  materialRoot = join(resources, 'local'),
  manifestBytes = readFileSync(join(materialRoot, 'manifest.json')),
  manifest = localManifest.parse(JSON.parse(manifestBytes.toString('utf8'))),
  material = manifest.platforms[platform as keyof typeof manifest.platforms],
  sha256 = (bytes: Buffer) => createHash('sha256').update(bytes).digest('hex')
if (
  original.platform !== platform || original.releaseTag !== values['release-tag'] ||
  original.sourceCommit !== embedded.sourceCommit ||
  original.asset !== basename(installer) ||
  original.sha256 !== await hashFile(installer) ||
  original.appAsarSha256 !== await hashFile(archive) ||
  original.localMaterials?.bundledManifestSha256 !== sha256(manifestBytes) ||
  !material || material.buildId !== original.buildId
) throw new Error('Installed application does not match its immutable published package receipt')
for (const item of [material.image, ...material.tools]) {
  if (await hashFile(localChildPath(materialRoot, item.path)) !== item.sha256)
    throw new Error('Installed offline material differs from the published package: ' + item.path)
}
let executable: string
if (process.platform === 'darwin') {
  execFileSync('/usr/bin/codesign', ['--verify', '--deep', '--strict', app])
  const name = execFileSync('/usr/libexec/PlistBuddy', [
    '-c', 'Print :CFBundleExecutable', join(app, 'Contents/Info.plist')
  ], { encoding: 'utf8' }).trim()
  if (!/^[A-Za-z0-9._-]+$/u.test(name) || name === '.' || name === '..')
    throw new Error('Invalid installed application executable')
  executable = join(app, 'Contents/MacOS', name)
} else executable = join(app, 'Tianpeng.exe')

// The published application is unchanged. Only its existing main inspector is
// enabled for this bounded API probe, in a fresh profile owned by this process.
// This is OS storage evidence, not a paired production credential lifecycle.
const profile = createNativePackageProfile(),
  sample = 'native-storage-probe:' + randomBytes(32).toString('hex'),
  encryptedPath = join(profile.userData, 'native-storage-probe.enc')
let completed = false
try {
  const expression = (phase: 'encrypt' | 'reopen') => `(async()=>{
    const require=process.getBuiltinModule('module').createRequire(process.execPath),
      {app,safeStorage}=require('electron'), fs=require('node:fs'), crypto=require('node:crypto'),
      expected=${JSON.stringify(sample)}, path=${JSON.stringify(encryptedPath)};
    if(process.platform!==${JSON.stringify(process.platform)}||process.arch!==${JSON.stringify(process.arch)})
      throw new Error('Installed process platform mismatch');
    if(!await safeStorage.isAsyncEncryptionAvailable())throw new Error('Native asynchronous OS storage unavailable');
    let ciphertext;
    if(${JSON.stringify(phase)}==='encrypt'){
      ciphertext=await safeStorage.encryptStringAsync(expected);
      if(!Buffer.isBuffer(ciphertext)||ciphertext.length===0||ciphertext.includes(Buffer.from(expected)))
        throw new Error('Native encrypted storage did not produce opaque bytes');
      fs.writeFileSync(path,ciphertext,{mode:0o600,flag:'wx',flush:true});
    }else ciphertext=fs.readFileSync(path);
    const decrypted=await safeStorage.decryptStringAsync(ciphertext);
    if(decrypted.result!==expected)throw new Error('Native storage round trip did not preserve the probe');
    return {pid:process.pid,platform:process.platform,architecture:process.arch,
      applicationVersion:app.getVersion(),encryptionAvailable:true,plaintextMatched:true,
      ciphertextContainsPlaintext:false,ciphertextBytes:ciphertext.length,
      ciphertextSha256:crypto.createHash('sha256').update(ciphertext).digest('hex'),
      shouldReEncrypt:decrypted.shouldReEncrypt};
  })()`
  const first = await verifyNativeApplication(executable, {
    profile,
    probe: async inspector => {
      const result = await inspector.evaluate(expression('encrypt')) as Record<string, unknown>
      writeFileSync(values.output! + '.encrypt.json', JSON.stringify(result, null, 2) + '\n', { flag: 'wx', mode: 0o600 })
      return result
    }
  })
  const second = await verifyNativeApplication(executable, {
    profile,
    probe: async inspector => {
      const result = await inspector.evaluate(expression('reopen')) as Record<string, unknown>
      writeFileSync(values.output! + '.reopen.json', JSON.stringify(result, null, 2) + '\n', { flag: 'wx', mode: 0o600 })
      return result
    }
  })
  if (
    !first.probe || !second.probe ||
    first.probe.pid === second.probe.pid ||
    first.probe.ciphertextSha256 !== second.probe.ciphertextSha256 ||
    first.probe.applicationVersion !== embedded.manifest.version ||
    second.probe.applicationVersion !== embedded.manifest.version ||
    await hashFile(archive) !== original.appAsarSha256
  ) throw new Error('Installed application reopen or unchanged archive binding failed')
  await profile.cleanup(async () => {})
  completed = true
  writeFileSync(values.output, JSON.stringify({
    schemaVersion: 1,
    recordedAt: new Date().toISOString(),
    controllerCommit: execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim(),
    sourceCommit: embedded.sourceCommit,
    releaseTag: values['release-tag'],
    platform,
    workflowRun: process.env.GITHUB_RUN_ID ?? null,
    publishedInstaller: { asset: original.asset, sha256: original.sha256 },
    originalPackageReceiptSha256: sha256(originalBytes),
    installedArchiveSha256: original.appAsarSha256,
    sourceInputsVerified: Object.keys(embedded.manifest.source.sha256).length,
    installedMaterialsVerified: 1 + material.tools.length,
    nativeSignatureReverified: process.platform === 'darwin',
    installedApplicationOpenedAndReopened: true,
    nativeStorage: {
      verificationScope: 'unchanged-installed-application-async-safeStorage-API-same-user-two-processes',
      provider: process.platform === 'win32' ? 'Windows DPAPI (Electron documented provider)' : 'macOS Keychain (Electron documented provider)',
      providerAttribution: 'https://www.electronjs.org/docs/latest/api/safe-storage#asynchronous-api',
      first: first.probe, reopen: second.probe,
      profileRemovedAfterConfirmedProcessExit: true,
      productionPairingCredentialLifecycleVerified: false,
      crossUserAccessVerified: false,
      crossVersionKeychainAccessVerified: false
    },
    first, second,
    remoteDebuggingAndMainInspectorUsedForTestOnly: true,
    realModelRequests: 0,
    humanApprovalRuns: 0,
    guestInitializationOrTaskExecutionVerified: false,
    formalProductAcceptancePassed: false
  }, null, 2) + '\n')
} finally {
  if (!completed)
    console.error('Failed native verification retained its isolated profile for inspection: ' + profile.directory)
}
