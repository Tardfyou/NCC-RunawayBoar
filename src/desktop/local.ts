import { spawn } from 'node:child_process'
import { createHash, randomUUID } from 'node:crypto'
import {
  constants,
  createReadStream,
  createWriteStream,
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  chmodSync,
  openSync,
  closeSync,
  fsyncSync,
  readFileSync,
  renameSync,
  rmSync,
  statfsSync,
  unlinkSync,
  writeFileSync
} from 'node:fs'
import { copyFile } from 'node:fs/promises'
import { pipeline } from 'node:stream/promises'
import { Readable } from 'node:stream'
import { createServer, type Server } from 'node:net'
import {
  dirname,
  join,
  resolve,
  relative,
  isAbsolute,
  basename,
  sep
} from 'node:path'
import {
  inspectLocalHost,
  localHostFiles,
  sameLocalHost,
  assertHostDirectory,
  assertLocalExecutionConfiguration,
  type HostIdentity
} from './local-host.js'
import {
  writeLocalBackup,
  verifyLocalBackup,
  restoreLocalBackup,
  type LocalBackupReceipt
} from './local-backup.js'
import { z } from 'zod'
import { assertLimaSocketPath } from './local-paths.js'

const file = z.strictObject({
  path: z
    .string()
    .min(1)
    .max(256)
    .regex(/^[A-Za-z0-9][A-Za-z0-9._/-]*$/u)
    .refine((value) =>
      value
        .split('/')
        .every((part) => part !== '..' && part !== '.' && part !== '')
    ),
  sha256: z.string().regex(/^[a-f0-9]{64}$/u)
})
export const localManifest = z.strictObject({
  schemaVersion: z.literal(1),
  version: z.string().min(1).max(64),
  platforms: z.partialRecord(
    z.enum(['win32-x64', 'darwin-x64', 'darwin-arm64']),
    z.strictObject({
      buildId: z.uuid(),
      image: file.extend({
        size: z.number().int().positive(),
        format: z.enum(['wsl-rootfs-tar-gz', 'qcow2']),
        url: z
          .url()
          .refine((value) => {
            const u = new URL(value)
            return (
              u.protocol === 'https:' &&
              !u.username &&
              !u.password &&
              !u.search &&
              !u.hash
            )
          })
          .optional()
      }),
      tools: z.array(file).max(128).default([]),
      minimumMacOS: z
        .string()
        .regex(/^[0-9]{1,2}\.[0-9]{1,2}\.[0-9]{1,2}$/u)
        .optional(),
      diskGiB: z.number().int().min(8).max(256),
      memoryGiB: z.number().int().min(2).max(32),
      cpus: z.number().int().min(2).max(16)
    })
  )
})
type Manifest = z.infer<typeof localManifest>
type PlatformItem = NonNullable<
  Manifest['platforms'][keyof Manifest['platforms']]
>
const ownedSchema = z.strictObject({
  schemaVersion: z.literal(1),
  name: z.literal('tianpeng'),
  version: z.string().max(64),
  imageSha256: file.shape.sha256,
  buildId: z.uuid(),
  installationId: z.uuid(),
  tools: z.array(file).max(128)
})
const preparationSchema = ownedSchema.extend({ phase: z.literal('importing') })
type Owned = z.infer<typeof ownedSchema>
const hostIdentitySchema = z
  .strictObject({
    platform: z.enum(['win32', 'darwin']),
    directory: z.string().min(1),
    dev: z.string(),
    ino: z.string(),
    registrationId: z.string().optional(),
    diskName: z.string()
  })
  .transform(
    ({ registrationId, ...value }): HostIdentity => ({
      ...value,
      ...(registrationId === undefined ? {} : { registrationId })
    })
  )
const hostPinSchema = z.strictObject({
  schemaVersion: z.literal(1),
  installationId: z.uuid(),
  buildId: z.uuid(),
  instanceId: z.uuid(),
  host: hostIdentitySchema,
  diskDev: z.string(),
  diskIno: z.string(),
  recordedAt: z.iso.datetime()
})
const maintenanceRecord = z.strictObject({
  schemaVersion: z.literal(1),
  operationId: z.uuid(),
  operation: z.enum(['backup', 'backup-remove', 'restore']),
  phase: z.string().max(64),
  recordedAt: z.iso.datetime()
})
const backupLocation = z.strictObject({
  directory: z.string().min(1),
  recordedAt: z.iso.datetime()
})
const backupLayout = z.strictObject({
  schemaVersion: z.literal(1),
  directory: z.string(),
  host: hostIdentitySchema,
  instanceId: z.uuid()
})

const guestIdentity = z.object({
  buildId: z.uuid(),
  architecture: z.enum(['x64', 'arm64']),
  installationId: z.uuid().nullable()
})
type GuestOperation = 'identify' | 'own' | 'pair' | 'start' | 'stop' | 'relay'
export function localChildPath(root: string, path: string) {
  const target = resolve(root, path),
    rel = relative(root, target)
  if (!rel || rel.startsWith('..') || isAbsolute(rel))
    throw new Error('运行环境材料路径无效。')
  return target
}
export async function localDigest(path: string, signal?: AbortSignal) {
  const stat = lstatSync(path)
  if (!stat.isFile() || stat.isSymbolicLink() || stat.nlink !== 1)
    throw new Error('本机运行材料必须是普通单链接文件。')
  const hash = createHash('sha256')
  for await (const chunk of createReadStream(path)) {
    signal?.throwIfAborted()
    hash.update(chunk)
  }
  return hash.digest('hex')
}
function command(
  executable: string,
  args: string[],
  env = process.env,
  timeout = 120_000,
  signal?: AbortSignal
): Promise<string> {
  signal?.throwIfAborted()
  return new Promise((resolve, reject) => {
    const child = spawn(executable, args, {
      stdio: ['ignore', 'pipe', 'ignore'],
      windowsHide: true,
      env
    })
    let output = '',
      bytes = 0
    const abort = () => {
      child.kill()
      reject(signal?.reason ?? new Error('操作已取消。'))
    }
    const timer = setTimeout(() => {
      child.kill()
      reject(new Error('本机环境操作超时，请检查状态后再试。'))
    }, timeout)
    const cleanup = () => {
      clearTimeout(timer)
      signal?.removeEventListener('abort', abort)
    }
    signal?.addEventListener('abort', abort, { once: true })
    if (signal?.aborted) abort()
    child.stdout.on('data', (chunk: Buffer) => {
      bytes += chunk.length
      if (bytes > 65_536) {
        child.kill()
        reject(new Error('本机组件返回超出限制。'))
      } else output += chunk.toString()
    })
    child.once('error', () => {
      cleanup()
      reject(new Error('本机运行组件不可用。'))
    })
    child.once('close', (code) => {
      cleanup()
      code === 0
        ? resolve(output)
        : reject(
            new Error('本机环境操作未完成。系统可能需要授权、更新或重启。')
          )
    })
  })
}
export class LocalIdentityError extends Error {}

