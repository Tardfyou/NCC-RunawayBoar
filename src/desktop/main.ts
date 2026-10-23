import {
  app,
  BrowserWindow,
  dialog,
  ipcMain,
  Menu,
  nativeImage,
  powerMonitor,
  protocol,
  safeStorage,
  session,
  Tray,
  type IpcMainInvokeEvent
} from 'electron'
import { randomUUID } from 'node:crypto'
import {
  existsSync,
  mkdirSync,
  readFileSync,
  writeFileSync,
  renameSync,
  unlinkSync
} from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { z } from 'zod'
import { spawnSync } from 'node:child_process'
import {
  apiCall,
  sshConnection,
  type ConnectionView,
  type DesktopState,
  type SshConnection
} from './contracts.js'
import {
  scanHost,
  trustHost,
  openTunnel,
  SshIdentityError,
  type HostKey
} from './ssh.js'
import { ServiceClient, ServiceIdentityError } from './client.js'
import { LocalEnvironment, LocalIdentityError } from './local.js'
import { localEnvironmentPaths } from './local-paths.js'
import { HostFileManager } from './host-files.js'
import { DesktopCredentialStore } from './credentials.js'
import { name as serviceUserId } from '../service/protocol.js'
import {
  materialName,
  materialSnapshot,
  type MaterialBatch
} from '../service/files-schema.js'

protocol.registerSchemesAsPrivileged([
  {
    scheme: 'tianpeng',
    privileges: { standard: true, secure: true, supportFetchAPI: true }
  }
])
const bundle = dirname(fileURLToPath(import.meta.url)),
  appUrl = 'tianpeng://app/index.html'
const configSchema = z.strictObject({
  schemaVersion: z.literal(1),
  connections: z.array(sshConnection).max(32),
  defaultId: z.uuid().nullable(),
  autoConnect: z.boolean(),
  background: z.boolean()
})
type Configuration = z.infer<typeof configSchema>
let configuration: Configuration = {
  schemaVersion: 1,
  connections: [],
  defaultId: null,
  autoConnect: false,
  background: false
}
let window: BrowserWindow | undefined,
  tray: Tray | undefined,
  local: LocalEnvironment,
  quitting = false,
  currentId: string | null = null
let localMaintenancePending = false
let credentialStore: DesktopCredentialStore
let connectionSettingsUnsaved = false
let firstRoute = '#environments'
let hostFiles: HostFileManager
const protectedHostPaths: string[] = []
const approvedKeys = new Set<string>(),
  scanned = new Map<string, HostKey[]>(),
  views = new Map<string, ConnectionView>()
const clients = new Map<string, { client: ServiceClient; close(): void }>(),
  credentials = new Map<string, { token: string; instanceId: string }>()
const streams = new Map<string, AbortController>(),
  pendingConnections = new Map<string, AbortController>(),
  reconnects = new Map<string, ReturnType<typeof setTimeout>>()
const desired = new Set<string>(),
  attempts = new Map<string, number>(),
  generations = new Map<string, number>()
