import {
  constants,
  closeSync,
  fstatSync,
  lstatSync,
  openSync,
  readSync,
  realpathSync
} from 'node:fs'
import { dirname, isAbsolute, join, resolve, win32 } from 'node:path'
import { parseDocument } from 'yaml'
import { z } from 'zod'

export type HostIdentity = {
  platform: 'win32' | 'darwin'
  directory: string
  dev: string
  ino: string
  registrationId?: string
  diskName: string
}

const refused = () =>
  new Error('本机环境目录、注册身份或配置不符合本产品要求。')
const sha256 = /^[a-f0-9]{64}$/u
const guid = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/iu
const windowsPath = (path: string) =>
  win32
    .normalize(path.replace(/^\\\\\?\\/u, ''))
    .replace(/\\+$/u, '')
    .toLowerCase()
const equalPath = (left: string, right: string) =>
  process.platform === 'win32'
    ? windowsPath(left) === windowsPath(right)
    : left === right

/** Inspect every ancestor as well: a safe leaf may still sit behind a link. */
export function assertHostDirectory(path: string) {
  if (!isAbsolute(path) || !equalPath(resolve(path), path)) throw refused()
  for (let current = path; ; current = dirname(current)) {
    const stat = lstatSync(current, { bigint: true })
    if (!stat.isDirectory() || stat.isSymbolicLink()) throw refused()
    if (dirname(current) === current) break
  }
  const directory = realpathSync.native(path)
  if (!equalPath(directory, path)) throw refused()
  const stat = lstatSync(directory, { bigint: true })
  return { directory, dev: String(stat.dev), ino: String(stat.ino) }
}

function present(path: string) {
  try {
    lstatSync(path)
    return true
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return false
    throw error
  }
}

function ordinaryFile(path: string, maximum?: number) {
  assertHostDirectory(dirname(path))
  const stat = lstatSync(path, { bigint: true })
  if (
    !stat.isFile() ||
    stat.isSymbolicLink() ||
    stat.nlink !== 1n ||
    (maximum !== undefined && stat.size > BigInt(maximum)) ||
    !equalPath(realpathSync.native(path), path)
  )
    throw refused()
  return stat
}

function configurationText(path: string) {
  const expected = ordinaryFile(path, 65_536),
    fd = openSync(
      path,
      constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK
    )
  try {
    const before = fstatSync(fd, { bigint: true })
    if (
      !before.isFile() ||
      before.nlink !== 1n ||
      before.dev !== expected.dev ||
      before.ino !== expected.ino ||
      before.size > 65_536n
    )
      throw refused()
    const bytes = Buffer.alloc(65_537)
    let length = 0,
      count: number
    while (
      length < bytes.length &&
      (count = readSync(fd, bytes, length, bytes.length - length, null)) > 0
    )
      length += count
    const after = fstatSync(fd, { bigint: true }),
      current = ordinaryFile(path, 65_536)
    if (
      length > 65_536 ||
      before.size !== BigInt(length) ||
      before.size !== after.size ||
      before.mtimeNs !== after.mtimeNs ||
      before.ctimeNs !== after.ctimeNs ||
      before.dev !== current.dev ||
      before.ino !== current.ino
    )
      throw refused()
    return bytes.subarray(0, length).toString('utf8')
  } finally {
    closeSync(fd)
  }
}

const registration = z.strictObject({
  id: z.string().min(36).max(38),
  BasePath: z.string().min(1).max(32_768),
  VhdFileName: z.string().max(128).nullable().optional(),
  Version: z.literal(2)
})

/** Parse only the fixed registry query below, never localized `wsl --list` text. */
export function parseWslRegistration(output: string, expectedBase: string) {
  if (Buffer.byteLength(output) > 65_536) throw refused()
  const items = z.array(registration).length(1).parse(JSON.parse(output.trim()))
  const item = items[0]!
  const id =
    item.id.startsWith('{') && item.id.endsWith('}')
      ? item.id.slice(1, -1)
      : item.id
  const diskName = item.VhdFileName ?? 'ext4.vhdx'
  if (
    !guid.test(id) ||
    !win32.isAbsolute(item.BasePath) ||
    !win32.isAbsolute(expectedBase) ||
    windowsPath(item.BasePath) !== windowsPath(expectedBase) ||
    !/^[A-Za-z0-9][A-Za-z0-9._-]{0,121}\.vhdx$/iu.test(diskName) ||
    /^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/iu.test(diskName)
  )
    throw refused()
  return {
    id: id.toLowerCase(),
    basePath: expectedBase,
    diskName,
    version: 2 as const
  }
}

