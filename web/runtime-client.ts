import { z } from './offline-schema.js'
import {
  apiCall,
  apiRoute,
  type ApiCall,
  type DesktopState,
  type SshConnection
} from '../src/desktop/contracts.js'
import { name, type ServiceEvent } from '../src/service/protocol.js'

export interface EventPacket {
  connectionId: string
  instanceId: string
  event: ServiceEvent
}
export interface DesktopBridge {
  state(): Promise<DesktopState>
  importFiles?(input: {
    connectionId: string
    workspaceId: string
    modelId: string
    requestId: string
  }): Promise<import('../src/service/files-schema.js').MaterialBatch | null>
  exportFile?(input: {
    connectionId: string
    taskId: string
    batchId: string
    name: string
    sha256: string
    saveAs: boolean
  }): Promise<{ status: string }>
  saveConnection(input: SshConnection): Promise<DesktopState>
  chooseKey(): Promise<string | null>
  scanHost(id: string): Promise<{ algorithm: string; fingerprint: string }[]>
  trustHost(id: string, fingerprint: string): Promise<boolean>
  connect(id: string, code?: string): Promise<DesktopState>
  disconnect(id: string): Promise<DesktopState>
  preferences(input: {
    defaultId: string | null
    autoConnect: boolean
    background: boolean
  }): Promise<DesktopState>
  local(
    operation: 'prepare' | 'repair' | 'cancel' | 'start' | 'stop'
  ): Promise<DesktopState>
  localMaintenance(input: {
    operation: 'backup' | 'backup-remove' | 'restore'
    passphrase: string
  }): Promise<DesktopState>
  api(connectionId: string, input: ApiCall): Promise<unknown>
  subscribe(connectionId: string, after: number): Promise<unknown>
  onEvent(callback: (event: EventPacket) => void): () => void
  onState(callback: () => void): () => void
}
declare global {
  interface Window {
    tianpeng?: DesktopBridge
  }
}
const browserId = '45e860d8-d58b-4536-aef3-95098b55fddf'
const pairResult = z.object({
  token: z.string().regex(/^[A-Za-z0-9_-]{43}$/u),
  instanceId: z.uuid()
})
const eventResult = z.object({
  cursor: z.number().int().positive(),
  taskId: z.uuid(),
  id: z.uuid(),
  kind: z.string().min(1).max(128),
  time: z.iso.datetime(),
  data: z.unknown()
})
class BrowserIdentityError extends Error {}
class BrowserResponseError extends Error {
  constructor(
    readonly status: number,
    message: string
  ) {
    super(message)
  }
}
interface BrowserSession {
  generation: number
  controller: AbortController
  token: string
  instanceId: string
  userId?: string
  authenticated: boolean
  attempt: number
  recovering: boolean
  retry?: ReturnType<typeof setTimeout>
  subscription?: { after: number; controller?: AbortController }
}
let generation = 0,
  session: BrowserSession | undefined,
  pairing: AbortController | undefined,
  connectionState: DesktopState['connections'][number]['state'] =
    'disconnected',
  connectionError = '',
  knownInstance = '',
  lastSynchronizedAt = ''
const listeners = new Set<(event: EventPacket) => void>(),
  stateListeners = new Set<() => void>()
const current = (candidate: BrowserSession) =>
  session === candidate &&
  candidate.generation === generation &&
  !candidate.controller.signal.aborted
