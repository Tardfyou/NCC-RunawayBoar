import { createHash } from 'node:crypto'
import { execFileSync, spawn, spawnSync } from 'node:child_process'
import { createServer } from 'node:net'
import {
  closeSync,
  createReadStream,
  fstatSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  openSync,
  readFileSync,
  readSync,
  realpathSync,
  rmSync,
  statSync,
  writeFileSync
} from 'node:fs'
import { tmpdir, release } from 'node:os'
import { basename, join, resolve } from 'node:path'
import { rm } from 'node:fs/promises'
import { setTimeout as delay } from 'node:timers/promises'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'
import { extractFile, listPackage, statFile, uncache } from '@electron/asar'
import { parse as parseYaml } from 'yaml'
import { z } from 'zod'
import {
  localManifest,
  localChildPath,
  localDigest
} from '../src/desktop/local.js'

// Keep this inventory equal to build-desktop.ts; compare its complete Git file
// list with the archive, rather than trusting a partial artifact declaration.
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
  '.github/workflows/desktop-preview.yml',
  '.github/workflows/desktop-installed.yml'
]
const packagedFiles = [
  'main.mjs',
  'preload.cjs',
  'index.html',
  'example.html',
  'icon.png',
  'package.json',
  'NOTICE.md'
] as const
const digest = z.string().regex(/^[a-f0-9]{64}$/u)
const repositoryPath = z
  .string()
  .min(1)
  .refine(
    (path) =>
      !path.startsWith('/') &&
      !/[\\:\0]/u.test(path) &&
      path
        .split('/')
        .every((part) => part !== '' && part !== '.' && part !== '..')
  )
const embeddedManifest = z.strictObject({
  schemaVersion: z.literal(1),
  version: z.string().min(1).max(128),
  generatedAt: z.iso.datetime(),
  signed: z.boolean(),
  notarized: z.boolean(),
  files: z.record(z.enum(packagedFiles), digest),
  source: z.strictObject({
    commit: z.string().regex(/^[a-f0-9]{40}$/u),
    releaseTag: z.string().min(1).max(128).nullable(),
    dirty: z.literal(false),
    sha256: z.record(repositoryPath, digest)
  }),
  localMaterials: z.strictObject({
    platform: z.enum(['win32-x64', 'darwin-x64', 'darwin-arm64']),
    buildId: z.uuid(),
    inputManifestSha256: digest,
    imageSha256: digest,
    guestSourceArchiveSha256: digest
  })
})
const sha256 = (bytes: Buffer) =>
  createHash('sha256').update(bytes).digest('hex')
const git = (directory: string, args: string[]) =>
  execFileSync('git', args, { cwd: directory, encoding: 'utf8' }).trim()
function ordinaryPath(path: string) {
  const absolute = resolve(path),
    stat = lstatSync(absolute, { bigint: true })
  if (
    !stat.isFile() ||
    stat.nlink !== 1n ||
    realpathSync.native(absolute) !== absolute
  )
    throw new Error(
      'Package input must be an ordinary file without aliases: ' + path
    )
  return stat
}
function sameFile(
  before: ReturnType<typeof ordinaryPath>,
  after: ReturnType<typeof ordinaryPath>
) {
  return (
    before.dev === after.dev &&
    before.ino === after.ino &&
    before.size === after.size &&
    before.mtimeNs === after.mtimeNs &&
    before.ctimeNs === after.ctimeNs &&
    before.mode === after.mode
  )
}

/** External notices are checked by the current package gate, independently of
 * the legacy embedded manifest format used to inspect already released builds.
 */
