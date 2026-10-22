import { createHash, randomUUID } from 'node:crypto'
import {
  closeSync,
  constants,
  fstatSync,
  fsyncSync,
  ftruncateSync,
  lstatSync,
  openSync,
  readSync,
  realpathSync,
  writeSync,
  type BigIntStats
} from 'node:fs'
import { dirname, isAbsolute, parse, resolve, sep } from 'node:path'
import { materialName } from '../service/files-schema.js'

const hash = (bytes: Buffer | string) =>
  createHash('sha256').update(bytes).digest('hex')
const limit = 1_048_576
interface Pin {
  path: string
  dev: string
  ino: string
  sha256: string
  parents: { path: string; dev: string; ino: string }[]
}
function read(fd: number): Buffer {
  const stat = fstatSync(fd, { bigint: true })
  if (!stat.isFile() || stat.nlink !== 1n || stat.size > BigInt(limit))
    throw new Error('文件类型、链接或大小不受支持。')
  const bytes = Buffer.alloc(limit + 1)
  let size = 0,
    count: number
  while (
    size <= limit &&
    (count = readSync(fd, bytes, size, limit + 1 - size, size)) > 0
  )
    size += count
  const after = fstatSync(fd, { bigint: true })
  if (
    size > limit ||
    stat.size !== after.size ||
    stat.mtimeNs !== after.mtimeNs ||
    stat.ctimeNs !== after.ctimeNs
  )
    throw new Error('读取期间文件已变化。')
  return bytes.subarray(0, size)
}
function identity(stat: BigIntStats) {
  return { dev: String(stat.dev), ino: String(stat.ino) }
}