export class LocalEnvironment {
  readonly id = '671fd1a2-d0e7-4618-a30b-8bf036a4c65f'
  readonly name = 'tianpeng'
  state: 'uninstalled' | 'preparing' | 'available' | 'unavailable' =
    'uninstalled'
  detail = '仅在选择准备后安装本产品的 Linux 环境。'
  maintenance: { operation: string; phase: string; detail: string } | undefined
  lastBackup: z.infer<typeof backupLocation> | undefined
  restorationId: string | undefined
  #manifest: Manifest | undefined
  #lifecycle: Promise<unknown> = Promise.resolve()
  #preparing: AbortController | undefined
  #preparationFinished: Promise<void> = Promise.resolve()
  #relay: Server | undefined
  #children = new Set<ReturnType<typeof spawn>>()
  #toolsDirectory: string
  constructor(
    readonly directory: string,
    readonly materialsDirectory: string,
    readonly onChanged: () => void = () => {}
  ) {
    this.#toolsDirectory = materialsDirectory
    mkdirSync(directory, { recursive: true, mode: 0o700 })
    try {
      const path = join(materialsDirectory, 'manifest.json')
      if (existsSync(path))
        this.#manifest = localManifest.parse(this.#read(path, 262_144))
      if (existsSync(join(directory, 'restored.json')))
        this.restorationId = z
          .strictObject({ id: z.uuid() })
          .parse(this.#read(join(directory, 'restored.json'))).id
      if (existsSync(join(directory, 'last-backup.json')))
        this.lastBackup = backupLocation.parse(
          this.#read(join(directory, 'last-backup.json'))
        )
      if (this.#owned())
        this.#state('available', '已准备本产品环境；连接后检查实际工具能力。')
      else if (existsSync(join(directory, 'preparing.json')))
        this.#state(
          'unavailable',
          '上次准备未确认完成；使用修复继续，已有环境和数据会保留。'
        )
    } catch {
      this.#state(
        'unavailable',
        '本机材料或准备记录不可用；SSH 连接仍可独立使用。'
      )
    }
    try {
      this.#assertMaintenanceResolved()
    } catch {
      this.#state(
        'unavailable',
        '上次移除或恢复未确认完成，请保留备份和原文件，核验后再处理；不会自动重试。'
      )
    }
    if (!['win32', 'darwin'].includes(process.platform))
      this.#state('unavailable', '此平台通过 SSH 连接 Linux 服务。')
  }
  #state(state: LocalEnvironment['state'], detail: string) {
    this.state = state
    this.detail = detail
    this.onChanged()
  }
  #read(path: string, maximum = 65_536): unknown {
    const stat = lstatSync(path)
    if (
      !stat.isFile() ||
      stat.isSymbolicLink() ||
      stat.nlink !== 1 ||
      stat.size > maximum
    )
      throw new Error('本机准备记录格式无效。')
    return JSON.parse(readFileSync(path, 'utf8'))
  }
  #owned(): Owned | undefined {
    const path = join(this.directory, 'owned.json')
    return existsSync(path) ? ownedSchema.parse(this.#read(path)) : undefined
  }
  #save(
    name:
      | 'owned.json'
      | 'preparing.json'
      | 'host-owned.json'
      | 'maintenance.json'
      | 'last-backup.json'
      | 'restored.json',
    value: unknown
  ) {
    const path = join(this.directory, name),
      temp = path + '.' + randomUUID() + '.tmp'
    try {
      writeFileSync(temp, JSON.stringify(value), {
        mode: 0o600,
        flag: 'wx',
        flush: true
      })
      renameSync(temp, path)
      if (process.platform !== 'win32') {
        const directoryFd = openSync(
          this.directory,
          constants.O_RDONLY | constants.O_DIRECTORY | constants.O_NOFOLLOW
        )
        try {
          fsyncSync(directoryFd)
        } finally {
          closeSync(directoryFd)
        }
      }
    } finally {
      try {
        unlinkSync(temp)
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
      }
    }
  }
  get env() {
    return { ...process.env, LIMA_HOME: join(this.directory, 'lima') }
  }
  get wsl() {
    return join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'wsl.exe')
  }
  get lima() {
    return join(this.#toolsDirectory, 'lima', 'bin', 'limactl')
  }
  #item() {
    return this.#manifest?.platforms[
      (process.platform + '-' + process.arch) as keyof Manifest['platforms']
    ]
  }
  description() {
    const item = this.#item()
    return item
      ? (process.platform === 'win32'
          ? `建议预留 ${item.memoryGiB} GiB 可用内存、${item.diskGiB} GiB 磁盘；WSL 平台资源保持现有系统设置。`
          : `${item.cpus} 核 CPU，${item.memoryGiB} GiB 内存，${item.diskGiB} GiB 客体磁盘；本机组件需要 macOS ${item.minimumMacOS ?? '13.0.0'}+。`) +
          `镜像 ${Math.ceil(item.image.size / 1024 ** 2)} MiB。`
      : '此安装包尚未附带经过验证的本机镜像；SSH 连接可独立使用。'
  }
  #guestSpec(operation: GuestOperation, installationId?: string) {
    const root = ['own', 'pair', 'start', 'stop'].includes(operation)
    const extra = operation === 'own' ? [z.uuid().parse(installationId)] : []
    const executable = process.platform === 'win32' ? this.wsl : this.lima
    const helper = '/usr/local/libexec/ncc-local-control'
    const args =
      process.platform === 'win32'
        ? [
            '--distribution',
            'Tianpeng',
            '--user',
            root ? 'root' : 'ncc-desktop',
            '--exec',
            helper,
            operation,
            ...extra
          ]
        : [
            'shell',
            '--workdir=/',
            this.name,
            ...(root ? ['sudo', '-n'] : []),
            helper,
            operation,
            ...extra
          ]
    return { executable, args }
  }
  #guest(
    operation: GuestOperation,
    installationId?: string,
    signal?: AbortSignal
  ) {
    const { executable, args } = this.#guestSpec(operation, installationId)
    return command(executable, args, this.env, 120_000, signal)
  }
  async #tools(tools: Owned['tools'], signal?: AbortSignal) {
    if (
      process.platform === 'darwin' &&
      !tools.some((item) => item.path === 'lima/bin/limactl')
    )
      throw new Error('安装材料未包含 Lima 组件。')
    if (!tools.length) return
    const cache = join(
      this.directory,
      'tools-' +
        createHash('sha256').update(JSON.stringify(tools)).digest('hex')
    )
    const verify = async (root: string) => {
      for (const tool of tools)
        if (
          (await localDigest(localChildPath(root, tool.path), signal)) !==
          tool.sha256
        )
          throw new Error('本机运行组件摘要不匹配。')
    }
    if (!existsSync(cache)) {
      await verify(this.materialsDirectory)
      const temporary = cache + '.' + randomUUID() + '.part'
      mkdirSync(temporary, { mode: 0o700 })
      try {
        for (const tool of tools) {
          signal?.throwIfAborted()
          const input = localChildPath(this.materialsDirectory, tool.path)
          const output = localChildPath(temporary, tool.path)
          mkdirSync(dirname(output), { recursive: true, mode: 0o755 })
          await copyFile(input, output, constants.COPYFILE_EXCL)
          chmodSync(output, lstatSync(input).mode & 0o111 ? 0o755 : 0o644)
        }
        await verify(temporary)
        renameSync(temporary, cache)
      } finally {
        rmSync(temporary, { recursive: true, force: true })
      }
    }
    await verify(cache)
    this.#toolsDirectory = cache
  }
  async #platform(signal: AbortSignal) {
    if (process.platform === 'win32') {
      try {
        await command(this.wsl, ['--status'], process.env, 10_000, signal)
      } catch {
        signal.throwIfAborted()
        this.#state(
          'preparing',
          '请求 Windows 授权安装 WSL 平台；可能需要重启。'
        )
        const powershell = join(
          process.env.SystemRoot ?? 'C:\\Windows',
          'System32',
          'WindowsPowerShell',
          'v1.0',
          'powershell.exe'
        )
        await command(
          powershell,
          [
            '-NoLogo',
            '-NoProfile',
            '-NonInteractive',
            '-Command',
            '$ErrorActionPreference="Stop"; $p=Start-Process -FilePath "$env:WINDIR\\System32\\wsl.exe" -Verb RunAs -ArgumentList @("--install","--no-distribution","--web-download") -Wait -PassThru; exit $p.ExitCode'
          ],
          process.env,
          180_000,
          signal
        )
        try {
          await command(this.wsl, ['--status'], process.env, 10_000, signal)
        } catch {
          throw new Error(
            'WSL 尚未就绪；请按 Windows 提示重启后回到此处继续准备。'
          )
        }
      }
    } else if (process.platform === 'darwin') {
      const minimum = this.#item()?.minimumMacOS ?? '13.0.0'
      const wanted = minimum.split('.').map(Number),
        current = (process.getSystemVersion?.() ?? '0.0.0')
          .split('.')
          .map(Number)
      if (
        wanted.some(
          (value, index) =>
            current.slice(0, index).every((part, at) => part === wanted[at]) &&
            (current[index] ?? 0) < value
        )
      )
        throw new Error(
          `此版本的本机组件需要 macOS ${minimum} 或更新版本；SSH 可继续使用。`
        )
      if (
        process.arch === 'x64' &&
        (
          await command(
            '/usr/sbin/sysctl',
            ['-in', 'hw.optional.arm64'],
            process.env,
            5000,
            signal
          )
        ).trim() === '1'
      )
        throw new Error(
          '请安装 Apple Silicon 版本后准备本机环境；SSH 可继续使用。'
        )
    } else throw new Error('此平台通过 SSH 连接 Linux 服务。')
  }
  async #registered(signal: AbortSignal) {
    if (process.platform === 'win32')
      return (
        await command(
          this.wsl,
          ['--list', '--quiet'],
          process.env,
          10_000,
          signal
        )
      )
        .replaceAll('\0', '')
        .split(/\r?\n/u)
        .some((line) => line.trim().toLowerCase() === 'tianpeng')
    return existsSync(join(this.directory, 'lima', this.name))
  }
  async #image(item: PlatformItem, signal: AbortSignal): Promise<string> {
    let image = localChildPath(this.materialsDirectory, item.image.path)
    if (!existsSync(image)) {
      if (!item.image.url) throw new Error('离线镜像未包含在安装材料中。')
      image = join(this.directory, 'image-' + item.image.sha256)
      if (!existsSync(image)) {
        const space = statfsSync(this.directory)
        if (space.bavail * space.bsize < item.image.size * 3 + 268_435_456)
          throw new Error('镜像准备的可用磁盘空间不足。')
        this.#state('preparing', '正在下载固定版本的运行镜像。')
        const response = await fetch(item.image.url, {
          redirect: 'error',
          signal: AbortSignal.any([signal, AbortSignal.timeout(1_800_000)])
        })
        if (!response.ok || !response.body)
          throw new Error('运行镜像下载失败。')
        let bytes = 0
        const source = Readable.from(
          (async function* () {
            for await (const chunk of response.body!) {
              signal.throwIfAborted()
              bytes += chunk.length
              if (bytes > item.image.size) throw new Error('镜像超出固定大小。')
              yield chunk
            }
            if (bytes !== item.image.size) throw new Error('镜像下载不完整。')
          })()
        )
        const temporary = image + '.' + randomUUID() + '.part'
        try {
          await pipeline(
            source,
            createWriteStream(temporary, { flags: 'wx', mode: 0o600 }),
            { signal }
          )
          if ((await localDigest(temporary, signal)) !== item.image.sha256)
            throw new Error('镜像摘要不匹配。')
          renameSync(temporary, image)
        } finally {
          try {
            unlinkSync(temporary)
          } catch (error) {
            if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
          }
        }
      }
    }
    if (
      lstatSync(image).size !== item.image.size ||
      (await localDigest(image, signal)) !== item.image.sha256
    )
      throw new Error('镜像摘要或大小不匹配。')
    const cached = join(this.directory, 'image-' + item.image.sha256)
    if (image !== cached && !existsSync(cached)) {
      this.#state('preparing', '正在保存镜像，供现有环境在应用升级后继续使用。')
      const temporary = cached + '.' + randomUUID() + '.part'
      try {
        await copyFile(image, temporary, constants.COPYFILE_FICLONE)
        signal.throwIfAborted()
        if ((await localDigest(temporary, signal)) !== item.image.sha256)
          throw new Error('镜像缓存摘要不匹配。')
        renameSync(temporary, cached)
      } finally {
        try {
          unlinkSync(temporary)
        } catch (error) {
          if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
        }
      }
    }
    if ((await localDigest(cached, signal)) !== item.image.sha256)
      throw new Error('已有镜像缓存已变化，请先核验。')
    return cached
  }
  async prepare(repair = false) {
    this.#assertMaintenanceResolved()
    if (this.isMaintaining) throw new Error('请先等待本机维护完成。')
    if (this.#preparing) throw new Error('本机环境正在准备。')
    if (process.platform === 'darwin') assertLimaSocketPath(this.directory)
    let owned: Owned | undefined
    try {
      owned = this.#owned()
    } catch (error) {
      if (!repair) throw error
    }
    if (owned) {
      if (!repair) throw new Error('环境已存在，请启动或检查。')
      this.#state('available', '已有环境将保留，连接时重新核验归属和实际能力。')
      return
    }
    const item = this.#item()
    if (
      !item ||
      !this.#manifest ||
      !['win32', 'darwin'].includes(process.platform)
    )
      throw new Error(this.description())
    if (
      item.image.format !==
      (process.platform === 'win32' ? 'wsl-rootfs-tar-gz' : 'qcow2')
    )
      throw new Error('镜像格式不适用于当前平台。')
    const preparingPath = join(this.directory, 'preparing.json')
    const previous = existsSync(preparingPath)
      ? preparationSchema.parse(this.#read(preparingPath))
      : undefined
    if (previous && !repair)
      throw new Error('上次准备未确认完成，请使用修复继续。')
    if (
      previous &&
      (previous.imageSha256 !== item.image.sha256 ||
        previous.buildId !== item.buildId)
    )
      throw new Error(
        '准备记录与当前材料版本不同；请恢复对应版本材料，原环境会保留。'
      )
    const { phase: _phase, ...pending } = previous ?? {}
    const record: Owned = previous
      ? ownedSchema.parse(pending)
      : {
          schemaVersion: 1,
          name: this.name,
          version: this.#manifest.version,
          imageSha256: item.image.sha256,
          buildId: item.buildId,
          installationId: randomUUID(),
          tools: item.tools
        }
    const controller = new AbortController()
    let finished!: () => void
    this.#preparationFinished = new Promise((resolve) => {
      finished = resolve
    })
    this.#preparing = controller
    this.#state('preparing', '正在核验并准备本机运行环境。')
    try {
      await this.#tools(item.tools, controller.signal)
      await this.#platform(controller.signal)
      const registered = await this.#registered(controller.signal)
      if (registered && !previous)
        throw new Error(
          '发现未由此应用登记的专用环境，已保留，不会覆盖或接管。'
        )
      if (!registered) {
        const image = await this.#image(item, controller.signal)
        controller.signal.throwIfAborted()
        this.#save('preparing.json', { ...record, phase: 'importing' })
        this.#state(
          'preparing',
          '正在导入专用 Linux 环境；中断后可通过修复继续。'
        )
        if (process.platform === 'win32')
          await command(
            this.wsl,
            [
              '--import',
              'Tianpeng',
              join(this.directory, 'wsl'),
              image,
              '--version',
              '2'
            ],
            process.env,
            600_000,
            controller.signal
          )
        else {
          const path = join(this.directory, 'tianpeng.yaml')
          const yaml = JSON.stringify({
            vmType: 'vz',
            arch: process.arch === 'arm64' ? 'aarch64' : 'x86_64',
            cpus: item.cpus,
            memory: item.memoryGiB + 'GiB',
            disk: item.diskGiB + 'GiB',
            images: [
              {
                location: image,
                arch: process.arch === 'arm64' ? 'aarch64' : 'x86_64',
                digest: 'sha256:' + item.image.sha256
              }
            ],
            user: {
              name: 'ncc-desktop',
              uid: 1000,
              home: '/home/ncc-desktop',
              shell: '/bin/bash'
            },
            mounts: [],
            ssh: { forwardAgent: false, forwardX11: false },
            containerd: { system: false, user: false },
            portForwards: [
              {
                guestIP: '0.0.0.0',
                guestIPMustBeZero: false,
                proto: 'any',
                guestPortRange: [1, 65535],
                ignore: true
              }
            ]
          })
          if (existsSync(path) && readFileSync(path, 'utf8') !== yaml)
            throw new Error('已有准备配置被修改；请先核验，原配置会保留。')
          if (!existsSync(path))
            writeFileSync(path, yaml, { mode: 0o600, flag: 'wx' })
          await command(
            this.lima,
            ['start', '--name=' + this.name, '--tty=false', path],
            this.env,
            600_000,
            controller.signal
          )
        }
      } else if (process.platform === 'darwin') {
        assertLocalExecutionConfiguration(this.directory)
        await command(
          this.lima,
          ['start', '--tty=false', this.name],
          this.env,
          600_000,
          controller.signal
        )
      }
      this.#state('preparing', '正在核验镜像身份和本次安装归属。')
      const identity = guestIdentity.parse(
        JSON.parse(await this.#guest('identify', undefined, controller.signal))
      )
      if (
        identity.buildId !== record.buildId ||
        identity.architecture !== process.arch ||
        (identity.installationId &&
          identity.installationId !== record.installationId)
      )
        throw new Error('客体身份与准备记录不符，已停止接入。')
      await this.#guest('own', record.installationId, controller.signal)
      const claimed = guestIdentity.parse(
        JSON.parse(await this.#guest('identify', undefined, controller.signal))
      )
      if (claimed.installationId !== record.installationId)
        throw new Error('客体归属未被确认。')
      this.#save('owned.json', record)
      try {
        unlinkSync(preparingPath)
      } catch {
        /* The verified ownership record is authoritative; retained preparation metadata never replays an import. */
      }
      this.#state('available', '本机环境已准备；连接后执行实际保护检查。')
    } catch (error) {
      this.#state(
        'unavailable',
        error instanceof Error ? error.message : '本机环境准备未完成。'
      )
      throw error
    } finally {
      this.#preparing = undefined
      finished()
    }
  }
  cancel() {
    this.#preparing?.abort(
      new Error(
        '准备已取消；已导入的环境和系统操作可能保留，请用修复检查后继续。'
      )
    )
  }
  get isPreparing() {
    return Boolean(this.#preparing)
  }
  async cancelAndWait() {
    this.cancel()
    await this.#preparationFinished
  }
  async waitForLifecycle() {
    await this.#lifecycle
  }
  async #verify(owned: Owned) {
    const identity = guestIdentity.parse(
      JSON.parse(await this.#guest('identify'))
    )
    if (
      identity.installationId !== owned.installationId ||
      identity.buildId !== owned.buildId ||
      identity.architecture !== process.arch
    )
      throw new LocalIdentityError('本机环境归属或架构已变化，连接已停止。')
  }
  start(pair = true) {
    this.#assertMaintenanceResolved()
    if (this.isMaintaining) throw new Error('请先等待本机维护完成。')
    const pending = this.#lifecycle.then(() => this.#start(pair))
    this.#lifecycle = pending.catch(() => {})
    return pending
  }
  async #start(pair: boolean): Promise<{
    port: number
    code?: string
    close(): void
  }> {
    if (this.#preparing) throw new Error('请先等待或取消当前准备。')
    const owned = this.#owned()
    if (!owned) throw new Error('请先准备本机运行环境。')
    if (!['win32', 'darwin'].includes(process.platform))
      throw new Error('此平台通过 SSH 连接 Linux 服务。')
    try {
      assertLocalExecutionConfiguration(this.directory)
    } catch (error) {
      throw new LocalIdentityError(
        error instanceof Error
          ? error.message
          : '本机执行配置尚未核验，已停止接入。'
      )
    }
    await this.#tools(owned.tools)
    if (existsSync(join(this.directory, 'host-owned.json')))
      await this.#checkHost(owned)
    if (process.platform === 'darwin')
      await command(this.lima, ['start', '--tty=false', this.name], this.env)
    await this.#verify(owned)
    await this.#guest('start')
    const code = pair
      ? z
          .object({ code: z.string().min(20).max(128) })
          .parse(JSON.parse(await this.#guest('pair'))).code
      : undefined
    this.closeRelay()
    const relay = createServer((socket) => {
      const { executable, args } = this.#guestSpec('relay')
      const child = spawn(executable, args, {
        stdio: 'pipe',
        windowsHide: true,
        env: this.env
      })
      this.#children.add(child)
      socket.pipe(child.stdin)
      child.stdout.pipe(socket)
      child.stderr.resume()
      child.stdin.on('error', () => socket.destroy())
      socket.on('error', () => child.kill())
      socket.on('close', () => child.kill())
      child.on('error', () => socket.destroy())
      child.on('close', () => {
        this.#children.delete(child)
        socket.destroy()
      })
    })
    if (!this.#relay) {
      this.#relay = relay
      relay.maxConnections = 32
      relay.listen(0, '127.0.0.1')
      await new Promise<void>((resolve, reject) => {
        relay.once('listening', resolve)
        relay.once('error', reject)
      })
    }
    this.#state('available', '本机环境已连接；任务准入以实际保护检查为准。')
    return {
      port: (relay.address() as { port: number }).port,
      ...(code === undefined ? {} : { code }),
      close: () => {
        if (this.#relay === relay) this.closeRelay()
      }
    }
  }
  stop() {
    if (this.isMaintaining) throw new Error('请先等待本机维护完成。')
    const pending = this.#lifecycle.then(() => this.#stop())
    this.#lifecycle = pending.catch(() => {})
    return pending
  }
  async #stop() {
    if (this.#preparing) throw new Error('请先取消当前准备，再检查环境状态。')
    const owned = this.#owned()
    if (!owned) throw new Error('此环境不属于当前应用。')
    await this.#tools(owned.tools)
    if ((await this.isRunning()) === false) {
      this.closeRelay()
      return
    }
    await this.#verify(owned)
    await this.#guest('stop')
    this.closeRelay()
    if (process.platform === 'win32')
      await command(this.wsl, ['--terminate', 'Tianpeng'])
    else if (process.platform === 'darwin')
      await command(this.lima, ['stop', this.name], this.env)
  }
  #assertMaintenanceResolved() {
    const path = join(this.directory, 'maintenance.json')
    if (!existsSync(path)) return
    const record = maintenanceRecord.parse(this.#read(path))
    if (['removing', 'restoring', 'unknown'].includes(record.phase))
      throw new Error(
        '上次移除或恢复结果尚未核验，已停止自动操作。请保留备份和现有文件。'
      )
  }
  get isMaintaining() {
    return this.maintenance !== undefined
  }
  get expectedInstanceId(): string | undefined {
    const path = join(this.directory, 'host-owned.json')
    return existsSync(path)
      ? hostPinSchema.parse(this.#read(path)).instanceId
      : undefined
  }
  async #host() {
    return inspectLocalHost(this.directory, (executable, args) =>
      command(executable, args, this.env)
    )
  }
  async #checkHost(owned: Owned) {
    const path = join(this.directory, 'host-owned.json')
    if (!existsSync(path))
      throw new LocalIdentityError(
        '请先启动并连接本机环境，核验服务和宿主归属后再备份。'
      )
    const pin = hostPinSchema.parse(this.#read(path)),
      host = await this.#host()
    const disk = lstatSync(join(host.directory, host.diskName), {
      bigint: true
    })
    if (
      pin.installationId !== owned.installationId ||
      pin.buildId !== owned.buildId ||
      !sameLocalHost(pin.host, host) ||
      pin.diskDev !== String(disk.dev) ||
      pin.diskIno !== String(disk.ino)
    )
      throw new LocalIdentityError(
        '本机客体的注册、目录或磁盘身份已变化，已停止操作。'
      )
    return pin
  }
  /** Called only after the pinned application client authenticated this instance. */
  rememberInstance(instanceId: string) {
    if (this.isMaintaining)
      return Promise.reject(new Error('本机环境正在维护。'))
    const pending = this.#lifecycle.then(() =>
      this.#rememberInstance(instanceId)
    )
    this.#lifecycle = pending.catch(() => {})
    return pending
  }
  async #rememberInstance(instanceId: string) {
    z.uuid().parse(instanceId)
    if (this.isMaintaining) throw new Error('本机环境正在维护。')
    const owned = this.#owned()
    if (!owned) throw new LocalIdentityError('本机环境归属不可用。')
    await this.#verify(owned)
    const host = existsSync(join(this.directory, 'host-owned.json'))
      ? (await this.#checkHost(owned)).host
      : await this.#host()
    const disk = lstatSync(join(host.directory, host.diskName), {
      bigint: true
    })
    this.#save('host-owned.json', {
      schemaVersion: 1,
      installationId: owned.installationId,
      buildId: owned.buildId,
      instanceId,
      host,
      diskDev: String(disk.dev),
      diskIno: String(disk.ino),
      recordedAt: new Date().toISOString()
    })
  }
  #maintain<T>(
    operation: 'backup' | 'backup-remove' | 'restore',
    action: (progress: (phase: string, detail: string) => void) => Promise<T>
  ): Promise<T> {
    if (this.#preparing || this.isMaintaining)
      return Promise.reject(new Error('请先等待当前本机操作完成。'))
    this.#assertMaintenanceResolved()
    const operationId = randomUUID()
    let mutationStarted = false
    const progress = (phase: string, detail: string) => {
      if (['removing', 'restoring'].includes(phase)) mutationStarted = true
      this.maintenance = { operation, phase, detail }
      this.#save('maintenance.json', {
        schemaVersion: 1,
        operationId,
        operation,
        phase,
        recordedAt: new Date().toISOString()
      })
      this.onChanged()
    }
    progress('waiting', '正在等待在途本机操作结束。')
    const pending = this.#lifecycle.then(async () => {
      try {
        return await action(progress)
      } catch (error) {
        const uncertain = mutationStarted
        progress(
          uncertain ? 'unknown' : 'failed',
          uncertain
            ? '结果尚未核验，现有文件和备份会保留，不会自动重试。'
            : '本机维护未完成，原环境会保留。'
        )
        if (uncertain) this.#state('unavailable', this.maintenance!.detail)
        throw error
      } finally {
        this.maintenance = undefined
        this.onChanged()
      }
    })
    this.#lifecycle = pending.catch(() => {})
    return pending
  }
  backup(
    parent: string,
    passphrase: string,
    remove: boolean,
    confirmRemove: (receipt: LocalBackupReceipt) => Promise<boolean>
  ) {
    return this.#maintain(
      remove ? 'backup-remove' : 'backup',
      async (progress) => {
        const root = assertHostDirectory(this.directory).directory,
          parentPath = assertHostDirectory(parent).directory,
          rel = relative(root, parentPath)
        if (
          !rel ||
          (rel !== '..' && !rel.startsWith('..' + sep) && !isAbsolute(rel))
        )
          throw new Error('请把备份保存在本机环境目录之外。')
        const owned = this.#owned()
        if (!owned) throw new LocalIdentityError('本机环境归属不可用。')
        await this.#tools(owned.tools)
        const pin = await this.#checkHost(owned)
        progress('stopping', '正在停止本产品服务和客体；任务不会在备份时启动。')
        // A stopped guest is copied without booting it or starting its queue.
        await this.#stop()
        if ((await this.isRunning()) !== false)
          throw new Error('客体未确认停止，已取消备份。')
        await this.#checkHost(owned)
        const metadata = mkdtempSync(join(this.directory, 'backup-metadata-'))
        try {
          chmodSync(metadata, 0o700)
          writeFileSync(join(metadata, 'owned.json'), JSON.stringify(owned), {
            mode: 0o600,
            flag: 'wx',
            flush: true
          })
          writeFileSync(
            join(metadata, 'backup-layout.json'),
            JSON.stringify({
              schemaVersion: 1,
              directory: root,
              host: pin.host,
              instanceId: pin.instanceId
            }),
            { mode: 0o600, flag: 'wx', flush: true }
          )
          const files = [
            ...localHostFiles(root, pin.host),
            {
              name: 'owned.json',
              path: join(metadata, 'owned.json'),
              mode: 0o600
            },
            {
              name: 'backup-layout.json',
              path: join(metadata, 'backup-layout.json'),
              mode: 0o600
            },
            {
              name: 'image-' + owned.imageSha256,
              path: join(root, 'image-' + owned.imageSha256)
            },
            ...owned.tools.map((tool) => ({
              name: basename(this.#toolsDirectory) + '/' + tool.path,
              path: localChildPath(this.#toolsDirectory, tool.path)
            })),
            ...(process.platform === 'darwin'
              ? [
                  {
                    name: 'tianpeng.yaml',
                    path: join(root, 'tianpeng.yaml'),
                    mode: 0o600
                  }
                ]
              : [])
          ]
          const stamps = files.map((file) =>
            lstatSync(file.path, { bigint: true })
          )
          const unchanged = () =>
            files.forEach((file, index) => {
              const now = lstatSync(file.path, { bigint: true }),
                then = stamps[index]!
              if (
                now.dev !== then.dev ||
                now.ino !== then.ino ||
                now.size !== then.size ||
                now.mtimeNs !== then.mtimeNs ||
                now.ctimeNs !== then.ctimeNs ||
                !now.isFile() ||
                now.nlink !== 1n
              )
                throw new Error('备份后的源文件已变化，原环境不会移除。')
            })
          progress(
            'backing-up',
            '正在压缩并加密完整磁盘、运行组件和恢复密钥。大磁盘可能需要数分钟。'
          )
          const receipt = await writeLocalBackup(
            parentPath,
            passphrase,
            {
              installationId: owned.installationId,
              buildId: owned.buildId,
              architecture: z.enum(['x64', 'arm64']).parse(process.arch),
              platform: z.enum(['win32', 'darwin']).parse(process.platform),
              instanceId: pin.instanceId,
              version: owned.version
            },
            files
          )
          unchanged()
          await this.#checkHost(owned)
          if ((await this.isRunning()) !== false)
            throw new Error(
              '备份期间客体已重新启动，请重新核验；原环境不会移除。'
            )
          this.lastBackup = {
            directory: receipt.directory,
            recordedAt: new Date().toISOString()
          }
          this.#save('last-backup.json', this.lastBackup)
          progress('backed-up', '完整备份已回读验证；密码未保存在应用中。')
          if (!remove || !(await confirmRemove(receipt)))
            return { receipt, removed: false }
          progress('verifying', '正在再次核验备份和专属客体归属。')
          const checked = await verifyLocalBackup(receipt.directory, passphrase)
          if (checked.manifestSha256 !== receipt.manifestSha256)
            throw new Error('备份清单已变化，已取消移除。')
          unchanged()
          await this.#checkHost(owned)
          if ((await this.isRunning()) !== false)
            throw new Error('客体已启动，已取消移除。')
          progress('removing', '正在移除本产品专属客体；备份和其他连接会保留。')
          if (process.platform === 'win32') {
            await command(
              this.wsl,
              ['--unregister', 'Tianpeng'],
              process.env,
              120_000
            )
            if (await this.#registered(new AbortController().signal))
              throw new Error('移除结果尚未确认。')
          } else {
            const actual = assertHostDirectory(pin.host.directory)
            if (actual.dev !== pin.host.dev || actual.ino !== pin.host.ino)
              throw new LocalIdentityError('客体目录已变化。')
            rmSync(pin.host.directory, { recursive: true })
            if (existsSync(pin.host.directory))
              throw new Error('移除结果尚未确认。')
          }
          const retired = join(root, 'retired', randomUUID())
          mkdirSync(retired, { recursive: true, mode: 0o700 })
          for (const name of [
            'owned.json',
            'host-owned.json',
            'preparing.json',
            'tianpeng.yaml',
            'restored.json'
          ])
            if (existsSync(join(root, name)))
              renameSync(join(root, name), join(retired, name))
          // WSL may leave an empty install directory; retain it under this operation's metadata.
          if (process.platform === 'win32' && existsSync(join(root, 'wsl')))
            renameSync(join(root, 'wsl'), join(retired, 'wsl'))
          this.closeRelay()
          this.restorationId = undefined
          progress('removed', '本产品客体已移除，加密备份已保留。')
          this.#state(
            'uninstalled',
            '本机环境已移除；可以从加密备份恢复，或准备新环境。'
          )
          return { receipt, removed: true }
        } finally {
          rmSync(metadata, { recursive: true, force: true })
        }
      }
    )
  }
  restore(backup: string, passphrase: string) {
    return this.#maintain('restore', async (progress) => {
      await this.#platform(new AbortController().signal)
      if (
        this.#owned() ||
        existsSync(join(this.directory, 'preparing.json')) ||
        (await this.#registered(new AbortController().signal))
      )
        throw new Error('已有本机环境或准备记录，请先备份并处理原环境。')
      const stage = join(this.directory, 'restore-' + randomUUID())
      let installed = false
      try {
        progress(
          'verifying',
          '正在验证密码、备份清单和完整磁盘。原环境不会被覆盖。'
        )
        const receipt = await restoreLocalBackup(backup, passphrase, stage)
        const layout = backupLayout.parse(
            this.#read(join(stage, 'backup-layout.json'))
          ),
          owned = ownedSchema.parse(this.#read(join(stage, 'owned.json'))),
          root = assertHostDirectory(this.directory).directory
        if (
          receipt.binding.platform !== process.platform ||
          receipt.binding.architecture !== process.arch ||
          layout.directory !== root ||
          layout.host.platform !== process.platform ||
          layout.instanceId !== receipt.binding.instanceId ||
          owned.installationId !== receipt.binding.installationId ||
          owned.buildId !== receipt.binding.buildId ||
          owned.version !== receipt.binding.version
        )
          throw new LocalIdentityError(
            '备份的平台、架构或原安装目录不匹配；只支持恢复到原安装位置。'
          )
        const cacheName =
          'tools-' +
          createHash('sha256').update(JSON.stringify(owned.tools)).digest('hex')
        const required = [
          'owned.json',
          'backup-layout.json',
          'image-' + owned.imageSha256,
          ...owned.tools.map((tool) => cacheName + '/' + tool.path),
          ...(process.platform === 'darwin'
            ? [
                'tianpeng.yaml',
                'lima/tianpeng/disk',
                'lima/tianpeng/lima.yaml',
                'lima/tianpeng/lima-version',
                'lima/tianpeng/vz-identifier',
                'lima/_config/user',
                'lima/_config/user.pub'
              ]
            : ['wsl/' + layout.host.diskName])
        ]
        const allowed = new Set([
          ...required,
          ...(process.platform === 'darwin'
            ? ['vz-efi', 'kernel', 'kernel.cmdline', 'initrd'].map(
                (name) => 'lima/tianpeng/' + name
              )
            : [])
        ])
        if (
          required.some(
            (name) => !receipt.files.some((file) => file.name === name)
          ) ||
          receipt.files.some((file) => !allowed.has(file.name))
        )
          throw new Error('备份的运行文件清单不完整或包含未授权文件。')
        for (const tool of owned.tools)
          if (
            (await localDigest(
              localChildPath(join(stage, cacheName), tool.path)
            )) !== tool.sha256
          )
            throw new Error('备份工具摘要不匹配。')
        if (
          (await localDigest(join(stage, 'image-' + owned.imageSha256))) !==
          owned.imageSha256
        )
          throw new Error('备份基础镜像摘要不匹配。')
        // Check every collision before installing any guest file. Shared immutable caches may already exist.
        for (const file of receipt.files) {
          if (['owned.json', 'backup-layout.json'].includes(file.name)) continue
          const path = localChildPath(root, file.name)
          if (existsSync(path)) {
            assertHostDirectory(dirname(path))
          }
          if (
            existsSync(path) &&
            !file.name.startsWith(cacheName + '/') &&
            file.name !== 'image-' + owned.imageSha256 &&
            !file.name.startsWith('lima/_config/') &&
            file.name !== 'tianpeng.yaml'
          )
            throw new Error('恢复目标已存在，原文件不会覆盖。')
          if (existsSync(path) && (await localDigest(path)) !== file.sha256)
            throw new Error('恢复位置已有不同文件，不会覆盖。')
          if (
            existsSync(path) &&
            process.platform !== 'win32' &&
            Number(lstatSync(path).mode & 0o777) !== file.mode
          )
            throw new Error('恢复位置已有文件的权限已变化，不会覆盖。')
        }
        if (await this.#registered(new AbortController().signal))
          throw new Error('恢复目标已被注册，已停止操作。')
        const available = statfsSync(root)
        const requiredBytes = receipt.files
          .filter(
            (file) =>
              !['owned.json', 'backup-layout.json'].includes(file.name) &&
              !existsSync(localChildPath(root, file.name))
          )
          .reduce((total, file) => total + file.size, 0)
        if (available.bavail * available.bsize < requiredBytes + 268_435_456)
          throw new Error('恢复最终磁盘所需空间不足，原位置不会覆盖。')
        progress(
          'restoring',
          '正在恢复完整客体和必要运行文件；不会启动任务或复用审批。'
        )
        installed = true
        for (const file of receipt.files) {
          if (['owned.json', 'backup-layout.json'].includes(file.name)) continue
          const path = localChildPath(root, file.name)
          if (!existsSync(path)) {
            mkdirSync(dirname(path), { recursive: true, mode: 0o700 })
            assertHostDirectory(dirname(path))
            // COPYFILE_EXCL never replaces a newly appeared destination.
            await copyFile(
              localChildPath(stage, file.name),
              path,
              constants.COPYFILE_EXCL | constants.COPYFILE_FICLONE
            )
            const fd = openSync(
              path,
              (process.platform === 'win32'
                ? constants.O_RDWR
                : constants.O_RDONLY) | (constants.O_NOFOLLOW ?? 0)
            )
            try {
              fsyncSync(fd)
            } finally {
              closeSync(fd)
            }
            chmodSync(path, file.mode)
            if ((await localDigest(path)) !== file.sha256)
              throw new Error('恢复文件回读摘要不匹配。')
          }
        }
        if (process.platform === 'win32')
          await command(
            this.wsl,
            [
              '--import-in-place',
              'Tianpeng',
              join(root, 'wsl', layout.host.diskName)
            ],
            process.env,
            120_000
          )
        const host = await this.#host(),
          disk = lstatSync(join(host.directory, host.diskName), {
            bigint: true
          })
        if (process.platform !== 'win32') {
          const parents = new Set(
            receipt.files
              .filter(
                (file) =>
                  !['owned.json', 'backup-layout.json'].includes(file.name)
              )
              .map((file) => dirname(localChildPath(root, file.name)))
          )
          for (const parent of parents) {
            const fd = openSync(
              parent,
              constants.O_RDONLY | constants.O_DIRECTORY | constants.O_NOFOLLOW
            )
            try {
              fsyncSync(fd)
            } finally {
              closeSync(fd)
            }
          }
        }
        this.#save('host-owned.json', {
          schemaVersion: 1,
          installationId: owned.installationId,
          buildId: owned.buildId,
          instanceId: receipt.binding.instanceId,
          host,
          diskDev: String(disk.dev),
          diskIno: String(disk.ino),
          recordedAt: new Date().toISOString()
        })
        this.#save('owned.json', owned)
        this.restorationId = randomUUID()
        this.#save('restored.json', { id: this.restorationId })
        this.#toolsDirectory = join(root, cacheName)
        progress(
          'restored',
          '备份已恢复；请手动启动、重新配对并核验实际保护和材料身份。'
        )
        this.#state(
          'available',
          '已恢复原客体；请手动连接。未结案结果保持待核验，材料身份仍需检查。'
        )
        rmSync(stage, { recursive: true })
        return { ...receipt, directory: root }
      } catch (error) {
        if (!installed && existsSync(stage)) rmSync(stage, { recursive: true })
        // Once installation begins, retain all partial state for explicit inspection.
        throw error
      }
    })
  }

  async isRunning(): Promise<boolean | null> {
    if (!existsSync(join(this.directory, 'owned.json'))) return false
    try {
      if (process.platform === 'win32')
        return (
          await command(
            this.wsl,
            ['--list', '--running', '--quiet'],
            process.env,
            5000
          )
        )
          .replaceAll('\0', '')
          .split(/\r?\n/u)
          .some((line) => line.trim().toLowerCase() === 'tianpeng')
      if (process.platform === 'darwin') {
        const owned = this.#owned()
        if (!owned) return false
        await this.#tools(owned.tools)
        const value = z
          .object({ status: z.string() })
          .parse(
            JSON.parse(
              await command(
                this.lima,
                ['list', '--json', this.name],
                this.env,
                5000
              )
            )
          )
        return value.status === 'Running'
          ? true
          : value.status === 'Stopped'
            ? false
            : null
      }
      return false
    } catch {
      return null
    }
  }
  closeRelay() {
    for (const child of this.#children) child.kill()
    this.#relay?.close()
    this.#relay = undefined
  }
}