// The script contains no interpolated path, name or user-supplied expression.
const wslRegistrationQuery = [
  '$ErrorActionPreference="Stop"',
  '[Console]::OutputEncoding=[System.Text.UTF8Encoding]::new($false)',
  '$items=@(Get-ChildItem -LiteralPath "Registry::HKEY_CURRENT_USER\\Software\\Microsoft\\Windows\\CurrentVersion\\Lxss" | ForEach-Object {',
  '$name=$_.GetValue("DistributionName")',
  'if ($name -is [string] -and [string]::Equals($name,"Tianpeng",[System.StringComparison]::OrdinalIgnoreCase)) {',
  '[pscustomobject]@{id=$_.PSChildName;BasePath=$_.GetValue("BasePath");VhdFileName=$_.GetValue("VhdFileName");Version=$_.GetValue("Version")}',
  '}',
  '})',
  'ConvertTo-Json -InputObject $items -Compress'
].join(';')

const legacyPortIgnore = z.strictObject({
  guestPortRange: z.tuple([z.literal(1), z.literal(65535)]),
  ignore: z.literal(true)
})
const isolatedPortIgnore = legacyPortIgnore.extend({
  guestIP: z.literal('0.0.0.0'),
  guestIPMustBeZero: z.literal(false),
  proto: z.literal('any')
})
const productConfiguration = z.strictObject({
  vmType: z.literal('vz'),
  arch: z.enum(['aarch64', 'x86_64']),
  cpus: z.number().int().min(2).max(16),
  memory: z.string().regex(/^[0-9]+GiB$/u),
  disk: z.string().regex(/^[0-9]+GiB$/u),
  images: z
    .array(
      z.strictObject({
        location: z.string(),
        arch: z.enum(['aarch64', 'x86_64']),
        digest: z.string().regex(/^sha256:[a-f0-9]{64}$/u)
      })
    )
    .length(1),
  user: z.strictObject({
    name: z.literal('ncc-desktop'),
    uid: z.literal(1000),
    home: z.literal('/home/ncc-desktop'),
    shell: z.literal('/bin/bash')
  }),
  mounts: z.array(z.never()).length(0),
  additionalDisks: z.array(z.never()).length(0).optional(),
  ssh: z.strictObject({
    forwardAgent: z.literal(false),
    forwardX11: z.literal(false)
  }),
  containerd: z.strictObject({
    system: z.literal(false),
    user: z.literal(false)
  }),
  // The old exact rule remains readable for ownership-bound maintenance only.
  portForwards: z
    .array(z.union([isolatedPortIgnore, legacyPortIgnore]))
    .length(1)
})

function inspectMacConfiguration(
  root: string,
  directory: string,
  execution = false
) {
  for (const name of ['basedisk', 'diffdisk', 'iso', 'image'])
    if (present(join(directory, name))) throw refused()
  const configDirectory = join(root, 'lima', '_config')
  assertHostDirectory(configDirectory)
  for (const name of ['default.yaml', 'override.yaml', 'base.yaml'])
    if (present(join(configDirectory, name))) throw refused()
  const path = join(directory, 'lima.yaml')
  const document = parseDocument(configurationText(path), {
    uniqueKeys: true
  })
  if (document.errors.length || document.warnings.length) throw refused()
  const config = productConfiguration.parse(document.toJS({ maxAliasCount: 0 }))
  if (
    execution &&
    !isolatedPortIgnore.safeParse(config.portForwards[0]).success
  )
    throw new Error(
      '本机环境仍使用旧版端口隔离配置，已拒绝启动和新任务。请先停止并备份原环境；原数据会保留，配置不会自动改写。'
    )
  const image = config.images[0]!,
    digest = image.digest.slice('sha256:'.length)
  if (
    config.arch !== (process.arch === 'arm64' ? 'aarch64' : 'x86_64') ||
    image.arch !== config.arch ||
    !sha256.test(digest) ||
    image.location !== join(root, 'image-' + digest) ||
    Number.parseInt(config.memory) < 2 ||
    Number.parseInt(config.memory) > 32 ||
    Number.parseInt(config.disk) < 8 ||
    Number.parseInt(config.disk) > 256
  )
    throw refused()
  // Linux VZ uses a self-contained raw disk. Never follow an old qcow2 backing chain.
  const disk = join(directory, 'disk')
  const expected = ordinaryFile(disk)
  const fd = openSync(disk, constants.O_RDONLY | constants.O_NOFOLLOW)
  try {
    const stat = fstatSync(fd, { bigint: true }),
      header = Buffer.alloc(4)
    if (
      !stat.isFile() ||
      stat.nlink !== 1n ||
      stat.size < 4n ||
      stat.dev !== expected.dev ||
      stat.ino !== expected.ino ||
      readSync(fd, header, 0, 4, 0) !== 4
    )
      throw refused()
    if (header.equals(Buffer.from([0x51, 0x46, 0x49, 0xfb]))) throw refused()
  } finally {
    closeSync(fd)
  }
}