const privatePath = (file: string) => join(app.getPath('userData'), file)
function save(next: Configuration = configuration) {
  const path = privatePath('connections.json')
  writeFileSync(path + '.new', JSON.stringify(next), { mode: 0o600 })
  renameSync(path + '.new', path)
  connectionSettingsUnsaved = false
}
function changed() {
  if (window && !window.isDestroyed()) window.webContents.send('tianpeng:state')
}
function state(): DesktopState {
  return {
    connections: [
      ...configuration.connections.map(
        (spec) =>
          views.get(spec.id) ?? {
            id: spec.id,
            kind: 'ssh' as const,
            name: spec.name,
            state: 'disconnected' as const,
            ...(spec.instanceId ? { instanceId: spec.instanceId } : {})
          }
      ),
      views.get(local.id) ?? {
        id: local.id,
        name:
          '本机 · ' +
          (process.platform === 'win32'
            ? 'WSL2'
            : process.platform === 'darwin'
              ? 'Linux VM'
              : 'Linux'),
        kind: 'local',
        state: clients.has(local.id) ? 'connected' : 'disconnected'
      }
    ],
    defaultId: configuration.defaultId,
    currentId,
    platform: process.platform,
    local: {
      state: local.state,
      detail: local.detail,
      ...(local.maintenance ? { maintenance: local.maintenance } : {}),
      ...(local.restorationId ? { restorationId: local.restorationId } : {}),
      ...(local.lastBackup ? { lastBackup: local.lastBackup } : {})
    },
    autoConnect: configuration.autoConnect,
    background: configuration.background,
    ...(credentialStore?.sessionOnly ? { credentialStorage: 'session-only' as const } : {}),
    ...(connectionSettingsUnsaved ? { connectionSettingsUnsaved: true as const } : {})
  }
}
async function credentialStorageAvailable() {
  if (!(await safeStorage.isAsyncEncryptionAvailable())) return false
  return (
    process.platform !== 'linux' ||
    !['basic_text', 'unknown'].includes(safeStorage.getSelectedStorageBackend())
  )
}
async function saveCredentials(
  id: string,
  client: ServiceClient,
  generation: number,
  allowClearInvalidation: boolean
) {
  const check = () => {
    if (
      quitting ||
      generations.get(id) !== generation ||
      !desired.has(id) ||
      (id === local.id && (localMaintenancePending || local.isMaintaining))
    )
      throw new Error('连接已取消。')
  }
  const persisted = await credentialStore.save(
    id, { token: client.token, instanceId: client.instanceId }, check
  )
  check()
  if (
    persisted && id === local.id && allowClearInvalidation &&
    existsSync(privatePath('local-credentials-invalidated'))
  ) {
    try { unlinkSync(privatePath('local-credentials-invalidated')) }
    catch { credentialStore.useSessionOnly() }
  }
}
function disconnect(id: string, reconnect = false) {
  generations.set(id, (generations.get(id) ?? 0) + 1)
  if (!reconnect) {
    desired.delete(id)
    attempts.delete(id)
  }
  const retry = reconnects.get(id)
  if (retry) clearTimeout(retry)
  reconnects.delete(id)
  pendingConnections.get(id)?.abort(new Error('连接已取消。'))
  pendingConnections.delete(id)
  streams.get(id)?.abort()
  streams.delete(id)
  const connection = clients.get(id)
  clients.delete(id)
  connection?.close()
  const view = views.get(id)
  if (view) views.set(id, { ...view, state: 'disconnected' })
  if (currentId === id && !reconnect) currentId = null
  changed()
}
function connectionLost(id: string, client: ServiceClient, error?: unknown) {
  if (quitting || clients.get(id)?.client !== client) return
  const terminal = error instanceof ServiceIdentityError
  disconnect(id, !terminal)
  const view = views.get(id)
  if (view)
    views.set(id, {
      ...view,
      state: 'error',
      error: terminal
        ? '服务身份或授权已变化，自动恢复已停止。请核验后重新连接。'
        : '连接已中断，正在恢复原环境。任务状态保留在原服务。'
    })
  changed()
  scheduleReconnect(id)
}
function scheduleReconnect(id: string) {
  if (
    quitting ||
    quitPending ||
    !desired.has(id) ||
    !credentials.has(id) ||
    reconnects.has(id)
  )
    return
  const attempt = attempts.get(id) ?? 0
  attempts.set(id, attempt + 1)
  reconnects.set(
    id,
    setTimeout(
      () => {
        reconnects.delete(id)
        if (!quitting && !quitPending && desired.has(id))
          void connectEnvironment(id, undefined, {
            select: false,
            interactive: false
          }).catch(() => {})
      },
      Math.min(60_000, 1000 * 2 ** Math.min(attempt, 6))
    )
  )
}
async function connectEnvironment(
  id: string,
  code?: string,
  { select = true, interactive = true } = {}
): Promise<DesktopState> {
  if (quitting || quitPending) throw new Error('应用正在退出。')
  if (id === local.id && (localMaintenancePending || local.isMaintaining))
    throw new Error('请先等待本机维护完成。')
  if (select) desired.add(id)
  if (clients.has(id)) {
    if (select) currentId = id
    changed()
    return state()
  }
  const spec = configuration.connections.find((item) => item.id === id)
  if (!spec && id !== local.id) throw new Error('连接不存在。')
  if (views.get(id)?.state === 'connecting') throw new Error('连接正在建立。')
  const previousUserId =
    code || (!spec && interactive) ? undefined : views.get(id)?.userId
  const generation = (generations.get(id) ?? 0) + 1
  const pinnedInstance =
    spec?.instanceId ??
    credentials.get(id)?.instanceId ??
    (id === local.id ? local.expectedInstanceId : undefined)
  generations.set(id, generation)
  const pending = new AbortController()
  pendingConnections.set(id, pending)
  const checkCurrent = () => {
    if (quitting || generations.get(id) !== generation || !desired.has(id))
      throw new Error('连接已取消。')
  }
  views.set(id, {
    id,
    name: spec?.name ?? '本机',
    kind: spec ? 'ssh' : 'local',
    state: 'connecting',
    ...(pinnedInstance ? { instanceId: pinnedInstance } : {}),
    ...(previousUserId ? { userId: previousUserId } : {})
  })
  changed()
  let transport: { port: number; close(): void } | undefined
  const closePending = () => transport?.close()
  pending.signal.addEventListener('abort', closePending, { once: true })
  try {
    if (spec) transport = await openTunnel(spec, privatePath('hosts'), pending.signal)
    else {
      if (!interactive && !credentials.has(id))
        throw new ServiceIdentityError(
          '本机连接凭据不可用，请手动连接以重新配对。'
        )
      const started = await local.start(interactive)
      code = started.code
      transport = { port: started.port, close: started.close }
    }
    checkCurrent()
    let client: ServiceClient
    if (code)
      client = await ServiceClient.pair(
        transport.port,
        code,
        spec?.remotePort ?? 4180
      )
    else {
      const secret = credentials.get(id)
      if (!secret) throw new Error('请填写管理员提供的一次性配对码。')
      client = new ServiceClient(
        transport.port,
        secret.token,
        secret.instanceId,
        spec?.remotePort ?? 4180
      )
    }
    const expectedInstance =
      spec?.instanceId ??
      credentials.get(id)?.instanceId ??
      (id === local.id ? local.expectedInstanceId : undefined)
    if (expectedInstance && expectedInstance !== client.instanceId) {
      if (spec || !interactive || !window)
        throw new ServiceIdentityError(
          '此地址的服务实例已变化，连接已停止。请核验后添加新环境。'
        )
      // The guest ownership nonce was checked by local.start; resetting the access
      // database is still a different evidence instance and requires an explicit choice.
      const answer = await dialog.showMessageBox(window, {
        type: 'warning',
        title: '确认本机服务实例',
        message: '本机环境中的服务实例已更换。',
        detail: `原实例：${expectedInstance}\n新实例：${client.instanceId}\n确认后连接新实例，原实例的任务和审批不会迁移。请先核对重建或恢复操作。`,
        buttons: ['取消', '连接新实例'],
        defaultId: 0,
        cancelId: 0,
        noLink: true
      })
      checkCurrent()
      if (answer.response !== 1)
        throw new ServiceIdentityError('实例已变化，已取消连接。')
    }
    const authenticated = z
      .object({ identity: z.object({ userId: serviceUserId }) })
      .safeParse(await client.request({ operation: 'instance' }))
    if (!authenticated.success)
      throw new ServiceIdentityError('服务用户身份无效，请重新核验连接。')
    checkCurrent()
    if (
      previousUserId &&
      previousUserId !== authenticated.data.identity.userId
    )
      throw new ServiceIdentityError('服务用户身份已变化，请核验后重新配对。')
    if (id === local.id) await local.rememberInstance(client.instanceId)
    checkCurrent()
    await saveCredentials(id, client, generation, Boolean(code) && interactive)
    checkCurrent()
    if (spec && (spec.instanceId !== client.instanceId || connectionSettingsUnsaved)) {
      spec.instanceId = client.instanceId
      try { save() } catch { connectionSettingsUnsaved = true }
    }
    clients.set(id, { client, close: () => transport?.close() })
    if (select) currentId = id
    attempts.delete(id)
    views.set(id, {
      id,
      name: spec?.name ?? '本机',
      kind: spec ? 'ssh' : 'local',
      state: 'connected',
      instanceId: client.instanceId,
      userId: authenticated.data.identity.userId
    })
    if (spec && 'child' in transport) {
      const tunnel = transport as Awaited<ReturnType<typeof openTunnel>>
      tunnel.child.once('close', () => connectionLost(id, client))
    }
    changed()
    return state()
  } catch (error) {
    transport?.close()
    const message = error instanceof Error ? error.message : '连接失败。'
    if (generations.get(id) !== generation) throw new Error(message)
    if (
      error instanceof SshIdentityError ||
      error instanceof ServiceIdentityError ||
      error instanceof LocalIdentityError
    )
      desired.delete(id)
    views.set(id, {
      id,
      name: spec?.name ?? '本机',
      kind: spec ? 'ssh' : 'local',
      state: 'error',
      ...(pinnedInstance ? { instanceId: pinnedInstance } : {}),
      ...(previousUserId ? { userId: previousUserId } : {}),
      error: message
    })
    changed()
    if (
      desired.has(id) &&
      (id === local.id || !code) &&
      !message.includes('实例已变化') &&
      !message.includes('协议版本不兼容')
    )
      scheduleReconnect(id)
    throw new Error(message)
  } finally {
    pending.signal.removeEventListener('abort', closePending)
    if (pendingConnections.get(id) === pending) pendingConnections.delete(id)
  }
}
function trusted(event: IpcMainInvokeEvent) {
  if (
    !window ||
    event.sender !== window.webContents ||
    event.senderFrame !== window.webContents.mainFrame ||
    event.senderFrame.url.split('#')[0] !== appUrl
  )
    throw new Error('调用方无权访问桌面控制接口。')
}
function handle<T>(
  operation: string,
  schema: z.ZodType<T>,
  action: (value: T) => unknown | Promise<unknown>
) {
  ipcMain.handle('tianpeng:' + operation, async (event, input) => {
    trusted(event)
    return action(schema.parse(input))
  })
}
async function setupIpc() {
  const nothing = z.undefined(),
    id = z.strictObject({ id: z.uuid() })
  handle('state', nothing, state)
  handle(
    'import-files',
    z.strictObject({
      connectionId: z.uuid(),
      workspaceId: z.string().max(48),
      modelId: z.string().max(48),
      requestId: z.uuid()
    }),
    async ({ connectionId, workspaceId, modelId, requestId }) => {
      const connection = clients.get(connectionId)
      if (!connection) throw new Error('此环境尚未连接。')
      const choice = await dialog.showOpenDialog(window!, {
        title: '导入选定文件到当前 Linux 工作区',
        properties: ['openFile', 'multiSelections']
      })
      if (choice.canceled) return null
      const staged = hostFiles.stage(choice.filePaths)
      const answer = await dialog.showMessageBox(window!, {
        type: 'question',
        title: '确认材料目的地',
        message: `将 ${staged.files.length} 个文件传入 ${views.get(connectionId)?.name ?? '当前 Linux 环境'}？`,
        detail:
          '材料将保留在所选 Linux 工作区。每个文件最多 1 MiB，每批最多 4 MiB。',
        buttons: ['取消', '导入文件'],
        defaultId: 0,
        cancelId: 0,
        noLink: true
      })
      if (answer.response !== 1) return null
      if (clients.get(connectionId) !== connection)
        throw new Error('环境连接已变化，请重新选择。')
      const batch = (await connection.client.request({
        operation: 'upload-materials',
        input: { requestId, workspaceId, modelId, files: staged.files }
      })) as MaterialBatch
      if (batch.id !== requestId) throw new Error('材料导入回执不符。')
      staged.bind(
        hostFiles.key(connectionId, connection.client.instanceId, batch.id)
      )
      return batch
    }
  )
  handle(
    'export-file',
    z.strictObject({
      connectionId: z.uuid(),
      taskId: z.uuid(),
      batchId: z.uuid(),
      name: materialName,
      sha256: z.string().regex(/^[a-f0-9]{64}$/u),
      saveAs: z.boolean()
    }),
    async ({ connectionId, taskId, batchId, name, sha256, saveAs }) => {
      const connection = clients.get(connectionId)
      if (!connection) throw new Error('此环境尚未连接。')
      const fresh = (await connection.client.request({
        operation: 'material-diff',
        taskId,
        batchId
      })) as { snapshot: unknown }
      const file = materialSnapshot
        .parse(fresh.snapshot)
        .files.find((file) => file.name === name && file.sha256 === sha256)
      if (!file) throw new Error('工作区文件已变化，请重新查看差异。')
      let base = saveAs
        ? null
        : (hostFiles.original(
            hostFiles.key(connectionId, connection.client.instanceId, batchId),
            name
          ) ?? null)
      let path = base?.path
      if (!path) {
        const target = await dialog.showSaveDialog(window!, {
          title: '另存选定工作区文件',
          defaultPath: name,
          properties: ['showOverwriteConfirmation', 'dontAddToRecent']
        })
        if (target.canceled || !target.filePath) return { status: 'cancelled' }
        path = target.filePath
        hostFiles.validate(path)
        try {
          base = hostFiles.capture(path).pin
        } catch (error) {
          if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
        }
      }
      const answer = await dialog.showMessageBox(window!, {
        type: 'warning',
        title: '确认导出文件',
        message: path,
        detail: `将写入 ${file.bytes} 字节。\nSHA-256: ${sha256}\n${base ? '现有内容将被替换；写入前再次核对基础版本。' : '创建一个新文件。'}`,
        buttons: ['取消', '导出此文件'],
        defaultId: 0,
        cancelId: 0,
        noLink: true
      })
      if (answer.response !== 1) return { status: 'cancelled' }
      return hostFiles.write(
        path,
        Buffer.from(file.base64, 'base64'),
        sha256,
        base
      )
    }
  )
  handle('save-connection', sshConnection, (spec) => {
    const existing = configuration.connections.find(
      (item) => item.id === spec.id
    )
    if (clients.has(spec.id)) throw new Error('请先断开此连接再修改。')
    if (
      spec.keyPath &&
      !approvedKeys.has(spec.keyPath) &&
      existing?.keyPath !== spec.keyPath
    )
      throw new Error('请通过系统选择器选择 SSH 密钥。')
    if (
      existing &&
      (existing.host !== spec.host ||
        existing.port !== spec.port ||
        existing.user !== spec.user)
    )
      throw new Error('地址或账号变更请添加新连接，保留原环境的任务归属。')
    if (existing)
      Object.assign(existing, { ...spec, instanceId: existing.instanceId })
    else {
      if (configuration.connections.length >= 32)
        throw new Error('连接数量已达上限。')
      configuration.connections.push({
        ...spec,
        instanceId: undefined
      } as SshConnection)
    }
    save()
    changed()
    return state()
  })
  handle('choose-key', nothing, async () => {
    const result = await dialog.showOpenDialog(window!, {
      title: '选择已有 SSH 私钥（私钥不会上传）',
      properties: ['openFile']
    })
    const path = result.filePaths[0]
    if (result.canceled || !path) return null
    approvedKeys.add(path)
    protectedHostPaths.push(path)
    return path
  })
  handle('scan-host', id, async ({ id }) => {
    const spec = configuration.connections.find((item) => item.id === id)
    if (!spec) throw new Error('连接不存在。')
    const keys = await scanHost(spec)
    scanned.set(id, keys)
    return keys.map(({ algorithm, fingerprint }) => ({
      algorithm,
      fingerprint
    }))
  })
  handle(
    'trust-host',
    z.strictObject({ id: z.uuid(), fingerprint: z.string().max(128) }),
    async ({ id, fingerprint }) => {
      const spec = configuration.connections.find((item) => item.id === id),
        key = scanned.get(id)?.find((item) => item.fingerprint === fingerprint)
      if (!spec || !key) throw new Error('请重新检测主机密钥。')
      const result = await dialog.showMessageBox(window!, {
        type: 'question',
        title: '核验 SSH 主机身份',
        message: `${spec.user}@${spec.host}:${spec.port}`,
        detail: `请与管理员通过独立渠道核对指纹：\n${key.algorithm}\n${key.fingerprint}`,
        buttons: ['取消', '已核对，信任此主机'],
        defaultId: 0,
        cancelId: 0,
        noLink: true
      })
      if (result.response !== 1) return false
      trustHost(spec, key, privatePath('hosts'))
      return true
    }
  )
  handle(
    'connect',
    z.strictObject({
      id: z.uuid(),
      code: z.string().min(20).max(128).optional()
    }),
    ({ id, code }) => connectEnvironment(id, code)
  )
  handle('disconnect', id, ({ id }) => {
    disconnect(id)
    return state()
  })
  handle(
    'preferences',
    z.strictObject({
      defaultId: z.uuid().nullable(),
      autoConnect: z.boolean(),
      background: z.boolean()
    }),
    (input) => {
      if (
        input.defaultId !== null &&
        input.defaultId !== local.id &&
        !configuration.connections.some((item) => item.id === input.defaultId)
      )
        throw new Error('默认连接不存在。')
      const next = { ...configuration, ...input }
      save(next)
      configuration = next
      changed()
      return state()
    }
  )
  handle(
    'local',
    z.strictObject({
      operation: z.enum(['prepare', 'repair', 'cancel', 'start', 'stop'])
    }),
    async ({ operation }) => {
      if (quitting || quitPending) throw new Error('应用正在退出。')
      if (localMaintenancePending || local.isMaintaining)
        throw new Error('请先等待本机维护完成。')
      if (operation === 'cancel') {
        local.cancel()
        return state()
      }
      if (operation === 'prepare' || operation === 'repair') {
        const answer = await dialog.showMessageBox(window!, {
          type: 'question',
          title: operation === 'repair' ? '修复本机接入' : '准备本机环境',
          message:
            operation === 'repair'
              ? '继续未完成的准备或重新连接已有专用环境？'
              : '为天蓬巡迹准备独立的 Linux 运行环境？',
          detail:
            local.description() +
            '\n准备过程可能下载镜像，并请求系统虚拟化权限。已有任务和证据会保留。',
          buttons: ['取消', operation === 'repair' ? '修复并连接' : '准备'],
          defaultId: 0,
          cancelId: 0,
          noLink: true
        })
        if (answer.response !== 1) return state()
        if (quitting || quitPending) throw new Error('应用正在退出。')
        if (operation === 'repair') disconnect(local.id)
        await local.prepare(operation === 'repair')
        if (operation === 'repair') return connectEnvironment(local.id)
      } else if (operation === 'start') return connectEnvironment(local.id)
      else {
        const answer = await dialog.showMessageBox(window!, {
          type: 'warning',
          title: '停止本机环境',
          message: '停止本产品的 Linux 环境？',
          detail: '其中运行的任务将被中断。请先检查任务状态。',
          buttons: ['取消', '停止本机环境'],
          defaultId: 0,
          cancelId: 0,
          noLink: true
        })
        if (answer.response === 1) {
          if (quitting || quitPending) throw new Error('应用正在退出。')
          disconnect(local.id)
          await local.stop()
        }
      }
      changed()
      return state()
    }
  )
  handle(
    'local-maintenance',
    z.strictObject({
      operation: z.enum(['backup', 'backup-remove', 'restore']),
      passphrase: z.string().min(12).max(1024)
    }),
    async ({ operation, passphrase }) => {
      if (
        quitting ||
        quitPending ||
        localMaintenancePending ||
        local.isMaintaining ||
        local.isPreparing
      )
        throw new Error('请先等待当前本机操作完成。')
      localMaintenancePending = true
      try {
        const confirmation = await dialog.showMessageBox(window!, {
          type: operation === 'backup-remove' ? 'warning' : 'question',
          title: operation === 'restore' ? '恢复本机环境' : '备份本机环境',
          message:
            operation === 'restore'
              ? '从加密备份恢复到原安装位置？'
              : '停止本产品的本机任务并保存完整加密备份？',
          detail:
            operation === 'restore'
              ? '已有环境不会覆盖。恢复不启动任务，之后需要手动配对并核验材料和执行保护。Windows 可能请求 WSL 系统授权。'
              : '备份包含客体中的证据、工作区、模型凭据和解密密钥。密码不会保存；丢失密码将无法恢复。移除需要在备份校验通过后再次确认。SSH 连接保持独立。',
          buttons: [
            '取消',
            operation === 'restore' ? '选择备份并恢复' : '选择保存位置'
          ],
          defaultId: 0,
          cancelId: 0,
          noLink: true
        })
        if (confirmation.response !== 1) return state()
        const selected = await dialog.showOpenDialog(window!, {
          title:
            operation === 'restore' ? '选择完整备份目录' : '选择备份保存位置',
          properties: ['openDirectory', 'createDirectory']
        })
        if (selected.canceled || !selected.filePaths[0]) return state()
        if (operation !== 'restore') {
          const client = clients.get(local.id)?.client
          if (client) await client.request({ operation: 'instance' })
        }
        disconnect(local.id)
        if (operation === 'restore') {
          credentials.delete(local.id)
          writeFileSync(
            privatePath('local-credentials-invalidated'),
            'restore requires explicit pairing\n',
            { mode: 0o600, flush: true }
          )
          await local.restore(selected.filePaths[0], passphrase)
          views.delete(local.id)
        } else {
          const result = await local.backup(
            selected.filePaths[0],
            passphrase,
            operation === 'backup-remove',
            async (receipt) => {
              const answer = await dialog.showMessageBox(window!, {
                type: 'warning',
                title: '移除本机环境',
                message: '完整备份已验证。移除本产品的本机客体？',
                detail:
                  '备份位置：' +
                  receipt.directory +
                  '\n备份清单：' +
                  receipt.manifestSha256 +
                  '\n仅移除本产品客体中的工作区、证据和密钥。加密备份、SSH 密钥和其他环境会保留。此操作不会自动重试。',
                buttons: ['保留环境', '移除本机环境'],
                defaultId: 0,
                cancelId: 0,
                noLink: true
              })
              if (answer.response === 1) {
                credentials.delete(local.id)
                writeFileSync(
                  privatePath('local-credentials-invalidated'),
                  'explicit local removal requested\n',
                  { mode: 0o600, flush: true }
                )
              }
              return answer.response === 1
            }
          )
          if (result.removed) {
            credentials.delete(local.id)
            writeFileSync(
              privatePath('local-credentials-invalidated'),
              'local environment removed\n',
              { mode: 0o600, flush: true }
            )
            views.delete(local.id)
            if (configuration.defaultId === local.id) {
              configuration.defaultId = null
              configuration.autoConnect = false
              save()
            }
          }
        }
        changed()
        return state()
      } finally {
        localMaintenancePending = false
        changed()
      }
    }
  )
  handle(
    'api',
    z.strictObject({ connectionId: z.uuid(), input: apiCall }),
    async ({ connectionId, input }) => {
      const connection = clients.get(connectionId)
      if (!connection) throw new Error('此环境尚未连接。')
      return connection.client.request(input)
    }
  )
  handle(
    'subscribe',
    z.strictObject({
      connectionId: z.uuid(),
      after: z.number().int().nonnegative()
    }),
    ({ connectionId, after }) => {
      streams.get(connectionId)?.abort()
      const connection = clients.get(connectionId)
      if (!connection) throw new Error('此环境尚未连接。')
      const controller = new AbortController()
      streams.set(connectionId, controller)
      void connection.client
        .followEvents(after, controller.signal, (event) => {
          if (window && !window.isDestroyed())
            window.webContents.send('tianpeng:event', {
              connectionId,
              instanceId: connection.client.instanceId,
              event
            })
        })
        .catch((error: unknown) => {
          if (!controller.signal.aborted)
            connectionLost(connectionId, connection.client, error)
        })
      return true
    }
  )
}
function createWindow() {
  window = new BrowserWindow({
    width: 1440,
    height: 960,
    minWidth: 800,
    minHeight: 600,
    title: '天蓬巡迹',
    backgroundColor: '#090c10',
    webPreferences: {
      preload: join(bundle, 'preload.cjs'),
      nodeIntegration: false,
      contextIsolation: true,
      sandbox: true,
      webSecurity: true,
      spellcheck: false,
      devTools: !app.isPackaged
    }
  })
  window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  window.webContents.on('will-navigate', (event, url) => {
    if (url.split('#')[0] !== appUrl) event.preventDefault()
  })
  window.webContents.on('will-attach-webview', (event) =>
    event.preventDefault()
  )
  window.on('close', (event) => {
    if (!quitting && configuration.background) {
      event.preventDefault()
      window?.hide()
    }
  })
  window.on('closed', () => {
    window = undefined
  })
  void window.loadURL(appUrl + firstRoute)
}
async function main() {
  if (!app.requestSingleInstanceLock()) {
    app.quit()
    return
  }
  await app.whenReady()
  mkdirSync(app.getPath('userData'), { recursive: true, mode: 0o700 })
  let savedConfiguration = false
  try {
    configuration = configSchema.parse(
      JSON.parse(readFileSync(privatePath('connections.json'), 'utf8'))
    )
    savedConfiguration = true
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT')
      throw new Error('连接配置损坏，已停止自动连接以保留原实例归属。')
  }
  const localPaths = localEnvironmentPaths(
    app.getPath('userData'),
    app.getPath('home'),
    process.platform,
    join(app.getPath('appData'), app.getName())
  )
  local = new LocalEnvironment(
    localPaths.directory,
    app.isPackaged
      ? join(process.resourcesPath, 'local')
      : join(bundle, '..', 'desktop-local'),
    changed
  )
  protectedHostPaths.push(
    app.getPath('userData'),
    ...localPaths.protectedPaths,
    app.getAppPath(),
    process.resourcesPath,
    process.execPath,
    ...configuration.connections.flatMap((spec) =>
      spec.keyPath ? [spec.keyPath] : []
    )
  )
  hostFiles = new HostFileManager(
    privatePath('file-export-audit.jsonl'),
    protectedHostPaths
  )
  if (savedConfiguration && configuration.defaultId) firstRoute = '#agent'
  if (!savedConfiguration && process.platform === 'win32') {
    const result = spawnSync(
      join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'reg.exe'),
      ['query', 'HKCU\\Software\\NCC\\Tianpeng', '/v', 'InstallMode'],
      { encoding: 'utf8', windowsHide: true, timeout: 2000 }
    )
    const mode = /REG_SZ\s+(ssh|local|later)\b/u.exec(result.stdout ?? '')?.[1]
    if (mode === 'local') configuration.defaultId = local.id
    if (mode === 'later') firstRoute = '#home'
    save()
  }
  credentialStore = new DesktopCredentialStore(
    app.getPath('userData'),
    {
      available: credentialStorageAvailable,
      encrypt: (plaintext) => safeStorage.encryptStringAsync(plaintext),
      decrypt: (ciphertext) => safeStorage.decryptStringAsync(ciphertext)
    },
    credentials,
    changed
  )
  await credentialStore.load((id) =>
    id !== local.id || !existsSync(privatePath('local-credentials-invalidated'))
  )
  protocol.handle('tianpeng', (request) => {
    const url = new URL(request.url)
    if (
      url.host !== 'app' ||
      !['/index.html', '/example.html'].includes(url.pathname) ||
      request.method !== 'GET'
    )
      return new Response('', { status: 404 })
    return new Response(readFileSync(join(bundle, url.pathname.slice(1))), {
      headers: {
        'content-type': 'text/html; charset=utf-8',
        'x-content-type-options': 'nosniff',
        'cache-control': 'no-store'
      }
    })
  })
  session.defaultSession.setPermissionRequestHandler(
    (_contents, _permission, callback) => callback(false)
  )
  session.defaultSession.setPermissionCheckHandler(() => false)
  await setupIpc()
  createWindow()
  const image = nativeImage.createFromPath(join(bundle, 'icon.png'))
  if (!image.isEmpty()) {
    tray = new Tray(image.resize({ width: 18, height: 18 }))
    tray.setToolTip('天蓬巡迹')
    tray.setContextMenu(
      Menu.buildFromTemplate([
        {
          label: '打开天蓬巡迹',
          click: () => {
            if (!window) createWindow()
            window?.show()
          }
        },
        { label: '退出', click: () => app.quit() }
      ])
    )
    tray.on('click', () => window?.show())
  }
  Menu.setApplicationMenu(
    Menu.buildFromTemplate([
      {
        label: '天蓬巡迹',
        submenu: [
          {
            label: '运行环境',
            click: () => {
              window?.show()
              void window?.loadURL(appUrl + '#environments')
            }
          },
          { type: 'separator' },
          { role: 'quit', label: '退出' }
        ]
      },
      { role: 'editMenu', label: '编辑' },
      { role: 'viewMenu', label: '视图' }
    ])
  )
  app.on('second-instance', () => {
    if (!window) createWindow()
    window?.show()
    window?.focus()
  })
  app.on('activate', () => {
    if (!window) createWindow()
    window?.show()
  })
  app.on('window-all-closed', () => {
    if (!configuration.background) app.quit()
  })
  powerMonitor.on('resume', () => {
    for (const [id, connection] of clients)
      void connection.client
        .request({ operation: 'instance' })
        .catch((error: unknown) => {
          connectionLost(id, connection.client, error)
        })
    for (const id of desired) if (!clients.has(id)) scheduleReconnect(id)
  })
  if (configuration.autoConnect && configuration.defaultId && credentials.has(configuration.defaultId))
    void connectEnvironment(configuration.defaultId, undefined, {
      interactive: false
    }).catch(() => {})
}
let quitPending = false
async function requestQuit() {
  if (quitPending) return
  quitPending = true
  try {
    if (localMaintenancePending || local?.isMaintaining) {
      await dialog.showMessageBox({
        type: 'info',
        title: '本机维护进行中',
        message: '请等待本机备份、恢复或移除完成后再退出。',
        buttons: ['返回'],
        noLink: true
      })
      if (!window) createWindow()
      window?.show()
      return
    }
    if (local?.isPreparing) {
      const options: Electron.MessageBoxOptions = {
        type: 'question',
        title: '准备尚未完成',
        message: '取消客户端准备并退出？',
        detail:
          '已创建的环境和系统授权操作可能保留，下次可通过修复检查后继续。',
        buttons: ['返回准备', '取消准备并退出'],
        defaultId: 0,
        cancelId: 0,
        noLink: true
      }
      const result = window
        ? await dialog.showMessageBox(window, options)
        : await dialog.showMessageBox(options)
      if (result.response !== 1) {
        if (!window) createWindow()
        window?.show()
        return
      }
      await local.cancelAndWait()
    }
    await local?.waitForLifecycle()
    if (local && (await local.isRunning()) !== false) {
      let active: number | null = null
      const connection = clients.get(local.id)
      if (connection)
        try {
          const result = (await connection.client.request({
            operation: 'tasks'
          })) as { tasks: import('../service/protocol.js').TaskView[] }
          active = result.tasks.filter((task) =>
            ['queued', 'running', 'stopping'].includes(task.state)
          ).length
        } catch {}
      const options: Electron.MessageBoxOptions = {
        type: 'question',
        title: '退出天蓬巡迹',
        message:
          active === null
            ? '本机 Linux 环境的任务状态尚未核验。'
            : active
              ? `本机环境仍有 ${active} 项活跃任务。`
              : '本机 Linux 环境仍在运行。',
        detail:
          '保留运行时，任务与有界审批按 Linux 服务策略继续；停止时先请求结束本产品服务。未结案的副作用会保留为待核验。远端 Linux 服务不受退出影响。',
        buttons: ['取消', '退出并保留本机运行', '停止本机环境并退出'],
        defaultId: 0,
        cancelId: 0,
        noLink: true
      }
      const result = window
        ? await dialog.showMessageBox(window, options)
        : await dialog.showMessageBox(options)
      if (result.response === 0) {
        if (!window) createWindow()
        window?.show()
        return
      }
      if (result.response === 2) {
        disconnect(local.id)
        await local.stop()
      }
    }
    if (localMaintenancePending || local?.isMaintaining)
      throw new Error('本机维护尚未完成。')
    quitting = true
    app.quit()
  } finally {
    quitPending = false
    if (!quitting)
      for (const id of desired)
        if (!clients.has(id) && !pendingConnections.has(id)) scheduleReconnect(id)
  }
}
app.on('before-quit', (event) => {
  if (!quitting) {
    event.preventDefault()
    void requestQuit().catch(() => {
      dialog.showErrorBox(
        '退出操作未完成',
        '本机环境未确认停止。请检查状态后选择保留运行或再次停止。'
      )
      if (!window) createWindow()
      window?.show()
    })
    return
  }
  for (const id of new Set([...clients.keys(), ...pendingConnections.keys()])) disconnect(id)
  for (const retry of reconnects.values()) clearTimeout(retry)
  for (const stream of streams.values()) stream.abort()
  local?.closeRelay()
  tray?.destroy()
})
void main().catch(() => {
  dialog.showErrorBox(
    '天蓬巡迹无法启动',
    '请检查应用配置和系统凭据存储。原环境的任务和证据仍保留。'
  )
  app.quit()
})
