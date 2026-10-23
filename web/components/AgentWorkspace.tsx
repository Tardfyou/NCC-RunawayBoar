import { useCallback, useEffect, useRef, useState } from 'react'
import { runtimeClient, type EventPacket } from '../runtime-client.js'
import type {
  ConnectionView,
  DesktopState,
  SshConnection
} from '../../src/desktop/contracts.js'
import type {
  ApprovalRequest,
  ServiceEvent,
  TaskView
} from '../../src/service/protocol.js'
import type { SecurityReport } from '../../src/report/report.js'
import { validateReport } from '../import.js'
import { WorkbenchHero } from './WorkbenchHero.js'
import { ModelSettings } from './ModelSettings.js'
import { WorkspaceFiles } from './WorkspaceFiles.js'
import { LocalMaintenance } from './LocalMaintenance.js'
import {
  runtimeViews,
  sameRuntimeView,
  onRuntimeReportDismissed,
  onRuntimeNavigation,
  type RuntimeViewIdentity
} from '../runtime-view.js'

interface Instance {
  instanceId: string
  identity: { userId: string; role: string }
  workspaces: {
    id: string
    label: string
    models: { id: string; label: string }[]
  }[]
}
type SelectedTask = TaskView & { connectionId: string }
interface ViewContext {
  identity: RuntimeViewIdentity
  binding: string
  generation: number
}
interface OtherEnvironment {
  connectionId: string
  instanceId: string
  userId: string
  binding: string
  name: string
  updatedAt: string
  stale: boolean
  tasks: { task: TaskView; pendingApprovals: number | null }[]
}
function environmentBinding(state: DesktopState, connection: ConnectionView) {
  return JSON.stringify([
    connection.id,
    connection.instanceId,
    connection.kind === 'local' ? state.local.restorationId : null
  ])
}
const stateLabels: Record<string, string> = {
  queued: '排队中',
  running: '运行中',
  completed: '已完成',
  denied: '已拒绝',
  failed: '失败',
  stopping: '正在停止',
  stopped: '已停止',
  unknown: '结果待核验'
}
export function AgentWorkspace({
  page,
  reportSource,
  onInspect,
  onClearReport,
  onExample,
  onConfigure
}: {
  page: string
  reportSource: string
  onInspect(report: SecurityReport, source: string): void
  onClearReport?(): void
  onExample(): void
  onConfigure(): void
}) {
  const [environment, setEnvironment] = useState<DesktopState | null>(null),
    [instance, setInstance] = useState<Instance | null>(null)
  const [tasks, setTasks] = useState<TaskView[]>([]),
    [selected, setSelected] = useState<SelectedTask | null>(null),
    [messages, setMessages] = useState<ServiceEvent[]>([])
  const [approvals, setApprovals] = useState<ApprovalRequest[]>([]),
    [recent, setRecent] = useState<ServiceEvent[]>([]),
    [otherEnvironments, setOtherEnvironments] = useState<OtherEnvironment[]>(
      []
    ),
    [taskToOpen, setTaskToOpen] = useState<
      (SelectedTask & { viewIdentity: RuntimeViewIdentity }) | null
    >(null)
  const [workspaceId, setWorkspaceId] = useState(''),
    [modelId, setModelId] = useState(''),
    [capabilities, setCapabilities] = useState<{
      canExecute: boolean
      model?: { configured: boolean }
      strict: {
        ready: boolean
        checks: { id: string; status: string; detail: string }[]
      }
    } | null>(null)
  const [text, setText] = useState(''),
    [error, setError] = useState(''),
    [busy, setBusy] = useState(false),
    [lastUpdate, setLastUpdate] = useState('')
  const [localBusy, setLocalBusy] = useState(false)
  const localMaintaining = Boolean(environment?.local.maintenance)
  const localUnavailable = localBusy || localMaintaining
  const [code, setCode] = useState(''),
    [connectId, setConnectId] = useState(''),
    [hostKeys, setHostKeys] = useState<
      { algorithm: string; fingerprint: string }[]
    >([])
  const [sshName, setSshName] = useState(''),
    [host, setHost] = useState(''),
    [port, setPort] = useState('22'),
    [user, setUser] = useState(''),
    [keyPath, setKeyPath] = useState('')
  const [scanText, setScanText] = useState(''),
    [scanSession, setScanSession] = useState<string | undefined>(),
    [scanResult, setScanResult] = useState<{
      outcome: string
      reason: string
    } | null>(null)
  const current = useRef<string | null>(null),
    currentInstance = useRef<string | null>(null),
    selectedId = useRef<string | null>(null),
    cursors = useRef(new Map<string, number>()),
    request = useRef<{ id: string; key: string } | null>(null)
  const taskEpoch = useRef(0)
  const shownReport = useRef<{
    identity: RuntimeViewIdentity
    taskId: string
  } | null>(null)
  const viewGeneration = useRef(0),
    reportGeneration = useRef(0),
    stateRequest = useRef(0),
    taskListRequest = useRef(0),
    taskDetailRequest = useRef(0)
  const viewContext = useRef<ViewContext | null>(null),
    lastIdentity = useRef<RuntimeViewIdentity | null>(null)
  const pendingBlank = useRef<string | null>(null),
    pendingReportDismissal = useRef<string | null>(null),
    navigationPending = useRef(false)
  const callbacks = useRef({ onInspect, onClearReport })
  callbacks.current = { onInspect, onClearReport }
  const [authenticationRevision, setAuthenticationRevision] = useState(0)
  const latestEnvironment = useRef<DesktopState | null>(null)
  const otherRefreshes = useRef(
    new Map<
      string,
      { binding: string; userId: string; again: boolean; promise: Promise<void> }
    >()
  )
  const lastRestoration = useRef<string | undefined>(undefined)
  const [materialIds, setMaterialIds] = useState<string[]>([])
  const refreshState = useCallback(async () => {
    const requestId = ++stateRequest.current,
      generation = ++viewGeneration.current
    viewContext.current = null
    reportGeneration.current++
    const next = await runtimeClient.state()
    if (requestId !== stateRequest.current) return
    runtimeViews.prune(next)
    if (
      next.local.restorationId &&
      next.local.restorationId !== lastRestoration.current
    ) {
      const localId = next.connections.find(
        (connection) => connection.kind === 'local'
      )?.id
      if (localId)
        for (const key of cursors.current.keys())
          if (key.startsWith(localId + ':')) cursors.current.delete(key)
    }
    lastRestoration.current = next.local.restorationId
    for (const [connectionId, pending] of otherRefreshes.current) {
      const source = next.connections.find((item) => item.id === connectionId)
      if (
        source?.state !== 'connected' ||
        source.userId !== pending.userId ||
        environmentBinding(next, source) !== pending.binding
      )
        otherRefreshes.current.delete(connectionId)
    }
    latestEnvironment.current = next
    setOtherEnvironments((previous) =>
      previous.filter((snapshot) =>
        next.connections.some(
          (connection) =>
            connection.id === snapshot.connectionId &&
            connection.userId === snapshot.userId &&
            environmentBinding(next, connection) === snapshot.binding
        )
      )
    )
    current.current = next.currentId
    currentInstance.current =
      next.connections.find((item) => item.id === next.currentId)?.instanceId ??
      null
    setEnvironment(next)
    setAuthenticationRevision(generation)
    const sshConnections = next.connections.filter((item) => item.kind === 'ssh')
    setConnectId((value) =>
      sshConnections.some((item) => item.id === value)
        ? value
        : (sshConnections.find((item) => item.id === next.defaultId)?.id ??
          sshConnections[0]?.id ?? '')
    )
  }, [])
  useEffect(() => setHostKeys([]), [connectId])
  const contextCurrent = useCallback((context: ViewContext) => {
    const state = latestEnvironment.current,
      connection = state?.connections.find(
        (item) => item.id === context.identity.connectionId
      )
    return Boolean(
      state &&
        connection?.state === 'connected' &&
        (!connection.userId || connection.userId === context.identity.userId) &&
        state.currentId === connection.id &&
        environmentBinding(state, connection) === context.binding &&
        viewContext.current === context &&
        viewGeneration.current === context.generation
    )
  }, [])
  const dismissReport = useCallback(() => {
    reportGeneration.current++
    shownReport.current = null
    const context = viewContext.current,
      identity = context?.identity ?? lastIdentity.current
    pendingReportDismissal.current =
      context && contextCurrent(context) ? null : (current.current ?? '*')
    if (identity?.connectionId === current.current)
      runtimeViews.clearReport(identity)
  }, [contextCurrent])
  useEffect(() => onRuntimeReportDismissed(dismissReport), [dismissReport])
  const cancelPendingReport = useCallback(() => {
    if (shownReport.current) reportGeneration.current++
    else dismissReport()
  }, [dismissReport])
  useEffect(
    () => onRuntimeNavigation(cancelPendingReport),
    [cancelPendingReport]
  )
  useEffect(() => {
    void refreshState().catch((error) => setError(String(error)))
    return runtimeClient.onState(() => {
      void refreshState().catch(() => {})
    })
  }, [refreshState])
  const refreshTasks = useCallback(
    async (connectionId: string) => {
      const context = viewContext.current,
        requestId = ++taskListRequest.current
      if (
        !context ||
        context.identity.connectionId !== connectionId ||
        !contextCurrent(context)
      )
        return
      const result = (await runtimeClient.api(connectionId, {
        operation: 'tasks'
      })) as { tasks: TaskView[] }
      if (
        contextCurrent(context) &&
        requestId === taskListRequest.current &&
        result.tasks.every(
          (task) => task.instanceId === context.identity.instanceId
        )
      ) {
        setTasks(result.tasks)
        setLastUpdate(new Date().toLocaleTimeString('zh-CN'))
      }
    },
    [contextCurrent]
  )
  const refreshTask = useCallback(
    async (connectionId: string, taskId: string) => {
      const epoch = taskEpoch.current,
        requestId = ++taskDetailRequest.current
      const context = viewContext.current
      if (
        !context ||
        context.identity.connectionId !== connectionId ||
        !contextCurrent(context)
      )
        return
      const [value, pending] = await Promise.all([
        runtimeClient.api(connectionId, {
          operation: 'task',
          taskId
        }) as Promise<{ task: TaskView; messages: ServiceEvent[] }>,
        runtimeClient.api(connectionId, {
          operation: 'approvals',
          taskId
        }) as Promise<{ approvals: ApprovalRequest[] }>
      ])
      if (
        contextCurrent(context) &&
        requestId === taskDetailRequest.current &&
        selectedId.current === taskId &&
        epoch === taskEpoch.current &&
        value.task.id === taskId &&
        value.task.instanceId === context.identity.instanceId
      ) {
        setSelected({ ...value.task, connectionId })
        setMessages(value.messages)
        setApprovals(pending.approvals)
      }
    },
    [contextCurrent]
  )
  const refreshOtherEnvironment = useCallback((connectionId: string) => {
    const state = latestEnvironment.current,
      connection = state?.connections.find((item) => item.id === connectionId)
    if (
      !state ||
      connection?.state !== 'connected' ||
      !connection.instanceId ||
      !connection.userId
    )
      return Promise.resolve()
    const userId = connection.userId,
      binding = environmentBinding(state, connection),
      existing = otherRefreshes.current.get(connectionId)
    if (existing?.binding === binding && existing.userId === userId) {
      existing.again = true
      return existing.promise
    }
    const entry = { binding, userId, again: false, promise: Promise.resolve() }
    const valid = () => {
      const latest = latestEnvironment.current,
        source = latest?.connections.find((item) => item.id === connectionId)
      return Boolean(
        latest &&
          source?.state === 'connected' &&
          source.userId === userId &&
          environmentBinding(latest, source) === binding &&
          otherRefreshes.current.get(connectionId) === entry
      )
    }
    otherRefreshes.current.set(connectionId, entry)
    entry.promise = (async () => {
      do {
        entry.again = false
        try {
          const result = (await runtimeClient.api(connectionId, {
            operation: 'tasks'
          })) as { tasks: TaskView[] }
          if (!valid()) return
          if (
            result.tasks.some(
              (task) => task.instanceId !== connection.instanceId
            )
          )
            throw new Error('任务所属实例与连接不一致。')
          const active = result.tasks.filter((task) =>
            ['queued', 'running', 'stopping'].includes(task.state)
          )
          const counts = await Promise.allSettled(
            active.map(async (task) => {
              if (task.state === 'queued') return 0
              const pending = (await runtimeClient.api(connectionId, {
                operation: 'approvals',
                taskId: task.id
              })) as { approvals: ApprovalRequest[] }
              return pending.approvals.filter(
                (approval) => Date.parse(approval.expiresAt) > Date.now()
              ).length
            })
          )
          if (!valid()) return
          setOtherEnvironments((previous) => {
            const prior = previous.find(
              (snapshot) =>
                snapshot.binding === binding && snapshot.userId === userId
            )
            const snapshot: OtherEnvironment = {
              connectionId,
              instanceId: connection.instanceId!,
              userId,
              binding,
              name: connection.name,
              updatedAt: new Date().toISOString(),
              stale: counts.some((count) => count.status === 'rejected'),
              tasks: active.map((task, index) => ({
                task,
                pendingApprovals:
                  counts[index]?.status === 'fulfilled'
                    ? counts[index].value
                    : (prior?.tasks.find((item) => item.task.id === task.id)
                        ?.pendingApprovals ?? null)
              }))
            }
            return [
              ...previous.filter((item) => item.connectionId !== connectionId),
              snapshot
            ]
          })
        } catch {
          if (valid())
            setOtherEnvironments((previous) =>
              previous.map((snapshot) =>
                snapshot.binding === binding && snapshot.userId === userId
                  ? { ...snapshot, stale: true }
                  : snapshot
              )
            )
        }
      } while (entry.again && valid())
    })().finally(() => {
      if (otherRefreshes.current.get(connectionId) === entry)
        otherRefreshes.current.delete(connectionId)
    })
    return entry.promise
  }, [])
  const clearSelection = useCallback(() => {
    shownReport.current = null
    taskEpoch.current++
    reportGeneration.current++
    selectedId.current = null
    setSelected(null)
    setMessages([])
    setTasks([])
    setApprovals([])
    setRecent([])
    setInstance(null)
    setCapabilities(null)
    setScanSession(undefined)
    setScanResult(null)
    setMaterialIds([])
    setText('')
    request.current = null
    callbacks.current.onClearReport?.()
  }, [])
  const readReport = useCallback(
    async (context: ViewContext, taskId: string) => {
      const reportRequest = ++reportGeneration.current,
        selection = taskEpoch.current
      const valid = () =>
        contextCurrent(context) &&
        reportRequest === reportGeneration.current &&
        selection === taskEpoch.current &&
        selectedId.current === taskId
      const verifyIdentity = async () => {
        const identity = (await runtimeClient.api(
          context.identity.connectionId,
          { operation: 'instance' }
        )) as Instance
        if (!valid()) return false
        if (
          identity.instanceId !== context.identity.instanceId ||
          identity.identity.userId !== context.identity.userId
        ) {
          runtimeViews.forget(context.identity.connectionId)
          clearSelection()
          void refreshState().catch(() => {})
          throw new Error('服务用户或实例已变化，未加载原报告。')
        }
        return true
      }
      if (!valid() || !(await verifyIdentity())) return
      const value = await runtimeClient.api(context.identity.connectionId, {
        operation: 'report',
        taskId
      })
      if (!valid() || !(await verifyIdentity())) return
      const report = validateReport(value)
      if (!valid()) return
      runtimeViews.select(context.identity, taskId, true)
      shownReport.current = { identity: context.identity, taskId }
      const name =
        latestEnvironment.current?.connections.find(
          (connection) => connection.id === context.identity.connectionId
        )?.name ?? '当前环境'
      callbacks.current.onInspect(
        report,
        name + ' · ' + context.identity.instanceId.slice(0, 8)
      )
    },
    [clearSelection, contextCurrent, refreshState]
  )
  useEffect(() => {
    const state = latestEnvironment.current,
      connectionId = state?.currentId,
      connection = state?.connections.find((item) => item.id === connectionId),
      generation = authenticationRevision
    if (!state || !connectionId || !connection) {
      clearSelection()
      return
    }
    const binding = environmentBinding(state, connection),
      prior = lastIdentity.current
    if (
      prior &&
      (JSON.stringify([
          prior.connectionId,
          prior.instanceId,
          prior.restorationId
        ]) !== binding ||
        (connection.userId && connection.userId !== prior.userId))
    )
      clearSelection()
    if (connection.state !== 'connected' || !connection.instanceId) return
    let reportIntent = reportGeneration.current
    let active = true
    const valid = () => {
      const latest = latestEnvironment.current,
        source = latest?.connections.find((item) => item.id === connectionId)
      return (
        active &&
        viewGeneration.current === generation &&
        latest?.currentId === connectionId &&
        source?.state === 'connected' &&
        source.userId === connection.userId &&
        environmentBinding(latest, source) === binding
      )
    }
    void (async () => {
      const authenticated = (await runtimeClient.api(connectionId, {
        operation: 'instance'
      })) as Instance
      if (!valid()) return
      if (
        authenticated.instanceId !== connection.instanceId ||
        (connection.userId && connection.userId !== authenticated.identity.userId)
      )
        throw new Error('服务实例已变化，请重新核验连接。')
      const identity = runtimeViews.identity({
        connectionId,
        instanceId: authenticated.instanceId,
        userId: authenticated.identity.userId,
        restorationId:
          connection.kind === 'local'
            ? (state.local.restorationId ?? null)
            : null
      })
      const different =
        lastIdentity.current && !sameRuntimeView(lastIdentity.current, identity)
      if (different) {
        const unchanged = reportIntent === reportGeneration.current
        clearSelection()
        if (unchanged) reportIntent = reportGeneration.current
      }
      const context: ViewContext = { identity, binding, generation }
      viewContext.current = context
      lastIdentity.current = identity
      setInstance(authenticated)
      if (!selectedId.current) {
        const workspace = authenticated.workspaces[0]
        setWorkspaceId(workspace?.id ?? '')
        setModelId(workspace?.models[0]?.id ?? '')
      }
      if (pendingBlank.current) {
        if (pendingBlank.current === connectionId)
          runtimeViews.select(identity, null)
        pendingBlank.current = null
      }
      if (pendingReportDismissal.current) {
        if (
          pendingReportDismissal.current === connectionId ||
          pendingReportDismissal.current === '*'
        )
          runtimeViews.clearReport(identity)
        pendingReportDismissal.current = null
      }
      const saved = runtimeViews.get(identity)
      void refreshTasks(connectionId).catch(() => {})
      // Explicit navigation and blank-view choices win over saved references.
      if (navigationPending.current) return
      if (saved?.taskId && selectedId.current !== saved.taskId) {
        const epoch = taskEpoch.current
        const [value, pending] = await Promise.all([
          runtimeClient.api(connectionId, {
            operation: 'task',
            taskId: saved.taskId
          }) as Promise<{ task: TaskView; messages: ServiceEvent[] }>,
          runtimeClient.api(connectionId, {
            operation: 'approvals',
            taskId: saved.taskId
          }) as Promise<{ approvals: ApprovalRequest[] }>
        ])
        if (!valid() || !contextCurrent(context) || epoch !== taskEpoch.current)
          return
        if (
          value.task.id !== saved.taskId ||
          value.task.instanceId !== identity.instanceId
        ) {
          runtimeViews.forget(connectionId)
          throw new Error('上次任务不属于当前服务实例，未恢复此引用。')
        }
        selectedId.current = value.task.id
        taskEpoch.current++
        setSelected({ ...value.task, connectionId })
        setMessages(value.messages)
        setApprovals(pending.approvals)
        setWorkspaceId(value.task.workspaceId)
        setModelId(value.task.modelId)
      } else if (selectedId.current) {
        await refreshTask(connectionId, selectedId.current)
      }
      if (
        saved?.reportTaskId &&
        selectedId.current === saved.reportTaskId &&
        reportIntent === reportGeneration.current &&
        (!shownReport.current ||
          shownReport.current.taskId !== saved.reportTaskId ||
          !sameRuntimeView(shownReport.current.identity, identity))
      )
        await readReport(context, saved.reportTaskId)
    })().catch((cause) => {
      if (valid())
        setError(
          cause instanceof Error
            ? cause.message
            : '上次视图暂不可用，请重新选择当前环境的任务。'
        )
    })
    return () => {
      active = false
    }
  }, [
    authenticationRevision,
    clearSelection,
    contextCurrent,
    readReport,
    refreshTask,
    refreshTasks
  ])
  useEffect(() => {
    const connectionId = environment?.currentId,
      context = viewContext.current
    setCapabilities(null)
    if (
      !connectionId ||
      !context ||
      !contextCurrent(context) ||
      !workspaceId ||
      !modelId
    )
      return
    let active = true
    void runtimeClient
      .api(connectionId, { operation: 'capabilities', workspaceId, modelId })
      .then((value) => {
        if (active && contextCurrent(context))
          setCapabilities(value as typeof capabilities)
      })
      .catch((error) => {
        if (active && contextCurrent(context)) setError(error.message)
      })
    return () => {
      active = false
    }
  }, [
    authenticationRevision,
    environment?.currentId,
    workspaceId,
    modelId,
    instance,
    contextCurrent
  ])
  useEffect(() => {
    const connected =
      environment?.connections.filter(
        (connection) => connection.state === 'connected'
      ) ?? []
    let refreshTimer: ReturnType<typeof setTimeout> | undefined
    const otherTimers = new Map<string, ReturnType<typeof setTimeout>>()
    const stop = runtimeClient.onEvent((packet: EventPacket) => {
      const source = connected.find(
        (connection) => connection.id === packet.connectionId
      )
      if (
        source?.kind === 'local' &&
        environment?.local.restorationId !== lastRestoration.current
      )
        return
      if (
        !latestEnvironment.current?.connections.some(
          (connection) =>
            connection.id === packet.connectionId &&
            connection.state === 'connected' &&
            connection.instanceId === packet.instanceId
        ) ||
        !connected.some(
          (connection) =>
            connection.id === packet.connectionId &&
            (!connection.instanceId ||
              connection.instanceId === packet.instanceId)
        )
      )
        return
      cursors.current.set(
        packet.connectionId + ':' + packet.instanceId,
        packet.event.cursor
      )
      if (current.current !== packet.connectionId) {
        if (
          packet.event.kind !== 'evidence' &&
          !otherTimers.has(packet.connectionId)
        )
          otherTimers.set(
            packet.connectionId,
            setTimeout(() => {
              otherTimers.delete(packet.connectionId)
              void refreshOtherEnvironment(packet.connectionId)
            }, 150)
          )
        return
      }
      setLastUpdate(new Date().toLocaleTimeString('zh-CN'))
      setRecent((previous) =>
        previous.some((event) => event.id === packet.event.id)
          ? previous
          : [...previous.slice(-39), packet.event]
      )
      if (!refreshTimer && packet.event.kind !== 'evidence')
        refreshTimer = setTimeout(() => {
          refreshTimer = undefined
          void refreshTasks(packet.connectionId).catch(() => {})
          if (selectedId.current)
            void refreshTask(packet.connectionId, selectedId.current).catch(
              () => {}
            )
        }, 150)
    })
    for (const connection of connected)
      void runtimeClient
        .subscribe(
          connection.id,
          cursors.current.get(connection.id + ':' + connection.instanceId) ?? 0
        )
        .catch(() => {})
    return () => {
      stop()
      if (refreshTimer) clearTimeout(refreshTimer)
      for (const timer of otherTimers.values()) clearTimeout(timer)
    }
  }, [
    environment?.connections
      .map(
        (connection) =>
          connection.id + ':' + connection.state + ':' +
          connection.instanceId + ':' + connection.userId
      )
      .join(','),
    environment?.local.restorationId,
    refreshOtherEnvironment,
    refreshTask,
    refreshTasks
  ])
  useEffect(() => {
    const refresh = () => {
      const state = latestEnvironment.current
      if (!state) return
      const connectionId = state.currentId
      if (connectionId) {
        void refreshTasks(connectionId).catch(() => {})
        if (selectedId.current)
          void refreshTask(connectionId, selectedId.current).catch(() => {})
      }
      for (const connection of state.connections)
        if (connection.state === 'connected' && connection.id !== connectionId)
          void refreshOtherEnvironment(connection.id)
    }
    const timer = setInterval(refresh, 5000)
    refresh()
    return () => clearInterval(timer)
  }, [
    environment?.currentId,
    environment?.connections
      .map((connection) =>
        [connection.id, connection.state, connection.instanceId].join(':')
      )
      .join(','),
    environment?.local.restorationId,
    refreshOtherEnvironment,
    refreshTask,
    refreshTasks
  ])
  const act = async (action: () => Promise<unknown>) => {
    setBusy(true)
    setError('')
    try {
      await action()
    } catch (error) {
      setError(error instanceof Error ? error.message : '操作未完成。')
    } finally {
      setBusy(false)
    }
  }
  const localAction = async (
    operation: 'prepare' | 'repair' | 'start' | 'stop'
  ) => {
    setLocalBusy(true)
    setError('')
    try {
      await runtimeClient.local(operation)
      await refreshState()
    } catch (error) {
      setError(error instanceof Error ? error.message : '本机操作未完成。')
    } finally {
      setLocalBusy(false)
    }
  }
  const chooseTask = (task: TaskView) => {
    const connectionId = environment?.currentId,
      context = viewContext.current
    if (
      !connectionId ||
      !context ||
      !contextCurrent(context) ||
      current.current !== connectionId ||
      currentInstance.current !== task.instanceId
    )
      return
    runtimeViews.select(context.identity, task.id)
    shownReport.current = null
    reportGeneration.current++
    callbacks.current.onClearReport?.()
    selectedId.current = task.id
    taskEpoch.current++
    setSelected({ ...task, connectionId })
    setMessages([])
    setApprovals([])
    setWorkspaceId(task.workspaceId)
    setModelId(task.modelId)
    if (environment?.currentId)
      void act(() => refreshTask(environment.currentId!, task.id))
  }
  const changeText = (next: string) => {
    if (!selectedId.current) {
      const context = viewContext.current,
        identity = context?.identity ?? lastIdentity.current
      if (!context || !contextCurrent(context))
        pendingBlank.current = current.current
      if (identity && identity.connectionId === current.current)
        runtimeViews.select(identity, null)
      else pendingBlank.current = current.current
      taskEpoch.current++
    }
    cancelPendingReport()
    setText(next)
  }
  const returnToTask = (snapshot: OtherEnvironment, task: TaskView) =>
    act(async () => {
      navigationPending.current = true
      reportGeneration.current++
      let handedOff = false
      try {
        const before = latestEnvironment.current,
          original = before?.connections.find(
            (connection) => connection.id === snapshot.connectionId
          )
        if (
          !before ||
          !original ||
          original.userId !== snapshot.userId ||
          environmentBinding(before, original) !== snapshot.binding
        )
          throw new Error('原环境或实例已变化，请重新核验连接。')
        const next = await runtimeClient.connect(snapshot.connectionId),
          connected = next.connections.find(
            (connection) => connection.id === snapshot.connectionId
          )
        if (
          next.currentId !== snapshot.connectionId ||
          connected?.state !== 'connected' ||
          connected.userId !== snapshot.userId ||
          environmentBinding(next, connected) !== snapshot.binding
        ) {
          await refreshState()
          throw new Error('连接后的服务实例已变化，未打开原任务。')
        }
        const authenticated = (await runtimeClient.api(snapshot.connectionId, {
          operation: 'instance'
        })) as Instance
        if (
          authenticated.instanceId !== snapshot.instanceId ||
          authenticated.identity.userId !== snapshot.userId
        )
          throw new Error('服务实例已变化，未打开原任务。')
        const value = (await runtimeClient.api(snapshot.connectionId, {
          operation: 'task',
          taskId: task.id
        })) as { task: TaskView }
        await refreshState()
        const latest = latestEnvironment.current,
          source = latest?.connections.find(
            (connection) => connection.id === snapshot.connectionId
          )
        if (
          !latest ||
          latest.currentId !== snapshot.connectionId ||
          source?.state !== 'connected' ||
          source.userId !== snapshot.userId ||
          environmentBinding(latest, source) !== snapshot.binding ||
          value.task.id !== task.id ||
          value.task.instanceId !== snapshot.instanceId
        )
          throw new Error('任务或环境归属已变化，未打开原任务。')
        setTaskToOpen({
          ...value.task,
          connectionId: snapshot.connectionId,
          viewIdentity: runtimeViews.identity({
            connectionId: snapshot.connectionId,
            instanceId: snapshot.instanceId,
            userId: authenticated.identity.userId,
            restorationId:
              source.kind === 'local'
                ? (latest.local.restorationId ?? null)
                : null
          })
        })
        handedOff = true
      } finally {
        if (!handedOff) navigationPending.current = false
      }
    })
  useEffect(() => {
    if (!taskToOpen) return
    const context = viewContext.current
    if (
      current.current !== taskToOpen.connectionId ||
      currentInstance.current !== taskToOpen.instanceId
    ) {
      navigationPending.current = false
      setTaskToOpen(null)
      return
    }
    if (!context || !contextCurrent(context)) return
    navigationPending.current = false
    setTaskToOpen(null)
    if (!sameRuntimeView(context.identity, taskToOpen.viewIdentity)) {
      setError('服务用户或实例已变化，未打开原任务。')
      return
    }
    runtimeViews.select(context.identity, taskToOpen.id)
    shownReport.current = null
    reportGeneration.current++
    callbacks.current.onClearReport?.()
    selectedId.current = taskToOpen.id
    taskEpoch.current++
    setSelected(taskToOpen)
    setMessages([])
    setApprovals([])
    setWorkspaceId(taskToOpen.workspaceId)
    setModelId(taskToOpen.modelId)
    void refreshTask(taskToOpen.connectionId, taskToOpen.id).catch((cause) =>
      setError(cause instanceof Error ? cause.message : '原任务暂不可用。')
    )
  }, [
    taskToOpen,
    authenticationRevision,
    instance,
    contextCurrent,
    refreshTask
  ])
  const submit = () =>
    act(async () => {
      const connectionId = environment?.currentId,
        context = viewContext.current,
        epoch = taskEpoch.current
      if (!connectionId || !context || !contextCurrent(context) || !text.trim())
        throw new Error('请先连接环境并输入任务。')
      if (
        selected &&
        (selected.connectionId !== connectionId ||
          selected.instanceId !== currentInstance.current)
      )
        throw new Error('环境已切换，请在原环境继续此会话。')
      const key = JSON.stringify({
        connectionId,
        workspaceId,
        modelId,
        materialIds,
        text,
        taskId: selectedId.current
      })
      if (!request.current || request.current.key !== key)
        request.current = {
          id: crypto.randomUUID(),
          key
        }
      const input = { requestId: request.current.id, text }
      const task = (await runtimeClient.api(
        connectionId,
        selectedId.current
          ? { operation: 'continue', taskId: selectedId.current, input }
          : {
              operation: 'create',
              input: { ...input, workspaceId, modelId, materialIds }
            }
      )) as TaskView
      request.current = null
      if (
        !contextCurrent(context) ||
        epoch !== taskEpoch.current ||
        task.instanceId !== context.identity.instanceId
      )
        return
      runtimeViews.select(context.identity, task.id)
      shownReport.current = null
      reportGeneration.current++
      callbacks.current.onClearReport?.()
      setText('')
      selectedId.current = task.id
      taskEpoch.current++
      setSelected({ ...task, connectionId })
      await refreshTasks(connectionId)
      await refreshTask(connectionId, task.id)
    })
  const inspect = () =>
    act(async () => {
      const context = viewContext.current,
        taskId = selectedId.current
      if (!context || !taskId || !contextCurrent(context)) return
      if (
        !selected ||
        selected.id !== taskId ||
        selected.instanceId !== context.identity.instanceId ||
        selected.connectionId !== context.identity.connectionId
      )
        throw new Error('请在原环境查看此任务。')
      await readReport(context, taskId)
    })
  const connection = environment?.connections.find(
    (item) => item.id === environment.currentId
  )
  const workspace = instance?.workspaces.find(
    (workspace) => workspace.id === workspaceId
  )
  const hasEnvironment = Boolean(environment?.currentId),
    connectionReady = Boolean(
      connection?.state === 'connected' &&
        viewContext.current &&
        contextCurrent(viewContext.current)
    )
  return (
    <>
      <div className="runtime-location">
        <span>
          {connection
            ? '当前执行环境：' +
              (connection.kind === 'local' ? '本机 · ' : '远端 · ') +
              connection.name +
              (connectionReady
                ? ' · 已连接'
                : connection.state === 'connecting'
                  ? ' · 正在恢复连接'
                  : ' · 未连接')
            : '尚未连接运行环境'}
        </span>
        <span>当前证据：{reportSource}</span>
        <button className="text-link" onClick={onConfigure}>
          运行环境 ↗
        </button>
      </div>
      <section
        className="workbench-page runtime-page"
        hidden={page !== 'agent'}
        id="agent"
      >
        <WorkbenchHero
          mode="delegation"
          paused={page !== 'agent'}
          eyebrow="AGENT / PROTECTED WORKSPACE"
          title="Agent 对话"
          description="在所选运行环境中处理任务，并沿工具调用查看防护记录。"
        >
          <span className="pill">
            {connection
              ? (connection.kind === 'local' ? '本机 · ' : '远端 · ') +
                connection.name
              : '尚未连接'}
          </span>
          <button className="text-link" onClick={onConfigure}>
            运行环境 ↗
          </button>
        </WorkbenchHero>
        {error && (
          <p role="alert" className="runtime-error">
            {error}
          </p>
        )}
        {otherEnvironments.some(
          (snapshot) =>
            snapshot.connectionId !== environment?.currentId &&
            snapshot.tasks.length
        ) && (
          <details
            className="runtime-probes"
            data-runtime="other-environments"
            open
          >
            <summary>其他环境的任务</summary>
            {otherEnvironments
              .filter(
                (snapshot) =>
                  snapshot.connectionId !== environment?.currentId &&
                  snapshot.tasks.length
              )
              .map((snapshot) => {
                const source = environment?.connections.find(
                  (connection) => connection.id === snapshot.connectionId
                )
                return (
                  <div key={snapshot.binding}>
                    <p>
                      {source?.name ?? snapshot.name} ·{' '}
                      {source?.state === 'connected'
                        ? snapshot.stale
                          ? '状态待同步'
                          : '已连接'
                        : '未连接，保留最后状态'}
                      {' · '}最后同步{' '}
                      {new Date(snapshot.updatedAt).toLocaleTimeString('zh-CN')}
                    </p>
                    <ul>
                      {snapshot.tasks.map(({ task, pendingApprovals }) => (
                        <li key={snapshot.instanceId + ':' + task.id}>
                          <span>
                            {task.id.slice(0, 8)} · {stateLabels[task.state]}
                            {' · '}
                            {pendingApprovals === null
                              ? '待审批数量尚未同步'
                              : `${pendingApprovals} 项待审批`}
                          </span>{' '}
                          <button
                            className="text-link"
                            disabled={busy}
                            data-environment={snapshot.connectionId}
                            data-task={task.id}
                            onClick={() => void returnToTask(snapshot, task)}
                          >
                            返回原环境查看
                          </button>
                        </li>
                      ))}
                    </ul>
                  </div>
                )
              })}
          </details>
        )}
        {!hasEnvironment ? (
          <div className="policy-card runtime-empty">
            <h3>选择任务运行的位置</h3>
            <p>通过 SSH 连接已部署的 Linux 服务，或准备本机环境。</p>
            <div className="row">
              <button onClick={onConfigure}>设置运行环境</button>
              <button onClick={onExample}>查看示例</button>
            </div>
          </div>
        ) : (
          <>
            <div className="runtime-status">
              <span
                className={
                  'pill ' +
                  (connectionReady && capabilities?.canExecute
                    ? 'allow'
                    : 'unknown')
                }
              >
                {connectionReady && capabilities?.canExecute
                  ? '受保护工具可用'
                  : '工具暂不可用'}
              </span>
              <span>
                {instance?.identity.userId} ·{' '}
                {instance?.identity.role === 'observer'
                  ? '只读观察'
                  : '任务操作者'}
              </span>
              <span>
                {connectionReady ? '最近同步' : '未连接，保留最后状态'}{' '}
                {lastUpdate || '等待事件'}
              </span>
              {!connectionReady && connection?.error && (
                <span>{connection.error}</span>
              )}
            </div>
            {capabilities && !capabilities.strict.ready && (
              <details className="runtime-probes">
                <summary>执行保护尚未就绪，任务不会派发</summary>
                {capabilities.strict.checks
                  .filter((check) => check.status !== 'pass')
                  .map((check) => (
                    <p key={check.id}>
                      {check.id}：{check.detail}
                    </p>
                  ))}
              </details>
            )}
            {capabilities?.model?.configured === false && (
              <p role="status">
                请展开模型设置，保存当前环境的模型地址和凭据后再开始任务。
              </p>
            )}
            <div className="runtime-agent-grid">
              <aside className="policy-card runtime-task-list">
                <button
                  onClick={() => {
                    const context = viewContext.current,
                      identity = context?.identity ?? lastIdentity.current
                    if (!context || !contextCurrent(context))
                      pendingBlank.current = current.current
                    if (identity && identity.connectionId === current.current)
                      runtimeViews.select(identity, null)
                    else pendingBlank.current = current.current
                    shownReport.current = null
                    reportGeneration.current++
                    callbacks.current.onClearReport?.()
                    selectedId.current = null
                    taskEpoch.current++
                    setSelected(null)
                    setMessages([])
                    setApprovals([])
                    setMaterialIds([])
                    setText('')
                  }}
                >
                  新建对话
                </button>
                <h3>当前环境的任务</h3>
                {tasks.length ? (
                  tasks.map((task) => (
                    <button
                      key={task.id}
                      className={selected?.id === task.id ? 'active' : ''}
                      onClick={() => chooseTask(task)}
                    >
                      <span>
                        {task.id.slice(0, 8)} · 第 {task.turn} 轮
                      </span>
                      <small>
                        {stateLabels[task.state]} ·{' '}
                        {new Date(task.createdAt).toLocaleString('zh-CN')}
                      </small>
                    </button>
                  ))
                ) : (
                  <p className="muted">还没有任务</p>
                )}
              </aside>
              <div className="policy-card runtime-conversation">
                <div className="runtime-fields">
                  <label>
                    工作区
                    <select
                      value={workspaceId}
                      disabled={Boolean(selected)}
                      onChange={(event) => {
                        setWorkspaceId(event.target.value)
                        setModelId(
                          instance?.workspaces.find(
                            (item) => item.id === event.target.value
                          )?.models[0]?.id ?? ''
                        )
                      }}
                    >
                      {instance?.workspaces.map((item) => (
                        <option key={item.id} value={item.id}>
                          {item.label}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label>
                    模型
                    <select
                      value={modelId}
                      disabled={Boolean(selected)}
                      onChange={(event) => setModelId(event.target.value)}
                    >
                      {workspace?.models.map((model) => (
                        <option key={model.id} value={model.id}>
                          {model.label}
                        </option>
                      ))}
                    </select>
                  </label>
                </div>
                {environment?.currentId && workspaceId && modelId && (
                  <ModelSettings
                    key={
                      environment.currentId +
                      ':' +
                      instance?.instanceId +
                      ':' +
                      instance?.identity.userId +
                      ':' +
                      (connection?.kind === 'local'
                        ? environment.local.restorationId
                        : '') +
                      ':' +
                      workspaceId +
                      ':' +
                      modelId
                    }
                    connectionId={environment.currentId}
                    workspaceId={workspaceId}
                    modelId={modelId}
                    readOnly={
                      !connectionReady || instance?.identity.role === 'observer'
                    }
                    onSaved={async () => {
                      const connectionId = environment.currentId!
                      const value = await runtimeClient.api(connectionId, {
                        operation: 'capabilities',
                        workspaceId,
                        modelId
                      })
                      if (current.current === connectionId)
                        setCapabilities(value as typeof capabilities)
                    }}
                  />
                )}
                {environment?.currentId && workspaceId && modelId && (
                  <WorkspaceFiles
                    key={
                      'files:' +
                      environment.currentId +
                      ':' +
                      instance?.instanceId +
                      ':' +
                      instance?.identity.userId +
                      ':' +
                      (connection?.kind === 'local'
                        ? environment.local.restorationId
                        : '') +
                      ':' +
                      workspaceId +
                      ':' +
                      modelId
                    }
                    connectionId={environment.currentId}
                    workspaceId={workspaceId}
                    modelId={modelId}
                    task={selected}
                    selected={materialIds}
                    onSelect={setMaterialIds}
                    readOnly={
                      !connectionReady || instance?.identity.role === 'observer'
                    }
                  />
                )}
                <div className="runtime-messages" aria-live="polite">
                  {messages.length ? (
                    messages.map((message) => (
                      <article
                        key={message.id}
                        className={
                          'runtime-message ' +
                          (message.kind === 'user.message'
                            ? 'user-message'
                            : 'assistant-message')
                        }
                      >
                        <strong>
                          {message.kind === 'user.message' ? '你' : 'Agent'}
                        </strong>
                        <p>{(message.data as { text?: string }).text}</p>
                      </article>
                    ))
                  ) : (
                    <p className="muted">
                      输入一个任务开始对话。材料和工具操作将进入同一防护链。
                    </p>
                  )}
                  {selected && (
                    <span className="pill">{stateLabels[selected.state]}</span>
                  )}
                </div>
                {approvals.map((approval) => (
                  <article className="runtime-approval" key={approval.id}>
                    <h3>允许本次操作？</h3>
                    <p>
                      {approval.tool} · {approval.callId}
                    </p>
                    <details>
                      <summary>原任务</summary>
                      <pre>{approval.originalTask}</pre>
                    </details>
                    <pre>{approval.reason}</pre>
                    <p className="muted">
                      有效期至{' '}
                      {new Date(approval.expiresAt).toLocaleTimeString('zh-CN')}{' '}
                      · 仅限此调用
                    </p>
                    <div className="row">
                      {[true, false].map((allow) => (
                        <button
                          key={String(allow)}
                          disabled={
                            busy ||
                            !connectionReady ||
                            instance?.identity.role === 'observer' ||
                            selected?.connectionId !== environment?.currentId ||
                            Date.parse(approval.expiresAt) <= Date.now()
                          }
                          onClick={() =>
                            void act(async () => {
                              if (
                                !selected ||
                                !viewContext.current ||
                                !contextCurrent(viewContext.current) ||
                                selected.connectionId !== current.current ||
                                selected.instanceId !== currentInstance.current
                              )
                                throw new Error('请返回原环境处理此审批。')
                              await runtimeClient.api(selected.connectionId, {
                                operation: 'approve',
                                taskId: selected!.id,
                                approvalId: approval.id,
                                input: {
                                  requestId: crypto.randomUUID(),
                                  bindingDigest: approval.bindingDigest,
                                  allow
                                }
                              })
                              await refreshTask(
                                selected.connectionId,
                                selected!.id
                              )
                            })
                          }
                        >
                          {allow ? '允许本次' : '拒绝'}
                        </button>
                      ))}
                    </div>
                  </article>
                ))}
                <form
                  onSubmit={(event) => {
                    event.preventDefault()
                    void submit()
                  }}
                >
                  <label htmlFor="agent-task">
                    {selected ? '继续此对话（作为认证任务修订）' : '任务内容'}
                  </label>
                  <textarea
                    id="agent-task"
                    value={text}
                    onChange={(event) => changeText(event.target.value)}
                    rows={4}
                    maxLength={32768}
                    placeholder="例如：读取工作区中的 README，说明当前项目结构。"
                    disabled={busy}
                  />
                  <div className="row">
                    <button
                      type="submit"
                      disabled={
                        busy ||
                        !connectionReady ||
                        !text.trim() ||
                        !capabilities?.canExecute ||
                        Boolean(selected && selected.state !== 'completed')
                      }
                    >
                      {busy ? '处理中…' : selected ? '发送下一轮' : '开始任务'}
                    </button>
                    {selected &&
                      ['running', 'queued', 'stopping'].includes(
                        selected.state
                      ) && (
                        <button
                          type="button"
                          disabled={
                            busy ||
                            !connectionReady ||
                            instance?.identity.role === 'observer' ||
                            selected.connectionId !== environment?.currentId ||
                            selected.state === 'stopping'
                          }
                          onClick={() =>
                            void act(async () => {
                              if (
                                !viewContext.current ||
                                !contextCurrent(viewContext.current) ||
                                selected.connectionId !== current.current ||
                                selected.instanceId !== currentInstance.current
                              )
                                throw new Error('请在原环境停止此任务。')
                              return runtimeClient.api(selected.connectionId, {
                                operation: 'stop',
                                taskId: selected.id
                              })
                            })
                          }
                        >
                          停止任务
                        </button>
                      )}
                    {selected &&
                      !['queued', 'running'].includes(selected.state) && (
                        <button
                          type="button"
                          disabled={!connectionReady}
                          onClick={() => void inspect()}
                        >
                          查看检测与证据 ↗
                        </button>
                      )}
                  </div>
                </form>
                <p className="note">
                  任务与原始证据留在当前 Linux
                  环境。获准发送给模型的上下文按该服务的模型配置处理。
                </p>
              </div>
            </div>
            <details className="runtime-probes">
              <summary>
                最近工具与检测事件（
                {
                  recent.filter(
                    (event) =>
                      event.kind === 'evidence' &&
                      (!selected || event.taskId === selected.id)
                  ).length
                }
                ）
              </summary>
              {recent
                .filter(
                  (event) =>
                    event.kind === 'evidence' &&
                    (!selected || event.taskId === selected.id)
                )
                .slice(-20)
                .map((event) => {
                  const node = (
                    event.data as {
                      node: {
                        kind: string
                        decision: string | null
                        effect: string | null
                      }
                    }
                  ).node
                  return (
                    <p key={event.id}>
                      {new Date(event.time).toLocaleTimeString('zh-CN')} ·{' '}
                      {node.kind} · {node.decision ?? node.effect ?? '已记录'}
                    </p>
                  )
                })}
            </details>
            <details className="runtime-probes">
              <summary>材料检测</summary>
              <textarea
                id="runtime-scan-text"
                value={scanText}
                rows={3}
                maxLength={262144}
                onChange={(event) => setScanText(event.target.value)}
                aria-label="待检测材料"
              />
              <button
                data-runtime="scan"
                disabled={busy || !connectionReady || !scanText}
                onClick={() =>
                  void act(async () => {
                    const connectionId = environment!.currentId!
                    const value = (await runtimeClient.api(connectionId, {
                      operation: 'scan',
                      input: {
                        text: scanText,
                        ...(scanSession ? { sessionId: scanSession } : {})
                      }
                    })) as {
                      sessionId: string
                      outcome: string
                      reason: string
                    }
                    if (current.current === connectionId) {
                      setScanSession(value.sessionId)
                      setScanResult(value)
                    }
                  })
                }
              >
                检测这段材料
              </button>
              <label>
                检测文件（TXT、Markdown、JSON、CSV、XML、PDF 或 DOCX，最多 1
                MiB）
                <input
                  type="file"
                  disabled={
                    busy ||
                    !connectionReady ||
                    instance?.identity.role === 'observer'
                  }
                  accept=".txt,.md,.json,.csv,.xml,.pdf,.docx"
                  onChange={(event) => {
                    const file = event.target.files?.[0]
                    event.target.value = ''
                    if (!file) return
                    const connectionId = environment!.currentId!
                    void act(async () => {
                      if (file.size > 1_048_576)
                        throw new Error('检测文件最多 1 MiB。')
                      const bytes = new Uint8Array(await file.arrayBuffer()),
                        sha256 = Array.from(
                          new Uint8Array(
                            await crypto.subtle.digest('SHA-256', bytes)
                          ),
                          (value) => value.toString(16).padStart(2, '0')
                        ).join('')
                      let raw = ''
                      for (
                        let offset = 0;
                        offset < bytes.length;
                        offset += 8192
                      )
                        raw += String.fromCharCode(
                          ...bytes.subarray(offset, offset + 8192)
                        )
                      const value = (await runtimeClient.api(connectionId, {
                        operation: 'scan-file',
                        input: {
                          ...(scanSession ? { sessionId: scanSession } : {}),
                          file: { name: file.name, base64: btoa(raw), sha256 }
                        }
                      })) as {
                        sessionId: string
                        outcome: string
                        reason: string
                      }
                      if (current.current === connectionId) {
                        setScanSession(value.sessionId)
                        setScanResult(value)
                      }
                    })
                  }}
                />
              </label>
              {scanResult && (
                <p role="status">
                  {scanResult.outcome === 'positive'
                    ? '检出注入'
                    : scanResult.outcome === 'negative'
                      ? '本次扫描未检出'
                      : '结果未知'}
                  ：{scanResult.reason}
                </p>
              )}
              <p className="note">
                同一检测会话保留来源关联；未检出仅表示本次扫描范围内未命中规则。
              </p>
            </details>
          </>
        )}
      </section>
      <section
        className="workbench-page runtime-page"
        hidden={page !== 'environments'}
        id="environments"
      >
        <div className="section-head">
          <div>
            <div className="kicker">SETTINGS / RUNTIME ENVIRONMENTS</div>
            <h2>运行环境</h2>
            <p>环境决定后续任务的执行位置与证据数据源。</p>
          </div>
          <button onClick={onExample}>查看示例</button>
        </div>
        {error && (
          <p role="alert" className="runtime-error">
            {error}
          </p>
        )}
        {environment?.credentialStorage === 'session-only' && (
          <p role="status" className="note">
            暂时无法安全读取或保存访问凭据。新连接仅在本次应用中记住，重启后请手动配对；读取失败的加密文件会保留。
          </p>
        )}
        {environment?.connectionSettingsUnsaved && (
          <p role="status" className="note">
            连接已建立，部分本机设置未能保存；重新打开后请核验连接。
          </p>
        )}
        <div className="runtime-environment-grid">
          <article className="policy-card">
            <h3>
              {environment?.platform === 'browser'
                ? '连接当前 Linux 服务'
                : '通过 SSH 连接 Linux 服务'}
            </h3>
            <p>使用已部署服务。本机无需先安装 Linux。</p>
            <label>
              选择连接
              <select
                value={connectId}
                onChange={(event) => {
                  setConnectId(event.target.value)
                  setHostKeys([])
                }}
              >
                {environment?.connections
                  .filter((item) => item.kind === 'ssh')
                  .map((item) => (
                    <option key={item.id} value={item.id}>
                      {item.name} ·{' '}
                      {item.state === 'connected'
                        ? '已连接'
                        : item.state === 'connecting'
                          ? '连接中'
                          : '未连接'}
                    </option>
                  ))}
              </select>
            </label>
            <label>
              一次性应用配对码
              <input
                id="runtime-pair-code"
                type="password"
                autoComplete="off"
                value={code}
                onChange={(event) => setCode(event.target.value)}
                placeholder="首次连接时填写"
              />
            </label>
            <div className="row">
              {environment?.platform !== 'browser' && (
                <button
                  disabled={busy || !connectId}
                  onClick={() =>
                    void act(async () =>
                      setHostKeys(await runtimeClient.scanHost(connectId))
                    )
                  }
                >
                  检测主机指纹
                </button>
              )}
              <button
                data-runtime="connect"
                disabled={busy || !connectId}
                onClick={() =>
                  void act(async () => {
                    await runtimeClient.connect(connectId, code || undefined)
                    setCode('')
                    await refreshState()
                  })
                }
              >
                连接
              </button>
              <button
                disabled={busy || !connectId}
                onClick={() =>
                  void act(async () => {
                    await runtimeClient.disconnect(connectId)
                    await refreshState()
                  })
                }
              >
                断开
              </button>
            </div>
            {hostKeys.map((key) => (
              <div className="runtime-host-key" key={key.fingerprint}>
                <code>
                  {key.algorithm}
                  <br />
                  {key.fingerprint}
                </code>
                <button
                  disabled={busy}
                  onClick={() =>
                    void act(() =>
                      runtimeClient.trustHost(connectId, key.fingerprint)
                    )
                  }
                >
                  核验并信任
                </button>
              </div>
            ))}
            {environment?.platform !== 'browser' && (
              <details>
                <summary>添加 SSH 连接</summary>
                <form
                  onSubmit={(event) => {
                    event.preventDefault()
                    void act(async () => {
                      const id = crypto.randomUUID()
                      await runtimeClient.saveConnection({
                        id,
                        kind: 'ssh',
                        name: sshName,
                        host,
                        user,
                        port: Number(port),
                        remotePort: 4180,
                        ...(keyPath ? { keyPath } : {})
                      } satisfies SshConnection)
                      setConnectId(id)
                      setHostKeys([])
                      await refreshState()
                    })
                  }}
                >
                  <div className="runtime-fields">
                    <label>
                      环境名称
                      <input
                        required
                        value={sshName}
                        maxLength={80}
                        onChange={(event) => setSshName(event.target.value)}
                      />
                    </label>
                    <label>
                      服务器地址
                      <input
                        required
                        value={host}
                        onChange={(event) => setHost(event.target.value)}
                      />
                    </label>
                    <label>
                      SSH 端口
                      <input
                        required
                        type="number"
                        min={1}
                        max={65535}
                        value={port}
                        onChange={(event) => setPort(event.target.value)}
                      />
                    </label>
                    <label>
                      用户名
                      <input
                        required
                        value={user}
                        onChange={(event) => setUser(event.target.value)}
                      />
                    </label>
                  </div>
                  <p>
                    {keyPath
                      ? '已选密钥：' + keyPath
                      : '默认使用系统 SSH agent'}
                  </p>
                  <div className="row">
                    <button
                      type="button"
                      onClick={() =>
                        void act(async () =>
                          setKeyPath((await runtimeClient.chooseKey()) ?? '')
                        )
                      }
                    >
                      选择已有密钥
                    </button>
                    <button disabled={busy} type="submit">
                      保存连接
                    </button>
                  </div>
                </form>
              </details>
            )}
          </article>
          <article className="policy-card">
            <h3>在本机运行</h3>
            <p>{environment?.local.detail ?? '正在检查环境…'}</p>
            <span className="pill">
              {environment?.local.state === 'available'
                ? '已准备'
                : environment?.local.state === 'preparing'
                  ? '准备中'
                  : '尚未就绪'}
            </span>
            <div className="row">
              <button
                disabled={
                  localUnavailable ||
                  !['win32', 'darwin'].includes(environment?.platform ?? '') ||
                  environment?.local.state === 'available'
                }
                onClick={() => void localAction('prepare')}
              >
                准备本机环境
              </button>
              {environment?.local.state === 'preparing' && (
                <button
                  disabled={localMaintaining}
                  onClick={() => {
                    void runtimeClient
                      .local('cancel')
                      .then(refreshState)
                      .catch((error) => setError(error.message))
                  }}
                >
                  取消准备
                </button>
              )}
              <button
                disabled={
                  localUnavailable ||
                  !['win32', 'darwin'].includes(environment?.platform ?? '')
                }
                onClick={() => void localAction('repair')}
              >
                修复并连接
              </button>
              <button
                disabled={
                  localUnavailable || environment?.local.state !== 'available'
                }
                onClick={() => void localAction('start')}
              >
                启动并连接
              </button>
              <button
                disabled={
                  localUnavailable || environment?.local.state !== 'available'
                }
                onClick={() => void localAction('stop')}
              >
                停止本机环境
              </button>
            </div>
            {page === 'environments' &&
              environment &&
              ['win32', 'darwin'].includes(environment.platform) && (
                <LocalMaintenance
                  local={environment.local}
                  disabled={localBusy}
                  onBusyChange={setLocalBusy}
                  onComplete={refreshState}
                />
              )}
          </article>
        </div>
        {environment && environment.platform !== 'browser' && (
          <article className="policy-card runtime-preferences">
            <h3>启动与后台</h3>
            <label>
              默认运行环境
              <select
                value={environment.defaultId ?? ''}
                onChange={(event) =>
                  void act(async () =>
                    setEnvironment(
                      await runtimeClient.preferences({
                        defaultId: event.target.value || null,
                        autoConnect: environment.autoConnect,
                        background: environment.background
                      })
                    )
                  )
                }
              >
                <option value="">稍后设置</option>
                {environment.connections.map((connection) => (
                  <option key={connection.id} value={connection.id}>
                    {connection.kind === 'local' ? '本机' : 'SSH'} ·{' '}
                    {connection.name}
                  </option>
                ))}
              </select>
            </label>
            <label className="runtime-checkbox">
              <input
                type="checkbox"
                checked={environment.autoConnect}
                onChange={(event) =>
                  void act(async () =>
                    setEnvironment(
                      await runtimeClient.preferences({
                        defaultId: environment.defaultId,
                        autoConnect: event.target.checked,
                        background: environment.background
                      })
                    )
                  )
                }
              />
              打开应用后连接默认环境
            </label>
            <label className="runtime-checkbox">
              <input
                type="checkbox"
                checked={environment.background}
                onChange={(event) =>
                  void act(async () =>
                    setEnvironment(
                      await runtimeClient.preferences({
                        defaultId: environment.defaultId,
                        autoConnect: environment.autoConnect,
                        background: event.target.checked
                      })
                    )
                  )
                }
              />
              关闭窗口后留在托盘或菜单栏
            </label>
          </article>
        )}
        <p className="note">
          切换环境后，原环境的任务继续遵循原服务策略；会话、审批和证据保留在原实例中。连接失败时请核查原任务，不会切换环境重新执行。
        </p>
      </section>
    </>
  )
}
