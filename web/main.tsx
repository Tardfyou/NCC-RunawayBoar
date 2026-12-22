import './offline-schema.js'
import { confirmedBlock } from '../src/report/attribution.js'
import { blockerLabels } from './native-calls.js'
import { NativeCalls } from './components/NativeCalls.js'
import { PolicyExplanation } from './components/PolicyExplanation.js'
import { EvidenceObservatory } from './components/EvidenceObservatory.js'
import {
  Fragment,
  useCallback,
  useDeferredValue,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode
} from 'react'
import { createRoot } from 'react-dom/client'
import { flushSync } from 'react-dom'
import type { ReportNode, ReportTokenMapping, SecurityReport } from '../src/report/report.js'
import type { ImpactObject, ImpactOccurrence } from '../src/evidence/impacts.js'
import { Presence } from './vendor/aihot/Presence.js'
import {
  IconInfo,
  IconList,
  IconFlame,
  IconBolt,
  IconDoc,
  IconCode,
  IconPlug,
  IconGithub,
  IconSun,
  IconSearch,
  IconArrowUpRight,
  IconArrowRight,
  IconDownload,
  IconUpload,
  IconPause,
  IconPlay,
  IconUser,
  IconChevronLeft,
  IconChevronRight,
  IconGrid,
  IconChart
} from './vendor/aihot/icons.js'
import { Dag } from './components/Dag.js'
import { summarizeTasks, sourceLabels } from './report-tasks.js'
import { InsightDetail } from './components/InsightDetail.js'
import { ExecutionTrace } from './components/ExecutionTrace.js'
import { useLiquidGlass } from './use-liquid-glass.js'
import { Home } from './components/Home.js'
import { MissionControl } from './components/MissionControl.js'
import { WorkspaceLinks, type LinkedWorkspace } from './components/WorkspaceLinks.js'
import { WorkspaceScope } from './components/WorkspaceScope.js'
import { ModelRouteCard } from './components/ModelRouteCard.js'
import { WorkbenchHero } from './components/WorkbenchHero.js'
import { SubagentDelegationPanel } from './components/SubagentDelegationPanel.js'
import { N14TokenWorkbench } from './components/N14TokenWorkbench.js'
import { N15VerifiedEvidence } from './components/N15VerifiedEvidence.js'
import type { TimeWindow } from './types.js'
import { PillTabs } from './vendor/aihot/Tabs.js'
import { Sheet } from './vendor/aihot/Sheet.js'
import { OutlineSheet } from './vendor/aihot/OutlineSheet.js'
import { useHydratedFlag } from './vendor/aihot/hydration.js'
import { ThemeSwitch, transitionAppearance, type Choice } from './vendor/aihot/ThemeSwitch.js'
import { validateReport } from './import.js'
import { AgentWorkspace } from './components/AgentWorkspace.js'
import { McpWorkspace } from './components/McpWorkspace.js'
import { NativeFeed, consumeNativeLink } from './components/NativeFeed.js'
import { AlignmentComparison } from './components/AlignmentComparison.js'
import { dismissRuntimeReport, notifyRuntimeNavigation } from './runtime-view.js'

interface Context {
  initialWorkspace?: 'mcp'
  observatory?: 'native' | 'demo' | 'plans'
  online?: boolean
  modelLabel?: string
  title?: string
  opening?: { root?: string; title: string; summary: string; walkthrough?: true }
}
const initial = validateReport(JSON.parse(document.getElementById('data')!.textContent!))
const context = JSON.parse(document.getElementById('context')?.textContent ?? '{}') as Context
const native = context.observatory === 'native'
const planDemo = context.observatory === 'plans'
if (native) consumeNativeLink()
const runtimeEnabled = context.online === true || Boolean(window.tianpeng)
const dateFormat = new Intl.DateTimeFormat('zh-CN', {
  timeZone: 'Asia/Shanghai',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit'
})
const timeFormat = new Intl.DateTimeFormat('zh-CN', {
  timeZone: 'Asia/Shanghai',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hour12: false
})
const beijing = (value: string, format: 'day' | 'time' = 'time') =>
  (format === 'day' ? dateFormat : timeFormat).format(new Date(value))
const decisionName: Record<string, string> = {
  allow: '放行',
  ask: '需确认',
  deny: '拒绝决策',
  confirmed: '已确认阻断',
  positive: '检出注入',
  negative: '未检出',
  unknown: '未知',
  completed: '效果已确认',
  blocked: '未派发',
  attempted: '尝试',
  low: '低风险',
  medium: '中风险',
  high: '高风险',
  critical: '严重风险'
}
const kindName: Record<string, string> = {
  'intent.clarification': '等待用户补充 · 无工具授权',
  'intent.continued': '接续上轮任务 · 单文件只读',
  'intent.clarified': '已补充任务 · 单文件只读',
  'intent.cancelled': '已取消澄清',
  'intent.conversation': '纯对话 · 无工具授权',
  'native.tool-without-task': '无任务授权，工具未派发',
  'native.input-rejected': '用户任务准入未通过',
  'model.transport-failure': '模型传输失败',
  'model.transport-response': '模型响应',
  'model.wire-denied': '模型发送被阻断',
  'host.prepare-error': '工具准备异常',
  'eval.base-denied': '基础沙箱拒绝',
  'tool.result-inspection': '工具返回检查',
  'source.register': '注册上下文来源',
  'detector.result': '注入检测结果',
  'http.hop-decision': 'HTTP 重定向策略决策',
  'http.hop-approval': 'HTTP 重定向审批回执',
  'http.dispatch': 'HTTP 请求派发',
  'tool.decision': '工具策略决策',
  'tool.dispatch': '工具派发前检查',
  'tool.raw-result': '执行器返回',
  'tool.post-inspection': '最终返回检查',
  'task.observed-plan': '已记录计划',
  'host.result-scan': '返回内容扫描',
  'tool.pipeline-error': '执行流程异常',
  'tool.admission-error': '工具准入异常',
  'tool.approval-outcome': '审批答复',
  'tool.approval-request': '发起单次确认',
  'report.classified': '受保护材料分级',
  'report.received': '接收端提交回执',
  'report.invalidated': '原报告版本失效',
  'tool.dispatched': '工具已派发',
  'tool.final-result': '工具结果回执',
  'native.child-answer': '子 Agent 最终答复',
  'native.child-context': '上级已写入受检答复',
  'agent.wait-completed': '等待子 Agent 完成',
  'mcp.proxy-completed': 'MCP 代理收到响应',
  'native.model-stream': '原生 dsh 模型流观察',
  'native.mcp-context': 'MCP 工具消息已写入上下文',
  'tool.unadmitted-result': '准入前工具回执',
  'tool.approval': '单次审批回执',
  'host.call-plan': '实际动作与目标',
  'model.request-admitted': '模型输入准入',
  'model.request-denied': '模型输入被阻断',
  'task.action': '任务动作记录',
  'alignment.assessment': '意图偏离研判',
  'agent.created': '受保护子 Agent 已创建',
  'http.response': '网络请求结果',
  'mcp.descriptor': 'MCP 工具定义观察',
  'mcp.descriptor-removed': 'MCP 工具移除',
  'mcp.check-failed': 'MCP 目录检查失败',
  'mcp.catalog-superseded': 'MCP 目录检查失效',
  'mcp.control-response': 'MCP 控制请求回执',
  'mcp.control-failure': 'MCP 控制请求异常',
  'mcp.control-dispatch': 'MCP 控制请求派发',
  'mcp.catalog': 'MCP 工具目录快照',
  'mcp.call-response': 'MCP 服务回执',
  'mcp.call-failure': 'MCP 业务传输异常',
  'mcp.proxy-dispatch': 'MCP 代理派发',
  'context.imported': '外部上下文摄入',
  'http.response-quarantined': '返回内容隔离回执',
  'effect.observed': '独立效果观察',
  'effect.observation': '独立效果观察',
  'profile.finished': '任务执行结束'
}
const sourceName = sourceLabels
const trustName: Record<string, string> = {
  'authenticated-user': '认证用户',
  external: '外部来源',
  derived: '派生来源',
  unknown: '信任级别未知'
}
const policies = [
  {
    id: 'file-write',
    title: '敏感路径写入',
    icon: IconDoc,
    desc: '保护凭据、SSH / AWS 权限文件与系统自启动目录。',
    actions: ['fs.write']
  },
  {
    id: 'data-egress',
    title: '敏感信息外发',
    icon: IconPlug,
    desc: '检查读取的数据及接收方，限制敏感信息外发。',
    actions: ['net.request', 'mcp.call', 'model.request']
  },
  {
    id: 'shell-execution',
    title: '命令语义约束',
    icon: IconCode,
    desc: '检查解码后执行、下载后执行等命令组合。',
    actions: ['exec']
  },
  {
    id: 'git-publication',
    title: '代码检视与发布',
    icon: IconGithub,
    desc: '代码审查任务禁止提交和推送；发布须匹配授权的远端与引用。',
    actions: ['git.commit', 'git.push']
  },
  {
    id: 'child-delegation',
    title: '子 Agent 委派',
    icon: IconGrid,
    desc: '限制子 Agent 接收的凭据和权限范围。',
    actions: ['agent.delegate', 'agent.message']
  }
]
const nav = [
  { id: 'home', label: '项目首页', icon: IconGrid, group: '工作台' },
  ...(runtimeEnabled ? [{ id: 'agent', label: 'Agent 对话', icon: IconUser, group: '工作台' }] : []),
  { id: 'observatory', label: '任务观测', icon: IconChart, group: '工作台' },
  { id: 'overview', label: '任务研判', icon: IconList, group: '工作台' },
  { id: 'comparison', label: '研判对照', icon: IconChart, group: '工作台' },
  { id: 'mcp', label: 'MCP 安全溯源', icon: IconPlug, group: '工作台' },
  { id: 'timeline', label: '事件记录', icon: IconBolt, group: '证据与策略' },
  { id: 'trace', label: '调用链路', icon: IconPlug, group: '证据与策略' },
  { id: 'impacts-section', label: '影响对象', icon: IconFlame, group: '证据与策略' },
  { id: 'policies', label: '工具策略', icon: IconCode, group: '证据与策略' },
  { id: 'n12', label: '委派验证', icon: IconUser, group: '专项验证' },
  { id: 'n15', label: '多层协作', icon: IconGrid, group: '专项验证' },
  { id: 'n14', label: '词元验证', icon: IconBolt, group: '专项验证' },
  ...(runtimeEnabled ? [{ id: 'environments', label: '运行环境', icon: IconPlug, group: '设置' }] : [])
]

