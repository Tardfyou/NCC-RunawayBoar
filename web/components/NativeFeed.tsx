import { useImperativeHandle, type Ref, useEffect, useMemo, useRef, useState } from 'react'
import type { SecurityReport } from '../../src/report/report.js'
import { NativeAlerts } from './NativeAlerts.js'
import { updateAlerts, type AlertState } from '../native-alerts.js'
import { validateReport } from '../import.js'
import { NativeSessionFollower, nativeSessions, nativeSessionTarget } from '../native-sessions.js'

const storageKey = 'ncc-native-view'
const browserKey = 'ncc-native-browser'
const lockKey = 'ncc-native-session-lock'
const activityTime = new Intl.DateTimeFormat('zh-CN', {
  timeZone: 'Asia/Shanghai', hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false
})
export function consumeNativeLink() {
  const match = /^#native=([a-f0-9]{64})$/.exec(location.hash)
  if (!match) return false
  history.replaceState(null, '', '#timeline')
  sessionStorage.setItem(storageKey, match[1]!)
  return true
}

export function NativeFeed({ lockRef, demo, planDemo, openingMode, imported, report, selectedRoot, selectedNodeId, onChange, onDisconnect, onBlocked, onSelectSession, onOpenCall, ready }: {
  lockRef: Ref<(root: string) => void>
  demo: boolean
  planDemo: boolean
  openingMode: boolean
  imported: boolean
  report: SecurityReport
  selectedRoot: string
  selectedNodeId: string | null
  onChange: (report: SecurityReport) => void
  onDisconnect: () => void
  onOpenCall(root: string, decisionId: string, mcp: boolean): void
  onBlocked: (root: string) => void
  onSelectSession: (root: string, nodeId: string, navigate: boolean) => void
  ready: boolean
}) {
  const [status, setStatus] = useState('同步中…')
  const [locked, setLocked] = useState(false)
  const [retry, setRetry] = useState(0)
  const [remembered, setRemembered] = useState(false)
  const [local, setLocal] = useState(false)
  const [saving, setSaving] = useState(false)
  const [notice, setNotice] = useState('')
  const cursor = useRef<AlertState | null>(null)
  const [alerts, setAlerts] = useState<AlertState | null>(null)
  function dismiss(id: string) {
    const current = cursor.current
    if (!current) return
    cursor.current = { ...current, pending: current.pending.filter(a => a.decisionId !== id) }
    setAlerts(cursor.current)
  }
  const sessions = useMemo(() => demo || imported || !ready ? [] : nativeSessions(report), [demo, imported, ready, report])
  const [lockedRoot, setLockedRoot] = useState(() => {
    try { return sessionStorage.getItem(lockKey) ?? '' } catch { return '' }
  })
  const following = !lockedRoot
  const target = nativeSessionTarget(sessions, lockedRoot)
  const follower = useRef(new NativeSessionFollower())
  useEffect(() => {
    if (demo || imported || !ready || locked) return
    const next = follower.current.next(sessions, lockedRoot, selectedRoot, selectedNodeId)
    if (next.expiredLock) {
      setLockedRoot('')
      try { sessionStorage.removeItem(lockKey) } catch { /* Optional browser preference. */ }
    }
    if (next.selection) onSelectSession(next.selection.root, next.selection.nodeId, false)
  }, [demo, imported, ready, locked, sessions, lockedRoot, selectedRoot, selectedNodeId, onSelectSession])
  function lockSession(root: string) {
    setLockedRoot(root)
    try { sessionStorage.setItem(lockKey, root) } catch { /* Optional browser preference. */ }
  }
  useImperativeHandle(lockRef, () => lockSession)
  function followLatest() {
    setLockedRoot('')
    try { sessionStorage.removeItem(lockKey) } catch { /* Optional browser preference. */ }
    if (sessions[0]) onSelectSession(sessions[0].root, sessions[0].latestNodeId, true)
  }
  async function changeRemembered() {
    setSaving(true)
    try {
      const credential = remembered ? localStorage.getItem(browserKey) : sessionStorage.getItem(storageKey)
      if (!credential) { location.reload(); return }
      const response = await fetch('/api/native/remember', {
        method: remembered ? 'DELETE' : 'POST',
        headers: { Authorization: 'Bearer ' + credential, 'X-NCC-Request': 'native' },
        cache: 'no-store', redirect: 'error', signal: AbortSignal.timeout(10000)
      })
      if (remembered && (response.ok || response.status === 403)) {
        localStorage.removeItem(browserKey)
        sessionStorage.removeItem(storageKey)
        location.reload()
        return
      }
      if (!response.ok) throw new Error()
      const { ticket } = await response.json()
      localStorage.setItem(browserKey, ticket)
      sessionStorage.removeItem(storageKey)
      setRemembered(true)
      setRetry(n => n + 1)
    } catch {
      setNotice('未能更新浏览器设置，请重试。')
    } finally { setSaving(false) }
  }
  useEffect(() => {
    if (demo || imported) return
    const controller = new AbortController()
    let timer: number | undefined
    let etag = ''
    const direct = sessionStorage.getItem(storageKey)
    let token = direct || localStorage.getItem(browserKey)
    setRemembered(Boolean(token && !direct))
    setLocal(!token)
    setLocked(false)
    let lastStatus = ''
    async function poll() {
      try {
        const response = await fetch('/api/native', {
          headers: { ...(token ? { Authorization: 'Bearer ' + token } : { 'X-NCC-Request': 'native' }), ...(etag ? { 'If-None-Match': etag } : {}) },
          signal: AbortSignal.any([controller.signal, AbortSignal.timeout(12000)]),
          cache: 'no-store', redirect: 'error'
        })
        if (controller.signal.aborted) return
        if (response.status === 403) {
          if (token) {
            if (direct && sessionStorage.getItem(storageKey) === token) sessionStorage.removeItem(storageKey)
            if (localStorage.getItem(browserKey) === token) localStorage.removeItem(browserKey)
            token = null
            setRemembered(false)
            setLocal(true)
            return void poll()
          }
          cursor.current = null
          setAlerts(null)
          onDisconnect()
          setLocked(true)
          setStatus('未能确认本机用户身份。请使用个人端口转发，或通过私有链接连接。')
          return
        }
        if (response.status === 304) {
          setStatus(lastStatus)
        } else {
          if (!response.ok) throw new Error()
          const data = await response.json()
          if (controller.signal.aborted) return
          const next = validateReport(data.report)
          cursor.current = updateAlerts(cursor.current, next, data)
          setAlerts(cursor.current)
          onChange(next)
          etag = response.headers.get('etag') ?? ''
          lastStatus = '实时同步 · ' + next.nodes.length + ' 条事件' +
            (data.omitted ? '（已略去较早的 ' + data.omitted + ' 条）' : '')
          setStatus(lastStatus)
        }
      } catch {
        if (controller.signal.aborted) return
        setStatus('同步中断，正在重试')
      }
      timer = window.setTimeout(poll, 2000)
    }
    void poll()
    return () => { controller.abort(); window.clearTimeout(timer) }
  }, [demo, imported, retry, onChange, onDisconnect])
  if (!demo && !imported && locked) return <section className="native-connect" aria-label="连接原生 dsh">
    <h2>连接原生 dsh 事件记录</h2>
    <p role="status">{status}</p>
    <button className="btn round" onClick={() => setRetry(n => n + 1)}>重试本机连接</button>
    <p>在服务器的项目目录执行以下命令。复制输出的完整链接，在浏览器打开或粘贴到下方。</p>
    <code>cat .runtime/observatory/native-url.txt</code>
    <form onSubmit={event => {
      event.preventDefault()
      const input = event.currentTarget.querySelector('input')!
      const match = /^http:\/\/(?:127\.0\.0\.1|localhost):\d+\/#native=([a-f0-9]{64})$/.exec(input.value.trim())
      input.value = ''
      if (!match) { setStatus('链接格式不完整，请复制包含 #native= 的观测台链接。'); return }
      sessionStorage.setItem(storageKey, match[1]!)
      setStatus('同步中…')
      setRetry(n => n + 1)
    }}>
      <input type="password" autoComplete="off" aria-label="观测台私有链接" placeholder="粘贴观测台私有链接" required />
      <button className="btn primary round" type="submit">连接并查看</button>
    </form>
    <a className="text-link" href="/showcase#overview">进入比赛演示讲解</a>
    <a className="text-link" href="/plan-demo#comparison">查看带计划示例</a>
    <a className="text-link" href="/demo#overview">查看演示归档</a>
  </section>
  return <div className="native-feed">
    <strong>{imported ? '已导入报告' : planDemo ? '带计划示例 · 脚本模型 · 自动拒绝审批' : openingMode ? '比赛演示 · 脚本模型 · 归档证据' : demo ? '演示归档' : '原生 dsh'}</strong>
    {!demo && !imported && <span role="status">{status}</span>}
    {!demo && !imported && !locked && ready && <section className="native-session-control" aria-label="原生 dsh 关联任务">
      <label htmlFor="native-session-select">当前任务</label>
      {sessions.length ? <span className="glass-control"><select id="native-session-select" aria-label="选择原生 dsh 关联任务"
        value={target?.root ?? ''}
        onChange={event => {
          const session = sessions.find(item => item.root === event.currentTarget.value)
          if (!session) return
          lockSession(session.root)
          onSelectSession(session.root, session.latestNodeId, true)
        }}>
        {sessions.map(session => <option key={session.root} value={session.root}>
          任务 {session.root.slice(-8)} · {session.label || '摘要未公开'} · {session.events} 条事件
        </option>)}
      </select></span> : <span>等待已认证用户会话</span>}
      <button className="text-link" aria-pressed={!following} disabled={!sessions.length}
        onClick={following ? () => target && lockSession(target.root) : followLatest}>
        {following ? '锁定当前会话' : '跟随最新会话'}
      </button>
      {target && <small>
        {following ? '正在跟随' : '已锁定'} · 工具决策　放行 {target.decisions.allow} / 需确认 {target.decisions.ask} / 已确认阻断 {target.confirmedBlocks}
        {target.decisions.deny > target.confirmedBlocks && ' / 拒绝待核实 ' + (target.decisions.deny - target.confirmedBlocks)}
        {' · 最近活动 '}{activityTime.format(new Date(target.activity))}
      </small>}
    </section>}
    {!demo && !imported && ready && !local && <button className="text-link" disabled={saving}
      onClick={changeRemembered}>{remembered ? '忘记此浏览器' : '记住此浏览器 8 小时'}</button>}
    {!demo && !imported && ready && alerts && <>
      {alerts.gap && <span role="status">实时证据不连续，部分提醒可能缺失。</span>}
      <NativeAlerts pending={alerts.pending} onDismiss={dismiss} onOpen={alert => {
        dismiss(alert.decisionId)
        lockSession(alert.root)
        onOpenCall(alert.root, alert.decisionId, !!alert.mcp)
      }} />
    </>}
    {notice && <span role="alert">{notice}</span>}
    {target && (target.confirmedBlocks
      ? <button className="text-link" aria-label="查看当前会话最近阻断" onClick={() => onBlocked(target.root)}>查看当前会话最近阻断</button>
      : <span>当前会话暂无工具策略阻断</span>)}
    {!demo && !imported && <button className="text-link" onClick={() => setRetry(n => n + 1)}>立即刷新</button>}
    {!demo && !imported && <a className="text-link" href="/showcase#overview">进入比赛演示讲解</a>}
    {demo && !openingMode && !planDemo && <a className="text-link" href="/showcase#overview">打开逐步讲解</a>}
    {(demo || imported) && <a className="text-link" href={planDemo ? '/#comparison' : '/#timeline'} onClick={e => {
      if (!demo) { e.preventDefault(); location.reload() }
    }}>{openingMode ? '返回实时 dsh' : '查看原生 dsh'}</a>}
    {(!demo || imported) && <a className="text-link" href="/demo#overview">查看演示归档</a>}
  </div>
}