/** Paths enter only from native pickers. A server supplies bytes and a leaf name, never an output path. */
export class HostFileManager {
  #imports = new Map<string, Map<string, Pin>>()
  constructor(
    readonly auditFile: string,
    readonly protectedPaths: readonly string[] = []
  ) {}
  key(connection: string, instance: string, batch: string) {
    return connection + ':' + instance + ':' + batch
  }
  validate(path: string) {
    if (
      !isAbsolute(path) ||
      path !== resolve(path) ||
      /[\x00-\x1f\x7f]/u.test(path)
    )
      throw new Error('请使用规范的本机绝对路径。')
    if (
      process.platform === 'win32' &&
      (!/^[A-Za-z]:\\/u.test(path) ||
        path.slice(2).includes(':') ||
        path.split(/[\\/]/u).some((part) => /[. ]$/u.test(part)))
    )
      throw new Error('不支持网络路径、设备路径或路径别名。')
    materialName.parse(parse(path).base)
    const folded = path.normalize('NFKC').replaceAll('\\', '/').toLowerCase()
    const components = folded.split('/').filter(Boolean)
    if (
      components.slice(0, -1).some((part) => part.startsWith('.')) ||
      components.includes('appdata') ||
      components.includes('library') ||
      /^(?:ntuser(?:\..*)?\.dat|usrclass\.dat|autorun\.inf|desktop\.ini)$/iu.test(
        parse(path).base
      )
    )
      throw new Error('隐藏配置目录、应用数据和自启动位置不支持导入或导出。')
    if (
      /(?:^|\/)(?:\.ssh|\.aws|\.azure|\.gnupg|\.kube|\.docker)(?:\/|$)/u.test(
        folded
      ) ||
      /\/(?:launchagents|launchdaemons|startup|start menu\/programs\/startup)(?:\/|$)/u.test(
        folded
      ) ||
      /\/\.config\/(?:autostart|systemd)(?:\/|$)/u.test(folded) ||
      /^\/(?:etc|private\/etc|sys|proc|dev|usr|bin|sbin|system|library|applications|var\/root)(?:\/|$)/u.test(
        folded
      ) ||
      /^[a-z]:\/(?:windows|program files(?: \(x86\))?|programdata)(?:\/|$)/u.test(
        folded
      )
    )
      throw new Error('敏感、系统或自启动位置不支持导出。')
    for (const protectedPath of this.protectedPaths) {
      const roots = [resolve(protectedPath)]
      try {
        roots.push(realpathSync.native(protectedPath))
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
      }
      for (const value of roots) {
        const root = value.toLowerCase()
        if (
          path.toLowerCase() === root ||
          path.toLowerCase().startsWith(root + sep)
        )
          throw new Error('不能导出到应用或凭据目录。')
      }
    }
    const parents: Pin['parents'] = []
    let parent = dirname(path)
    for (;;) {
      const stat = lstatSync(parent, { bigint: true })
      if (
        !stat.isDirectory() ||
        stat.isSymbolicLink() ||
        realpathSync.native(parent) !== parent
      )
        throw new Error('目录包含链接或其他路径别名。')
      parents.push({ path: parent, ...identity(stat) })
      const next = dirname(parent)
      if (next === parent) break
      parent = next
    }
    return parents
  }
  capture(path: string): { pin: Pin; bytes: Buffer } {
    const parents = this.validate(path)
    const fd = openSync(
      path,
      constants.O_RDONLY |
        (constants.O_NOFOLLOW ?? 0) |
        (constants.O_NONBLOCK ?? 0)
    )
    try {
      if (
        lstatSync(path).isSymbolicLink() ||
        realpathSync.native(path) !== path
      )
        throw new Error('不支持文件链接。')
      const bytes = read(fd),
        stat = fstatSync(fd, { bigint: true })
      const named = lstatSync(path, { bigint: true })
      if (named.dev !== stat.dev || named.ino !== stat.ino)
        throw new Error('文件身份已变化。')
      if (
        !stat.ino ||
        JSON.stringify(this.validate(path)) !== JSON.stringify(parents)
      )
        throw new Error('文件或目录身份不可验证。')
      return {
        pin: { path, ...identity(stat), sha256: hash(bytes), parents },
        bytes
      }
    } finally {
      closeSync(fd)
    }
  }
  stage(paths: string[]) {
    if (!paths.length || paths.length > 32)
      throw new Error('一次请选择 1 至 32 个文件。')
    let size = 0
    const pins = new Map<string, Pin>(),
      names = new Set<string>()
    const files = paths.map((path) => {
      const name = materialName.parse(parse(path).base)
      if (names.has(name.toLowerCase())) throw new Error('材料文件名不能重复。')
      names.add(name.toLowerCase())
      const { pin, bytes } = this.capture(path)
      size += bytes.length
      if (size > 4_194_304)
        throw new Error('单批材料最多 4 MiB，每个文件最多 1 MiB。')
      pins.set(name, pin)
      return { name, base64: bytes.toString('base64'), sha256: pin.sha256 }
    })
    return { files, bind: (key: string) => this.#imports.set(key, pins) }
  }
  original(key: string, name: string) {
    return this.#imports.get(key)?.get(name)
  }
  record(kind: string, path: string, data: unknown) {
    const fd = openSync(
      this.auditFile,
      constants.O_WRONLY |
        constants.O_APPEND |
        constants.O_CREAT |
        (constants.O_NOFOLLOW ?? 0),
      0o600
    )
    try {
      const stat = fstatSync(fd)
      if (!stat.isFile() || stat.nlink !== 1 || stat.size > 4_194_304)
        throw new Error('导出审计不可用或已达配额。')
      const bytes = Buffer.from(
        JSON.stringify({
          id: randomUUID(),
          time: new Date().toISOString(),
          kind,
          targetDigest: hash(path),
          data
        }) + '\n'
      )
      let offset = 0
      while (offset < bytes.length) offset += writeSync(fd, bytes, offset)
      fsyncSync(fd)
    } finally {
      closeSync(fd)
    }
  }
  write(path: string, bytes: Buffer, expectedSha: string, base: Pin | null) {
    if (bytes.length > limit || hash(bytes) !== expectedSha)
      throw new Error('导出内容摘要或大小不符。')
    const parents = this.validate(path)
    if (
      base &&
      (base.path !== path ||
        JSON.stringify(parents) !== JSON.stringify(base.parents))
    )
      throw new Error('目标目录身份已变化。')
    this.record('export.requested', path, {
      sha256: expectedSha,
      baseSha256: base?.sha256 ?? null
    })
    let fd: number | undefined,
      started = false
    try {
      fd = openSync(
        path,
        constants.O_RDWR |
          (constants.O_NOFOLLOW ?? 0) |
          (constants.O_NONBLOCK ?? 0) |
          (base ? 0 : constants.O_CREAT | constants.O_EXCL),
        0o600
      )
      if (!base) started = true
      const stat = fstatSync(fd, { bigint: true }),
        named = lstatSync(path, { bigint: true })
      if (
        named.isSymbolicLink() ||
        !stat.ino ||
        named.dev !== stat.dev ||
        named.ino !== stat.ino ||
        !stat.isFile() ||
        stat.nlink !== 1n ||
        realpathSync.native(path) !== path
      )
        throw new Error('目标文件身份或链接已变化。')
      if (
        base &&
        (String(stat.dev) !== base.dev ||
          String(stat.ino) !== base.ino ||
          hash(read(fd)) !== base.sha256)
      )
        throw new Error('本机文件已修改，请重新导入或选择另存位置。')
      if (JSON.stringify(this.validate(path)) !== JSON.stringify(parents))
        throw new Error('目标目录身份已变化。')
      started = true
      let offset = 0
      while (offset < bytes.length)
        offset += writeSync(fd, bytes, offset, bytes.length - offset, offset)
      ftruncateSync(fd, bytes.length)
      fsyncSync(fd)
      const after = lstatSync(path, { bigint: true })
      if (
        after.dev !== stat.dev ||
        after.ino !== stat.ino ||
        hash(read(fd)) !== expectedSha ||
        JSON.stringify(this.validate(path)) !== JSON.stringify(parents)
      )
        throw new Error('写入结果需要核验。')
      this.record('export.written', path, {
        sha256: expectedSha,
        bytes: bytes.length
      })
      const captured = this.capture(path)
      if (base) Object.assign(base, captured.pin)
      return { status: 'written' as const, sha256: expectedSha }
    } catch (error) {
      this.record(started ? 'export.unknown' : 'export.refused', path, {
        sha256: expectedSha
      })
      if (started) return { status: 'unknown' as const, sha256: expectedSha }
      throw error
    } finally {
      if (fd !== undefined) closeSync(fd)
    }
  }
}