function changed() {
  for (const listener of stateListeners) listener()
}
function status(state: typeof connectionState, message = '') {
  if (connectionState === state && connectionError === message) return
  connectionState = state
  connectionError = message
  changed()
}
function stopStream(candidate: BrowserSession) {
  const controller = candidate.subscription?.controller
  if (candidate.subscription) delete candidate.subscription.controller
  controller?.abort()
}
function cancelSession() {
  generation++
  pairing?.abort()
  pairing = undefined
  if (session) {
    if (session.retry) clearTimeout(session.retry)
    stopStream(session)
    session.controller.abort()
    session.token = ''
  }
  session = undefined
}
function identityLost(candidate: BrowserSession) {
  if (!current(candidate)) return
  cancelSession()
  status('error', '服务身份、授权或协议已变化，连接已停止。请核验后重新配对。')
}
function checkCurrent(candidate: BrowserSession) {
  if (!current(candidate)) throw new Error('连接已取消。')
}
function checkInstance(value: unknown, candidate: BrowserSession) {
  const parsed = z
    .object({
      protocolVersion: z.literal(1),
      instanceId: z.literal(candidate.instanceId),
      identity: z.object({ userId: name })
    })
    .safeParse(value)
  if (
    !parsed.success ||
    (candidate.userId !== undefined &&
      candidate.userId !== parsed.data.identity.userId)
  )
    throw new BrowserIdentityError('服务身份或协议版本不兼容，请重新核验连接。')
  candidate.userId = parsed.data.identity.userId
}
async function responseValue(
  response: Response,
  text = false,
  identity = false
): Promise<unknown> {
  if (
    response.status === 401 ||
    (identity && [403, 409].includes(response.status))
  ) {
    // The status is already authoritative even if its error body is truncated.
    void response.body?.cancel().catch(() => {})
    throw new BrowserIdentityError('服务身份或授权已变化，请重新核验连接。')
  }
  const value = await response.text()
  if (!response.ok) {
    let message = '服务请求失败，请查询原任务状态。'
    try {
      const parsed = JSON.parse(value) as { error?: unknown }
      if (typeof parsed.error === 'string' && parsed.error.length < 256)
        message = parsed.error
    } catch {}
    throw new BrowserResponseError(response.status, message)
  }
  return text ? value : JSON.parse(value)
}
async function request(
  candidate: BrowserSession,
  path: string,
  body?: unknown,
  text = false
): Promise<unknown> {
  const response = await fetch('/api/v1' + path, {
    method: body === undefined ? 'GET' : 'POST',
    headers: {
      'x-ncc-request': 'desktop-v1',
      authorization: 'Bearer ' + candidate.token,
      'x-ncc-instance': candidate.instanceId,
      ...(body === undefined ? {} : { 'content-type': 'application/json' })
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    redirect: 'error',
    signal: AbortSignal.any([
      candidate.controller.signal,
      AbortSignal.timeout(30_000)
    ])
  })
  checkCurrent(candidate)
  let value: unknown
  try {
    value = await responseValue(response, text, path === '/instance')
  } catch (cause) {
    if (
      path !== '/instance' &&
      cause instanceof BrowserResponseError &&
      [403, 409].includes(cause.status)
    ) {
      // The same statuses also represent ordinary task/model/approval refusals.
      // Verify the pinned identity with a read, then preserve the original error.
      await request(candidate, '/instance')
      checkCurrent(candidate)
    }
    if (
      path === '/instance' &&
      (cause instanceof SyntaxError ||
        (cause instanceof BrowserResponseError &&
          cause.status < 500 &&
          ![408, 429].includes(cause.status)))
    )
      throw new BrowserIdentityError(
        '服务实例接口或协议不兼容，请重新核验连接。'
      )
    throw cause
  }
  checkCurrent(candidate)
  if (path === '/instance') checkInstance(value, candidate)
  lastSynchronizedAt = new Date().toISOString()
  return value
}
function failed(candidate: BrowserSession, cause: unknown) {
  if (!current(candidate)) return
  if (cause instanceof BrowserIdentityError) {
    identityLost(candidate)
    return
  }
  // Business errors stay with the original operation; only transport, rate-limit
  // and service-availability failures enter read-only connection recovery.
  if (
    cause instanceof BrowserResponseError &&
    ![408, 429].includes(cause.status) &&
    cause.status < 500
  )
    return
  stopStream(candidate)
  status('error', '连接已中断，正在恢复原服务。原任务和审批不会自动重提。')
  scheduleRecovery(candidate)
}
function scheduleRecovery(candidate: BrowserSession) {
  if (!current(candidate) || candidate.retry || candidate.recovering) return
  const wait = Math.min(60_000, 1000 * 2 ** Math.min(candidate.attempt++, 6))
  candidate.retry = setTimeout(() => {
    delete candidate.retry
    if (!current(candidate)) return
    candidate.recovering = true
    void request(candidate, '/instance')
      .then(() => {
        checkCurrent(candidate)
        candidate.authenticated = true
        if (!candidate.subscription) candidate.attempt = 0
        status('connected')
        openStream(candidate)
      })
      .catch((cause: unknown) => failed(candidate, cause))
      .finally(() => {
        candidate.recovering = false
        if (current(candidate) && connectionState === 'error')
          scheduleRecovery(candidate)
      })
  }, wait)
}
function openStream(candidate: BrowserSession) {
  const subscription = candidate.subscription
  if (
    !current(candidate) ||
    !candidate.authenticated ||
    connectionState !== 'connected' ||
    !subscription ||
    subscription.controller
  )
    return
  const controller = new AbortController()
  subscription.controller = controller
  const active = () =>
    current(candidate) &&
    candidate.subscription === subscription &&
    subscription.controller === controller
  void (async () => {
    let reader: ReadableStreamDefaultReader<Uint8Array> | undefined
    const handshake = setTimeout(() => controller.abort(), 30_000)
    try {
      const response = await fetch(
        '/api/v1/events?after=' + subscription.after,
        {
          headers: {
            authorization: 'Bearer ' + candidate.token,
            'x-ncc-request': 'desktop-v1',
            'x-ncc-instance': candidate.instanceId
          },
          redirect: 'error',
          signal: AbortSignal.any([
            candidate.controller.signal,
            controller.signal
          ])
        }
      )
      clearTimeout(handshake)
      if (!active()) {
        await response.body?.cancel()
        return
      }
      if (!response.ok) {
        // Error bodies are not events and may be incomplete. React to the HTTP
        // status without allowing an unfinished body to stall identity checks.
        void response.body?.cancel().catch(() => {})
        if (response.status === 401)
          throw new BrowserIdentityError('服务授权已失效，请重新核验连接。')
        status(
          'error',
          '连接已中断，正在恢复原服务。原任务和审批不会自动重提。'
        )
        if ([403, 409].includes(response.status))
          await request(candidate, '/instance')
        if (!active()) return
        // A refused stream needs bounded recovery even when the pinned service
        // is healthy; it cannot stay connected without an active event reader.
        throw new Error('实时事件通道不可用，正在恢复原服务。')
      }
      if (
        !response.body ||
        !response.headers.get('content-type')?.startsWith('text/event-stream')
      ) {
        await response.body?.cancel()
        throw new Error('实时事件通道不可用。')
      }
      reader = response.body.getReader()
      const decoder = new TextDecoder()
      let buffer = ''
      while (active()) {
        const idle = setTimeout(() => controller.abort(), 45_000)
        let item: ReadableStreamReadResult<Uint8Array>
        try {
          item = await reader.read()
        } finally {
          clearTimeout(idle)
        }
        if (!active()) return
        if (item.done) throw new Error('实时事件连接已中断。')
        lastSynchronizedAt = new Date().toISOString()
        buffer += decoder.decode(item.value, { stream: true })
        if (buffer.length > 2_097_152) throw new Error('事件帧超过限制。')
        let end: number
        while ((end = buffer.indexOf('\n\n')) >= 0) {
          const frame = buffer.slice(0, end)
          buffer = buffer.slice(end + 2)
          if (frame.startsWith(':')) candidate.attempt = 0
          const data = frame
            .split('\n')
            .find((line) => line.startsWith('data: '))
          if (data) {
            const event = eventResult.parse(
              JSON.parse(data.slice(6))
            ) as ServiceEvent
            if (event.cursor <= subscription.after) continue
            if (!active()) return
            candidate.attempt = 0
            subscription.after = event.cursor
            for (const listener of listeners)
              listener({
                connectionId: browserId,
                instanceId: candidate.instanceId,
                event
              })
          }
        }
      }
    } catch (cause) {
      if (active()) failed(candidate, cause)
    } finally {
      clearTimeout(handshake)
      await reader?.cancel().catch(() => {})
      if (subscription.controller === controller) delete subscription.controller
    }
  })()
}
const browserState = (): DesktopState => ({
  connections: [
    {
      id: browserId,
      name: '当前 Linux 服务',
      kind: 'ssh',
      state: connectionState,
      ...(knownInstance ? { instanceId: knownInstance } : {}),
      ...(session?.authenticated && session.userId
        ? { userId: session.userId }
        : {}),
      ...(connectionError
        ? {
            error:
              connectionError +
              (lastSynchronizedAt ? ' 最后同步：' + lastSynchronizedAt : '')
          }
        : {})
    }
  ],
  currentId: session?.authenticated ? browserId : null,
  defaultId: browserId,
  autoConnect: false,
  background: false,
  platform: 'browser',
  local: {
    state: 'unavailable',
    detail: '在桌面应用中准备本机环境或添加 SSH 连接。'
  }
})
const unavailable = async (): Promise<never> => {
  throw new Error('请在桌面应用的运行环境设置中执行此操作。')
}
const browserBridge: DesktopBridge = {
  state: async () => browserState(),
  saveConnection: unavailable,
  chooseKey: unavailable,
  scanHost: unavailable,
  trustHost: unavailable,
  preferences: unavailable,
  local: unavailable,
  localMaintenance: unavailable,
  connect: async (connectionId, code) => {
    if (connectionId !== browserId) throw new Error('此浏览器仅连接当前服务。')
    if (session && !code) {
      const candidate = session
      try {
        await request(candidate, '/instance')
        checkCurrent(candidate)
        candidate.authenticated = true
        if (candidate.retry) clearTimeout(candidate.retry)
        delete candidate.retry
        status('connected')
        openStream(candidate)
        return browserState()
      } catch (cause) {
        failed(candidate, cause)
        throw cause
      }
    }
    if (typeof code !== 'string' || code.length < 20 || code.length > 128)
      throw new Error('请填写管理员提供的一次性配对码。')
    cancelSession()
    knownInstance = ''
    lastSynchronizedAt = ''
    const controller = new AbortController(),
      expectedGeneration = generation
    pairing = controller
    status('connecting')
    let candidate: BrowserSession | undefined
    try {
      const response = await fetch('/api/v1/pair', {
        method: 'POST',
        headers: {
          'x-ncc-request': 'desktop-v1',
          'content-type': 'application/json'
        },
        body: JSON.stringify({ code }),
        redirect: 'error',
        signal: AbortSignal.any([
          controller.signal,
          AbortSignal.timeout(10_000)
        ])
      })
      const value = await responseValue(response)
      if (expectedGeneration !== generation || controller.signal.aborted)
        throw new Error('连接已取消。')
      const paired = pairResult.safeParse(value)
      if (!paired.success)
        throw new BrowserIdentityError('服务配对响应无效，请核验服务版本。')
      candidate = {
        generation: expectedGeneration,
        controller,
        token: paired.data.token,
        instanceId: paired.data.instanceId,
        authenticated: false,
        attempt: 0,
        recovering: false
      }
      session = candidate
      pairing = undefined
      knownInstance = candidate.instanceId
      await request(candidate, '/instance')
      checkCurrent(candidate)
      candidate.authenticated = true
      status('connected')
      return browserState()
    } catch (cause) {
      if (expectedGeneration === generation && !controller.signal.aborted) {
        if (candidate) failed(candidate, cause)
        else {
          cancelSession()
          status(
            'error',
            cause instanceof Error
              ? cause.message
              : '配对未完成，请核验后重试。'
          )
        }
      }
      throw cause
    }
  },
  disconnect: async (connectionId) => {
    if (connectionId !== browserId) throw new Error('连接不存在。')
    cancelSession()
    status('disconnected', lastSynchronizedAt ? '已断开连接。' : '')
    return browserState()
  },
  api: async (connectionId, input) => {
    const candidate = session
    if (connectionId !== browserId || !candidate?.authenticated)
      throw new Error('请先配对此服务。')
    if (connectionState !== 'connected')
      throw new Error('连接尚未恢复，请查询原任务状态；操作不会自动重提。')
    const route = apiRoute(apiCall.parse(input))
    try {
      return await request(candidate, route.path, route.body, route.text)
    } catch (cause) {
      failed(candidate, cause)
      throw cause
    }
  },
  subscribe: async (connectionId, after) => {
    const candidate = session
    if (connectionId !== browserId || !candidate?.authenticated)
      throw new Error('请先配对此服务。')
    if (!Number.isSafeInteger(after) || after < 0)
      throw new Error('事件游标无效。')
    if (!candidate.subscription) candidate.subscription = { after }
    else if (after > candidate.subscription.after) {
      stopStream(candidate)
      candidate.subscription.after = after
    }
    openStream(candidate)
    return true
  },
  onEvent: (callback) => {
    listeners.add(callback)
    return () => listeners.delete(callback)
  },
  onState: (callback) => {
    stateListeners.add(callback)
    return () => stateListeners.delete(callback)
  }
}
export const runtimeClient = window.tianpeng ?? browserBridge
