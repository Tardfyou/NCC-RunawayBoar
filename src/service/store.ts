import {
  createCipheriv,
  createDecipheriv,
  createHash,
  randomBytes,
  randomUUID
} from 'node:crypto'
import {
  constants,
  closeSync,
  lstatSync,
  mkdirSync,
  openSync,
  realpathSync,
  statfsSync,
  writeFileSync
} from 'node:fs'
import { join, resolve } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { canonicalJson, digestJson } from '../core/identity.js'
import { readHostFile } from '../runtime/profile.js'
import type { StoredModel } from './model-schema.js'
import type {
  ApprovalRequest,
  Identity,
  ServiceEvent,
  TaskState,
  TaskView
} from './protocol.js'

export class ServiceError extends Error {
  constructor(
    readonly status: number,
    message: string
  ) {
    super(message)
  }
}
export const tokenHash = (token: string) =>
  createHash('sha256').update(token).digest('hex')
export function privateDirectory(directory: string): string {
  const path = resolve(directory)
  mkdirSync(path, { recursive: true, mode: 0o700 })
  const stat = lstatSync(path)
  if (
    !stat.isDirectory() ||
    stat.isSymbolicLink() ||
    (stat.mode & 0o077) !== 0 ||
    stat.uid !== process.getuid?.() ||
    realpathSync.native(path) !== path
  )
    throw new Error('Service directory must be private, owned and canonical')
  return path
}
interface TaskRow {
  id: string
  owner: string
  workspace: string
  model: string
  state: TaskState
  created: string
  updated: string
  root: string | null
  turn: number
  payload: Uint8Array
}
interface EventRow {
  cursor: number
  task: string
  id: string
  kind: string
  time: string
  payload: Uint8Array
}
export interface TaskPayload {
  text: string
  requestId: string
  jobId: string
  model?: StoredModel
  materialIds?: string[]
}