export function verifyLicenseResources(
  resourcesDirectory: string,
  checkoutDirectory = process.cwd()
) {
  const checkout = resolve(checkoutDirectory),
    // pnpm's package-directory symlink is intentional. Notice files inside the
    // resolved installed package and the output resources must have no aliases.
    electronRoot = realpathSync.native(join(checkout, 'node_modules/electron')),
    expectedVersion = JSON.parse(readFileSync(join(checkout, 'package.json'), 'utf8'))
      .devDependencies?.electron,
    packageVersion = JSON.parse(readFileSync(join(electronRoot, 'package.json'), 'utf8')).version,
    builderVersion = parseYaml(readFileSync(join(checkout, 'deploy/desktop/electron-builder.yml'), 'utf8'))
      ?.electronVersion,
    versionPath = join(electronRoot, 'dist/version'),
    beforeVersion = ordinaryPath(versionPath),
    distVersion = readFileSync(versionPath, 'utf8').trim()
  if (
    typeof expectedVersion !== 'string' ||
    !/^\d+\.\d+\.\d+$/u.test(expectedVersion) ||
    packageVersion !== expectedVersion ||
    builderVersion !== expectedVersion ||
    distVersion !== expectedVersion ||
    !sameFile(beforeVersion, ordinaryPath(versionPath))
  )
    throw new Error('Electron notice source version does not match the frozen package and builder')
  const files = Object.fromEntries(
    ['LICENSE', 'LICENSES.chromium.html'].map((name) => {
      const source = join(electronRoot, 'dist', name),
        packaged = join(resolve(resourcesDirectory), 'licenses/electron', name),
        beforeSource = ordinaryPath(source),
        beforePackaged = ordinaryPath(packaged),
        sourceBytes = readFileSync(source),
        packagedBytes = readFileSync(packaged)
      if (
        !sourceBytes.length ||
        !sourceBytes.equals(packagedBytes) ||
        !sameFile(beforeSource, ordinaryPath(source)) ||
        !sameFile(beforePackaged, ordinaryPath(packaged))
      )
        throw new Error('Electron license resource digest mismatch: ' + name)
      return ['licenses/electron/' + name, { bytes: packagedBytes.length, sha256: sha256(packagedBytes) }]
    })
  )
  return { electronVersion: distVersion, files }
}

