import {
  constants,
  openSync,
  fstatSync,
  closeSync,
  lstatSync,
  realpathSync,
  readSync,
  writeSync,
  writeFileSync,
  mkdirSync,
  fchownSync,
  fchmodSync,
  readdirSync,
  unlinkSync,
  fsyncSync
} from 'node:fs'
import { createHash } from 'node:crypto'
import { dirname, join } from 'node:path'
import { z } from 'zod'
import { loadProfile } from '../runtime/profile.js'
import { within, ResourceResolver } from '../core/resources.js'
import type { ServiceConfig } from './config.js'
import {
  materialName,
  materialUpload,
  type MaterialBatch,
  type MaterialSnapshot
} from './files-schema.js'
import { name } from './protocol.js'
import { statfsSync } from 'node:fs'

const sha = (bytes: Buffer) => createHash('sha256').update(bytes).digest('hex')
const readBounded = (fd: number, limit: number) => {
  const stat = fstatSync(fd)
  if (!stat.isFile() || stat.nlink !== 1 || stat.size > limit)
    throw new Error('Material type, aliases or size refused')
  const buffer = Buffer.alloc(limit + 1)
  let length = 0,
    count: number
  while (
    length <= limit &&
    (count = readSync(fd, buffer, length, limit + 1 - length, null)) > 0
  )
    length += count
  const bytes = buffer.subarray(0, length)
  const after = fstatSync(fd)
  if (
    bytes.length > limit ||
    stat.size !== after.size ||
    stat.mtimeMs !== after.mtimeMs ||
    stat.ctimeMs !== after.ctimeMs
  )
    throw new Error('Material changed while reading')
  return bytes
}
const controlManifest = z.strictObject({
  batch: z.object({
    id: z.uuid(),
    workspaceId: name,
    modelId: name,
    directory: z.string(),
    files: z.array(
      z.object({ name: materialName, sha256: z.string(), bytes: z.number() })
    )
  }),
  dev: z.string(),
  ino: z.string(),
  cwdDev: z.string(),
  cwdIno: z.string()
})