/** Rebuildable query index. Private inputs, chat, approval details and projections are encrypted at rest. */
export class ServiceStore {
  readonly db: DatabaseSync
  readonly key: Buffer
  readonly instanceId: string
  constructor(
    readonly directory: string,
    readonly maxBytes = 512 * 1024 ** 2
  ) {
    privateDirectory(directory)
    const keyPath = join(directory, 'service.key'),
      databasePath = join(directory, 'index.sqlite')
    try {
      lstatSync(keyPath)
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
      try {
        lstatSync(databasePath)
        throw new Error('Service key missing; refusing replacement')
      } catch (missing) {
        if ((missing as NodeJS.ErrnoException).code !== 'ENOENT') throw missing
      }
      writeFileSync(keyPath, randomBytes(32), { flag: 'wx', mode: 0o600 })
    }
    this.key = readHostFile(keyPath, 32, true)
    if (this.key.length !== 32) throw new Error('Invalid service key')
    try {
      closeSync(
        openSync(
          databasePath,
          constants.O_CREAT |
            constants.O_EXCL |
            constants.O_RDWR |
            constants.O_NOFOLLOW,
          0o600
        )
      )
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error
    }
    const file = lstatSync(databasePath)
    if (
      !file.isFile() ||
      file.isSymbolicLink() ||
      file.nlink !== 1 ||
      (file.mode & 0o077) !== 0 ||
      file.uid !== process.getuid?.()
    )
      throw new Error('Invalid service database')
    this.db = new DatabaseSync(databasePath)
    this.db
      .exec(`PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL; PRAGMA foreign_keys=ON; PRAGMA trusted_schema=OFF; PRAGMA busy_timeout=2000;
      CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT NOT NULL) STRICT;
      CREATE TABLE IF NOT EXISTS identities (token TEXT PRIMARY KEY, user TEXT NOT NULL, role TEXT NOT NULL) STRICT;
      CREATE TABLE IF NOT EXISTS pairing (code TEXT PRIMARY KEY, user TEXT NOT NULL, role TEXT NOT NULL, expires INTEGER NOT NULL) STRICT;
      CREATE TABLE IF NOT EXISTS tasks (id TEXT PRIMARY KEY, owner TEXT NOT NULL, workspace TEXT NOT NULL, model TEXT NOT NULL,
        state TEXT NOT NULL, created TEXT NOT NULL, updated TEXT NOT NULL, root TEXT, turn INTEGER NOT NULL, payload BLOB NOT NULL) STRICT;
      CREATE TABLE IF NOT EXISTS requests (owner TEXT NOT NULL, id TEXT NOT NULL, digest TEXT NOT NULL, task TEXT NOT NULL REFERENCES tasks(id), PRIMARY KEY(owner,id)) STRICT;
      CREATE TABLE IF NOT EXISTS events (cursor INTEGER PRIMARY KEY, task TEXT NOT NULL REFERENCES tasks(id), id TEXT NOT NULL, kind TEXT NOT NULL, time TEXT NOT NULL,
        payload BLOB NOT NULL, UNIQUE(task,id)) STRICT;
      CREATE TABLE IF NOT EXISTS approvals (id TEXT PRIMARY KEY, task TEXT NOT NULL REFERENCES tasks(id), digest TEXT NOT NULL, expires TEXT NOT NULL,
        state TEXT NOT NULL, payload BLOB NOT NULL) STRICT;
      CREATE TABLE IF NOT EXISTS reports (task TEXT PRIMARY KEY REFERENCES tasks(id), payload BLOB NOT NULL) STRICT;
      CREATE TABLE IF NOT EXISTS access_audit (id TEXT PRIMARY KEY, task TEXT NOT NULL REFERENCES tasks(id), actor TEXT NOT NULL, kind TEXT NOT NULL, time TEXT NOT NULL) STRICT;
      CREATE INDEX IF NOT EXISTS events_task_cursor ON events(task,cursor);
      CREATE INDEX IF NOT EXISTS tasks_owner_created ON tasks(owner,created);`)
    this.db
      .prepare('INSERT OR IGNORE INTO meta VALUES (?,?)')
      .run('instance', randomUUID())
    this.instanceId = (
      this.db.prepare('SELECT value FROM meta WHERE key=?').get('instance') as {
        value: string
      }
    ).value
    const pageSize = Number(
      (this.db.prepare('PRAGMA page_size').get() as { page_size: number })
        .page_size
    )
    this.db.exec(
      'PRAGMA max_page_count=' +
        Math.floor(maxBytes / (3 * pageSize)) +
        '; PRAGMA wal_autocheckpoint=128; PRAGMA journal_size_limit=1048576;'
    )
  }
  seal(value: unknown, aad: string): Buffer {
    const iv = randomBytes(12),
      cipher = createCipheriv('aes-256-gcm', this.key, iv)
    cipher.setAAD(Buffer.from(this.instanceId + ':' + aad))
    const bytes = Buffer.concat([
      cipher.update(canonicalJson(value, 16_777_216), 'utf8'),
      cipher.final()
    ])
    return Buffer.concat([iv, cipher.getAuthTag(), bytes])
  }
  unseal<T>(value: Uint8Array, aad: string): T {
    const bytes = Buffer.from(value),
      decipher = createDecipheriv(
        'aes-256-gcm',
        this.key,
        bytes.subarray(0, 12)
      )
    decipher.setAAD(Buffer.from(this.instanceId + ':' + aad))
    decipher.setAuthTag(bytes.subarray(12, 28))
    return JSON.parse(
      Buffer.concat([
        decipher.update(bytes.subarray(28)),
        decipher.final()
      ]).toString('utf8')
    ) as T
  }
  transaction<T>(fn: () => T): T {
    this.db.exec('BEGIN IMMEDIATE')
    try {
      const value = fn()
      this.db.exec('COMMIT')
      return value
    } catch (error) {
      this.db.exec('ROLLBACK')
      throw error
    }
  }
  assertCapacity() {
    const free = statfsSync(this.directory)
    if (free.bavail * free.bsize < 64 * 1024 ** 2)
      throw new ServiceError(507, '存储剩余空间不足，请先备份。')
    const row = this.db
      .prepare(
        'SELECT (SELECT count(*) FROM tasks) AS tasks, (SELECT count(*) FROM events) AS events'
      )
      .get() as { tasks: number; events: number }
    const size = ['', '-wal', '-shm'].reduce((total, suffix) => {
      try {
        return (
          total + lstatSync(join(this.directory, 'index.sqlite' + suffix)).size
        )
      } catch {
        return total
      }
    }, 0)
    if (
      row.tasks >= 4096 ||
      row.events >= 250_000 ||
      size + 32_000_000 > this.maxBytes
    )
      throw new ServiceError(
        507,
        '存储配额不足，已停止任务准入；请备份并由管理员处理。'
      )
  }
  issuePairing(identity: Identity): string {
    this.db.prepare('DELETE FROM pairing WHERE expires < ?').run(Date.now())
    const code = randomBytes(32).toString('base64url')
    this.db
      .prepare('INSERT INTO pairing VALUES (?,?,?,?)')
      .run(
        tokenHash(code),
        identity.userId,
        identity.role,
        Date.now() + 300_000
      )
    return code
  }
  pair(code: string): {
    token: string
    identity: Identity
    instanceId: string
  } {
    return this.transaction(() => {
      const row = this.db
        .prepare('SELECT * FROM pairing WHERE code=? AND expires>?')
        .get(tokenHash(code), Date.now()) as
        | { user: string; role: Identity['role'] }
        | undefined
      if (!row) throw new ServiceError(401, '配对码无效或已过期。')
      this.db.prepare('DELETE FROM pairing WHERE code=?').run(tokenHash(code))
      const token = randomBytes(32).toString('base64url')
      this.db
        .prepare('INSERT INTO identities VALUES (?,?,?)')
        .run(tokenHash(token), row.user, row.role)
      return {
        token,
        identity: { userId: row.user, role: row.role },
        instanceId: this.instanceId
      }
    })
  }
  authenticate(token: string): Identity {
    const row = this.db
      .prepare('SELECT user,role FROM identities WHERE token=?')
      .get(tokenHash(token)) as
      | { user: string; role: Identity['role'] }
      | undefined
    if (!row) throw new ServiceError(401, '请先配对此服务。')
    return { userId: row.user, role: row.role }
  }
  view(row: TaskRow): TaskView {
    return {
      id: row.id,
      instanceId: this.instanceId,
      workspaceId: row.workspace,
      modelId: row.model,
      state: row.state,
      createdAt: row.created,
      updatedAt: row.updated,
      root: row.root,
      turn: row.turn,
      materialIds:
        this.unseal<TaskPayload>(row.payload, row.id).materialIds ?? []
    }
  }
  task(id: string, owner: string): TaskRow {
    const row = this.db
      .prepare('SELECT * FROM tasks WHERE id=? AND owner=?')
      .get(id, owner) as unknown as TaskRow | undefined
    if (!row) throw new ServiceError(404, '任务不存在。')
    return row
  }
  list(owner: string): TaskView[] {
    return (
      this.db
        .prepare(
          'SELECT * FROM tasks WHERE owner=? ORDER BY created DESC LIMIT 512'
        )
        .all(owner) as unknown as TaskRow[]
    ).map((row) => this.view(row))
  }
  create(
    owner: string,
    input: {
      requestId: string
      workspaceId: string
      modelId: string
      text: string
      materialIds?: string[]
    },
    model?: StoredModel,
    executionText?: string
  ): TaskView {
    if (Buffer.byteLength(executionText ?? input.text) > 32_768)
      throw new ServiceError(413, '任务与材料引用合计不能超过 32 KiB UTF-8。')
    return this.transaction(() => {
      const digest = digestJson(input),
        existing = this.request(owner, input.requestId, digest)
      if (existing) return this.view(existing)
      this.assertCapacity()
      if (
        (
          this.db
            .prepare(
              "SELECT count(*) AS n FROM tasks WHERE state IN ('queued','running','stopping')"
            )
            .get() as { n: number }
        ).n >= 32
      )
        throw new ServiceError(429, '任务队列已满。')
      const id = randomUUID(),
        now = new Date().toISOString(),
        payload: TaskPayload = {
          text: executionText ?? input.text,
          requestId: input.requestId,
          jobId: randomUUID(),
          ...(model ? { model } : {}),
          ...(input.materialIds?.length
            ? { materialIds: input.materialIds }
            : {})
        }
      this.db
        .prepare('INSERT INTO tasks VALUES (?,?,?,?,?,?,?,?,?,?)')
        .run(
          id,
          owner,
          input.workspaceId,
          input.modelId,
          'queued',
          now,
          now,
          null,
          1,
          this.seal(payload, id)
        )
      this.db
        .prepare('INSERT INTO requests VALUES (?,?,?,?)')
        .run(owner, input.requestId, digest, id)
      this.event(id, randomUUID(), 'user.message', {
        text: input.text,
        turn: 1
      })
      return this.view(this.task(id, owner))
    })
  }
  request(owner: string, id: string, digest: string): TaskRow | null {
    const row = this.db
      .prepare('SELECT * FROM requests WHERE owner=? AND id=?')
      .get(owner, id) as { task: string; digest: string } | undefined
    if (!row) return null
    if (row.digest !== digest)
      throw new ServiceError(409, '此请求标识已用于不同内容。')
    return this.task(row.task, owner)
  }
  continue(
    id: string,
    owner: string,
    input: { requestId: string; text: string }
  ): TaskView {
    if (Buffer.byteLength(input.text) > 32_768)
      throw new ServiceError(413, '任务不能超过 32 KiB UTF-8。')
    return this.transaction(() => {
      const digest = digestJson({ id, ...input }),
        existing = this.request(owner, input.requestId, digest)
      if (existing) return this.view(existing)
      const row = this.task(id, owner)
      if (row.state !== 'completed' || !row.root)
        throw new ServiceError(409, '仅可继续已完成且结果确定的会话。')
      this.assertCapacity()
      const original = this.unseal<TaskPayload>(row.payload, id)
      this.db
        .prepare(
          "UPDATE tasks SET state='queued', turn=turn+1, updated=?, payload=? WHERE id=?"
        )
        .run(
          new Date().toISOString(),
          this.seal(
            {
              text: input.text,
              requestId: input.requestId,
              jobId: randomUUID(),
              ...(original.model ? { model: original.model } : {}),
              ...(original.materialIds
                ? { materialIds: original.materialIds }
                : {})
            },
            id
          ),
          id
        )
      this.db
        .prepare('INSERT INTO requests VALUES (?,?,?,?)')
        .run(owner, input.requestId, digest, id)
      this.event(id, randomUUID(), 'user.message', {
        text: input.text,
        turn: row.turn + 1
      })
      return this.view(this.task(id, owner))
    })
  }
  setState(id: string, state: TaskState, root?: string) {
    this.db
      .prepare(
        'UPDATE tasks SET state=?, updated=?, root=coalesce(?,root) WHERE id=?'
      )
      .run(state, new Date().toISOString(), root ?? null, id)
    this.event(id, randomUUID(), 'task.state', {
      state,
      ...(root ? { root } : {})
    })
  }
  event(task: string, id: string, kind: string, data: unknown) {
    const encoded = this.seal(data, task + ':' + id)
    if (encoded.length > 16_777_216)
      throw new Error('Event projection too large')
    const known = this.db
      .prepare('SELECT payload FROM events WHERE task=? AND id=?')
      .get(task, id) as { payload: Uint8Array } | undefined
    if (known) {
      if (
        digestJson(this.unseal(known.payload, task + ':' + id)) !==
        digestJson(data)
      )
        throw new Error('Stable event identity collision')
      return
    }
    this.db
      .prepare(
        'INSERT INTO events(task,id,kind,time,payload) VALUES (?,?,?,?,?)'
      )
      .run(task, id, kind, new Date().toISOString(), encoded)
  }
  events(owner: string, after: number, task?: string): ServiceEvent[] {
    if (task) this.task(task, owner)
    const rows = this.db
      .prepare(
        `SELECT e.* FROM events e JOIN tasks t ON e.task=t.id WHERE t.owner=? AND e.cursor>? ${task ? 'AND e.task=?' : ''} ORDER BY e.cursor LIMIT 256`
      )
      .all(owner, after, ...(task ? [task] : [])) as unknown as EventRow[]
    return rows.map((row) => ({
      cursor: row.cursor,
      taskId: row.task,
      id: row.id,
      kind: row.kind,
      time: row.time,
      data: this.unseal(row.payload, row.task + ':' + row.id)
    }))
  }
  messages(task: string, owner: string): ServiceEvent[] {
    this.task(task, owner)
    this.audit(task, owner, 'conversation.read')
    const rows = this.db
      .prepare(
        "SELECT * FROM events WHERE task=? AND kind IN ('user.message','assistant.message') ORDER BY cursor LIMIT 512"
      )
      .all(task) as unknown as EventRow[]
    return rows.map((row) => ({
      cursor: row.cursor,
      taskId: row.task,
      id: row.id,
      kind: row.kind,
      time: row.time,
      data: this.unseal(row.payload, row.task + ':' + row.id)
    }))
  }
  pending(id: string, owner: string): ApprovalRequest[] {
    this.task(id, owner)
    this.audit(id, owner, 'approval.read')
    return (
      this.db
        .prepare(
          "SELECT id,payload FROM approvals WHERE task=? AND state='pending' AND expires>?"
        )
        .all(id, new Date().toISOString()) as {
        id: string
        payload: Uint8Array
      }[]
    ).map((row) => this.unseal(row.payload, 'approval:' + row.id))
  }
  audit(task: string, owner: string, kind: string) {
    // This table is deliberately outside the event stream: auditing a read must not trigger another read.
    this.db
      .prepare('INSERT INTO access_audit VALUES (?,?,?,?,?)')
      .run(randomUUID(), task, owner, kind, new Date().toISOString())
  }
  addApproval(task: string, request: ApprovalRequest) {
    this.db
      .prepare('INSERT INTO approvals VALUES (?,?,?,?,?,?)')
      .run(
        request.id,
        task,
        request.bindingDigest,
        request.expiresAt,
        'pending',
        this.seal(request, 'approval:' + request.id)
      )
    // Push only a notification. Full details require a separate authorized query.
    this.event(task, randomUUID(), 'approval.pending', {
      id: request.id,
      expiresAt: request.expiresAt
    })
  }
  consumeApproval(
    task: string,
    owner: string,
    id: string,
    digest: string,
    allow: boolean
  ) {
    this.task(task, owner)
    this.transaction(() => {
      const changed = this.db
        .prepare(
          "UPDATE approvals SET state=? WHERE id=? AND task=? AND digest=? AND state='pending' AND expires>?"
        )
        .run(
          allow ? 'allowed' : 'rejected',
          id,
          task,
          digest,
          new Date().toISOString()
        )
      if (changed.changes !== 1)
        throw new ServiceError(409, '审批已处理、过期或内容已变化。')
      this.event(task, randomUUID(), 'approval.answer', {
        id,
        allow,
        actor: owner,
        bindingDigest: digest
      })
    })
  }
  closeApproval(id: string) {
    this.db
      .prepare(
        "UPDATE approvals SET state='closed' WHERE id=? AND state='pending'"
      )
      .run(id)
  }
  saveReport(task: string, report: unknown) {
    this.db
      .prepare(
        'INSERT INTO reports VALUES (?,?) ON CONFLICT(task) DO UPDATE SET payload=excluded.payload'
      )
      .run(task, this.seal(report, 'report:' + task))
  }
  report(task: string, owner: string): unknown {
    this.task(task, owner)
    const row = this.db
      .prepare('SELECT payload FROM reports WHERE task=?')
      .get(task) as { payload: Uint8Array } | undefined
    if (!row) throw new ServiceError(409, '报告尚未就绪。')
    this.event(task, randomUUID(), 'report.access', { actor: owner })
    return this.unseal(row.payload, 'report:' + task)
  }
  queued(): TaskRow | undefined {
    return this.db
      .prepare(
        "SELECT * FROM tasks WHERE state='queued' ORDER BY created LIMIT 1"
      )
      .get() as unknown as TaskRow | undefined
  }
  interrupted(): TaskRow[] {
    return this.db
      .prepare("SELECT * FROM tasks WHERE state IN ('running','stopping')")
      .all() as unknown as TaskRow[]
  }
  close() {
    this.db.close()
    this.key.fill(0)
  }
}
