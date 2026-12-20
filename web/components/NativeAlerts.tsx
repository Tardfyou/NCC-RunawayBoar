import { createPortal } from 'react-dom'
import type { NativeAlert } from '../native-alerts.js'

const clock = new Intl.DateTimeFormat('zh-CN', {
  timeZone: 'Asia/Shanghai', hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false
})

export function NativeAlerts({ pending, onOpen, onDismiss }: {
  pending: NativeAlert[]
  onOpen(alert: NativeAlert): void
  onDismiss(id: string): void
}) {
  const latest = pending[0]
  if (!latest) return null
  const definition = latest.mcp === 'definition'
  const isolated = latest.mcp === 'isolated'
  return createPortal(<aside className="native-alert" aria-label={definition ? 'MCP 定义提醒' : isolated ? 'MCP 隔离提醒' : '实时阻断提醒'}>
    <div role="status" aria-atomic="true">
      <strong>{definition ? 'RunawayBoar · MCP 定义检查' : isolated ? 'RunawayBoar · MCP 内容隔离' : 'RunawayBoar 策略阻断'}</strong>
      <span>{clock.format(new Date(latest.time))} · {latest.tool}{!definition && (isolated ? ' · 已派发，返回内容已隔离' : ' · 未派发')}</span>
      <span>任务 {latest.root.slice(-8)} · {definition ? '检查' : '调用 ' + latest.callId.slice(-8) + ' · 决策'} #{latest.sequence}</span>
    </div>
    <div className="row wrap">
      <button className="btn" onClick={() => onOpen(latest)}>{definition ? '查看定义检查' : latest.mcp ? '查看 MCP 路径' : '查看调用'}</button>
      <button className="text-link" onClick={() => onDismiss(latest.decisionId)}>关闭</button>
      {pending.length > 1 && <small>另有 {pending.length - 1} 条</small>}
    </div>
  </aside>, document.body)
}