/** Execution needs the current network boundary; old owned files stay maintainable. */
export function assertLocalExecutionConfiguration(directory: string) {
  if (process.platform !== 'darwin') return
  const root = assertHostDirectory(directory).directory,
    host = assertHostDirectory(join(root, 'lima', 'tianpeng'))
  inspectMacConfiguration(root, host.directory, true)
}

export async function inspectLocalHost(
  directory: string,
  run: (executable: string, args: string[]) => Promise<string>
): Promise<HostIdentity> {
  const root = assertHostDirectory(directory).directory
  if (process.platform === 'win32') {
    const host = assertHostDirectory(join(root, 'wsl')),
      output = await run(
        win32.join(
          process.env.SystemRoot ?? 'C:\\Windows',
          'System32',
          'WindowsPowerShell',
          'v1.0',
          'powershell.exe'
        ),
        [
          '-NoLogo',
          '-NoProfile',
          '-NonInteractive',
          '-Command',
          wslRegistrationQuery
        ]
      ),
      entry = parseWslRegistration(output, host.directory),
      identity: HostIdentity = {
        platform: 'win32',
        ...host,
        registrationId: entry.id,
        diskName: entry.diskName
      }
    localHostFiles(root, identity)
    return identity
  }
  if (process.platform !== 'darwin') throw refused()
  const host = assertHostDirectory(join(root, 'lima', 'tianpeng')),
    identity: HostIdentity = { platform: 'darwin', ...host, diskName: 'disk' }
  localHostFiles(root, identity)
  return identity
}

/** Persistent VM state only; hostagent recreates sockets, PIDs, cloud-init and SSH configuration. */
export function localHostFiles(
  root: string,
  host: HostIdentity
): {
  name: string
  path: string
  mode?: number
}[] {
  const canonicalRoot = assertHostDirectory(root).directory,
    relativeDirectory = host.platform === 'win32' ? 'wsl' : 'lima/tianpeng',
    expected = assertHostDirectory(join(canonicalRoot, relativeDirectory))
  if (
    !equalPath(host.directory, expected.directory) ||
    host.dev !== expected.dev ||
    host.ino !== expected.ino
  )
    throw refused()
  let names: string[]
  if (host.platform === 'win32') {
    if (
      !host.registrationId ||
      !guid.test(host.registrationId) ||
      !/^[A-Za-z0-9][A-Za-z0-9._-]{0,121}\.vhdx$/iu.test(host.diskName) ||
      /^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/iu.test(host.diskName)
    )
      throw refused()
    names = ['wsl/' + host.diskName]
  } else if (
    host.platform === 'darwin' &&
    host.diskName === 'disk' &&
    host.registrationId === undefined
  ) {
    inspectMacConfiguration(canonicalRoot, expected.directory)
    names = [
      'lima/tianpeng/disk',
      'lima/tianpeng/lima.yaml',
      'lima/tianpeng/lima-version',
      'lima/tianpeng/vz-identifier',
      'lima/_config/user',
      'lima/_config/user.pub'
    ]
    for (const name of ['vz-efi', 'kernel', 'kernel.cmdline', 'initrd'])
      if (present(join(expected.directory, name)))
        names.push('lima/tianpeng/' + name)
  } else throw refused()
  return names.map((name) => {
    const path = join(canonicalRoot, name),
      stat = ordinaryFile(path)
    return { name, path, mode: Number(stat.mode & 0o777n) }
  })
}

export function sameLocalHost(left: HostIdentity, right: HostIdentity) {
  return (
    left.platform === right.platform &&
    left.directory === right.directory &&
    left.dev === right.dev &&
    left.ino === right.ino &&
    left.registrationId === right.registrationId &&
    left.diskName === right.diskName
  )
}
