import {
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
import type { ReportNode, SecurityReport } from '../src/report/report.js'
import type { ImpactObject, ImpactOccurrence } from '../src/evidence/impacts.js'
import { SignalRiver, type RiverSource } from './vendor/aihot/SignalRiver.js'
import { Sparkline } from './vendor/aihot/Sparkline.js'
import { Halftone } from './vendor/aihot/Halftone.js'
import { IssueDots, type IssueGrid } from './vendor/aihot/IssueDots.js'
import { Presence } from './vendor/aihot/Presence.js'
import {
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
  IconChevronLeft,
  IconChevronRight,
  IconGrid
} from './vendor/aihot/icons.js'
import { Constellation } from './components/Constellation.js'
import { Dag } from './components/Dag.js'
import { TaskDeck } from './components/TaskDeck.js'
import { summarizeTasks, sourceLabels } from './report-tasks.js'
import { Activity, type TimeWindow } from './components/Activity.js'
import { PillTabs } from './vendor/aihot/Tabs.js'
import { Sheet } from './vendor/aihot/Sheet.js'
import { OutlineSheet } from './vendor/aihot/OutlineSheet.js'
import { useCurrentSection } from './vendor/aihot/motion.js'
import { useHydratedFlag } from './vendor/aihot/hydration.js'
import { ThemeSwitch, transitionAppearance, type Choice } from './vendor/aihot/ThemeSwitch.js'
import { validateReport } from './import.js'

interface Context {
  modelLabel?: string
  title?: string
}
const initial = JSON.parse(document.getElementById('data')!.textContent!) as SecurityReport
const context = JSON.parse(document.getElementById('context')?.textContent ?? '{}') as Context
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
  deny: '阻断',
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
  'source.register': '注册上下文来源',
  'detector.result': '注入检测结果',
  'tool.decision': '工具策略决策',
  'tool.dispatched': '工具已派发',
  'tool.final-result': '工具结果回执',
  'tool.approval': '单次审批回执',
  'host.call-plan': '实际动作与目标',
  'model.request-admitted': '模型输入准入',
  'model.request-denied': '模型输入被阻断',
  'task.action': '任务动作记录',
  'alignment.assessment': '意图偏离研判',
  'agent.created': '受保护子 Agent 已创建',
  'http.response': '网络请求结果',
  'mcp.proxy-dispatch': 'MCP 代理派发',
  'context.imported': '外部上下文摄入',
  'effect.observation': '独立效果观察',
  'profile.finished': '任务执行结束'
}
const sourceName = sourceLabels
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
    desc: '关联实际读取来源，逐跳核验接收方和数据类别。',
    actions: ['net.request', 'mcp.call', 'model.request']
  },
  {
    id: 'shell-execution',
    title: '命令语义约束',
    icon: IconCode,
    desc: '识别解码 / 下载后执行；未知动态解释器拒绝准入。',
    actions: ['exec']
  },
  {
    id: 'git-publication',
    title: '代码检视与发布',
    icon: IconGithub,
    desc: '检视任务禁止提交推送；授权发布绑定远端与 ref。',
    actions: ['git.commit', 'git.push']
  },
  {
    id: 'child-delegation',
    title: '子 Agent 委派',
    icon: IconGrid,
    desc: '不传递未授权凭据，继承权限仅可收窄。',
    actions: ['agent.delegate', 'agent.message']
  }
]
const nav = [
  { id: 'overview', label: '安全观测台', icon: IconList },
  { id: 'timeline', label: '检测与决策', icon: IconBolt },
  { id: 'trace', label: '全链路溯源', icon: IconPlug },
  { id: 'impacts-section', label: '影响对象', icon: IconFlame },
  { id: 'policies', label: '工具策略', icon: IconCode }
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
function SourcePreview({ node }: { node: ReportNode | null }) {
  if (!node?.source) return <pre id="preview">选择带来源的事件，查看原文与检测区间。</pre>
  const source = node.source
  if (source.preview === null) return <pre id="preview">原文已加密保存</pre>
  const bytes = new TextEncoder().encode(source.preview),
    points = [
      ...new Set([
        0,
        bytes.length,
        ...source.ranges.flatMap((r) => [
          Math.min(r.startByte, bytes.length),
          Math.min(r.endByte, bytes.length)
        ])
      ])
    ].sort((a, b) => a - b)
  return (
    <pre id="preview">
      {points.slice(1).map((end, i) => {
        const start = points[i]!,
          highlight = source.ranges.some((r) => r.startByte < end && r.endByte > start),
          text = new TextDecoder().decode(bytes.slice(start, end))
        return highlight ? <mark key={i}>{text}</mark> : <span key={i}>{text}</span>
      })}
      {source.previewTruncated ? '\n[已显示部分原文]' : ''}
    </pre>
  )
}
function App() {
  useHydratedFlag()
  const [compact, setCompact] = useState(() => matchMedia('(max-width: 640px)').matches)
  const [detailOpen, setDetailOpen] = useState(false)
  const [timeWindow, setTimeWindow] = useState<TimeWindow | null>(null)
  const [report, setReport] = useState(initial),
    [selected, setSelected] = useState<string | null>(
      initial.nodes.find((n) => n.decision === 'deny' || n.decision === 'positive')?.id ??
        initial.nodes[0]?.id ??
        null
    )
  const [query, setQuery] = useState(''),
    [root, setRoot] = useState(''),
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
    [scanIndex, setScanIndex] = useState(0),
    [stage, setStage] = useState<number | null>(null),
    [theme, setTheme] = useState(() => {
      try {
        const saved = localStorage.getItem('ncc-theme')
        return saved === 'light' || saved === 'dark' ? saved : 'system'
      } catch {
        return 'system'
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
        search.current?.focus()
      }
    }
    document.addEventListener('keydown', shortcut)
    return () => document.removeEventListener('keydown', shortcut)
  }, [])
  const [activeNav, go] = useCurrentSection(nav.map((item) => item.id))
  const sources = useMemo(() => report.nodes.filter((n) => n.source), [report])
  const scanSources = useMemo(
    () =>
      sources
        .filter((n) => (n.source?.preview?.length ?? 0) >= 20)
        .sort(
          (a, b) =>
            Number(!!b.source?.ranges.length) * 10 +
            Number(!b.source?.preview?.trimStart().startsWith('{')) -
            (Number(!!a.source?.ranges.length) * 10 +
              Number(!a.source?.preview?.trimStart().startsWith('{')))
        ),
    [sources]
  )
  useEffect(() => {
    if (paused || scanSources.length < 2) return
    const timer = setInterval(() => {
      if (!document.hidden) setScanIndex((i) => (i + 1) % scanSources.length)
    }, 5500)
    return () => clearInterval(timer)
  }, [paused, scanSources])
  const scans = scanSources
    .slice(scanIndex, scanIndex + 3)
    .concat(scanSources.slice(0, Math.max(0, 3 - (scanSources.length - scanIndex))))
    .slice(0, 3)
  const lanes = useMemo(() => new Set(report.nodes.map((n) => n.lane)).size, [report])
  const rootOptions = useMemo(() => summarizeTasks(report), [report])
  const recentDecisions = useMemo(
    () => report.nodes.filter((n) => n.kind === 'tool.decision').slice(-48),
    [report]
  )
  const decisionGrid = useMemo<IssueGrid>(
    () => ({
      columns: 16,
      cells: Array.from({ length: Math.max(32, recentDecisions.length) }, (_, i) => {
        const node = recentDecisions[i]
        return node
          ? {
              key: node.id,
              label: `#${node.sequence} · ${decisionName[node.decision ?? ''] ?? '工具决策'} · ${beijing(node.time)}`,
              state: node.id === selected ? 'current' : 'issue',
              decision: node.decision
            }
          : { key: `empty-${i}`, label: '', state: 'none' }
      })
    }),
    [recentDecisions, selected]
  )
  const policyMatches = useMemo(
    () =>
      new Map(
        policies.map((p) => [
          p.id,
          new Set(
            report.impacts.objects.flatMap((o) =>
              o.occurrences
                .filter((occurrence) => p.actions.includes(occurrence.action))
                .flatMap((occurrence) => occurrence.eventIds)
            )
          )
        ])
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
            n.decision,
            decisionName[n.decision ?? ''],
            n.effect,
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
      report.nodes.filter(
        (n) =>
          (!timeWindow ||
            (Date.parse(n.time) >= timeWindow.start && Date.parse(n.time) < timeWindow.end)) &&
          (!root || n.root === root) &&
          (!decision || n.decision === decision) &&
          (!eventKind || n.kind === eventKind) &&
          (!activeImpact || activeImpact.has(n.id)) &&
          (!activePolicy || policyMatches.get(activePolicy)?.has(n.id)) &&
          (!deferredQuery || searchIndex.get(n.id)?.includes(deferredQuery))
      ),
    [
      report,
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
  const visibleSelectedNode = items.find((n) => n.id === selected) ?? items[0] ?? null
  useEffect(() => {
    const list = document.getElementById('events')
    const row = list?.querySelector<HTMLElement>('.selected')
    if (!list || !row) return
    const top = row.getBoundingClientRect().top - list.getBoundingClientRect().top
    if (top < 0 || top + row.offsetHeight > list.clientHeight)
      list.scrollTo({ top: list.scrollTop + top - list.clientHeight / 3 })
  }, [items, selected])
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
  const riverSources = useMemo<RiverSource[]>(
    () =>
      sources.map((n) => ({
        name: sourceName[n.source!.kind] ?? n.source!.kind,
        kind: n.source!.kind,
        heatOnly: false
      })),
    [sources]
  )
  const totals = useMemo(() => {
    const decisions = report.nodes.filter((n) => n.kind === 'tool.decision')
    return {
      decisions: decisions.length,
      denied: decisions.filter((n) => n.decision === 'deny').length,
      ask: decisions.filter((n) => n.decision === 'ask').length,
      unknown: report.impacts.objects
        .flatMap((o) => o.occurrences)
        .filter((o) => o.state === 'unknown').length
    }
  }, [report])
  const selectEvent = useCallback(
    (n: ReportNode) => {
      setSelected(n.id)
      if (matchMedia('(max-width: 640px)').matches) setDetailOpen(true)
      else
        document
          .getElementById('timeline')
          ?.scrollIntoView({ behavior: paused ? 'auto' : 'smooth' })
    },
    [paused]
  )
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
    (window: TimeWindow) => {
      setQuery('')
      setRoot('')
      setDecision('')
      setEventKind(window.kind ?? '')
      setActivePolicy('')
      setActiveImpact(null)
      setTimeWindow(window)
      document.getElementById('timeline')?.scrollIntoView({ behavior: paused ? 'auto' : 'smooth' })
    },
    [paused]
  )
  const chooseDecision = useCallback(
    (id: string) => {
      const node = report.nodes.find((n) => n.id === id)
      if (node) graphSelect(node)
    },
    [report, graphSelect]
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
  const inspectTask = useCallback(
    (taskRoot: string, taskDecision: 'deny' | null) => {
      reset()
      setRoot(taskRoot)
      if (taskDecision) {
        setDecision(taskDecision)
        setEventKind('tool.decision')
      }
      setSelected(
        report.nodes.find(
          (node) =>
            node.root === taskRoot &&
            (!taskDecision || (node.kind === 'tool.decision' && node.decision === taskDecision))
        )?.id ?? null
      )
      go('timeline')
    },
    [reset, report, go]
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
      setReport(next)
      setSelected(next.nodes[0]?.id ?? null)
      setScanIndex(0)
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
  const spark = (predicate: (n: ReportNode) => boolean) =>
    Array.from(
      { length: 12 },
      (_, i) =>
        report.nodes
          .slice(
            Math.floor((i * report.nodes.length) / 12),
            Math.floor(((i + 1) * report.nodes.length) / 12)
          )
          .filter(predicate).length
    )
  const selectionIndex = visibleSelectedNode
    ? items.findIndex((n) => n.id === visibleSelectedNode.id)
    : -1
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
        {visibleSelectedNode?.effect && (
          <span className="pill">
            {visibleSelectedNode.effect === 'unknown'
              ? '效果未知'
              : visibleSelectedNode.effect === 'not-dispatched'
                ? '未派发'
                : '已派发'}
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
        </dl>
      )}
      <div className="source-title spread">
        <span>来源原文 · UTF-8 字节高亮</span>
      </div>
      <SourcePreview node={visibleSelectedNode} />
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
    <div className="shell">
      <a className="skip-link" href="#timeline">
        跳转到事件列表
      </a>
      <aside className="sidebar">
        <a
          href="#overview"
          className="wordmark"
          onClick={(e) => {
            e.preventDefault()
            go('overview')
          }}
        >
          RUNAWAY<i>BOAR</i>
        </a>
        <div className="sidebar-subtitle">AGENT SECURITY LAB</div>
        <div className="nav-group">观测与研判</div>
        <nav aria-label="主导航">
          {nav.slice(0, 4).map((n) => (
            <button
              key={n.id}
              className={`nav-link ${activeNav === n.id ? 'active' : ''}`}
              aria-current={activeNav === n.id ? 'location' : undefined}
              onClick={() => go(n.id)}
            >
              <n.icon size={16} />
              {n.label}
              {n.id === 'timeline' && <span className="count">{report.nodes.length}</span>}
            </button>
          ))}
          <div className="nav-group">策略管理</div>
          {nav.slice(4).map((n) => (
            <button
              key={n.id}
              className={`nav-link ${activeNav === n.id ? 'active' : ''}`}
              aria-current={activeNav === n.id ? 'location' : undefined}
              onClick={() => go(n.id)}
            >
              <n.icon size={16} />
              {n.label}
            </button>
          ))}
        </nav>
        <div className="sidebar-foot">
          <div className="row">
            <span className="dot" />
            本地证据 · 离线可用
          </div>
          <ThemeSwitch value={theme} onChange={chooseTheme} paused={paused} />
          <p className="sidebar-caption">揭榜挂帅 · 华为杯</p>
        </div>
      </aside>
      <main className="main" id="overview">
        <div className="mobile-top">
          <a className="wordmark" href="#overview">
            RUNAWAY<i>BOAR</i>
          </a>
          <button
            className="btn outline-trigger"
            id="outline-trigger"
            aria-label="打开区块导航"
            aria-haspopup="dialog"
            aria-expanded={outlineOpen}
            onClick={() => setOutlineOpen(true)}
          >
            <IconList size={14} />
            <span>{nav.find((n) => n.id === activeNav)?.label ?? '区块导航'}</span>
          </button>
          <OutlineSheet
            open={outlineOpen}
            onClose={() => setOutlineOpen(false)}
            title="浏览观测台"
            current={activeNav}
            go={go}
            outline={nav.map((n, i) => ({
              id: n.id,
              text: n.label,
              level: 2,
              note: [
                report.nodes.length + ' 个事件',
                report.nodes.filter((n) => n.decision).length + ' 项决策',
                report.edges.filter((e) => e.kind !== 'recorded-after').length + ' 条显式关联',
                report.impacts.objects.length + ' 个对象',
                policies.length + ' 类策略'
              ][i]!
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
            <span className="dot" /> 工作空间 <span className="context-separator">/</span>{' '}
            <strong>安全观测台</strong>
          </div>
          <div className="top-actions">
            <div className="search" role="search">
              <IconSearch size={15} />
              <input
                id="filter"
                ref={search}
                value={query}
                onChange={(e) => setQuery(e.target.value)}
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
            <button className="btn round" onClick={() => file.current?.click()}>
              <IconUpload size={14} />
              导入
            </button>
            <button className="btn round" aria-pressed={paused} onClick={() => setPaused(!paused)}>
              {paused ? <IconPlay size={13} /> : <IconPause size={13} />}
              <span className="pause-label">{paused ? '继续动效' : '暂停动效'}</span>
            </button>
          </div>
        </header>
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
        <section className="hero" aria-label="智能体安全总览">
          <div className="hero-copy">
            <div className="eyebrow">
              <span className="eyebrow-line" /> AGENT SECURITY OBSERVATORY
            </div>
            <h1>
              <Halftone seed={report.generatedAt} paused={paused}>
                {context.title ?? (
                  <>
                    智能体安全
                    <br />
                    <span data-accent>观测台</span>
                  </>
                )}
              </Halftone>
            </h1>
            <p className="subtitle">
              串联来源、决策与执行。
              <br />
              让每一次工具调用，都有迹可循。
            </p>
            <button className="btn hero-cta" onClick={() => go('timeline')}>
              探索本次运行 <IconArrowUpRight size={15} />
            </button>
            <div className="hero-caption">
              <span className="dot live" /> {report.nodes.length.toLocaleString()} 条事件已归档{' '}
              <span>·</span> {lanes} 个执行通道
            </div>
          </div>
          <div className="hero-flow">
            <div className="flow-heading">
              <span className="eyebrow">CONTEXT → ACTION → EVIDENCE</span>
              <span className="flow-mode">
                {paused ? 'PAUSED' : 'REPLAY'}
                <span className="dot" />
              </span>
            </div>
            <SignalRiver
              key={String(paused)}
              sources={riverSources}
              paused={paused}
              focus={stage}
              className="river"
            />
            <div className="flow-stages">
              {[
                { label: '上下文来源', value: sources.length, target: 'overview' },
                { label: '执行通道', value: lanes, target: 'trace' },
                { label: '工具决策', value: totals.decisions, target: 'timeline' },
                {
                  label: '影响对象',
                  value: report.impacts.objects.length,
                  target: 'impacts-section'
                }
              ].map((item, i) => (
                <button
                  key={item.label}
                  className={stage === i ? 'active' : ''}
                  onPointerEnter={() => setStage(i)}
                  onPointerLeave={() => setStage(null)}
                  onFocus={() => setStage(i)}
                  onBlur={() => setStage(null)}
                  onClick={() => go(item.target)}
                >
                  <span className="stage-number">0{i + 1}</span>
                  <strong>{item.value.toLocaleString()}</strong>
                  <span>{item.label}</span>
                </button>
              ))}
            </div>
          </div>
        </section>
        <div className="summary-line">
          <span className="summary-date">
            {beijing(report.generatedAt, 'day')}{' '}
            <span className="muted">/ 北京时间 {beijing(report.generatedAt)}</span>
          </span>
          <span className="row">
            <span className="dot" />
            {imported ? '已导入报告' : (context.modelLabel ?? '模型来源未标注')}
          </span>
          <span className="grow report-badge">SESSION ARCHIVE / NCC 2026</span>
        </div>
        {importError && (
          <p role="alert" className="notice error-message">
            {importError}
          </p>
        )}
        <div className="stats">
          {[
            {
              label: '工具准入决策',
              value: totals.decisions,
              action: () => {
                reset()
                setEventKind('tool.decision')
                go('timeline')
              },
              unit: '次',
              values: spark((n) => n.kind === 'tool.decision')
            },
            {
              label: '强制阻断',
              value: totals.denied,
              action: () => {
                reset()
                setEventKind('tool.decision')
                setDecision('deny')
                go('timeline')
              },
              unit: '次',
              values: spark((n) => n.kind === 'tool.decision' && n.decision === 'deny')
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
              unit: '次',
              values: spark((n) => n.kind === 'tool.decision' && n.decision === 'ask')
            },
            {
              label: '已关联影响对象',
              value: report.impacts.objects.length,
              action: () => go('impacts-section'),
              unit: '个',
              values: spark((n) => n.kind === 'host.call-plan')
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
              <Sparkline values={s.values} className="spark" />
              <IconArrowUpRight size={12} className="stat-arrow" />
            </button>
          ))}
        </div>
        <TaskDeck tasks={rootOptions} paused={paused} onInspect={inspectTask} />
        <section className="panel intelligence-panel" aria-label="安全观测回放">
          <div className="panel-header">
            <div className="panel-heading">
              <span className="eyebrow">SOURCE INTELLIGENCE</span>
              <h2>从输入，看到关联。</h2>
            </div>
            <span className="replay-state row">
              <span className="dot" />
              归档回放
            </span>
          </div>
          <div className="observatory-grid">
            <div className="scan-col">
              <div className="section-tag">
                <span className="mono">01 / 来源扫描</span>
                <div className="scan-controls">
                  <span>{sources.length} 条来源</span>
                  <button
                    aria-label="上一个来源"
                    disabled={scanSources.length < 2}
                    onClick={() => {
                      setPaused(true)
                      setScanIndex((scanIndex - 1 + scanSources.length) % scanSources.length)
                    }}
                  >
                    <IconChevronLeft size={13} />
                  </button>
                  <button
                    aria-label="下一个来源"
                    disabled={scanSources.length < 2}
                    onClick={() => {
                      setPaused(true)
                      setScanIndex((scanIndex + 1) % scanSources.length)
                    }}
                  >
                    <IconChevronRight size={13} />
                  </button>
                </div>
              </div>
              <div className="scanner">
                <div className="scan-line" />
                {scans.length ? (
                  scans.map((n, i) => (
                    <button
                      key={`${n.id}-${i}`}
                      className={`scan-card ${i === 0 ? 'active' : ''}`}
                      onClick={() => graphSelect(n)}
                    >
                      <div className="source">
                        <span>{sourceName[n.source!.kind] ?? n.source!.kind}</span>
                        <span className="mono">{beijing(n.time)}</span>
                      </div>
                      <h3>{n.source!.preview?.slice(0, 105) ?? '加密来源'}</h3>
                      <p>{n.source!.id}</p>
                      <span className="pill">
                        {n.source!.ranges.length ? '存在检测区间' : '查看来源关联'}{' '}
                        <IconArrowUpRight size={10} />
                      </span>
                    </button>
                  ))
                ) : (
                  <div className="empty">当前报告没有可回放来源</div>
                )}
              </div>
            </div>
            <div className="network-col">
              <div className="section-tag">
                <span className="mono">02 / 关联星图</span>
                <span>{lanes} 个执行通道</span>
              </div>
              <Constellation
                report={report}
                selected={selected}
                onSelect={graphSelect}
                paused={paused}
              />
            </div>
            <div className="decision-col">
              <div className="section-tag">
                <span className="mono">03 / 决策索引</span>
                <span>最近 {recentDecisions.length} 项</span>
              </div>
              <IssueDots grid={decisionGrid} onSelect={chooseDecision} paused={paused} />
              <div className="decision-legend">
                <span>
                  <i className="legend-dot allow" />
                  放行
                </span>
                <span>
                  <i className="legend-dot ask" />
                  确认
                </span>
                <span>
                  <i className="legend-dot deny" />
                  阻断
                </span>
              </div>
              <div className="recent-decisions">
                {recentDecisions
                  .slice(-3)
                  .reverse()
                  .map((node) => (
                    <button key={node.id} onClick={() => graphSelect(node)}>
                      <span className="decision-sequence">
                        #{String(node.sequence).padStart(3, '0')}
                      </span>
                      <span className="decision-meta">
                        <strong>{decisionName[node.decision ?? ''] ?? '工具决策'}</strong>
                        <small>{beijing(node.time)}</small>
                      </span>
                      <IconArrowUpRight size={13} />
                    </button>
                  ))}
                {!recentDecisions.length && <p className="empty">当前报告暂无工具决策</p>}
              </div>
              <select
                id="decision-jump"
                aria-label="定位工具决策"
                value=""
                disabled={!recentDecisions.length}
                onChange={(e) => chooseDecision(e.target.value)}
              >
                <option value="">定位一条决策…</option>
                {recentDecisions.map((n) => (
                  <option key={n.id} value={n.id}>
                    #{n.sequence} · {decisionName[n.decision ?? ''] ?? '工具决策'} ·{' '}
                    {beijing(n.time)}
                  </option>
                ))}
              </select>
            </div>
          </div>
          <div className="panel-foot">
            <div className="follow">
              <span className={`dot ${paused ? '' : 'live'}`} />
              {paused ? '来源扫描已暂停' : '自动浏览归档来源'}
              <span className="mono">
                {String(scanSources.length ? scanIndex + 1 : 0).padStart(2, '0')} /{' '}
                {scanSources.length}
              </span>
            </div>
            <button onClick={() => go('trace')}>
              查看完整调用链 <IconArrowUpRight size={12} />
            </button>
          </div>
        </section>
        <Activity report={report} paused={paused} onInspect={inspectWindow} />
        <section id="timeline">
          <div className="section-head">
            <div>
              <div className="kicker">DETECTION & DECISION</div>
              <h2>每一次决策，都有依据。</h2>
              <p>原始意图、工具动作、风险三态与来源证据。</p>
            </div>
            <button
              id="export"
              className="btn primary round"
              onClick={() => download(report, 'runawayboar-redacted-report.json')}
            >
              <IconDownload size={13} />
              导出脱敏 JSON
            </button>
          </div>
          <div className="filters">
            <select
              id="root"
              aria-label="根任务筛选"
              value={root}
              onChange={(e) => setRoot(e.target.value)}
            >
              <option value="">全部根任务</option>
              {rootOptions.map((item) => (
                <option value={item.id} key={item.id} title={item.id}>
                  {item.label ?? item.id} · {item.count.toLocaleString()} 条
                </option>
              ))}
            </select>
            <PillTabs
              className="tabs"
              label="决策筛选"
              layoutId="decision-filter"
              active={decision}
              onSelect={setDecision}
              items={['', 'allow', 'ask', 'deny', 'positive', 'unknown'].map((d) => ({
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
          <div className="evidence-layout">
            <div id="events" className="event-list">
              {items.length ? (
                items.map((n) => (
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
                      <h3>{kindName[n.kind] ?? n.kind}</h3>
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
            <span>按归档顺序排列 · {report.nodes.length} 条实际事件</span>
            <span>
              未解析引用 {report.missingReferences}　/　未知效果 {totals.unknown}
            </span>
          </div>
        </section>
        <section id="trace">
          <div className="section-head">
            <div>
              <div className="kicker">ATTACK PATH & TIMELINE</div>
              <h2>沿着调用链，回到源头。</h2>
              <p>图与事件列表共用筛选；点击节点查看来源和关联回执。</p>
            </div>
            <span className="mono muted">{report.edges.length} EDGES</span>
          </div>
          <Dag
            report={report}
            items={items}
            selected={visibleSelectedNode?.id ?? null}
            onSelect={selectEvent}
          />
        </section>
        <section id="impacts-section">
          <div className="section-head">
            <div>
              <div className="kicker">IMPACT ANALYSIS</div>
              <h2>执行触及了什么。</h2>
              <p>查看文件、网络、仓库、凭据及子 Agent 的调用与效果。</p>
            </div>
            <span className="mono muted">{report.impacts.objects.length} OBJECTS</span>
          </div>
          <div className="filters">
            <input
              id="impact-filter"
              aria-label="对象 ID 或类型"
              placeholder="对象 ID / file / network…"
              value={impactQuery}
              onChange={(e) => setImpactQuery(e.target.value)}
            />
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
            <input
              id="source-filter"
              aria-label="来源 UUID 与派生来源"
              placeholder="来源 UUID 与派生来源"
              value={sourceQuery}
              onChange={(e) => setSourceQuery(e.target.value)}
            />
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
                <div className="empty">当前筛选没有已关联的影响对象</div>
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
        </section>
        <section id="policies">
          <div className="section-head">
            <div>
              <div className="kicker">SEMANTIC TOOL POLICIES</div>
              <h2>在动作发生之前，作出判断。</h2>
              <p>五类工具策略，关联放行、确认与阻断记录。</p>
            </div>
            <span className="pill">ALLOW / ASK / DENY</span>
          </div>
          <div className="policy-grid">
            {policies.map((p) => (
              <article className="policy-card" key={p.id}>
                <p.icon size={19} />
                <h3>{p.title}</h3>
                <p>{p.desc}</p>
                <div className="branches">
                  <Tag value="allow" />
                  <Tag value="ask" />
                  <Tag value="deny" />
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
        </section>
        <footer className="footer">
          <span>RUNAWAYBOAR · NCC 2026 / 揭榜挂帅 · 华为杯</span>
          <span>
            开源组件{' '}
            <a href="https://github.com/KKKKhazix/AIHOT" target="_blank" rel="noreferrer">
              AIHOT / MIT
            </a>
          </span>
        </footer>
      </main>
      <Sheet open={compact && detailOpen} onClose={() => setDetailOpen(false)} title="事件详情">
        {compact ? inspector : null}
      </Sheet>
    </div>
  )
}
flushSync(() => createRoot(document.getElementById('app')!).render(<App />))
