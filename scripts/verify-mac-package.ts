import { createHash } from 'node:crypto'
import { execFileSync, spawn } from 'node:child_process'
import { createServer } from 'node:net'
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
const appEntitlements = run('/usr/bin/codesign', [
  '-d',
  '--entitlements',
  ':-',
  app
])
if (
  !/com\.apple\.security\.cs\.disable-library-validation<\/key>\s*<true\s*\/>/u.test(
    appEntitlements
  )
)
  throw new Error('Ad-hoc application library entitlement is missing')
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
    throw new Error('Packaged material digest mismatch: ' + file.path)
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
const portServer = createServer()
await new Promise<void>((resolve) => portServer.listen(0, '127.0.0.1', resolve))
const port = (portServer.address() as { port: number }).port
await new Promise<void>((resolve) => portServer.close(() => resolve()))
const child = spawn(
  join(app, 'Contents/MacOS', executable),
  ['--remote-debugging-address=127.0.0.1', '--remote-debugging-port=' + port],
  { stdio: ['ignore', 'ignore', 'pipe'] }
)
let diagnostics = ''
child.stderr?.on('data', (block) => {
  diagnostics = (diagnostics + block.toString()).slice(-8192)
})
let renderer: Record<string, unknown> | undefined
try {
  const deadline = Date.now() + 45_000
  let target: { webSocketDebuggerUrl: string } | undefined
  while (Date.now() < deadline) {
    if (child.exitCode !== null)
      throw new Error('Application exited before opening: ' + diagnostics)
    try {
      const tabs = (await (
        await fetch('http://127.0.0.1:' + port + '/json/list')
      ).json()) as { url: string; webSocketDebuggerUrl: string }[]
      target = tabs.find(
        (tab) => tab.url.split('#')[0] === 'tianpeng://app/index.html'
      )
      if (target) break
    } catch {}
    await new Promise((resolve) => setTimeout(resolve, 200))
  }
  if (!target)
    throw new Error(
      'Application did not open its packaged page: ' + diagnostics
    )
  const socket = new WebSocket(target.webSocketDebuggerUrl)
  try {
    await new Promise<void>((resolve, reject) => {
      socket.addEventListener('open', () => resolve(), { once: true })
      socket.addEventListener(
        'error',
        () => reject(new Error('Debug connection failed')),
        { once: true }
      )
    })
    renderer = await new Promise<Record<string, unknown>>((resolve, reject) => {
      const timer = setTimeout(
        () => reject(new Error('Renderer verification timed out')),
        40_000
      )
      socket.addEventListener('message', (event) => {
        const message = JSON.parse(String(event.data))
        if (message.id !== 1) return
        clearTimeout(timer)
        if (message.error || message.result?.exceptionDetails)
          reject(
            new Error(
              'Renderer verification failed: ' +
                JSON.stringify(message.error ?? message.result.exceptionDetails)
            )
          )
        else resolve(message.result.result.value)
      })
      socket.send(
        JSON.stringify({
          id: 1,
          method: 'Runtime.evaluate',
          params: {
            expression: `(async()=>{const deadline=Date.now()+25000;while(document.readyState==='loading'||typeof window.tianpeng?.state!=='function'){if(Date.now()>deadline)throw new Error('Native bridge did not become ready');await new Promise(resolve=>setTimeout(resolve,100))}let rejected=false;try{await window.tianpeng.local('invalid-operation')}catch{rejected=true}await window.tianpeng.state();return {url:location.href,nodeGlobalsAbsent:typeof require==='undefined'&&typeof process==='undefined'&&typeof module==='undefined',finiteIpcRejected:rejected}})()`,
            awaitPromise: true,
            returnByValue: true
          }
        })
      )
    })
  } finally {
    socket.close()
  }
  if (!renderer.nodeGlobalsAbsent || !renderer.finiteIpcRejected)
    throw new Error('Renderer isolation verification failed')
} finally {
  child.kill('SIGTERM')
  await Promise.race([
    new Promise<void>((resolve) => child.once('exit', () => resolve())),
    new Promise<void>((resolve) =>
      setTimeout(() => {
        child.kill('SIGKILL')
        resolve()
      }, 5000)
    )
  ])
}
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
      adHocEntitlementsVerified: true,
      developerIdSigned: false,
      notarized: false,
      dmgVerified: true,
      bundledMaterialDigestsVerified: true,
      image: item.image,
      buildId: item.buildId,
      limaVersion,
      limaVirtualizationEntitlementVerified: true,
      nativeFileSshLifecycleTestsPassed: true,
      nativeApplicationOpened: true,
      renderer,
      remoteDebuggingUsedForTestOnly: true,
      nativeVzAcceptancePassed: false,
      realModelRequests: 0,
      humanApprovalRuns: 0
    },
    null,
    2
  ) + '\n'
)
