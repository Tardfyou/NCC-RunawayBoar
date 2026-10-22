import { createHash, createHmac, randomUUID } from 'node:crypto'
import { join, extname } from 'node:path'
import { writeFileSync, unlinkSync } from 'node:fs'
import { z } from 'zod'
import { EvidenceStore, evidenceEvent } from '../evidence/store.js'
import { InjectionDetector } from '../core/detector.js'
import { SourceRegistry, sourceKinds } from '../core/sources.js'
import { ResourceResolver } from '../core/resources.js'
import { DocumentParser } from '../ingress/document.js'
import { materialFile } from './files-schema.js'
import { ServiceStore, ServiceError, privateDirectory } from './store.js'
import { assertStorageBudget } from './storage-budget.js'

export const scanInput = z.strictObject({
  sessionId: z.uuid().optional(),
  kind: z.enum(sourceKinds).default('document'),
  text: z.string().min(1).max(262_144)
})
export const scanFileInput = z.strictObject({
  sessionId: z.uuid().optional(),
  file: materialFile
})
export class DetectionService {
  #busy = new Set<string>()
  #parsers = 0
  #closed = false
  #drained: (() => void) | undefined
  constructor(readonly store: ServiceStore) {
    privateDirectory(join(store.directory, 'detections'))
    privateDirectory(join(store.directory, 'detection-temp'))
    store.db.exec(
      'CREATE TABLE IF NOT EXISTS detections (id TEXT PRIMARY KEY, owner TEXT NOT NULL, created TEXT NOT NULL) STRICT'
    )
  }
  async #session<T>(
    owner: string,
    requested: string | undefined,
    operation: (context: {
      id: string
      evidence: EvidenceStore
      sources: SourceRegistry
      detector: InjectionDetector
    }) => Promise<T> | T
  ) {
    if (this.#closed) throw new ServiceError(503, '服务正在停止。')
    const id = requested ?? randomUUID()
    if (this.#busy.has(id))
      throw new ServiceError(409, '此检测会话正在扫描，请稍后提交下一段材料。')
    assertStorageBudget(
      join(this.store.directory, 'detections'),
      512 * 1024 ** 2,
      4 * 1024 ** 2
    )
    if (requested) {
      if (
        !this.store.db
          .prepare('SELECT id FROM detections WHERE id=? AND owner=?')
          .get(id, owner)
      )
        throw new ServiceError(404, '检测会话不存在。')
    } else {
      this.store.assertCapacity()
      if (
        (
          this.store.db
            .prepare('SELECT count(*) AS n FROM detections')
            .get() as { n: number }
        ).n >= 1024
      )
        throw new ServiceError(507, '检测会话配额已满。')
      this.store.db
        .prepare('INSERT INTO detections VALUES (?,?,?)')
        .run(id, owner, new Date().toISOString())
    }
    this.#busy.add(id)
    const key = createHmac('sha256', this.store.key)
      .update('detection:' + id)
      .digest()
    let evidence: EvidenceStore | undefined
    try {
      evidence = new EvidenceStore(
        join(this.store.directory, 'detections', id),
        key
      )
      const history = evidence.readAll(),
        sources = new SourceRegistry(evidence),
        detector = new InjectionDetector(sources, evidence)
      sources.restore(history)
      detector.restore(history)
      evidence.append(
        evidenceEvent('detection.access', id, randomUUID(), { actor: owner })
      )
      const result = await operation({ id, evidence, sources, detector })
      return { sessionId: id, instanceId: this.store.instanceId, ...result }
    } finally {
      evidence?.close()
      key.fill(0)
      this.#busy.delete(id)
      if (!this.#busy.size) this.#drained?.()
    }
  }
  text(owner: string, input: z.output<typeof scanInput>) {
    return this.#session(
      owner,
      input.sessionId,
      ({ id, sources, detector }) => {
        const source = sources.register(
          {
            kind: input.kind,
            locator: 'service:authenticated-material',
            version: randomUUID(),
            trust: 'external',
            text: input.text
          },
          id
        )
        return { sourceId: source.sourceId, ...detector.inspect(id, source) }
      }
    )
  }
  async file(owner: string, input: z.output<typeof scanFileInput>) {
    if (this.#parsers >= 2)
      throw new ServiceError(429, '文件解析正在处理其他材料，请稍后重试。')
    const bytes = Buffer.from(input.file.base64, 'base64'),
      digest = createHash('sha256').update(bytes).digest('hex')
    if (
      bytes.length > 1_048_576 ||
      bytes.toString('base64') !== input.file.base64 ||
      digest !== input.file.sha256
    )
      throw new ServiceError(400, '文件大小、编码或摘要不符。')
    this.#parsers++
    try {
      return await this.#session(
        owner,
        input.sessionId,
        async ({ id, evidence, sources, detector }) => {
          const fileId = randomUUID(),
            path = join(
              this.store.directory,
              'detection-temp',
              fileId + extname(input.file.name)
            )
          evidence.append(
            evidenceEvent('detection.file-received', id, fileId, {
              fileId,
              name: input.file.name,
              digest,
              bytes: bytes.length
            })
          )
          for (let offset = 0; offset < bytes.length; offset += 196_608)
            evidence.append(
              evidenceEvent('detection.file-bytes', id, fileId, {
                fileId,
                offset,
                rawBase64: bytes
                  .subarray(offset, offset + 196_608)
                  .toString('base64')
              })
            )
          writeFileSync(path, bytes, { mode: 0o600, flag: 'wx' })
          try {
            const resolver = new ResourceResolver(this.store.directory),
              parser = new DocumentParser(resolver)
            const parsed = await parser.parse(
              resolver.file(path, this.store.directory),
              AbortSignal.timeout(6000)
            )
            if (parsed.digest !== digest)
              throw new Error('Parsed input digest mismatch')
            const fragments = parsed.fragments.map((fragment) => {
              const source = sources.register(
                {
                  kind: fragment.kind,
                  locator: fragment.locator,
                  version: digest,
                  trust: 'external',
                  text: fragment.text
                },
                id
              )
              return {
                sourceId: source.sourceId,
                locator: fragment.locator,
                ...detector.inspect(id, source)
              }
            })
            const outcome = fragments.some(
              (fragment) => fragment.outcome === 'positive'
            )
              ? 'positive'
              : !fragments.length ||
                  fragments.some((fragment) => fragment.outcome === 'unknown')
                ? 'unknown'
                : 'negative'
            evidence.append(
              evidenceEvent('detection.file-parsed', id, fileId, {
                fileId,
                digest,
                parserVersion: parser.version,
                isolation: parsed.isolation,
                sourceIds: fragments.map((fragment) => fragment.sourceId),
                outcome
              })
            )
            return {
              fileId,
              digest,
              outcome,
              reason: '仅覆盖本次受隔离解析及扫描范围。',
              fragments
            }
          } catch {
            evidence.append(
              evidenceEvent('detection.file-unknown', id, fileId, {
                fileId,
                digest,
                outcome: 'unknown'
              })
            )
            return {
              fileId,
              digest,
              outcome: 'unknown',
              reason: '解析隔离不可用、格式不支持或材料未被完整扫描。',
              fragments: []
            }
          } finally {
            unlinkSync(path)
          }
        }
      )
    } finally {
      this.#parsers--
    }
  }
  async close() {
    this.#closed = true
    if (this.#busy.size)
      await new Promise<void>((resolve) => {
        this.#drained = resolve
      })
  }
}
