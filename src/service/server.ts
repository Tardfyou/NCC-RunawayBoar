import {
  createServer,
  type IncomingMessage,
  type ServerResponse
} from 'node:http'
import { z } from 'zod'
import {
  projectReport,
  renderReport,
  type SecurityReport
} from '../report/report.js'
import {
  approvalAnswer,
  protocolVersion,
  taskInput,
  turnInput,
  type Identity
} from './protocol.js'
import { ServiceError, ServiceStore } from './store.js'
import type { ServiceConfig } from './config.js'
import type { TaskRunner } from './runner.js'
import { TaskQueue } from './tasks.js'
import { acquireServiceLease } from './lease.js'
import { ModelSettingsStore } from './models.js'
import { modelSettings } from './model-schema.js'
import { materialUpload } from './files-schema.js'
import { MaterialStore } from './materials.js'
import { DetectionService, scanInput, scanFileInput } from './detection.js'

const emptyReport = () => projectReport([])
async function json(req: IncomingMessage, limit = 65_536): Promise<unknown> {
  if (req.headers['content-type']?.split(';')[0] !== 'application/json')
    throw new ServiceError(415, '请求必须使用 JSON。')
  if (
    req.headers['content-encoding'] !== undefined ||
    Number(req.headers['content-length'] ?? 0) > limit
  )
    throw new ServiceError(413, '请求超过大小限制。')
  let size = 0
  const chunks: Buffer[] = []
  for await (const chunk of req) {
    const bytes = Buffer.from(chunk)
    size += bytes.length
    if (size > limit) throw new ServiceError(413, '请求超过大小限制。')
    chunks.push(bytes)
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8'))
  } catch {
    throw new ServiceError(400, 'JSON 格式无效。')
  }
}
function reply(res: ServerResponse, status: number, value: unknown) {
  res
    .writeHead(status, {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store',
      'x-content-type-options': 'nosniff'
    })
    .end(JSON.stringify(value))
}
export async function createAccessService(
  config: ServiceConfig,
  runner: TaskRunner,
  options: { store?: ServiceStore; sample?: SecurityReport } = {}
) {
  const lease = await acquireServiceLease(config.dataDirectory)
  const { store, queue, models, materials, detection } = await (async () => {
    let store: ServiceStore | undefined
    try {
      store = options.store ?? new ServiceStore(config.dataDirectory)
      const queue = new TaskQueue(store, runner),
        models = new ModelSettingsStore(store),
        materials = new MaterialStore(store, runner, queue),
        detection = new DetectionService(store)
      await queue.recover()
      return { store, queue, models, materials, detection }
    } catch (error) {
      try {
        store?.close()
      } finally {
        await lease.release()
      }
      throw error
    }
  })()
  const clients = new Set<ServerResponse>()
  const sample = options.sample ?? emptyReport()
  let closed = false
  const matchWorkspace = (
    identity: Identity,
    workspaceId: string,
    modelId?: string
  ) => {
    const workspace = config.workspaces.find(
      (item) => item.id === workspaceId && item.userId === identity.userId
    )
    if (
      !workspace ||
      (modelId && !workspace.models.some((model) => model.id === modelId))
    )
      throw new ServiceError(404, '工作区或模型不可用。')
    return workspace
  }
  const requireOperator = (identity: Identity) => {
    if (identity.role === 'observer')
      throw new ServiceError(403, '此身份仅可查看自己的记录。')
  }
  const pairAttempts = new Map<string, { start: number; count: number }>()
  const server = createServer(async (req, res) => {
    res.setHeader('referrer-policy', 'no-referrer')
    res.setHeader('x-frame-options', 'DENY')
    try {
      const localHost = /^(127\.0\.0\.1|localhost|\[::1\]):([0-9]{1,5})$/u.exec(
        req.headers.host ?? ''
      )
      const ownPort = (server.address() as { port?: number } | null)?.port
      const origin = req.headers.origin
      const allowedLocal = localHost && Number(localHost[2]) === ownPort
      const allowedProxy = config.browserOrigins.some(
        (item) => new URL(item).host === req.headers.host
      )
      if (!allowedLocal && !allowedProxy)
        throw new ServiceError(403, '请求地址不受信任。')
      if (
        origin !== undefined &&
        !(allowedLocal && origin === 'http://' + req.headers.host) &&
        !config.browserOrigins.includes(origin)
      )
        throw new ServiceError(403, '请求来源不受信任。')
      const site = req.headers['sec-fetch-site']
      if (site && !['same-origin', 'none'].includes(String(site)))
        throw new ServiceError(403, '请求来源不受信任。')
      const url = new URL(req.url ?? '/', 'http://localhost')
      if (url.username || url.password || /%2f|%5c/iu.test(url.pathname))
        throw new ServiceError(400, '请求路径无效。')
      if (req.method === 'GET' && url.pathname === '/healthz') {
        reply(res, 200, { service: 'ncc-access', protocolVersion })
        return
      }
      if (
        req.method === 'GET' &&
        ['/', '/index.html', '/example.html'].includes(url.pathname)
      ) {
        const online = url.pathname !== '/example.html'
        res.writeHead(200, {
          'content-type': 'text/html; charset=utf-8',
          'cache-control': 'no-store',
          'x-content-type-options': 'nosniff'
        })
        res.end(
          renderReport(
            online ? emptyReport() : sample,
            online ? { online: true } : { modelLabel: '示例归档' }
          )
        )
        return
      }
      if (!url.pathname.startsWith('/api/v1/'))
        throw new ServiceError(404, '接口不存在。')
      if (req.headers['x-ncc-request'] !== 'desktop-v1')
        throw new ServiceError(403, '缺少认证请求标识。')
      if (req.method === 'POST' && url.pathname === '/api/v1/pair') {
        const key = req.socket.remoteAddress ?? 'local',
          now = Date.now()
        if (pairAttempts.size > 128) pairAttempts.clear()
        const attempts = pairAttempts.get(key)
        const next =
          attempts && now - attempts.start < 60_000
            ? { start: attempts.start, count: attempts.count + 1 }
            : { start: now, count: 1 }
        pairAttempts.set(key, next)
        if (next.count > 10)
          throw new ServiceError(429, '配对尝试过多，请稍后重试。')
        const input = z
          .strictObject({ code: z.string().min(20).max(128) })
          .parse(await json(req, 512))
        reply(res, 200, store.pair(input.code))
        return
      }
      const bearer = /^Bearer ([A-Za-z0-9_-]{43})$/u.exec(
        req.headers.authorization ?? ''
      )
      if (!bearer) throw new ServiceError(401, '请先配对此服务。')
      const identity = store.authenticate(bearer[1]!)
      if (req.headers['x-ncc-instance'] !== store.instanceId)
        throw new ServiceError(409, '服务实例已变化，请重新核验连接。')
      if (req.method === 'GET' && url.pathname === '/api/v1/instance') {
        reply(res, 200, {
          instanceId: store.instanceId,
          protocolVersion,
          version: '0.1.0',
          identity,
          workspaces: config.workspaces
            .filter((item) => item.userId === identity.userId)
            .map((item) => ({
              id: item.id,
              label: item.label,
              models: item.models.map(({ id, label, configuration }) => ({
                id,
                label,
                configurable: Boolean(configuration)
              }))
            }))
        })
        return
      }
      if (req.method === 'GET' && url.pathname === '/api/v1/capabilities') {
        const workspaceId = url.searchParams.get('workspaceId') ?? '',
          modelId = url.searchParams.get('modelId') ?? ''
        const workspace = matchWorkspace(identity, workspaceId, modelId)
        let strict
        try {
          strict = await runner.probe(workspaceId, modelId)
        } catch {
          strict = {
            ready: false,
            checks: [
              {
                id: 'launcher',
                status: 'fail',
                detail: '受限启动器不可用，请联系管理员检查部署。'
              }
            ]
          }
        }
        const configured =
          !workspace.models.find((model) => model.id === modelId)!
            .requireConfiguration ||
          Boolean(models.get(identity.userId, workspaceId, modelId))
        reply(res, 200, {
          strict,
          materialDetection: { text: true, files: true },
          workspaceFiles: Boolean(runner.materials),
          model: { configured, verification: 'not-tested' },
          canExecute: identity.role !== 'observer' && strict.ready && configured
        })
        return
      }
      if (url.pathname === '/api/v1/model') {
        const workspaceId = url.searchParams.get('workspaceId') ?? '',
          modelId = url.searchParams.get('modelId') ?? ''
        const workspace = matchWorkspace(identity, workspaceId, modelId),
          model = workspace.models.find((item) => item.id === modelId)!
        if (req.method === 'GET') {
          reply(res, 200, {
            configurable: Boolean(model.configuration),
            settings: models.view(identity.userId, workspaceId, modelId)
          })
          return
        }
        if (req.method === 'POST') {
          requireOperator(identity)
          if (!model.configuration)
            throw new ServiceError(403, '此模型由管理员配置。')
          reply(res, 200, {
            settings: models.save(
              identity.userId,
              workspaceId,
              modelId,
              modelSettings.parse(await json(req, 4096)),
              model.configuration
            )
          })
          return
        }
      }
      if (req.method === 'GET' && url.pathname === '/api/v1/tasks') {
        reply(res, 200, { tasks: store.list(identity.userId) })
        return
      }
      if (req.method === 'POST' && url.pathname === '/api/v1/tasks') {
        requireOperator(identity)
        const input = taskInput.parse(await json(req, 150_000))
        matchWorkspace(identity, input.workspaceId, input.modelId)
        const configurationRequired = config.workspaces
          .find((item) => item.id === input.workspaceId)!
          .models.find(
            (item) => item.id === input.modelId
          )!.requireConfiguration
        if (
          configurationRequired &&
          !models.get(identity.userId, input.workspaceId, input.modelId)
        )
          throw new ServiceError(
            409,
            '请先配置当前模型。保存设置不会调用模型。'
          )
        const batches = materials.references(
          identity.userId,
          input.workspaceId,
          input.modelId,
          input.materialIds
        )
        const executionText =
          input.text +
          (batches.length
            ? '\n\n本次选定材料位于当前工作区：\n' +
              batches.map((batch) => batch.directory).join('\n') +
              '\n请按任务需要通过受控工具读取或解析材料。'
            : '')
        const task = store.create(
          identity.userId,
          input,
          models.get(identity.userId, input.workspaceId, input.modelId),
          executionText
        )
        reply(res, 202, task)
        queue.kick()
        return
      }
      if (url.pathname === '/api/v1/materials') {
        if (req.method === 'POST') {
          requireOperator(identity)
          const input = materialUpload.parse(await json(req, 6_000_000))
          matchWorkspace(identity, input.workspaceId, input.modelId)
          reply(res, 201, await materials.upload(identity.userId, input))
          return
        }
        if (req.method === 'GET') {
          const workspaceId = url.searchParams.get('workspaceId') ?? '',
            modelId = url.searchParams.get('modelId') ?? ''
          matchWorkspace(identity, workspaceId, modelId)
          reply(res, 200, {
            batches: materials.list(identity.userId, workspaceId, modelId)
          })
          return
        }
      }
      const materialMatch =
        /^\/api\/v1\/tasks\/([a-f0-9-]{36})\/materials\/([a-f0-9-]{36})$/u.exec(
          url.pathname
        )
      if (req.method === 'GET' && materialMatch) {
        reply(
          res,
          200,
          await materials.snapshot(
            identity.userId,
            z.uuid().parse(materialMatch[1]),
            z.uuid().parse(materialMatch[2])
          )
        )
        return
      }
      if (
        req.method === 'POST' &&
        ['/api/v1/detections', '/api/v1/detections/file'].includes(url.pathname)
      ) {
        requireOperator(identity)
        const result = url.pathname.endsWith('/file')
          ? await detection.file(
              identity.userId,
              scanFileInput.parse(await json(req, 1_500_000))
            )
          : await detection.text(
              identity.userId,
              scanInput.parse(await json(req, 1_100_000))
            )
        reply(res, 200, result)
        return
      }
      if (req.method === 'GET' && url.pathname === '/api/v1/events') {
        const after = Number(url.searchParams.get('after') ?? '0'),
          task = url.searchParams.get('taskId') ?? undefined
        if (!Number.isSafeInteger(after) || after < 0)
          throw new ServiceError(400, '游标无效。')
        if (task) store.task(z.uuid().parse(task), identity.userId)
        if (clients.size >= 32)
          throw new ServiceError(429, '事件连接数已达上限。')
        res.writeHead(200, {
          'content-type': 'text/event-stream; charset=utf-8',
          'cache-control': 'no-store',
          'x-accel-buffering': 'no',
          'x-content-type-options': 'nosniff'
        })
        clients.add(res)
        let cursor = after,
          ticks = 0
        const send = () => {
          try {
            // Recheck revocation on every poll; no raw events or approval details enter this stream.
            store.authenticate(bearer[1]!)
            for (const event of store.events(identity.userId, cursor, task)) {
              const publicEvent =
                event.kind === 'user.message' ||
                event.kind === 'assistant.message'
                  ? { ...event, data: { available: true } }
                  : event
              cursor = event.cursor
              if (
                !res.write(
                  `id: ${cursor}\ndata: ${JSON.stringify(publicEvent)}\n\n`
                )
              ) {
                res.end()
                return
              }
            }
            if (++ticks % 30 === 0) res.write(': keepalive\n\n')
          } catch {
            res.end()
          }
        }
        const timer = setInterval(send, 500)
        timer.unref()
        res.on('close', () => {
          clearInterval(timer)
          clients.delete(res)
        })
        send()
        return
      }
      const match =
        /^\/api\/v1\/tasks\/([a-f0-9-]{36})(?:\/(messages|stop|approvals|report|report.html)(?:\/([a-f0-9-]{36}))?)?$/u.exec(
          url.pathname
        )
      if (match) {
        const id = z.uuid().parse(match[1]),
          operation = match[2]
        const row = store.task(id, identity.userId)
        if (req.method === 'GET' && !operation) {
          reply(res, 200, {
            task: store.view(row),
            messages: store.messages(id, identity.userId)
          })
          return
        }
        if (req.method === 'POST' && operation === 'messages') {
          requireOperator(identity)
          const input = turnInput.parse(await json(req, 150_000))
          matchWorkspace(identity, row.workspace, row.model)
          const task = store.continue(id, identity.userId, input)
          reply(res, 202, task)
          queue.kick()
          return
        }
        if (req.method === 'POST' && operation === 'stop') {
          requireOperator(identity)
          await json(req, 256)
          await queue.stop(id, identity.userId)
          reply(res, 200, { stopped: true })
          return
        }
        if (req.method === 'GET' && operation === 'approvals' && !match[3]) {
          reply(res, 200, { approvals: store.pending(id, identity.userId) })
          return
        }
        if (req.method === 'POST' && operation === 'approvals' && match[3]) {
          requireOperator(identity)
          const input = approvalAnswer.parse(await json(req, 512))
          queue.answer(
            id,
            identity.userId,
            match[3],
            input.bindingDigest,
            input.allow
          )
          reply(res, 200, { consumed: true })
          return
        }
        if (
          req.method === 'GET' &&
          (operation === 'report' || operation === 'report.html')
        ) {
          const report = store.report(id, identity.userId) as SecurityReport
          if (operation === 'report') reply(res, 200, report)
          else
            res
              .writeHead(200, {
                'content-type': 'text/html; charset=utf-8',
                'content-disposition':
                  'attachment; filename="tianpeng-report.html"',
                'cache-control': 'no-store'
              })
              .end(renderReport(report))
          return
        }
      }
      throw new ServiceError(404, '接口不存在。')
    } catch (error) {
      if (res.headersSent) {
        res.end()
        return
      }
      const status =
        error instanceof ServiceError
          ? error.status
          : error instanceof z.ZodError
            ? 400
            : 503
      reply(res, status, {
        error:
          error instanceof ServiceError
            ? error.message
            : status === 400
              ? '请求参数无效。'
              : '服务暂不可用，请查询原任务状态后重试。'
      })
      req.resume()
    }
  })
  server.requestTimeout = 10_000
  server.headersTimeout = 5000
  server.timeout = 30_000
  server.maxConnections = 64
  const service = {
    server,
    store,
    queue,
    async close() {
      if (closed) return
      closed = true
      for (const client of clients) client.end()
      const drained = new Promise<void>((resolve) =>
        server.close(() => resolve())
      )
      server.closeIdleConnections()
      await Promise.all([queue.close(), detection.close()])
      server.closeAllConnections()
      await drained
      store.close()
      await lease.release()
    }
  }
  lease.onLost(() => {
    void service.close()
  })
  return service
}
