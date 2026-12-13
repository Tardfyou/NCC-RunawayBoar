import { useEffect, useState } from 'react'
import type { SecurityReport } from '../../src/report/report.js'
import { validateReport } from '../import.js'

const storageKey = 'ncc-native-view'
const browserKey = 'ncc-native-browser'
export function consumeNativeLink() {
  const match = /^#native=([a-f0-9]{64})$/.exec(location.hash)
  if (!match) return false
  history.replaceState(null, '', '#timeline')
  sessionStorage.setItem(storageKey, match[1]!)
  return true
}

export function NativeFeed({ demo, planDemo, imported, onChange, onDisconnect, onBlocked, ready }: {
  demo: boolean
  planDemo: boolean
  imported: boolean
  onChange: (report: SecurityReport) => void
  onDisconnect: () => void
  onBlocked: () => void
  ready: boolean
}) {
  const [status, setStatus] = useState('同步中…')
  const [locked, setLocked] = useState(false)
  const [retry, setRetry] = useState(0)
  const [remembered, setRemembered] = useState(false)
  const [saving, setSaving] = useState(false)
  const [notice, setNotice] = useState('')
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
    const token = direct || localStorage.getItem(browserKey)
    setRemembered(Boolean(token && !direct))
    if (!token) { setLocked(true); setStatus('当前浏览器尚未连接实时证据库。'); return }
    setLocked(false)
    let lastStatus = ''
    async function poll() {
      try {
        const response = await fetch('/api/native', {
          headers: { Authorization: 'Bearer ' + token, ...(etag ? { 'If-None-Match': etag } : {}) },
          signal: AbortSignal.any([controller.signal, AbortSignal.timeout(12000)]),
          cache: 'no-store', redirect: 'error'
        })
        if (controller.signal.aborted) return
        if (response.status === 403) {
          if (direct) sessionStorage.removeItem(storageKey)
          else if (localStorage.getItem(browserKey) === token) localStorage.removeItem(browserKey)
          onDisconnect()
          setLocked(true)
          setStatus('访问已过期，请使用最新链接重新连接。')
          return
        }
        if (response.status === 304) {
          setStatus(lastStatus)
        } else {
          if (!response.ok) throw new Error()
          const data = await response.json()
          if (controller.signal.aborted) return
          const next = validateReport(data.report)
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
    <a className="text-link" href="/plan-demo#comparison">查看带计划示例</a>
    <a className="text-link" href="/demo#overview">查看演示归档</a>
  </section>
  return <div className="native-feed">
    <strong>{imported ? '已导入报告' : planDemo ? '带计划示例 · 脚本模型 · 自动拒绝审批' : demo ? '演示归档' : '原生 dsh'}</strong>
    {!demo && !imported && <span role="status">{status}</span>}
    {!demo && !imported && ready && <button className="text-link" disabled={saving}
      onClick={changeRemembered}>{remembered ? '忘记此浏览器' : '记住此浏览器 8 小时'}</button>}
    {notice && <span role="alert">{notice}</span>}
    {!demo && !imported && ready && <button className="text-link" onClick={onBlocked}>查看最近阻断</button>}
    {!demo && !imported && <button className="text-link" onClick={() => setRetry(n => n + 1)}>立即刷新</button>}
    {(demo || imported) && <a className="text-link" href={planDemo ? '/#comparison' : '/#timeline'} onClick={e => {
      if (!demo) { e.preventDefault(); location.reload() }
    }}>查看原生 dsh</a>}
    {(!demo || imported) && <a className="text-link" href="/demo#overview">查看演示归档</a>}
  </div>
}
