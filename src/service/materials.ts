import { randomUUID } from 'node:crypto'
import { z } from 'zod'
import { digestJson } from '../core/identity.js'
import { ServiceStore, ServiceError } from './store.js'
import {
  materialUpload,
  materialSnapshot,
  type MaterialBatch
} from './files-schema.js'
import type { TaskRunner } from './runner.js'
import type { TaskQueue } from './tasks.js'

interface Row {
  id: string
  owner: string
  workspace: string
  model: string
  digest: string
  state: string
  payload: Uint8Array
}
export class MaterialStore {
  constructor(
    readonly store: ServiceStore,
    readonly runner: TaskRunner,
    readonly queue: TaskQueue
  ) {
    store.db.exec(
      'CREATE TABLE IF NOT EXISTS materials (id TEXT PRIMARY KEY, owner TEXT NOT NULL, workspace TEXT NOT NULL, model TEXT NOT NULL, digest TEXT NOT NULL, state TEXT NOT NULL, payload BLOB NOT NULL) STRICT; CREATE TABLE IF NOT EXISTS material_audit (id TEXT PRIMARY KEY, batch TEXT NOT NULL, owner TEXT NOT NULL, kind TEXT NOT NULL, time TEXT NOT NULL) STRICT;'
    )
  }
  audit(batch: string, owner: string, kind: string) {
    this.store.db
      .prepare('INSERT INTO material_audit VALUES (?,?,?,?,?)')
      .run(randomUUID(), batch, owner, kind, new Date().toISOString())
  }
  get(
    id: string,
    owner: string
  ): {
    batch: MaterialBatch
    originals: z.infer<typeof materialUpload>['files']
  } {
    const row = this.store.db
      .prepare('SELECT * FROM materials WHERE id=? AND owner=?')
      .get(id, owner) as unknown as Row | undefined
    if (!row) throw new ServiceError(404, '材料不存在。')
    if (row.state !== 'ready')
      throw new ServiceError(
        409,
        '此材料导入未确认完成，请核验工作区；不会自动重放导入。'
      )
    return this.store.unseal(row.payload, 'materials:' + id)
  }
  list(owner: string, workspace: string, model: string) {
    return (
      this.store.db
        .prepare(
          'SELECT * FROM materials WHERE owner=? AND workspace=? AND model=? ORDER BY rowid DESC LIMIT 128'
        )
        .all(owner, workspace, model) as unknown as Row[]
    ).map((row): MaterialBatch => {
      this.audit(row.id, owner, 'materials.list')
      if (row.state === 'ready') return this.get(row.id, owner).batch
      const input = this.store.unseal<{
        files: z.infer<typeof materialUpload>['files']
      }>(row.payload, 'materials:' + row.id)
      return {
        id: row.id,
        workspaceId: row.workspace,
        modelId: row.model,
        directory: 'materials-' + row.id,
        state: 'unconfirmed',
        files: input.files.map(({ name, sha256, base64 }) => ({
          name,
          sha256,
          bytes: Buffer.from(base64, 'base64').length
        }))
      }
    })
  }
  async upload(owner: string, input: z.infer<typeof materialUpload>) {
    if (!this.runner.materials)
      throw new ServiceError(501, '当前服务不支持材料文件。')
    const digest = digestJson(input, 6_000_000)
    const previous = this.store.db
      .prepare('SELECT owner,digest FROM materials WHERE id=?')
      .get(input.requestId) as { owner: string; digest: string } | undefined
    if (previous) {
      if (previous.owner !== owner || previous.digest !== digest)
        throw new ServiceError(409, '此材料请求标识已被使用。')
      return this.get(input.requestId, owner).batch
    }
    this.store.assertCapacity()
    const count = this.store.db
      .prepare('SELECT count(*) AS n FROM materials')
      .get() as { n: number }
    if (count.n >= 128)
      throw new ServiceError(507, '材料保存配额已满，请先备份。')
    return this.queue.whileIdle(async () => {
      this.store.db
        .prepare('INSERT INTO materials VALUES (?,?,?,?,?,?,?)')
        .run(
          input.requestId,
          owner,
          input.workspaceId,
          input.modelId,
          digest,
          'pending',
          this.store.seal(
            { files: input.files },
            'materials:' + input.requestId
          )
        )
      this.audit(input.requestId, owner, 'import.started')
      const batch = (await this.runner.materials!({
        operation: 'import',
        batchId: input.requestId,
        workspaceId: input.workspaceId,
        modelId: input.modelId,
        files: input.files
      })) as MaterialBatch
      if (
        batch.id !== input.requestId ||
        batch.directory !== 'materials-' + input.requestId ||
        batch.workspaceId !== input.workspaceId ||
        batch.modelId !== input.modelId ||
        digestJson(
          batch.files.map(({ name, sha256 }) => ({ name, sha256 }))
        ) !==
          digestJson(input.files.map(({ name, sha256 }) => ({ name, sha256 })))
      )
        throw new Error('Material import receipt mismatch')
      this.store.transaction(() => {
        this.audit(batch.id, owner, 'import.completed')
        this.store.db
          .prepare("UPDATE materials SET state='ready',payload=? WHERE id=?")
          .run(
            this.store.seal(
              { batch, originals: input.files },
              'materials:' + batch.id
            ),
            batch.id
          )
      })
      return batch
    })
  }
  references(owner: string, workspace: string, model: string, ids: string[]) {
    return ids.map((id) => {
      const batch = this.get(id, owner).batch
      if (batch.workspaceId !== workspace || batch.modelId !== model)
        throw new ServiceError(404, '材料不属于当前工作区。')
      return batch
    })
  }
  async snapshot(owner: string, taskId: string, id: string) {
    const task = this.store.task(taskId, owner),
      payload = this.store.unseal<{ materialIds?: string[] }>(
        task.payload,
        taskId
      )
    if (!payload.materialIds?.includes(id))
      throw new ServiceError(404, '材料不属于此任务。')
    if (['queued', 'running', 'stopping'].includes(task.state))
      throw new ServiceError(409, '请等待任务结束后查看文件差异。')
    const { batch, originals } = this.get(id, owner)
    if (!this.runner.materials)
      throw new ServiceError(501, '当前服务不支持材料文件。')
    return this.queue.whileIdle(async () => {
      this.audit(id, owner, 'snapshot.read')
      const snapshot = materialSnapshot.parse(
        await this.runner.materials!({
          operation: 'snapshot',
          batchId: id,
          workspaceId: batch.workspaceId,
          modelId: batch.modelId
        })
      )
      return { batch, snapshot, originals }
    })
  }
}