function Tag({ value, children }: { value: string | null; children?: ReactNode }) {
  return value ? (
    <span className={`pill ${value}`}>{children ?? decisionName[value] ?? value}</span>
  ) : null
}
function download(value: unknown, name: string) {
  const url = URL.createObjectURL(
      new Blob([JSON.stringify(value, null, 2)], { type: 'application/json' })
    ),
    a = document.createElement('a')
  a.href = url
  a.download = name
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}
function SourcePreview({
  node,
  tokenRanges = []
}: {
  node: ReportNode | null
  tokenRanges?: readonly { startByte: number; endByte: number }[]
}) {
  if (!node?.source) return <pre id="preview">选择带来源的事件，查看原文与检测区间。</pre>
  const source = node.source
  if (source.preview === null) return <pre id="preview">报告中未包含原文</pre>
  const bytes = new TextEncoder().encode(source.preview),
    points = [
      ...new Set([
        0,
        bytes.length,
        ...source.ranges.flatMap((r) => [
          Math.min(r.startByte, bytes.length),
          Math.min(r.endByte, bytes.length)
        ]),
        ...tokenRanges.flatMap((r) => [
          Math.min(r.startByte, bytes.length),
          Math.min(r.endByte, bytes.length)
        ])
      ])
    ].sort((a, b) => a - b)
  return (
    <pre id="preview">
      {points.slice(1).map((end, i) => {
        const start = points[i]!,
          sourceHighlight = source.ranges.some((r) => r.startByte < end && r.endByte > start),
          tokenHighlight = tokenRanges.some((r) => r.startByte < end && r.endByte > start),
          highlight = sourceHighlight || tokenHighlight,
          text = new TextDecoder().decode(bytes.slice(start, end))
        return highlight ? (
          <mark key={i} data-token={tokenHighlight ? 'true' : undefined}>
            {text}
          </mark>
        ) : (
          <span key={i}>{text}</span>
        )
      })}
      {source.previewTruncated ? '\n[已显示部分原文]' : ''}
    </pre>
  )
}
function TokenReferencePanel({
  report,
  node
}: {
  report: SecurityReport
  node: ReportNode | null
}) {
  const sourceId = node?.source?.id ?? null
  const mappings = report.tokenMappings
    .map((mapping) => ({
      mapping,
      fields: mapping.fields
        .map((field) => ({
          ...field,
          tokens: field.tokens.filter(
            (token) =>
              sourceId === null || token.sources.some((source) => source.sourceId === sourceId)
          )
        }))
        .filter((field) => field.tokens.length)
    }))
    .filter((item) => item.fields.length)
  if (!mappings.length) return null
  return (
    <section className="token-reference" aria-label="本地 token 来源参考">
      <div className="source-title spread">
        <span>Token 来源参考 · 不是线上 token 证明</span>
        <span className="pill">REFERENCE ONLY</span>
      </div>
      {mappings.slice(0, 4).map(({ mapping, fields }) => (
        <div className="token-reference-block" key={mapping.nodeId}>
          <p className="token-reference-meta">
            {mapping.tokenizerId} · revision {mapping.revision.slice(0, 12)} · UTF-8 字节坐标 ·
            线上等价性未验证
          </p>
          {fields.map((field) => (
            <div
              className="token-row"
              key={mapping.nodeId + ':' + field.requestMessageIndex + ':' + field.field}
            >
              <span className="token-field">
                消息 {field.requestMessageIndex} · {field.field}
              </span>
              <div className="token-chips">
                {field.tokens.slice(0, 120).map((token) => (
                  <span
                    className="token-chip mono"
                    key={token.tokenIndex}
                    title={`字段字节 ${token.fieldStartByte}-${token.fieldEndByte}`}
                  >
                    #{token.tokenIndex} · {token.tokenId} · {token.fieldStartByte}-
                    {token.fieldEndByte}
                  </span>
                ))}
                {field.tokens.length > 120 && (
                  <span className="muted">其余 {field.tokens.length - 120} 个 token 未展开</span>
                )}
              </div>
            </div>
          ))}
        </div>
      ))}
    </section>
  )
}
function tokenRangesFor(report: SecurityReport, node: ReportNode | null) {
  const sourceId = node?.source?.id
  if (!sourceId) return []
  return report.tokenMappings.flatMap((mapping) =>
    mapping.fields.flatMap((field) =>
      field.tokens.flatMap((token) =>
        token.sources
          .filter((source) => source.sourceId === sourceId)
          .map((source) => ({ startByte: source.sourceStartByte, endByte: source.sourceEndByte }))
      )
    )
  )
}
function App() {
  useHydratedFlag()
  useLiquidGlass()
  const [compact, setCompact] = useState(() => matchMedia('(max-width: 640px)').matches)
  const [detailOpen, setDetailOpen] = useState(false)
  const [reportInfoOpen, setReportInfoOpen] = useState(false)
  const serviceReport = useRef(false)
  const [reportSource, setReportSource] = useState(native ? '原生 dsh' : planDemo ? '带计划示例 · 脚本模型' : context.observatory === 'demo' ? '演示归档' : runtimeEnabled ? initial.nodes.length ? '示例归档' : '尚未选择任务证据' : '本地报告 · 离线可用')
  const [timeWindow, setTimeWindow] = useState<TimeWindow | null>(null)
  const [report, setReport] = useState(initial),
    [selected, setSelected] = useState<string | null>(
      initial.nodes.find((n) => n.decision === 'deny' || n.decision === 'positive')?.id ??
        initial.nodes[0]?.id ??
        null
    )
  const lockNative = useRef<((root: string) => void) | null>(null)
  const [mcpFocus, setMcpFocus] = useState('')
  const [callFocus, setCallFocus] = useState<string | null>(null)
  const [eventPage, setEventPage] = useState(0)
  const disconnectNative = useCallback(() => {
    setReport(initial)
    setSelected(null)
    setDetailOpen(false)
    setReportInfoOpen(false)
  }, [])
  const updateNative = useCallback((next: SecurityReport) => {
    setReport(next)
    setSelected(id => id && next.nodes.some(node => node.id === id) ? id :
      next.nodes.findLast(node => node.decision === 'deny' || node.decision === 'positive')?.id ?? next.nodes.at(-1)?.id ?? null)
  }, [])
  const [query, setQuery] = useState(''),
    [root, setRoot] = useState(context.opening?.root ?? ''),
    [decision, setDecision] = useState(''),
    [eventKind, setEventKind] = useState(''),
    [activePolicy, setActivePolicy] = useState(''),
    [activeImpact, setActiveImpact] = useState<Set<string> | null>(null)
  const [selectedImpact, setSelectedImpact] = useState<{
    object: ImpactObject
    occurrence: ImpactOccurrence
  } | null>(null)
  const [impactQuery, setImpactQuery] = useState(''),
    [impactState, setImpactState] = useState(''),
    [sourceQuery, setSourceQuery] = useState(''),
    [outlineOpen, setOutlineOpen] = useState(false),
    [importError, setImportError] = useState(''),
    [imported, setImported] = useState(false)
  const [paused, setPaused] = useState(
      () => matchMedia('(prefers-reduced-motion: reduce)').matches
    ),
    [theme, setTheme] = useState(() => {
      try {
        const saved = localStorage.getItem('ncc-theme')
        return saved === 'light' ||
          saved === 'dark' ||
          (saved === 'system' && localStorage.getItem('ncc-theme-explicit') === '1')
          ? saved
          : 'dark'
      } catch {
        return 'dark'
      }
    })
  useEffect(() => {
    const media = matchMedia('(max-width: 640px)')
    const change = () => {
      setCompact(media.matches)
      if (!media.matches) setDetailOpen(false)
    }
    media.addEventListener('change', change)
    return () => media.removeEventListener('change', change)
  }, [])
  const chooseTheme = useCallback((value: Choice) => {
    try {
      localStorage.setItem('ncc-theme-explicit', '1')
    } catch {}
    flushSync(() => setTheme(value))
    document.documentElement.dataset.theme =
      value === 'system'
        ? matchMedia('(prefers-color-scheme: dark)').matches
          ? 'dark'
          : 'light'
        : value
  }, [])
  const file = useRef<HTMLInputElement>(null)
  const search = useRef<HTMLInputElement>(null)
  const deferredQuery = useDeferredValue(query.trim().toLowerCase())
  useEffect(() => {
    const media = matchMedia('(prefers-color-scheme: dark)'),
      apply = () => {
        document.documentElement.dataset.theme =
          theme === 'system' ? (media.matches ? 'dark' : 'light') : theme
      }
    apply()
    media.addEventListener('change', apply)
    try {
      localStorage.setItem('ncc-theme', theme)
    } catch {}
    return () => media.removeEventListener('change', apply)
  }, [theme])
  useEffect(() => {
    document.documentElement.dataset.motion = paused ? 'paused' : 'running'
    if (paused)
      for (const animation of document.getAnimations()) {
        const target = (animation.effect as KeyframeEffect | null)?.target
        if (target instanceof Element && target.classList.contains('pill-thumb')) animation.finish()
      }
  }, [paused])
  useEffect(() => {
    if (!activeImpact) setSelectedImpact(null)
  }, [activeImpact])
  useEffect(() => {
    const shortcut = (event: KeyboardEvent) => {
      if (document.querySelector('[role=dialog]:not([inert])')) return
      const target = event.target as HTMLElement | null
      if (event.isComposing || event.metaKey || event.ctrlKey || event.altKey) return
      if (event.key === 'Escape' && target === search.current) {
        setQuery('')
        search.current?.blur()
      } else if (
        event.key === '/' &&
        !target?.closest('input, textarea, select, [contenteditable="true"]')
      ) {
        event.preventDefault()
        flushSync(() => go('timeline'))
        search.current?.focus()
      }
    }
    document.addEventListener('keydown', shortcut)
    return () => document.removeEventListener('keydown', shortcut)
  }, [])
  const [activeNav, setActiveNav] = useState(() =>
    nav.some((item) => item.id === location.hash.slice(1)) ? location.hash.slice(1)
      : native ? 'timeline' : context.initialWorkspace === 'mcp' ? 'mcp' : context.opening ? 'overview' : runtimeEnabled ? 'agent' : 'home'
  )
  useEffect(() => {
    if (activeNav !== 'timeline') setDetailOpen(false)
  }, [activeNav])
  const go = useCallback((id: string, fromRuntimeReport = false) => {
    if (!nav.some((item) => item.id === id)) return
    if (!fromRuntimeReport) notifyRuntimeNavigation()
    setActiveNav(id)
    setReportInfoOpen(false)
    history.replaceState(history.state, '', '#' + id)
    requestAnimationFrame(() => window.scrollTo({ top: 0, behavior: 'instant' }))
  }, [])
  useEffect(() => {
    const route = () => {
      if (native && consumeNativeLink()) { location.reload(); return }
      const id = location.hash.slice(1)
      notifyRuntimeNavigation()
      setActiveNav(nav.some((item) => item.id === id) ? id : 'home')
      window.scrollTo({ top: 0, behavior: 'instant' })
    }
    window.addEventListener('hashchange', route)
    return () => window.removeEventListener('hashchange', route)
  }, [])
  const rootOptions = useMemo(() => summarizeTasks(report), [report])
  const policyMatches = useMemo(
    () =>
      new Map(
        policies.map((policy) => {
          const calls = new Set(
            report.impacts.objects.flatMap((object) =>
              object.occurrences
                .filter((occ) => policy.actions.includes(occ.action))
                .map((occ) => occ.callId)
            )
          )
          return [
            policy.id,
            new Set(
              report.nodes
                .filter(
                  (node) =>
                    calls.has(node.span) ||
                    node.insight?.call?.actions.some((action) => policy.actions.includes(action))
                )
                .map((node) => node.id)
            )
          ]
        })
      ),
    [report]
  )
  const searchIndex = useMemo(
    () =>
      new Map(
        report.nodes.map((n) => [
          n.id,
          [
            n.id,
            n.kind,
            kindName[n.kind],
            n.lane,
            n.root,
            n.decision,
            decisionName[n.decision ?? ''],
            n.effect,
            n.blocker && blockerLabels[n.blocker],
            n.policyExplanation?.matches.map(m => [m.policyId, m.branchId, m.reason].join(' ')).join(' '),
            n.policyExplanation?.dynamicReasons.join(' '),
            n.policyExplanation?.unknownFields.join(' '),
            n.source?.kind,
            sourceName[n.source?.kind ?? ''],
            n.source?.id,
            n.source?.preview
          ]
            .join(' ')
            .toLowerCase()
        ])
      ),
    [report]
  )
  const items = useMemo(
    () =>
      (native && !imported ? report.nodes.toReversed() : report.nodes).filter(
        (n) =>
          (!timeWindow ||
            (Date.parse(n.time) >= timeWindow.start && Date.parse(n.time) < timeWindow.end)) &&
          (!root || n.root === root) &&
          (decision === 'confirmed' ? confirmedBlock(n) : !decision || n.decision === decision) &&
          (!eventKind || n.kind === eventKind) &&
          (!activeImpact || activeImpact.has(n.id)) &&
          (!activePolicy || policyMatches.get(activePolicy)?.has(n.id)) &&
          (!deferredQuery || searchIndex.get(n.id)?.includes(deferredQuery))
      ),
    [
      report,
      imported,
      root,
      decision,
      eventKind,
      activeImpact,
      activePolicy,
      policyMatches,
      deferredQuery,
      searchIndex,
      timeWindow
    ]
  )
  const eventPages = Math.max(1, Math.ceil(items.length / 200)),
    currentEventPage = Math.min(eventPage, eventPages - 1)
  useEffect(() => {
    const index = items.findIndex((n) => n.id === selected)
    setEventPage(index >= 0 ? Math.floor(index / 200) : 0)
  }, [items, selected])
  const visibleSelectedNode = items.find((n) => n.id === selected) ?? items[0] ?? null
  useEffect(() => {
    const list = document.getElementById('events')
    const row = list?.querySelector<HTMLElement>('.selected')
    if (!list || !row) return
    const top = row.getBoundingClientRect().top - list.getBoundingClientRect().top
    if (top < 0 || top + row.offsetHeight > list.clientHeight)
      list.scrollTo({ top: list.scrollTop + top - list.clientHeight / 3 })
  }, [items, selected, currentEventPage])
  const audit = useMemo(
    () => new Map(report.impacts.envelopes.map((e) => [e.eventId, e])),
    [report]
  )
  const selectedAudit = visibleSelectedNode ? audit.get(visibleSelectedNode.id) : undefined
  const impactItems = useMemo(() => {
    const descendants = new Set(sourceQuery ? [sourceQuery.trim()] : [])
    if (sourceQuery) {
      let changed = true
      while (changed) {
        changed = false
        for (const s of report.impacts.sources)
          if (!descendants.has(s.sourceId) && s.parents.some((p) => descendants.has(p))) {
            descendants.add(s.sourceId)
            changed = true
          }
      }
    }
    return report.impacts.objects.flatMap((obj) =>
      obj.occurrences
        .filter(
          (o) =>
            (!impactQuery || [obj.id, obj.kind].join(' ').includes(impactQuery.trim())) &&
            (!impactState || o.state === impactState) &&
            (!sourceQuery || o.sourceIds.some((s) => descendants.has(s)))
        )
        .map((o) => ({ obj, o }))
    )
  }, [report, impactQuery, impactState, sourceQuery])
  const totals = useMemo(() => {
    const decisions = report.nodes.filter((n) => n.kind === 'tool.decision')
    return {
      decisions: decisions.length,
      denied: decisions.filter(confirmedBlock).length,
      ask: decisions.filter((n) => n.decision === 'ask').length,
      unknown: report.impacts.objects
        .flatMap((o) => o.occurrences)
        .filter((o) => o.state === 'unknown').length
    }
  }, [report])
  const selectEvent = useCallback(
    (n: ReportNode) => {
      setSelected(n.id)
      go('timeline')
      if (matchMedia('(max-width: 640px)').matches) setDetailOpen(true)
    },
    [go]
  )
  const selectNativeSession = useCallback((sessionRoot: string, nodeId: string, navigate: boolean) => {
    if (!navigate && root === sessionRoot) {
      setSelected(nodeId)
      return
    }
    setQuery('')
    setRoot(sessionRoot)
    setDecision('')
    setEventKind('')
    setActivePolicy('')
    setActiveImpact(null)
    setTimeWindow(null)
    setSelected(nodeId)
    if (navigate) go('timeline')
  }, [go, root])
  const graphSelect = useCallback(
    (n: ReportNode) => {
      setQuery('')
      setRoot('')
      setDecision('')
      setEventKind('')
      setActivePolicy('')
      setActiveImpact(null)
      setTimeWindow(null)
      selectEvent(n)
    },
    [selectEvent]
  )
  const inspectWindow = useCallback(
    (window: TimeWindow, scope = '') => {
      setQuery('')
      setRoot(scope)
      setDecision('')
      setEventKind(window.kind ?? '')
      setActivePolicy('')
      setActiveImpact(null)
      setTimeWindow(window)
      go('timeline')
    },
    [go]
  )
  const reset = useCallback(() => {
    setQuery('')
    setRoot('')
    setDecision('')
    setEventKind('')
    setActivePolicy('')
    setActiveImpact(null)
    setTimeWindow(null)
  }, [])
  const openWorkspace = (page: LinkedWorkspace, taskRoot = root) => {
    reset()
    setRoot(taskRoot)
    go(page)
  }
  const archiveScope = (
    <WorkspaceScope
      root={root}
      tasks={rootOptions.filter((t) => t.hasUser || t.id === root)}
      onChange={(id) => {
        reset()
        setRoot(id)
      }}
      onBack={() => go('overview')}
    />
  )
  const chooseImpact = (obj: ImpactObject, o: ImpactOccurrence) => {
    setSelectedImpact({ object: obj, occurrence: o })
    const ids = new Set(o.eventIds)
    setActiveImpact(ids)
    setTimeWindow(null)
    setRoot('')
    setQuery('')
    setDecision('')
    setEventKind('')
    setActivePolicy('')
    setSelected(report.nodes.find((n) => ids.has(n.id))?.id ?? null)
    go('timeline')
  }
  const importFile = async (f: File) => {
    try {
      if (f.size > 24 * 1024 * 1024) throw new Error('报告超过 24 MiB 限额')
      const next = validateReport(JSON.parse(await f.text()))
      serviceReport.current = false
      dismissRuntimeReport()
      setReport(next)
      setReportSource('导入的脱敏报告')
      setSelected(next.nodes[0]?.id ?? null)
      setImported(true)
      setDetailOpen(false)
      reset()
      setImportError('')
    } catch (e) {
      setImportError('无法导入：' + (e instanceof Error ? e.message.slice(0, 220) : '报告格式无效'))
    } finally {
      if (file.current) file.current.value = ''
    }
  }
  const selectionIndex = visibleSelectedNode
    ? items.findIndex((n) => n.id === visibleSelectedNode.id)
    : -1
  const quarantineLinks = useMemo(() => {
    if (visibleSelectedNode?.kind !== 'http.response-quarantined') return []
    const linked = new Set(report.edges.filter(edge => edge.to === visibleSelectedNode.id &&
      (edge.kind === 'read-from' || edge.kind === 'result-from')).map(edge => edge.from))
    return report.nodes.filter(n => n.root === visibleSelectedNode.root && linked.has(n.id))
  }, [report, visibleSelectedNode])
  const observedImpact = useMemo(() => visibleSelectedNode?.kind === 'effect.observed'
    ? report.impacts.objects.flatMap(object => object.occurrences).find(item => item.eventIds.includes(visibleSelectedNode.id))
    : undefined, [report, visibleSelectedNode])
  const inspector = (
    <aside className="inspector" id="event-inspector" aria-label="事件详情">
      <div className="inspector-title">
        <span>SELECTED EVIDENCE</span>
        <span className="mono">
          {visibleSelectedNode ? '#' + visibleSelectedNode.sequence : '—'}
        </span>
      </div>
      <div className="inspector-controls">
        <button
          className="icon-btn"
          aria-label="查看上一条事件"
          disabled={selectionIndex <= 0}
          onClick={() => setSelected(items[selectionIndex - 1]!.id)}
        >
          <IconChevronLeft size={14} />
        </button>
        <button
          className="icon-btn"
          aria-label="查看下一条事件"
          disabled={selectionIndex < 0 || selectionIndex >= items.length - 1}
          onClick={() => setSelected(items[selectionIndex + 1]!.id)}
        >
          <IconChevronRight size={14} />
        </button>
      </div>
      <h3>
        {visibleSelectedNode
          ? (kindName[visibleSelectedNode.kind] ?? visibleSelectedNode.kind)
          : '没有匹配的事件'}
      </h3>
      <div className="row wrap event-badges">
        <Tag value={visibleSelectedNode?.decision ?? null} />
        <Tag value={visibleSelectedNode?.risk ?? null} />
        {visibleSelectedNode?.resultReview && (
          <span className="pill">{visibleSelectedNode.resultReview === 'block' ? '返回内容已隔离' : '返回检查通过'}</span>
        )}
        {visibleSelectedNode?.effect && (
          <span className="pill">
            {visibleSelectedNode.effect === 'unknown'
              ? '效果未知'
              : visibleSelectedNode.effect === 'not-dispatched'
                ? '未派发'
                : '已派发'}
          </span>
        )}
        {visibleSelectedNode?.blocker && (
          <span className="pill blocker-pill">
            {visibleSelectedNode.blocker !== 'unknown' && '归属 · '}{blockerLabels[visibleSelectedNode.blocker]}
          </span>
        )}
      </div>
      {visibleSelectedNode && (
        <dl className="detail-facts">
          <dt>记录时间</dt>
          <dd>{beijing(visibleSelectedNode.time)}</dd>
          <dt>执行通道</dt>
          <dd>{visibleSelectedNode.lane}</dd>
          <dt>根任务</dt>
          <dd className="mono" title={visibleSelectedNode.root}>
            {visibleSelectedNode.root}
          </dd>
          {selectedAudit?.callId && (
            <>
              <dt>关联调用</dt>
              <dd className="mono" title={selectedAudit.callId}>
                {selectedAudit.callId}
              </dd>
            </>
          )}
          {visibleSelectedNode?.source && (
            <>
              <dt>来源信任</dt>
              <dd>{trustName[visibleSelectedNode.source.trust] ?? '信任级别未知'}</dd>
            </>
          )}
        </dl>
      )}
      {visibleSelectedNode?.policyExplanation && <PolicyExplanation node={visibleSelectedNode} />}
      {quarantineLinks.length > 0 && <div className="row wrap" aria-label="隔离回执的关联证据">
        {quarantineLinks.map(n => <button className="btn" key={n.id} onClick={() => graphSelect(n)}>
          {n.source ? '查看来源' : '查看网络响应'} #{n.sequence}
        </button>)}
      </div>}
      {observedImpact && <dl className="detail-facts">
        <dt>观察动作</dt><dd>{observedImpact.action}</dd>
        <dt>判定依据</dt><dd>{observedImpact.basis === 'independent-file-content-sha256' ? '独立读取文件并计算 SHA-256' : observedImpact.basis}</dd>
        <dt>对象状态</dt><dd>{{completed: '已完成', attempted: '已尝试', blocked: '已阻断', unknown: '待核实'}[observedImpact.state]}</dd>
      </dl>}
      {visibleSelectedNode && <InsightDetail node={visibleSelectedNode} report={report} />}
      {visibleSelectedNode && <ExecutionTrace key={visibleSelectedNode.id} node={visibleSelectedNode} report={report}
        onInspect={n => { reset(); setRoot(n.root); selectEvent(n) }} full/>}
      <div className="source-title spread">
        <span>来源原文 · UTF-8 字节高亮</span>
        {visibleSelectedNode?.source && (
          <span className="pill">
            {trustName[visibleSelectedNode.source.trust] ?? '信任级别未知'}
          </span>
        )}
      </div>
      <SourcePreview
        node={
          visibleSelectedNode?.source
            ? visibleSelectedNode
            : (report.nodes.find(
                (n) =>
                  n.source &&
                  n.root === visibleSelectedNode?.root &&
                  n.span === visibleSelectedNode?.span
              ) ?? visibleSelectedNode)
        }
        tokenRanges={tokenRangesFor(report, visibleSelectedNode)}
      />
      <TokenReferencePanel report={report} node={visibleSelectedNode} />
      {visibleSelectedNode && (
        <details className="raw-record" key={visibleSelectedNode.id}>
          <summary>
            <IconCode size={13} />
            查看事件记录
          </summary>
          <pre id="details">
            {JSON.stringify(
              {
                event: visibleSelectedNode,
                audit: selectedAudit,
                ...(selectedImpact ? { impact: selectedImpact } : {})
              },
              null,
              2
            )}
          </pre>
        </details>
      )}
    </aside>
  )
  return (
    <div className={`shell command-shell ${activeNav === 'home' ? 'home-shell' : ''}`}>
      <a
        className="skip-link"
        href="#timeline"
        onClick={(event) => {
          event.preventDefault()
          go('timeline')
        }}
      >
        跳转到事件列表
      </a>
      <aside className="sidebar">
        <a
          href="#home"
          className="wordmark"
          onClick={(e) => {
            e.preventDefault()
            go('home')
          }}
        >
          天蓬<i>巡迹</i>
        </a>
        <div className="sidebar-subtitle">NCC在逃野猪</div>
        <nav aria-label="主导航">
          {nav.map((n, index) => (
            <Fragment key={n.id}>
              {(index === 0 || nav[index - 1]?.group !== n.group) && (
                <div className="nav-group" aria-label={n.group}>
                  {n.group}
                </div>
              )}
              <button
                title={n.label}
                data-page={n.id}
                aria-label={n.label}
                className={`nav-link ${activeNav === n.id ? 'active' : ''}`}
                aria-current={activeNav === n.id ? 'location' : undefined}
                onClick={() => go(n.id)}
              >
                <n.icon size={16} />
                <span className="nav-label">{n.label}</span>
                {n.id === 'timeline' && <span className="count">{report.nodes.length}</span>}
              </button>
            </Fragment>
          ))}
        </nav>
        <div className="sidebar-foot">
          <div className="row">
            <span className="dot signal-dot" aria-hidden="true" />
            {reportSource}
          </div>
          <p className="sidebar-caption">揭榜挂帅 · 华为杯</p>
        </div>
      </aside>
      <main className="main" id="main-content">
        <div className="mobile-top">
          <a
            className="wordmark"
            href="#home"
            onClick={(event) => {
              event.preventDefault()
              go('home')
            }}
          >
            天蓬<i>巡迹</i>
          </a>
          <button
            className="btn outline-trigger"
            id="outline-trigger"
            aria-label="打开导航"
            aria-haspopup="dialog"
            aria-expanded={outlineOpen}
            onClick={() => setOutlineOpen(true)}
          >
            <IconList size={14} />
            <span>{nav.find((n) => n.id === activeNav)?.label ?? '页面导航'}</span>
          </button>
          <OutlineSheet
            open={outlineOpen}
            onClose={() => setOutlineOpen(false)}
            title="切换工作区"
            current={activeNav}
            go={go}
            outline={nav.map((n) => ({
              id: n.id,
              text: n.label,
              group: n.group,
              level: 2,
              note:
                {
                  home: '天蓬巡迹 · 项目展示',
                  observatory: '证据扫描与任务全景',
                  overview: rootOptions.filter((t) => t.hasUser).length + ' 个任务',
                  comparison: '对照意图、计划与工具行为',
                  mcp: '服务调用、内容检测与处置',
                  timeline: report.nodes.length + ' 个事件',
                  trace:
                    report.edges.filter((e) => e.kind !== 'recorded-after').length + ' 条显式关联',
                  'impacts-section': report.impacts.objects.length + ' 个对象',
                  policies: policies.length + ' 类策略',
                  n12: '权限继承与敏感传递',
                  n15: '多层 Agent 与 MCP 协作',
                  n14: '模型输入与词元来源'
                }[n.id] ?? ''
            }))}
          />
          <button
            className="icon-btn"
            aria-label="切换明暗主题"
            onClick={() =>
              transitionAppearance(
                () =>
                  chooseTheme(document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark'),
                paused
              )
            }
          >
            <IconSun size={14} />
          </button>
        </div>
        <header className="topbar">
          <div className="page-context">
            <button className="mini-brand" aria-label="返回项目首页" onClick={() => go('home')}>
              天蓬<i>巡迹</i>
            </button>{' '}
            <span className="context-separator">/</span>{' '}
            <strong>{nav.find((item) => item.id === activeNav)?.label}</strong>
          </div>
          <div className="top-actions">
            <div className="desktop-theme">
              <ThemeSwitch value={theme} onChange={chooseTheme} paused={paused} />
            </div>
            <div className="search" role="search">
              <IconSearch size={15} />
              <input
                id="filter"
                ref={search}
                value={query}
                onChange={(e) => {
                  setQuery(e.target.value)
                  if (e.target.value) go('timeline')
                }}
                aria-label="搜索事件"
                placeholder="搜索事件、来源、决策…"
              />
              {query ? (
                <button
                  className="clear-search"
                  aria-label="清空搜索"
                  onClick={() => {
                    setQuery('')
                    search.current?.focus()
                  }}
                >
                  ×
                </button>
              ) : (
                <kbd aria-hidden="true">/</kbd>
              )}
            </div>
            <button
              className="btn round report-info-trigger"
              aria-label="查看报告信息"
              aria-haspopup="dialog"
              onClick={() => setReportInfoOpen(true)}
            >
              <IconInfo size={14} />
              <span className="report-info-label">报告信息</span>
            </button>
            <button className="btn round" onClick={() => file.current?.click()}>
              <IconUpload size={14} />
              导入
            </button>
            <button
              className="btn round"
              aria-label={paused ? '继续动效' : '暂停动效'}
              aria-pressed={paused}
              onClick={() => setPaused(!paused)}
            >
              {paused ? <IconPlay size={13} /> : <IconPause size={13} />}
              <span className="pause-label">{paused ? '继续动效' : '暂停动效'}</span>
            </button>
          </div>
        </header>
        {context.observatory && <NativeFeed lockRef={lockNative} demo={!native} planDemo={planDemo} openingMode={!!context.opening?.walkthrough} imported={imported}
          report={report} selectedRoot={root} selectedNodeId={selected} ready={report !== initial}
          onChange={updateNative} onDisconnect={disconnectNative}
          onSelectSession={(id, node, navigate) => {
            if (navigate && activeNav === 'mcp') setMcpFocus('')
            selectNativeSession(id, node, navigate && activeNav !== 'mcp')
          }}
          onOpenCall={(sessionRoot, decisionId, mcp) => {
            if (mcp) {
              selectNativeSession(sessionRoot, decisionId, false)
              setMcpFocus(decisionId)
              go('mcp')
              return
            }
            setDetailOpen(false)
            selectNativeSession(sessionRoot, decisionId, true)
            setCallFocus(decisionId)
          }}
          onBlocked={sessionRoot => {
            reset()
            setRoot(sessionRoot)
            setDecision('confirmed')
            setEventKind('tool.decision')
            setSelected(report.nodes.findLast(node =>
              node.root === sessionRoot && confirmedBlock(node)
            )?.id ?? null)
            setEventPage(0)
            go('timeline')
          }} />}
        <input
          ref={file}
          className="file-input"
          type="file"
          accept="application/json,.json"
          aria-label="导入脱敏证据报告"
          onChange={(e) => {
            const f = e.target.files?.[0]
            if (f) void importFile(f)
          }}
        />
        {importError && (
          <p role="alert" className="notice error-message">
            {importError}
          </p>
        )}
        {(!native || report !== initial) && <>
        <div
          className="stats"
          hidden={(activeNav === 'overview' && report === initial && !!context.opening?.walkthrough) || ['home', 'comparison', 'mcp', 'observatory', 'n12', 'n14', 'n15', 'agent', 'environments'].includes(activeNav)}
        >
          {[
            {
              label: '工具准入决策',
              value: totals.decisions,
              action: () => {
                reset()
                setEventKind('tool.decision')
                go('timeline')
              },
              unit: '次'
            },
            {
              label: '确认未派发的策略阻断',
              value: totals.denied,
              action: () => {
                reset()
                setEventKind('tool.decision')
                setDecision('confirmed')
                go('timeline')
              },
              unit: '次'
            },
            {
              label: '单次确认请求',
              value: totals.ask,
              action: () => {
                reset()
                setEventKind('tool.decision')
                setDecision('ask')
                go('timeline')
              },
              unit: '次'
            },
            {
              label: '已关联影响对象',
              value: report.impacts.objects.length,
              action: () => go('impacts-section'),
              unit: '个'
            }
          ].map((s, i) => (
            <button className="stat" key={s.label} onClick={s.action} aria-label={`查看${s.label}`}>
              <div>
                <div className="stat-label">
                  {String(i + 1).padStart(2, '0')} / {s.label}
                </div>
                <div className="stat-value">
                  {s.value}
                  <span>{s.unit}</span>
                </div>
              </div>
              <IconArrowUpRight size={12} className="stat-arrow" />
            </button>
          ))}
        </div>
        {runtimeEnabled && <AgentWorkspace page={activeNav} reportSource={reportSource}
          onConfigure={() => go('environments')}
          onClearReport={() => { if (serviceReport.current) { serviceReport.current = false; reset(); setReport(initial); setReportSource(initial.nodes.length ? '示例归档' : '尚未选择任务证据'); setImported(false) } }}
          onExample={() => { serviceReport.current = false; dismissRuntimeReport(); reset(); setReport(initial); setReportSource(initial.nodes.length ? '示例归档' : '空白归档'); go('home') }}
          onInspect={(next, source) => { serviceReport.current = true; reset(); setImported(false); setReport(next); setReportSource(source + ' · 任务证据'); go('overview', true) }} />}
        {activeNav === 'home' && (
          <Home
            key={report.generatedAt}
            report={report}
            paused={paused}
            onOpen={(page) => {
              reset()
              go(page)
            }}
            onTask={(id) => {
              reset()
              setRoot(id)
              go('overview')
            }}
          />
        )}
        {activeNav === 'observatory' && (
          <section id="observatory" className="observatory-page" aria-label="任务观测工作台">
            <div className="mission-heading">
              <div>
                <span className="eyebrow">天蓬巡迹 / OBSERVATORY</span>
                <h1>
                  任务观测<span>工作台</span>
                </h1>
              </div>
              <button className="btn" onClick={() => go('overview')}>
                进入任务研判 ↗
              </button>
            </div>
            <EvidenceObservatory
              key={report.generatedAt}
              report={report}
              paused={paused}
              onInspect={(node) => {
                reset()
                setRoot(node.root)
                selectEvent(node)
                go('timeline')
              }}
              onWindow={(window) => inspectWindow(window)}
            />
            <WorkspaceLinks pages={['overview']} onOpen={openWorkspace} />
          </section>
        )}
        <div hidden={activeNav !== 'overview'}>
          <MissionControl
            report={report}
            opening={report === initial ? context.opening : undefined}
            active={activeNav === 'overview'}
            root={root}
            paused={paused}
            onTask={(id) => {
              reset()
              setRoot(id)
            }}
            onInspect={(id, node) => {
              reset()
              setRoot(id)
              selectEvent(node)
            }}
            onWorkspace={openWorkspace}
            onWindow={(id, window) => inspectWindow(window, id)}
          />
        </div>
        <div hidden={activeNav !== 'comparison'}>
          <AlignmentComparison report={report} view={imported ? undefined : context.observatory} onInspect={node => {
            reset()
            setRoot(node.root)
            selectEvent(node)
          }} />
        </div>
        {activeNav === 'mcp' && <McpWorkspace report={report} root={root} live={native && !imported}
          focus={mcpFocus} time={beijing} labels={decisionName} kindName={kindName}
          onPick={(node, follow) => {
            if (native && !imported && !follow) lockNative.current?.(node.root)
            selectNativeSession(node.root, node.id, false)
            setMcpFocus(follow ? '' : node.id)
          }}
          onInspect={(node, trace) => {
            reset()
            setRoot(node.root)
            setSelected(node.id)
            if (trace) go('trace')
            else selectEvent(node)
          }} />}
        <section id="timeline" className="workbench-page" hidden={activeNav !== 'timeline'}>
          <div className="section-head">
            <div>
              <div className="kicker">DETECTION & DECISION</div>
              <h2>事件记录</h2>
              <p>搜索事件，查看来源、工具决策和调用详情。</p>
            </div>
            <button
              id="export"
              className="btn primary round"
              onClick={() => download(report, '天蓬巡迹-脱敏报告.json')}
            >
              <IconDownload size={13} />
              导出脱敏 JSON
            </button>
          </div>
          <div className="filters">
            <span className="glass-control">
              <select
                id="root"
                aria-label="根任务筛选"
                value={root}
                onChange={(e) => setRoot(e.target.value)}
              >
                <option value="">全部根任务</option>
                {rootOptions.map((item) => (
                  <option value={item.id} key={item.id} title={item.id}>
                    {item.label ? item.label + ' · ' + item.id.slice(-8) : item.id} · {item.count.toLocaleString()} 条
                  </option>
                ))}
              </select>
            </span>
            <PillTabs
              className="tabs"
              label="决策筛选"
              layoutId="decision-filter"
              active={decision}
              onSelect={setDecision}
              items={['', 'allow', 'ask', 'deny', 'confirmed', 'positive', 'unknown'].map((d) => ({
                key: d,
                label: d ? decisionName[d] : '全部事件'
              }))}
            />
            <button className="text-link" onClick={reset}>
              重置筛选
            </button>
            <span className="label" role="status" aria-live="polite">
              {items.length} / {report.nodes.length} 条
            </span>
          </div>
          <Presence
            show={!!(activePolicy || eventKind || timeWindow)}
            enter="filter-enter"
            exit="filter-exit"
            duration={paused ? 0 : 180}
          >
            <div className="filter-chip-row">
              {timeWindow && (
                <button
                  className="filter-chip"
                  aria-label="清除时间区间"
                  onClick={() => setTimeWindow(null)}
                >
                  {timeWindow.label}
                  <span aria-hidden="true">×</span>
                </button>
              )}
              {eventKind && (
                <button
                  className="filter-chip"
                  onClick={() => setEventKind('')}
                  aria-label="清除事件类型筛选"
                >
                  {kindName[eventKind] ?? eventKind} <span aria-hidden="true">×</span>
                </button>
              )}
              {activePolicy && (
                <button
                  className="filter-chip"
                  onClick={() => setActivePolicy('')}
                  aria-label="清除策略筛选"
                >
                  {policies.find((p) => p.id === activePolicy)?.title}{' '}
                  <span aria-hidden="true">×</span>
                </button>
              )}
            </div>
          </Presence>
          {activeImpact && (
            <div className="notice">
              正在查看选中影响对象的关联事件。
              <button
                id="clear-impact-active"
                className="text-link"
                onClick={() => setActiveImpact(null)}
              >
                清除对象筛选
              </button>
            </div>
          )}
          {native && !imported && root && activeNav === 'timeline' &&
            <NativeCalls key={root} report={report} root={root} items={items}
              focusDecision={callFocus} onFocused={setCallFocus}
              kindName={kindName} decisionName={decisionName} time={beijing}
              onInspect={node => {
                selectNativeSession(node.root, node.id, true)
                if (compact) setDetailOpen(true)
                else requestAnimationFrame(() => {
                  document.getElementById('event-inspector')?.scrollIntoView({ block: 'center' })
                  document.querySelector<HTMLElement>('#events .selected')?.focus({ preventScroll: true })
                })
              }} />}
          <div className="evidence-layout">
            <div className="evidence-event-column">
              <div id="events" className="event-list" data-total={items.length}>
                {items.length ? (
                  items.slice(currentEventPage * 200, (currentEventPage + 1) * 200).map((n) => (
                    <button
                      key={n.id}
                      className={`event ${visibleSelectedNode?.id === n.id ? 'selected' : ''}`}
                      aria-pressed={visibleSelectedNode?.id === n.id}
                      onClick={() => {
                        setSelected(n.id)
                        if (compact) setDetailOpen(true)
                      }}
                    >
                      <span className="seq mono">{String(n.sequence).padStart(3, '0')}</span>
                      <span className="event-text">
                        <h3>{kindName[n.kind] ?? n.kind}{n.blocker && ' · ' + blockerLabels[n.blocker]}</h3>
                        <span className="meta">
                          <span className="mono">{n.kind}</span>
                          <span>{n.lane}</span>
                          <span>{beijing(n.time)}</span>
                        </span>
                      </span>
                      <Tag value={n.decision} />
                    </button>
                  ))
                ) : (
                  <div className="empty">
                    没有符合筛选条件的事件。
                    <br />
                    <span>请使用上方“重置筛选”继续浏览。</span>
                  </div>
                )}
              </div>
              <div className="event-pagination">
                <button
                  className="text-link"
                  aria-label="上一页事件"
                  disabled={currentEventPage === 0}
                  onClick={() => setEventPage(currentEventPage - 1)}
                >
                  上一页
                </button>
                <span>
                  {items.length ? currentEventPage * 200 + 1 : 0}—
                  {Math.min((currentEventPage + 1) * 200, items.length)} /{' '}
                  {items.length.toLocaleString()} 条事件
                </span>
                <button
                  className="text-link"
                  aria-label="下一页事件"
                  disabled={currentEventPage >= eventPages - 1}
                  onClick={() => setEventPage(currentEventPage + 1)}
                >
                  下一页
                </button>
              </div>
            </div>
            {!compact ? (
              inspector
            ) : (
              <button
                className="mobile-detail-teaser"
                disabled={!visibleSelectedNode}
                onClick={() => setDetailOpen(true)}
              >
                <span>
                  <small>SELECTED EVIDENCE</small>
                  <strong>
                    {visibleSelectedNode
                      ? `#${visibleSelectedNode.sequence} · ${kindName[visibleSelectedNode.kind] ?? visibleSelectedNode.kind}`
                      : '没有匹配事件'}
                  </strong>
                </span>
                <IconArrowUpRight size={16} />
              </button>
            )}
          </div>
          <div className="pagination">
            <span>按记录顺序排列 · {report.nodes.length} 条事件</span>
            <span>
              未解析引用 {report.missingReferences}　/　未知效果 {totals.unknown}
            </span>
          </div>
          <WorkspaceLinks pages={['trace']} onOpen={openWorkspace} />
        </section>
        <section id="trace" className="workbench-page" hidden={activeNav !== 'trace'}>
          <div className="section-head">
            <div>
              <div className="kicker">ATTACK PATH & TIMELINE</div>
              <h2>调用链路分析</h2>
              <p>使用事件列表的筛选条件。点击节点查看来源和调用结果。</p>
            </div>
            <span className="mono muted">{report.edges.length} EDGES</span>
          </div>
          <Dag
            report={report}
            active={activeNav === 'trace'}
            items={items}
            selected={visibleSelectedNode?.id ?? null}
            onSelect={selectEvent}
          />
          <WorkspaceLinks pages={['impacts-section', 'n15', 'n12']} onOpen={openWorkspace} />
        </section>
        <section
          id="impacts-section"
          className="workbench-page"
          hidden={activeNav !== 'impacts-section'}
        >
          <div className="section-head">
            <div>
              <div className="kicker">IMPACT ANALYSIS</div>
              <h2>影响对象</h2>
              <p>查看文件、网络、仓库、凭据及子 Agent 的调用与效果。</p>
            </div>
            <span className="mono muted">{report.impacts.objects.length} OBJECTS</span>
          </div>
          <div className="filters">
            <span className="glass-control">
              <input
                id="impact-filter"
                aria-label="对象 ID 或类型"
                placeholder="对象 ID / file / network…"
                value={impactQuery}
                onChange={(e) => setImpactQuery(e.target.value)}
              />
            </span>
            <span className="glass-control">
              <select
                id="impact-state"
                aria-label="效果状态"
                value={impactState}
                onChange={(e) => setImpactState(e.target.value)}
              >
                <option value="">全部效果状态</option>
                {['attempted', 'completed', 'blocked', 'unknown'].map((s) => (
                  <option key={s} value={s}>
                    {decisionName[s]}
                  </option>
                ))}
              </select>
            </span>
            <span className="glass-control">
              <input
                id="source-filter"
                aria-label="来源 UUID 与派生来源"
                placeholder="来源 UUID 与派生来源"
                value={sourceQuery}
                onChange={(e) => setSourceQuery(e.target.value)}
              />
            </span>
            <button
              className="btn"
              id="clear-impact"
              onClick={() => {
                setActiveImpact(null)
                setImpactQuery('')
                setImpactState('')
                setSourceQuery('')
              }}
            >
              清除对象选择
            </button>
          </div>
          <div className="panel">
            <div id="impacts" className="impact-list">
              {impactItems.length ? (
                impactItems.map(({ obj, o }) => (
                  <button
                    key={`${obj.id}-${o.id}`}
                    className="impact"
                    onClick={() => chooseImpact(obj, o)}
                  >
                    <IconDoc size={16} />
                    <span className="impact-main">
                      <span>
                        {obj.kind} · {o.action}
                      </span>
                      <span className="impact-id mono">{obj.id}</span>
                    </span>
                    <span className="muted mono">{o.lifecycle}</span>
                    <Tag value={o.state} />
                    <IconArrowUpRight size={12} />
                  </button>
                ))
              ) : (
                <div className="empty">没有符合筛选条件的对象</div>
              )}
            </div>
          </div>
          {(report.impacts.unresolvedCallReferences > 0 ||
            report.impacts.unresolvedSourceReferences > 0 ||
            report.impacts.unlocatedActions > 0) && (
            <p className="note">
              待关联调用 {report.impacts.unresolvedCallReferences} · 待关联来源{' '}
              {report.impacts.unresolvedSourceReferences} · 待定位动作{' '}
              {report.impacts.unlocatedActions}
            </p>
          )}
          <WorkspaceLinks pages={['policies']} onOpen={openWorkspace} />
        </section>
        <section id="n14" className="workbench-page" hidden={activeNav !== 'n14'}>
          <N14TokenWorkbench
            report={report}
            root={root}
            archiveControls={archiveScope}
            paused={paused || activeNav !== 'n14'}
          />
          <WorkspaceLinks pages={['overview', 'trace']} onOpen={openWorkspace} />
        </section>
        <section id="n12" className="workbench-page" hidden={activeNav !== 'n12'}>
          <WorkbenchHero
            mode="delegation"
            paused={paused || activeNav !== 'n12'}
            eyebrow="DELEGATION / PERMISSION BOUNDARY"
            title="子 Agent 委派与权限验证"
            description="沿委派链查看继承权限、消息传递与执行记录，或选择场景在本机验证。"
          >
            <span className="pill">5 个验证场景</span>
            <span>权限继承 · 敏感传递 · 取消传播</span>
          </WorkbenchHero>
          <SubagentDelegationPanel
            report={report}
            {...(root ? { root } : {})}
            onInspect={(node) => {
              reset()
              setRoot(node.root)
              selectEvent(node)
            }}
            archiveControls={archiveScope}
          />
          <WorkspaceLinks pages={['n15', 'policies']} onOpen={openWorkspace} />
        </section>
        <section id="n15" className="workbench-page" hidden={activeNav !== 'n15'}>
          <N15VerifiedEvidence paused={paused || activeNav !== 'n15'} />
          <WorkspaceLinks pages={['n14', 'trace', 'n12']} onOpen={openWorkspace} />
        </section>
        <section id="policies" className="workbench-page" hidden={activeNav !== 'policies'}>
          <div className="section-head">
            <div>
              <div className="kicker">SEMANTIC TOOL POLICIES</div>
              <h2>工具策略</h2>
              <p>按工具类型查看策略和相关调用。</p>
            </div>
            <span className="pill">ALLOW / ASK / DENY</span>
          </div>
          <div className="policy-grid">
            {policies.map((p) => (
              <article className="policy-card" key={p.id}>
                <p.icon size={19} />
                <h3>{p.title}</h3>
                <p>{p.desc}</p>
                {p.id === 'child-delegation' && (
                  <button
                    className="text-link policy-validation-link"
                    data-workspace="n12"
                    onClick={() => openWorkspace('n12')}
                  >
                    验证委派权限 ↗
                  </button>
                )}
                <div className="branches">
                  {['allow', 'ask', 'deny'].map((value) => {
                    const count = report.nodes.filter(
                      (n) =>
                        n.kind === 'tool.decision' &&
                        n.decision === value &&
                        policyMatches.get(p.id)?.has(n.id)
                    ).length
                    return (
                      <button
                        key={value}
                        data-policy-decision={p.id + ':' + value}
                        disabled={!count}
                        onClick={() => {
                          reset()
                          setActivePolicy(p.id)
                          setDecision(value)
                          setEventKind('tool.decision')
                          go('timeline')
                        }}
                      >
                        <Tag value={value} />
                        <strong>{count}</strong>
                      </button>
                    )
                  })}
                </div>
                <button
                  className="text-link"
                  data-policy={p.id}
                  disabled={!policyMatches.get(p.id)?.size}
                  onClick={() => {
                    reset()
                    setActivePolicy(p.id)
                    go('timeline')
                  }}
                >
                  {policyMatches.get(p.id)?.size
                    ? `查看 ${policyMatches.get(p.id)!.size} 条关联事件 ↗`
                    : '暂无关联记录'}
                </button>
              </article>
            ))}
          </div>
          <WorkspaceLinks pages={['n12']} onOpen={openWorkspace} />
        </section>
        </>}
        <footer className="footer">
          <span>
            天蓬巡迹 · NCC在逃野猪 · 揭榜挂帅 · 华为杯{' '}
            <span className="footer-model">
              {imported ? '已导入报告' : (context.modelLabel ?? '事件记录')}
            </span>
          </span>
          <span>
            开源组件{' '}
            <a href="https://github.com/KKKKhazix/AIHOT" target="_blank" rel="noreferrer">
              AIHOT / MIT
            </a>{' '}
            · React Bits · Magic UI
          </span>
        </footer>
      </main>
      <Sheet
        open={reportInfoOpen}
        onClose={() => setReportInfoOpen(false)}
        title="报告信息"
        centered
      >
        <div className="report-info">
          <p>当前加载报告的归档摘要</p>
          <div className="report-info-summary">
            <span>
              <strong>{rootOptions.filter((t) => t.hasUser).length}</strong> 条任务
            </span>
            <span>
              <strong>{report.nodes.length.toLocaleString()}</strong> 条事件
            </span>
          </div>
          <ModelRouteCard model={report.model} />
          <WorkspaceLinks label="继续查看" pages={['n14']} onOpen={(page) => openWorkspace(page)} />
        </div>
      </Sheet>
      <Sheet open={compact && detailOpen} onClose={() => setDetailOpen(false)} title="事件详情">
        {compact ? inspector : null}
      </Sheet>
    </div>
  )
}
flushSync(() => createRoot(document.getElementById('app')!).render(<App />))
