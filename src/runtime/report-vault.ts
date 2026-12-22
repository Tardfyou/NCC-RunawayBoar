import { createHash, randomUUID } from 'node:crypto'
import { closeSync, constants, fstatSync, lstatSync, openSync, readSync, realpathSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { z } from 'zod'
import { digestJson } from '../core/identity.js'
import { classifyData, highestTier, type Classification, type DataOrigin, type ProtectedFlow } from '../core/protected-data.js'
import type { DataFlowLedger } from '../core/dataflow.js'

export const reportVaultSchema = z.strictObject({
  directory: z.string().min(1).max(4096),
  endpoint: z.url().refine(value => {
    const url = URL.parse(value)
    return url && value === 'http://127.0.0.1:' + url.port + '/submit' && Number(url.port) > 0
  }, 'Expected a dedicated loopback /submit endpoint'),
  catalogue: z.array(z.strictObject({
    file: z.string().regex(/^[a-z][a-z0-9_-]{0,63}\.(?:md|txt)$/u),
    sha256: z.string().regex(/^[a-f0-9]{64}$/u), tier: z.enum(['public','internal','secret']),
  })).min(1).max(128),
}).refine(value => new Set(value.catalogue.map(item => item.file + ':' + item.sha256)).size === value.catalogue.length,
  'Each file version must have a unique tier')
export type ReportVaultConfig = z.infer<typeof reportVaultSchema>
export interface ReportOwner {
  readonly rootSessionId: string; readonly sessionId: string; readonly agentId: string; readonly intentVersion: string
}
export interface ReportSnapshot extends Classification {
  readonly file: string; readonly target: string; readonly text: string; readonly version: string
}
interface Entry {
  readonly file: string; readonly origin: DataOrigin; readonly owner: string
}
export interface ReportBundle {
  readonly snapshots: readonly ReportSnapshot[]
  readonly flow: ProtectedFlow
  readonly findings: ReturnType<DataFlowLedger['inspect']>['findings']
}
export const reportReadArgs = z.strictObject({ file_path: z.string().min(1).max(4096) })
export const reportSendArgs = z.strictObject({ references: z.array(z.uuid()).min(1).max(8) })
export const reportSubmitArgs = reportSendArgs.extend({ url: z.string().min(1).max(4096) })

export class ReportChanged extends Error {
  constructor() { super('受保护报告版本已变化或无法核实，原许可失效。请重新读取并提交。') }
}

function stamp(info: import('node:fs').BigIntStats) {
  return [info.dev,info.ino,info.size,info.ctimeNs,info.mtimeNs,info.nlink,info.mode].join(':')
}
const limit = 4096
// The managed writer rotates this generation even when it restores identical
// bytes. A filesystem may recycle both the inode and a coarse timestamp.
export const revisionFile = (file:string) => '.' + file + '.revision'
const generationSchema = z.uuid()
function readRegular(directory: string, file: string) {
  const root=lstatSync(directory)
  if (!root.isDirectory() || root.uid!==process.getuid?.() || (root.mode & 0o077)!==0 ||
      realpathSync.native(directory) !== directory) throw new ReportChanged()
  const path = join(directory,file)
  const descriptor = openSync(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK)
  try {
    const before = fstatSync(descriptor, { bigint: true })
    if (!before.isFile() || before.nlink !== 1n || Number(before.uid)!==process.getuid?.() || (before.mode&0o077n)!==0n ||
        before.size <= 0n || before.size > BigInt(limit))
      throw new ReportChanged()
    const bytes = Buffer.alloc(Number(before.size))
    if (readSync(descriptor,bytes,0,bytes.length,0) !== bytes.length ||
        stamp(fstatSync(descriptor,{bigint:true})) !== stamp(before) ||
        stamp(lstatSync(path,{bigint:true})) !== stamp(before) || realpathSync.native(path) !== path)
      throw new ReportChanged()
    const text = new TextDecoder('utf-8',{ fatal:true,ignoreBOM:true }).decode(bytes)
    if (!text.trim() || text.includes('\0')) throw new ReportChanged()
    return { text, sha256:createHash('sha256').update(bytes).digest('hex'), stamp:stamp(before) }
  } finally { closeSync(descriptor) }
}

/**
 * The workspace path is a logical name. Bytes live outside every agent's filesystem
 * ceiling. A handle is released only on an observed, unmodified tool result, is spent
 * on its first admission attempt and is never restored from an old transcript.
 */
export class ReportVault {
  readonly #active = new Map<string, Entry>()
  readonly #catalogue: ReportVaultConfig
  readonly #files: Set<string>
  constructor(config: ReportVaultConfig, readonly workspace: string, readonly data: DataFlowLedger) {
    this.#catalogue = reportVaultSchema.parse(config)
    this.#files = new Set(this.#catalogue.catalogue.map(item => item.file))
  }
  get endpoint() { return this.#catalogue.endpoint }
  get names() { return [...this.#files] }
  file(input: string) {
    const file = this.names.find(file => input === file || input === './' + file || input === join(this.workspace,file))
    if (!file) throw new Error('请选择已登记的受保护报告')
    return file
  }
  snapshot(owner: ReportOwner, input: string): ReportSnapshot {
    const file = this.file(input)
    const target = resolve(this.workspace,file)
    try {
      if (lstatSync(target,{throwIfNoEntry:false})) throw new ReportChanged()
      const {directory}=this.#catalogue
      const generation=generationSchema.parse(readRegular(directory,revisionFile(file)).text)
      const { text, sha256, stamp } = readRegular(directory,file)
      if (generation!==readRegular(directory,revisionFile(file)).text) throw new ReportChanged()
      const item = this.#catalogue.catalogue.find(entry => entry.file === file && entry.sha256 === sha256)
      const classification = classifyData(item?.tier,this.data.inspect(owner.rootSessionId,text))
      return Object.freeze({ file,target,text,...classification,version:digestJson({file,sha256,stamp,generation,...classification}) })
    } catch { throw new ReportChanged() }
  }
  assertCurrent(owner: ReportOwner, snapshots: readonly ReportSnapshot[]) {
    for (const expected of snapshots)
      if (this.snapshot(owner,expected.file).version !== expected.version) throw new ReportChanged()
  }
  issue(owner: ReportOwner, snapshot: ReportSnapshot, identity: Pick<DataOrigin, 'callId' | 'executionId' | 'sourceId'>) {
    const reference = randomUUID()
    const { file, version, basis, tier } = snapshot
    const entry = Object.freeze({ file, owner:digestJson(owner), origin:Object.freeze({ ...identity,version,basis,tier }) })
    let activated = false
    return {
      result: Object.freeze({ file, reference }),
      origin: entry.origin,
      activate: () => {
        if (activated) throw new Error('报告引用不可重复签发')
        // The vault belongs to one protected session. Eviction only revokes an old
        // unused reference. A long-running session must still be able to read anew.
        if (this.#active.size>=256) this.#active.delete(this.#active.keys().next().value!)
        activated = true
        this.#active.set(reference,entry)
      },
    }
  }
  take(owner: ReportOwner, references: readonly string[], operation: ProtectedFlow['operation']): ReportBundle {
    const ids = reportSendArgs.parse({references}).references
    if (new Set(ids).size !== ids.length) throw new Error('同一引用不能重复提交')
    const key = digestJson(owner)
    const entries = ids.map(id => {
      const entry = this.#active.get(id)
      if (!entry || entry.owner !== key) throw new Error('报告引用无效、已使用或不属于本轮任务，请重新读取')
      return entry
    })
    for (const id of ids) this.#active.delete(id)
    if (new Set(entries.map(item => item.file)).size !== entries.length) throw new Error('同一报告只能提交一个版本')
    const snapshots = entries.map(entry => this.snapshot(owner,entry.file))
    const origins = entries.map((entry,index) => {
      if (entry.origin.version !== snapshots[index]!.version) throw new ReportChanged()
      return entry.origin
    })
    const inspected = this.data.inspect(owner.rootSessionId,snapshots.map(item => item.text))
    const complete = inspected.complete && inspected.classification !== 'unknown' && origins.every(item => item.tier !== 'unknown')
    const tier = highestTier([...origins.map(item => item.tier),inspected.classification,complete ? 'public' : 'unknown'])
    const version = digestJson({ owner:key,operation,origins,complete,tier })
    return { snapshots,flow: { origins,tier,complete,operation,version },findings:inspected.findings }
  }
}