/** Only called by the fixed root helper. File bytes are never executed or parsed here. */
export function materialControl(
  config: ServiceConfig,
  jobId: string,
  accessUid: number,
  taskUid: number,
  taskGid: number
) {
  z.uuid().parse(jobId)
  const spool = join(config.dataDirectory, 'jobs', jobId + '.json')
  const fd = openSync(
    spool,
    constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK
  )
  let raw: Buffer
  try {
    const stat = fstatSync(fd)
    if (stat.uid !== accessUid || stat.mode & 0o077)
      throw new Error('Invalid material spool')
    raw = readBounded(fd, 6_000_000)
  } finally {
    closeSync(fd)
  }
  const job = z
    .strictObject({
      operation: z.enum(['import', 'snapshot']),
      batchId: z.uuid(),
      workspaceId: name,
      modelId: name,
      files: materialUpload.shape.files.optional()
    })
    .parse(JSON.parse(raw.toString('utf8')))
  const workspace = config.workspaces.find(
      (item) => item.id === job.workspaceId
    ),
    model = workspace?.models.find((item) => item.id === job.modelId)
  if (!model) throw new Error('Unknown material workspace')
  const control = lstatSync(model.profileFile)
  if (
    !control.isFile() ||
    control.nlink !== 1 ||
    control.uid !== 0 ||
    control.mode & 0o022 ||
    realpathSync.native(model.profileFile) !== model.profileFile
  )
    throw new Error('Untrusted material profile')
  const profile = loadProfile(model.profileFile),
    cwd = profile.grant.cwd
  if (
    !profile.grant.permissions.read ||
    !profile.grant.readRoots.some((root) => within(cwd, root))
  )
    throw new Error('Workspace material read permission required')
  const parent = lstatSync(dirname(cwd))
  if (
    parent.uid !== 0 ||
    parent.mode & 0o022 ||
    realpathSync.native(cwd) !== cwd
  )
    throw new Error(
      'Material workspace must have an immovable administrator parent'
    )
  const rootFd = openSync(
    cwd,
    constants.O_RDONLY | constants.O_DIRECTORY | constants.O_NOFOLLOW
  )
  const manifestRoot = '/srv/ncc-tasks/materials'
  mkdirSync(manifestRoot, { recursive: true, mode: 0o700 })
  const manifests = lstatSync(manifestRoot)
  if (
    manifests.uid !== 0 ||
    manifests.mode & 0o077 ||
    realpathSync.native(manifestRoot) !== manifestRoot
  )
    throw new Error('Unprotected material manifests')
  const manifestPath = join(manifestRoot, job.batchId + '.json'),
    directory = 'materials-' + job.batchId
  try {
    const pinnedCwd = fstatSync(rootFd)
    if (job.operation === 'import') {
      const free = statfsSync(cwd)
      if (free.bavail * free.bsize < 260 * 1024 ** 2)
        throw new Error('Insufficient material storage space')
      if (!job.files) throw new Error('Missing material bytes')
      const seen = new Set<string>()
      let total = 0
      const files = job.files.map((file) => {
        const bytes = Buffer.from(file.base64, 'base64'),
          normalized = file.name.toLocaleLowerCase('en-US')
        total += bytes.length
        if (
          seen.has(normalized) ||
          file.base64 !== bytes.toString('base64') ||
          bytes.length > 1_048_576 ||
          sha(bytes) !== file.sha256 ||
          total > 4_194_304
        )
          throw new Error('Invalid material batch')
        seen.add(normalized)
        return { ...file, bytes }
      })
      try {
        lstatSync(manifestPath)
        throw new Error('Material batch already exists')
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
      }
      const destination = '/proc/self/fd/' + rootFd + '/' + directory
      mkdirSync(destination, { mode: 0o770 })
      const batchFd = openSync(
        destination,
        constants.O_RDONLY | constants.O_DIRECTORY | constants.O_NOFOLLOW
      )
      try {
        fchownSync(batchFd, 0, taskGid)
        fchmodSync(batchFd, 0o770)
        for (const file of files) {
          const path = '/proc/self/fd/' + batchFd + '/' + file.name
          const published = openSync(
            path,
            constants.O_CREAT |
              constants.O_EXCL |
              constants.O_WRONLY |
              constants.O_NOFOLLOW,
            0o600
          )
          try {
            fchownSync(published, taskUid, taskGid)
            let offset = 0
            while (offset < file.bytes.length)
              offset += writeSync(published, file.bytes, offset)
            fsyncSync(published)
          } finally {
            closeSync(published)
          }
        }
        fsyncSync(batchFd)
        const batch: MaterialBatch = {
          id: job.batchId,
          workspaceId: job.workspaceId,
          modelId: job.modelId,
          directory,
          files: files.map((file) => ({
            name: file.name,
            sha256: file.sha256,
            bytes: file.bytes.length
          }))
        }
        const stat = fstatSync(batchFd)
        writeFileSync(
          manifestPath,
          JSON.stringify({
            batch,
            dev: String(stat.dev),
            ino: String(stat.ino),
            cwdDev: String(pinnedCwd.dev),
            cwdIno: String(pinnedCwd.ino)
          }),
          { mode: 0o600, flag: 'wx' }
        )
        const manifestFd = openSync(
          manifestPath,
          constants.O_RDONLY | constants.O_NOFOLLOW
        )
        try {
          fsyncSync(manifestFd)
        } finally {
          closeSync(manifestFd)
        }
        fsyncSync(rootFd)
        return batch
      } finally {
        closeSync(batchFd)
      }
    }
    const manifestFd = openSync(
      manifestPath,
      constants.O_RDONLY | constants.O_NOFOLLOW
    )
    let manifest: z.infer<typeof controlManifest>
    try {
      if (fstatSync(manifestFd).uid !== 0 || fstatSync(manifestFd).mode & 0o077)
        throw new Error('Untrusted material manifest')
      manifest = controlManifest.parse(
        JSON.parse(readBounded(manifestFd, 32_768).toString('utf8'))
      )
    } finally {
      closeSync(manifestFd)
    }
    if (
      manifest.batch.id !== job.batchId ||
      manifest.batch.workspaceId !== job.workspaceId ||
      manifest.batch.modelId !== job.modelId ||
      manifest.cwdDev !== String(pinnedCwd.dev) ||
      manifest.cwdIno !== String(pinnedCwd.ino)
    )
      throw new Error('Material ownership or workspace changed')
    const batchFd = openSync(
      '/proc/self/fd/' + rootFd + '/' + directory,
      constants.O_RDONLY | constants.O_DIRECTORY | constants.O_NOFOLLOW
    )
    try {
      const stat = fstatSync(batchFd)
      if (
        String(stat.dev) !== manifest.dev ||
        String(stat.ino) !== manifest.ino
      )
        throw new Error('Material directory identity changed')
      const entries = readdirSync('/proc/self/fd/' + batchFd)
      if (entries.length > 64) throw new Error('Material file count exceeded')
      let total = 0
      const result: MaterialSnapshot = {
        files: [],
        missing: manifest.batch.files
          .filter((file) => !entries.includes(file.name))
          .map((file) => file.name)
      }
      const resolver = new ResourceResolver(cwd),
        folded = new Set<string>()
      for (const entry of entries.sort()) {
        materialName.parse(entry)
        if (folded.has(entry.toLowerCase()))
          throw new Error('Ambiguous material names')
        folded.add(entry.toLowerCase())
        if (resolver.storedPathSensitive(entry, join(cwd, directory)))
          throw new Error('Sensitive material path refused')
        const fileFd = openSync(
          '/proc/self/fd/' + batchFd + '/' + entry,
          constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK
        )
        try {
          const bytes = readBounded(fileFd, 1_048_576),
            digest = sha(bytes),
            original = manifest.batch.files.find((file) => file.name === entry)
          total += bytes.length
          if (total > 4_194_304) throw new Error('Material batch size exceeded')
          result.files.push({
            name: entry,
            sha256: digest,
            bytes: bytes.length,
            base64: bytes.toString('base64'),
            originalSha256: original?.sha256 ?? null,
            state: !original
              ? 'created'
              : original.sha256 === digest
                ? 'unchanged'
                : 'modified'
          })
        } finally {
          closeSync(fileFd)
        }
      }
      return result
    } finally {
      closeSync(batchFd)
    }
  } finally {
    closeSync(rootFd)
    try {
      unlinkSync(spool)
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
    }
  }
}
