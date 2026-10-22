import {
  apiCall,
  apiRoute,
  type ApiCall,
  type DesktopState,
  type SshConnection
} from '../src/desktop/contracts.js'
import type { ServiceEvent } from '../src/service/protocol.js'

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
let token = '',
  instanceId = '',
  browserEvents: AbortController | undefined
const listeners = new Set<(event: EventPacket) => void>(),
  stateListeners = new Set<() => void>()
async function browserRequest(
  path: string,
  body?: unknown,
  text = false
): Promise<unknown> {
  const response = await fetch('/api/v1' + path, {
    method: body === undefined ? 'GET' : 'POST',
    headers: {
      'x-ncc-request': 'desktop-v1',
      ...(token
        ? { authorization: 'Bearer ' + token, 'x-ncc-instance': instanceId }
        : {}),
      ...(body === undefined ? {} : { 'content-type': 'application/json' })
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    redirect: 'error',
    signal: AbortSignal.timeout(30_000)
  })
  const value = await response.text()
  if (!response.ok) {
    let error = '服务请求失败，请检查原任务状态。'
    try {
      const parsed = JSON.parse(value) as { error?: unknown }
      if (typeof parsed.error === 'string') error = parsed.error
    } catch {}
    throw new Error(error)
  }
  return text ? value : JSON.parse(value)
}
const browserState = (): DesktopState => ({
  connections: [
    {
      id: browserId,
      name: '当前 Linux 服务',
      kind: 'ssh',
      state: token ? 'connected' : 'disconnected',
      ...(instanceId ? { instanceId } : {})
    }
  ],
  currentId: token ? browserId : null,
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
  connect: async (_id, code) => {
    const pair = (await browserRequest('/pair', { code })) as {
      token: string
      instanceId: string
    }
    token = pair.token
    instanceId = pair.instanceId
    for (const listener of stateListeners) listener()
    return browserState()
  },
  disconnect: async () => {
    token = ''
    instanceId = ''
    browserEvents?.abort()
    for (const listener of stateListeners) listener()
    return browserState()
  },
  api: async (connectionId, input) => {
    if (connectionId !== browserId || !token)
      throw new Error('请先配对此服务。')
    const route = apiRoute(apiCall.parse(input))
    return browserRequest(route.path, route.body, route.text)
  },
  subscribe: async (connectionId, after) => {
    browserEvents?.abort()
    const controller = new AbortController()
    browserEvents = controller
    const pinnedInstance = instanceId
    void (async () => {
      while (!controller.signal.aborted && pinnedInstance === instanceId) {
        try {
          const response = await fetch('/api/v1/events?after=' + after, {
            headers: {
              authorization: 'Bearer ' + token,
              'x-ncc-request': 'desktop-v1',
              'x-ncc-instance': instanceId
            },
            signal: controller.signal
          })
          if (!response.ok || !response.body) throw new Error('事件连接失败')
          const reader = response.body.getReader(),
            decoder = new TextDecoder()
          let buffer = ''
          try {
            while (true) {
              const item = await reader.read()
              if (item.done) break
              buffer += decoder.decode(item.value, { stream: true })
              if (buffer.length > 2_097_152) throw new Error('事件帧超过限制')
              let end: number
              while ((end = buffer.indexOf('\n\n')) >= 0) {
                const frame = buffer.slice(0, end)
                buffer = buffer.slice(end + 2)
                const data = frame
                  .split('\n')
                  .find((line) => line.startsWith('data: '))
                if (data) {
                  const event = JSON.parse(data.slice(6)) as ServiceEvent
                  if (
                    Number.isSafeInteger(event.cursor) &&
                    event.cursor > after &&
                    pinnedInstance === instanceId
                  ) {
                    after = event.cursor
                    for (const listener of listeners)
                      listener({ connectionId, instanceId, event })
                  }
                }
              }
            }
          } finally {
            await reader.cancel().catch(() => {})
          }
        } catch {
          /* Reconnect queries persisted events; task mutations are never retried here. */
        }
        if (!controller.signal.aborted)
          await new Promise((resolve) => setTimeout(resolve, 1500))
      }
    })()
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