/** Importing this gate does not execute the CLI or launch an application. */
export function verifyEmbeddedBuild(
  archive: string,
  checkoutDirectory = process.cwd(),
  expectedReleaseTag = process.env.TIANPENG_RELEASE_TAG
) {
  archive = resolve(archive)
  const before = ordinaryPath(archive)
  uncache(archive)
  const bytes = (name: string) => {
    const entry = statFile(archive, name, false)
    if ('link' in entry || 'files' in entry || entry.unpacked)
      throw new Error(
        'Embedded application files must be packed regular files: ' + name
      )
    return extractFile(archive, name, false)
  }
  try {
    const manifestBytes = bytes('build-manifest.json')
    const manifest = embeddedManifest.parse(
      JSON.parse(manifestBytes.toString('utf8'))
    )
    const expected = [...packagedFiles, 'build-manifest.json'].sort()
    const actual = listPackage(archive, { isPack: false })
      .map((name) => name.replaceAll('\\', '/').replace(/^\//u, ''))
      .filter((name) => !('files' in statFile(archive, name, false)))
      .sort()
    if (JSON.stringify(actual) !== JSON.stringify(expected))
      throw new Error('Embedded application file inventory mismatch')
    for (const name of packagedFiles)
      if (sha256(bytes(name)) !== manifest.files[name])
        throw new Error('Embedded application file digest mismatch: ' + name)
    const metadata = JSON.parse(bytes('package.json').toString('utf8'))
    if (
      metadata.name !== 'tianpeng-desktop' ||
      metadata.main !== 'main.mjs' ||
      metadata.version !== manifest.version
    )
      throw new Error('Embedded application metadata mismatch')
    const sourceCommit = git(checkoutDirectory, ['rev-parse', 'HEAD'])
    if (manifest.source.commit !== sourceCommit)
      throw new Error(
        'Embedded source commit does not match the actual checkout'
      )
    if (
      expectedReleaseTag !== undefined &&
      manifest.source.releaseTag !== expectedReleaseTag
    )
      throw new Error(
        'Embedded release tag does not match TIANPENG_RELEASE_TAG'
      )
    if (
      manifest.source.releaseTag !== null &&
      manifest.version !== manifest.source.releaseTag.replace(/^v/u, '')
    )
      throw new Error('Embedded version does not match its release tag')
    if (
      git(checkoutDirectory, [
        'status',
        '--porcelain',
        '--untracked-files=normal'
      ])
    )
      throw new Error('Native verification requires a clean checkout')
    const sourceFiles = execFileSync(
      'git',
      ['ls-files', '-z', '--', ...sourceInputs],
      {
        cwd: checkoutDirectory,
        encoding: 'utf8'
      }
    )
      .split('\0')
      .filter(Boolean)
      .sort()
    if (
      !sourceFiles.length ||
      JSON.stringify(Object.keys(manifest.source.sha256).sort()) !==
        JSON.stringify(sourceFiles)
    )
      throw new Error(
        'Embedded source input inventory is incomplete or different'
      )
    for (const required of [
      'package.json',
      'pnpm-lock.yaml',
      'scripts/build-desktop.ts',
      'src/desktop/main.ts',
      'src/desktop/preload.ts',
      'deploy/desktop/guest-source.json'
    ])
      if (!sourceFiles.includes(required))
        throw new Error('Required source input is absent: ' + required)
    for (const name of sourceFiles) {
      const path = localChildPath(
          resolve(checkoutDirectory),
          repositoryPath.parse(name)
        ),
        beforeSource = ordinaryPath(path)
      if (
        sha256(readFileSync(path)) !== manifest.source.sha256[name] ||
        !sameFile(beforeSource, ordinaryPath(path))
      )
        throw new Error(
          'Embedded source digest does not match checkout: ' + name
        )
    }
    const guestSource = z
      .object({ sourceArchiveSha256: digest })
      .parse(
        JSON.parse(
          readFileSync(
            join(checkoutDirectory, 'deploy/desktop/guest-source.json'),
            'utf8'
          )
        )
      )
    if (
      guestSource.sourceArchiveSha256 !==
      manifest.localMaterials.guestSourceArchiveSha256
    )
      throw new Error('Embedded guest source archive does not match checkout')
    if (
      git(checkoutDirectory, ['rev-parse', 'HEAD']) !== sourceCommit ||
      git(checkoutDirectory, [
        'status',
        '--porcelain',
        '--untracked-files=normal'
      ])
    )
      throw new Error('Checkout changed during embedded source verification')
    if (!sameFile(before, ordinaryPath(archive)))
      throw new Error('Application archive changed during verification')
    return {
      manifest,
      sourceCommit,
      embeddedManifestSha256: sha256(manifestBytes)
    }
  } finally {
    uncache(archive)
  }
}

/** Read fixed headers, never the entire multi-GiB installer. NSIS may use an x86 stub. */
export function inspectPe(path: string, requireX64 = false) {
  const before = ordinaryPath(path),
    fd = openSync(path, 'r')
  try {
    const dos = Buffer.alloc(64)
    if (
      readSync(fd, dos, 0, 64, 0) !== 64 ||
      dos.toString('ascii', 0, 2) !== 'MZ'
    )
      throw new Error('Invalid DOS/PE header')
    const offset = dos.readUInt32LE(60),
      header = Buffer.alloc(26)
    if (
      offset < 64 ||
      BigInt(offset + 26) > before.size ||
      readSync(fd, header, 0, 26, offset) !== 26 ||
      !header.subarray(0, 4).equals(Buffer.from([80, 69, 0, 0]))
    )
      throw new Error('Invalid PE signature or header location')
    const machine = header.readUInt16LE(4),
      sections = header.readUInt16LE(6),
      optionalSize = header.readUInt16LE(20),
      characteristics = header.readUInt16LE(22),
      magic = header.readUInt16LE(24)
    if (
      !sections ||
      sections > 96 ||
      optionalSize < 2 ||
      BigInt(offset + 24 + optionalSize) > before.size ||
      !(characteristics & 2) ||
      ![0x10b, 0x20b].includes(magic)
    )
      throw new Error('Invalid executable PE format')
    if (requireX64 && (machine !== 0x8664 || magic !== 0x20b))
      throw new Error('Application PE is not native x64')
    if (
      !sameFile(before, fstatSync(fd, { bigint: true })) ||
      !sameFile(before, ordinaryPath(path))
    )
      throw new Error('PE input changed during verification')
    return {
      machine,
      optionalHeaderMagic: magic,
      sections,
      x64: machine === 0x8664 && magic === 0x20b
    }
  } finally {
    closeSync(fd)
  }
}

export class Cdp {
  #id = 0
  #pending = new Map<
    number,
    {
      resolve: (value: any) => void
      reject: (error: Error) => void
      timer: ReturnType<typeof setTimeout>
    }
  >()
  private constructor(readonly socket: WebSocket) {
    socket.addEventListener('message', (event) => {
      let message: any
      try {
        message = JSON.parse(String(event.data))
      } catch {
        return
      }
      const pending = this.#pending.get(message.id)
      if (!pending) return
      this.#pending.delete(message.id)
      clearTimeout(pending.timer)
      message.error
        ? pending.reject(
            new Error('CDP request failed: ' + JSON.stringify(message.error))
          )
        : pending.resolve(message.result)
    })
    socket.addEventListener('close', () => this.#rejectPending())
    socket.addEventListener('error', () => this.#rejectPending())
  }
  static async connect(url: string, port: number) {
    const target = new URL(url)
    if (
      target.protocol !== 'ws:' ||
      target.hostname !== '127.0.0.1' ||
      target.port !== String(port) ||
      target.username ||
      target.password
    )
      throw new Error('Debug endpoint must be the test loopback port')
    const socket = new WebSocket(url)
    try {
      await new Promise<void>((accept, reject) => {
        const timer = setTimeout(
          () => reject(new Error('Debug connection timed out')),
          10_000
        )
        socket.addEventListener(
          'open',
          () => {
            clearTimeout(timer)
            accept()
          },
          { once: true }
        )
        socket.addEventListener(
          'error',
          () => {
            clearTimeout(timer)
            reject(new Error('Debug connection failed'))
          },
          { once: true }
        )
      })
      return new Cdp(socket)
    } catch (error) {
      socket.close()
      throw error
    }
  }
  #rejectPending() {
    for (const pending of this.#pending.values()) {
      clearTimeout(pending.timer)
      pending.reject(new Error('Debug connection closed'))
    }
    this.#pending.clear()
  }
  request(
    method: string,
    params: Record<string, unknown> = {},
    timeout = 40_000
  ): Promise<any> {
    return new Promise((accept, reject) => {
      const id = ++this.#id,
        timer = setTimeout(() => {
          this.#pending.delete(id)
          reject(new Error('CDP request timed out'))
        }, timeout)
      this.#pending.set(id, { resolve: accept, reject, timer })
      try {
        this.socket.send(JSON.stringify({ id, method, params }))
      } catch (error) {
        clearTimeout(timer)
        this.#pending.delete(id)
        reject(error)
      }
    })
  }
  async evaluate(expression: string) {
    const result = await this.request('Runtime.evaluate', {
      expression,
      awaitPromise: true,
      returnByValue: true
    })
    if (result.exceptionDetails)
      throw new Error(
        'Native runtime verification failed: ' +
          JSON.stringify(result.exceptionDetails)
      )
    return result.result.value as unknown
  }
  close() {
    this.#rejectPending()
    this.socket.close()
  }
}
async function freePort() {
  const server = createServer()
  await new Promise<void>((accept, reject) => {
    server.once('error', reject)
    server.listen(0, '127.0.0.1', accept)
  })
  const port = (server.address() as { port: number }).port
  await new Promise<void>((accept, reject) =>
    server.close((error) => (error ? reject(error) : accept()))
  )
  return port
}
const run = (executable: string, args: string[]) =>
  execFileSync(executable, args, { encoding: 'utf8' }).trim()
export async function hashFile(path: string) {
  const before = ordinaryPath(path),
    hash = createHash('sha256')
  for await (const block of createReadStream(path)) hash.update(block)
  if (!sameFile(before, ordinaryPath(path)))
    throw new Error('Package input changed during hashing')
  return hash.digest('hex')
}

export function createNativePackageProfile() {
  const parent = realpathSync.native(process.env.RUNNER_TEMP ?? tmpdir()),
    directory = realpathSync.native(
      mkdtempSync(join(parent, 'tianpeng-native-package-'))
    ),
    identity = lstatSync(directory, { bigint: true }),
    userData = join(directory, 'profile')
  mkdirSync(userData, { mode: 0o700 })
  return {
    directory,
    userData,
    async cleanup(
      stopOwnedChild: () => Promise<void>,
      validationFailure?: { error: unknown },
      preserve = false
    ) {
      try {
        await stopOwnedChild()
        for (let attempt = 0; ; attempt++) {
          try {
            const current = lstatSync(directory, { bigint: true })
            if (
              !current.isDirectory() ||
              current.isSymbolicLink() ||
              current.dev !== identity.dev ||
              current.ino !== identity.ino ||
              realpathSync.native(directory) !== directory
            )
              throw new Error(
                'Native test profile identity changed; directory was retained'
              )
            if (preserve) return
            await rm(directory, { recursive: true, force: false, maxRetries: 0 })
            return
          } catch (error) {
            const code = (error as NodeJS.ErrnoException).code
            if (code === 'ENOENT') return
            if ((code !== 'EPERM' && code !== 'EBUSY') || attempt >= 24)
              throw error
            await delay(100)
          }
        }
      } catch (cleanupError) {
        if (validationFailure)
          throw new AggregateError(
            [validationFailure.error, cleanupError],
            'Native application verification and isolated profile cleanup both failed'
          )
        throw cleanupError
      }
    }
  }
}

export async function verifyNativeApplication(
  executable: string,
  options?: {
    profile?: ReturnType<typeof createNativePackageProfile>
    probe?: (inspector: Cdp) => Promise<Record<string, unknown>>
  }
) {
  const profile = options?.profile ?? createNativePackageProfile(),
    userData = profile.userData,
    rendererPort = await freePort()
  let inspectorPort = await freePort()
  while (inspectorPort === rendererPort) inspectorPort = await freePort()
  const env = { ...process.env }
  delete env.ELECTRON_RUN_AS_NODE
  delete env.NODE_OPTIONS
  const child = spawn(
    executable,
    [
      '--user-data-dir=' + userData,
      '--remote-debugging-address=127.0.0.1',
      '--remote-debugging-port=' + rendererPort,
      '--inspect=127.0.0.1:' + inspectorPort
    ],
    { stdio: ['ignore', 'ignore', 'pipe'], env, windowsHide: true }
  )
  let diagnostics = '',
    spawnError: Error | undefined
  child.on('error', (error) => {
    spawnError = error
  })
  child.stderr?.on('data', (block) => {
    diagnostics = (diagnostics + block.toString()).slice(-8192)
  })
  let rendererCdp: Cdp | undefined,
    inspectorCdp: Cdp | undefined,
    validationFailure: { error: unknown } | undefined
  try {
    const endpoint = async (port: number, renderer: boolean) => {
      const deadline = Date.now() + 45_000
      while (Date.now() < deadline) {
        if (spawnError || child.exitCode !== null || child.signalCode !== null)
          throw new Error(
            'Application exited before opening: ' +
              (spawnError?.message ?? diagnostics)
          )
        try {
          const response = await fetch(`http://127.0.0.1:${port}/json/list`, {
            signal: AbortSignal.timeout(1500)
          })
          if (!response.ok) throw new Error('Debug endpoint unavailable')
          const targets = z
            .array(
              z.object({ url: z.string(), webSocketDebuggerUrl: z.string() })
            )
            .parse(await response.json())
          const target = renderer
            ? targets.find(
                (tab) => tab.url.split('#')[0] === 'tianpeng://app/index.html'
              )
            : targets[0]
          if (target) return target.webSocketDebuggerUrl
        } catch {}
        await new Promise((accept) => setTimeout(accept, 200))
      }
      throw new Error(
        'Native debug target did not become ready: ' + diagnostics
      )
    }
    rendererCdp = await Cdp.connect(
      await endpoint(rendererPort, true),
      rendererPort
    )
    let renderer: unknown,
      rendererContextRetries = 0
    const deadline = Date.now() + 60_000
    for (;;) {
      try {
        renderer = await rendererCdp.evaluate(`(async()=>{
          const deadline=Date.now()+25000;
          while(document.readyState==='loading'||typeof window.tianpeng?.state!=='function'){
            if(Date.now()>deadline)throw new Error('Native bridge did not become ready');
            await new Promise(resolve=>setTimeout(resolve,100));
          }
          let rejected=false;try{await window.tianpeng.local('invalid-operation')}catch{rejected=true}
          const state=await window.tianpeng.state();let cspBlocked=false;
          const listener=event=>{if(event.violatedDirective==='connect-src')cspBlocked=true};
          document.addEventListener('securitypolicyviolation',listener);
          try{await fetch('https://native-package-probe.invalid/blocked')}catch{}
          await new Promise(resolve=>setTimeout(resolve,50));document.removeEventListener('securitypolicyviolation',listener);
          return {url:location.href,nodeGlobalsAbsent:typeof require==='undefined'&&typeof process==='undefined'&&typeof module==='undefined',
            finiteIpcRejected:rejected,cspBlocked,freshProfileDisconnected:state.currentId===null&&
              state.connections.every(c=>c.state!=='connected')&&!state.connections.some(c=>c.kind==='ssh')&&state.local.state==='uninstalled'};
        })()`)
        break
      } catch (error) {
        if (
          Date.now() >= deadline ||
          !/Execution context was destroyed|Cannot find context/u.test(
            String(error)
          )
        )
          throw error
        rendererContextRetries++
        await new Promise((accept) => setTimeout(accept, 200))
      }
    }
    const checkedRenderer = z
      .object({
        url: z
          .string()
          .refine(
            (value) => value.split('#')[0] === 'tianpeng://app/index.html'
          ),
        nodeGlobalsAbsent: z.literal(true),
        finiteIpcRejected: z.literal(true),
        cspBlocked: z.literal(true),
        freshProfileDisconnected: z.literal(true)
      })
      .parse(renderer)
    inspectorCdp = await Cdp.connect(
      await endpoint(inspectorPort, false),
      inspectorPort
    )
    const native = z
      .object({
        userData: z.string(),
        windows: z
          .array(
            z.object({
              pid: z.number().int().positive(),
              url: z.string(),
              sandbox: z.literal(true),
              contextIsolation: z.literal(true),
              nodeIntegration: z.literal(false)
            })
          )
          .min(1),
        renderers: z
          .array(
            z.object({
              pid: z.number().int().positive(),
              type: z.string(),
              sandboxed: z.literal(true),
              integrityLevel: z.string().optional()
            })
          )
          .min(1),
        sandboxDisableSwitchAbsent: z.literal(true)
      })
      .parse(
        await inspectorCdp.evaluate(`(()=>{
      const electron=process.getBuiltinModule('module').createRequire(process.execPath)('electron');
      return {userData:electron.app.getPath('userData'),
        sandboxDisableSwitchAbsent:!process.argv.some(a=>a==='--no-sandbox'||a.startsWith('--disable-sandbox')||a==='--disable-setuid-sandbox'),
        windows:electron.BrowserWindow.getAllWindows().map(w=>{const p=w.webContents.getLastWebPreferences();return {
          pid:w.webContents.getOSProcessId(),url:w.webContents.getURL(),sandbox:p.sandbox,contextIsolation:p.contextIsolation,nodeIntegration:p.nodeIntegration}}),
        renderers:electron.app.getAppMetrics().filter(p=>p.type==='Tab'||p.type==='Renderer').map(p=>({
          pid:p.pid,type:p.type,sandboxed:p.sandboxed,...(p.integrityLevel?{integrityLevel:p.integrityLevel}:{})}))};
    })()`)
      )
    const actualProfile = realpathSync.native(native.userData),
      expectedProfile = realpathSync.native(userData)
    if (
      (process.platform === 'win32'
        ? actualProfile.toLowerCase() !== expectedProfile.toLowerCase()
        : actualProfile !== expectedProfile) ||
      native.windows.some(
        (window) =>
          window.url.split('#')[0] !== 'tianpeng://app/index.html' ||
          !native.renderers.some((renderer) => renderer.pid === window.pid)
      )
    )
      throw new Error(
        'Native application profile or renderer process binding mismatch'
      )
    const probe = options?.probe
      ? await options.probe(inspectorCdp)
      : undefined
    if (options?.profile) {
      // Persist OS encryption state through the application's actual quit path
      // before a second process reopens this explicitly retained test profile.
      await inspectorCdp.evaluate(`(()=>{
        const {app}=process.getBuiltinModule('module').createRequire(process.execPath)('electron');
        setTimeout(()=>app.quit(),100);return true;
      })()`)
      // Node's inspector may keep a process waiting for its debugger to detach.
      // Release both observers before waiting for the application's normal exit.
      inspectorCdp.close()
      inspectorCdp = undefined
      rendererCdp.close()
      rendererCdp = undefined
      const quitDeadline = Date.now() + 15_000
      while (child.exitCode === null && child.signalCode === null && Date.now() < quitDeadline)
        await delay(100)
      if (child.exitCode !== 0 || child.signalCode !== null)
        throw new Error(
          'Native application did not complete its normal quit path: ' +
          JSON.stringify({ exitCode: child.exitCode, signal: child.signalCode, diagnostics: diagnostics.slice(-2048) })
        )
    }
    return {
      renderer: checkedRenderer,
      rendererContextRetries,
      nativeSandbox: {
        userDataIsolated: true,
        sandboxDisableSwitchAbsent: true,
        windows: native.windows,
        renderers: native.renderers
      },
      ...(probe ? { probe } : {}),
      ...(options?.profile ? { normalApplicationQuitVerified: true } : {})
    }
  } catch (error) {
    validationFailure = { error }
    throw error
  } finally {
    await profile.cleanup(async () => {
      rendererCdp?.close()
      inspectorCdp?.close()
      if (child.pid && child.exitCode === null && child.signalCode === null) {
        if (process.platform === 'win32')
          spawnSync(
            join(
              process.env.SystemRoot ?? 'C:\\Windows',
              'System32',
              'taskkill.exe'
            ),
            ['/PID', String(child.pid), '/T', '/F'],
            {
              windowsHide: true,
              stdio: 'ignore',
              timeout: 5000
            }
          )
        else child.kill('SIGTERM')
        const waitForExit = (milliseconds: number) =>
          new Promise<boolean>((accept) => {
            const exited = () => {
              clearTimeout(timer)
              child.removeListener('exit', exited)
              accept(true)
            }
            const timer = setTimeout(() => {
              child.removeListener('exit', exited)
              accept(false)
            }, milliseconds)
            child.once('exit', exited)
            if (child.exitCode !== null || child.signalCode !== null) exited()
          })
        if (!(await waitForExit(5000))) {
          child.kill('SIGKILL')
          if (!(await waitForExit(2000)))
            throw new Error(
              'Native test application did not exit; isolated profile was retained'
            )
        }
      }
      if (child.pid && child.exitCode === null && child.signalCode === null)
        throw new Error(
          'Native test application is still running; isolated profile was retained'
        )
    }, validationFailure, options?.profile !== undefined)
  }
}

async function verifyDesktopPackage() {
  const { values } = parseArgs({
    options: {
      app: { type: 'string' },
      installer: { type: 'string' },
      output: { type: 'string' }
    }
  })
  if (
    !['darwin', 'win32'].includes(process.platform) ||
    !values.app ||
    !values.installer ||
    !values.output
  )
    throw new Error(
      'A native Windows/Mac application, installer and receipt path are required'
    )
  if (process.platform === 'win32' && process.arch !== 'x64')
    throw new Error('The Windows native verifier requires x64')
  const app = realpathSync.native(resolve(values.app)),
    installer = realpathSync.native(resolve(values.installer)),
    platform = process.platform + '-' + process.arch,
    resources =
      process.platform === 'darwin'
        ? join(app, 'Contents/Resources')
        : join(app, 'resources'),
    archive = join(resources, 'app.asar'),
    root = join(resources, 'local'),
    embedded = verifyEmbeddedBuild(archive),
    licenseResources = verifyLicenseResources(resources),
    manifestBytes = readFileSync(join(root, 'manifest.json')),
    manifest = localManifest.parse(JSON.parse(manifestBytes.toString('utf8'))),
    item = manifest.platforms[platform as keyof typeof manifest.platforms]
  if (
    !item ||
    embedded.manifest.localMaterials.platform !== platform ||
    embedded.manifest.localMaterials.buildId !== item.buildId ||
    embedded.manifest.localMaterials.imageSha256 !== item.image.sha256
  )
    throw new Error('Complete local materials do not match the embedded build')
  if (
    item.image.format !==
    (process.platform === 'win32' ? 'wsl-rootfs-tar-gz' : 'qcow2')
  )
    throw new Error('Local image format does not match the native platform')
  for (const file of [item.image, ...item.tools]) {
    const path = localChildPath(root, file.path)
    if ((await localDigest(path)) !== file.sha256)
      throw new Error('Packaged material digest mismatch: ' + file.path)
    if (file === item.image && statSync(path).size !== item.image.size)
      throw new Error('Image size mismatch')
  }
  if (!item.tools.some((file) => file.path === 'image-provenance.json'))
    throw new Error(
      'Guest image provenance is not included in authenticated materials'
    )
  const provenance = z
    .object({
      build: z.object({
        buildId: z.uuid(),
        architecture: z.string(),
        sourceArchiveSha256: digest
      })
    })
    .parse(
      JSON.parse(readFileSync(join(root, 'image-provenance.json'), 'utf8'))
    )
  if (
    provenance.build.sourceArchiveSha256 !==
      embedded.manifest.localMaterials.guestSourceArchiveSha256 ||
    provenance.build.buildId !== item.buildId ||
    provenance.build.architecture !== process.arch
  )
    throw new Error('Bundled guest source provenance does not match the build')
  let executable: string, nativeFormat: Record<string, unknown>
  if (process.platform === 'darwin') {
    run('/usr/bin/codesign', ['--verify', '--deep', '--strict', app])
    run('/usr/bin/hdiutil', ['verify', installer])
    const name = run('/usr/libexec/PlistBuddy', [
      '-c',
      'Print :CFBundleExecutable',
      join(app, 'Contents/Info.plist')
    ])
    if (!/^[A-Za-z0-9._-]+$/u.test(name) || name === '..' || name === '.')
      throw new Error('Invalid application executable')
    executable = join(app, 'Contents/MacOS', name)
    const architecture = run('/usr/bin/lipo', ['-archs', executable])
    if (architecture !== (process.arch === 'arm64' ? 'arm64' : 'x86_64'))
      throw new Error('Native architecture mismatch')
    const signature = spawnSync(
      '/usr/bin/codesign',
      ['-dv', '--verbose=4', app],
      { encoding: 'utf8' }
    )
    if (signature.status !== 0)
      throw new Error('Cannot inspect application signature')
    const signatureInfo = signature.stdout + signature.stderr,
      adHoc = /Signature=adhoc/u.test(signatureInfo),
      appEntitlements = run('/usr/bin/codesign', [
        '-d',
        '--entitlements',
        ':-',
        app
      ])
    if (
      adHoc &&
      !/com\.apple\.security\.cs\.disable-library-validation<\/key>\s*<true\s*\/>/u.test(
        appEntitlements
      )
    )
      throw new Error('Ad-hoc application library entitlement is missing')
    const required = [
      'lima/bin/limactl',
      `lima/share/lima/lima-guestagent.Linux-${process.arch === 'arm64' ? 'aarch64' : 'x86_64'}.gz`,
      'lima/share/lima/templates/default.yaml',
      'lima/share/doc/lima/LICENSE',
      'lima/share/doc/lima/VERSION'
    ]
    if (required.some((path) => !item.tools.some((tool) => tool.path === path)))
      throw new Error('Required native Lima materials are absent')
    const lima = localChildPath(root, 'lima/bin/limactl'),
      limaVersion = run(lima, ['--version'])
    if (!limaVersion.includes('2.2.1'))
      throw new Error('Unexpected Lima version')
    const limaArchitecture = run('/usr/bin/lipo', ['-archs', lima])
    if (limaArchitecture !== architecture)
      throw new Error('Lima helper is not the native application architecture')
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
    nativeFormat = {
      macOS: run('/usr/bin/sw_vers', ['-productVersion']),
      architecture,
      codeSignatureVerified: true,
      adHocSignatureVerified: adHoc,
      adHocEntitlementsVerified: adHoc,
      developerIdSigned: /Authority=Developer ID Application:/u.test(
        signatureInfo
      ),
      notarized: null,
      notarizationVerified: false,
      dmgVerified: true,
      limaVersion,
      limaArchitecture,
      limaVirtualizationEntitlementVerified: true
    }
  } else {
    executable = join(app, 'Tianpeng.exe')
    nativeFormat = {
      applicationPe: inspectPe(executable, true),
      installerPe: inspectPe(installer),
      windowsVersion: release(),
      windowsAuthenticodeVerified: false
    }
  }
  const appAsarSha256 = await hashFile(archive),
    installerSha256 = await hashFile(installer),
    opened = await verifyNativeApplication(executable)
  if ((await hashFile(archive)) !== appAsarSha256)
    throw new Error('Application archive changed while running')
  writeFileSync(
    values.output,
    JSON.stringify(
      {
        schemaVersion: 1,
        recordedAt: new Date().toISOString(),
        sourceCommit: embedded.sourceCommit,
        embeddedManifestSha256: embedded.embeddedManifestSha256,
        sourceInputsVerified: Object.keys(embedded.manifest.source.sha256)
          .length,
        releaseTag: embedded.manifest.source.releaseTag,
        workflowRun: process.env.GITHUB_RUN_ID ?? null,
        platform,
        system: {
          platform: process.platform,
          architecture: process.arch,
          release: release(),
          node: process.version
        },
        version: embedded.manifest.version,
        asset: basename(installer),
        bytes: statSync(installer).size,
        sha256: installerSha256,
        appAsarSha256,
        licenseResources,
        ...nativeFormat,
        embeddedBuildManifestVerified: true,
        guestSourceProvenanceVerified: true,
        bundledMaterialDigestsVerified: true,
        localMaterials: {
          ...embedded.manifest.localMaterials,
          bundledManifestSha256: sha256(manifestBytes)
        },
        image: item.image,
        tools: item.tools,
        buildId: item.buildId,
        minimumMacOS: item.minimumMacOS ?? null,
        nativeApplicationOpened: true,
        ...opened,
        verificationScope:
          'native-package-and-renderer-without-guest-start-or-model-inference',
        remoteDebuggingUsedForTestOnly: true,
        mainInspectorUsedForTestOnly: true,
        nativeComponentTests: 'not-run-by-this-verifier',
        nativeVzAcceptancePassed: false,
        nativeWslAcceptancePassed: false,
        installerExecutionVerified: false,
        realModelRequests: 0,
        humanApprovalRuns: 0
      },
      null,
      2
    ) + '\n'
  )
}

if (
  process.argv[1] &&
  resolve(process.argv[1]) === fileURLToPath(import.meta.url)
)
  await verifyDesktopPackage()
