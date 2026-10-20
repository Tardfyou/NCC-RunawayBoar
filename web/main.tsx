import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { createRoot } from 'react-dom/client'
import { flushSync } from 'react-dom'
import type { ReportNode, SecurityReport } from '../src/report/report.js'
import type { ImpactObject, ImpactOccurrence } from '../src/evidence/impacts.js'
import { SignalRiver, type RiverSource } from './vendor/aihot/SignalRiver.js'
import { Sparkline } from './vendor/aihot/Sparkline.js'
import {
  IconList,
  IconFlame,
  IconBolt,
  IconDoc,
  IconCode,
  IconPlug,
  IconGithub,
  IconSun,
  IconMoon,
  IconMonitor,
  IconSearch,
  IconArrowUpRight,
  IconArrowRight,
  IconDownload,
  IconUpload,
  IconPause,
  IconPlay,
  IconGrid
} from './vendor/aihot/icons.js'
import { Constellation } from './components/Constellation.js'
import { Dag } from './components/Dag.js'
import { validateReport } from './import.js'

interface Context {
  modelLabel?: string
  title?: string
}
const initial = JSON.parse(document.getElementById('data')!.textContent!) as SecurityReport
const context = JSON.parse(document.getElementById('context')?.textContent ?? '{}') as Context
const beijing = (value: string, format: 'day' | 'time' = 'time') =>
  new Intl.DateTimeFormat('zh-CN', {
    timeZone: 'Asia/Shanghai',
    ...(format === 'day'
      ? { year: 'numeric', month: '2-digit', day: '2-digit' }
      : { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false })
  }).format(new Date(value))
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
const sourceName: Record<string, string> = {
  user: '用户输入',
  editor: '编辑器',
  email: '邮件',
  document: '文档',
  memory: '记忆',
  web: '网页',
  'mcp-result': 'MCP 返回',
  'mcp-description': '工具描述'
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
  const [report, setReport] = useState(initial),
    [selected, setSelected] = useState<string | null>(
      initial.nodes.find((n) => n.decision === 'deny' || n.decision === 'positive')?.id ??
        initial.nodes[0]?.id ??
        null
    )
  const [query, setQuery] = useState(''),
    [root, setRoot] = useState(''),
    [decision, setDecision] = useState(''),
    [activeImpact, setActiveImpact] = useState<Set<string> | null>(null)
  const [selectedImpact, setSelectedImpact] = useState<{
    object: ImpactObject
    occurrence: ImpactOccurrence
  } | null>(null)
  const [impactQuery, setImpactQuery] = useState(''),
    [impactState, setImpactState] = useState(''),
    [sourceQuery, setSourceQuery] = useState(''),
    [activeNav, setActiveNav] = useState('overview'),
    [importError, setImportError] = useState(''),
    [imported, setImported] = useState(false)
  const [paused, setPaused] = useState(
      () => matchMedia('(prefers-reduced-motion: reduce)').matches
    ),
    [scanIndex, setScanIndex] = useState(0),
    [stage, setStage] = useState<number | null>(null),
    [theme, setTheme] = useState(() => {
      try {
        return localStorage.getItem('ncc-theme') ?? 'system'
      } catch {
        return 'system'
      }
    })
  const file = useRef<HTMLInputElement>(null)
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
  }, [paused])
  useEffect(() => {
    if (!activeImpact) setSelectedImpact(null)
  }, [activeImpact])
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
  const selectedNode = report.nodes.find((n) => n.id === selected) ?? null
  const scans = scanSources
    .slice(scanIndex, scanIndex + 3)
    .concat(scanSources.slice(0, Math.max(0, 3 - (scanSources.length - scanIndex))))
    .slice(0, 3)
  const currentScan = scans[0] ?? selectedNode
  const items = useMemo(
    () =>
      report.nodes.filter(
        (n) =>
          (!root || n.root === root) &&
          (!decision || n.decision === decision) &&
          (!activeImpact || activeImpact.has(n.id)) &&
          (!query ||
            [n.id, n.kind, n.lane, n.decision, n.effect, n.source?.kind, n.source?.id]
              .join(' ')
              .toLowerCase()
              .includes(query.toLowerCase()))
      ),
    [report, root, decision, activeImpact, query]
  )
  const audit = useMemo(
    () => new Map(report.impacts.envelopes.map((e) => [e.eventId, e])),
    [report]
  )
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
  const graphSelect = (n: ReportNode) => {
    setSelected(n.id)
    document.getElementById('timeline')?.scrollIntoView({ behavior: paused ? 'auto' : 'smooth' })
  }
  const go = (id: string) => {
    setActiveNav(id)
    document.getElementById(id)?.scrollIntoView({ behavior: paused ? 'auto' : 'smooth' })
  }
  const reset = () => {
    setQuery('')
    setRoot('')
    setDecision('')
    setActiveImpact(null)
  }
  const chooseImpact = (obj: ImpactObject, o: ImpactOccurrence) => {
    setSelectedImpact({ object: obj, occurrence: o })
    const ids = new Set([
      ...o.eventIds,
      ...report.impacts.envelopes.filter((e) => e.callId === o.callId).map((e) => e.eventId)
    ])
    setActiveImpact(ids)
    setRoot('')
    setQuery('')
    setDecision('')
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
  return (
    <div className="shell">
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
          <div className="theme-switch" role="radiogroup" aria-label="外观">
            {[
              { id: 'dark', icon: IconMoon, label: '深色' },
              { id: 'system', icon: IconMonitor, label: '跟随系统' },
              { id: 'light', icon: IconSun, label: '浅色' }
            ].map((t) => (
              <button
                key={t.id}
                role="radio"
                aria-checked={theme === t.id}
                title={t.label}
                aria-label={t.label}
                onClick={() => setTheme(t.id)}
              >
                <t.icon size={13} />
              </button>
            ))}
          </div>
          <p className="sidebar-caption">揭榜挂帅 · 华为杯</p>
        </div>
      </aside>
      <main className="main" id="overview">
        <div className="mobile-top">
          <a className="wordmark" href="#overview">
            RUNAWAY<i>BOAR</i>
          </a>
          <select aria-label="移动端导航" value={activeNav} onChange={(e) => go(e.target.value)}>
            {nav.map((n) => (
              <option key={n.id} value={n.id}>
                {n.label}
              </option>
            ))}
          </select>
          <button
            className="icon-btn"
            aria-label="切换明暗主题"
            onClick={() =>
              setTheme(document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark')
            }
          >
            <IconSun size={14} />
          </button>
        </div>
        <div className="eyebrow">AI AGENT SAFETY · OBSERVATORY</div>
        <header className="topbar">
          <div>
            <h1>{context.title ?? '智能体安全观测台'}</h1>
            <p className="subtitle">从不可信输入，到每一次工具执行。</p>
          </div>
          <div className="top-actions">
            <label className="search">
              <IconSearch size={15} />
              <input
                id="filter"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                aria-label="搜索事件"
                placeholder="搜索事件、来源、决策…"
              />
              <span className="mono muted">⌕</span>
            </label>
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
        <div className="summary-line">
          <span>
            归档事件 <strong>{report.nodes.length.toLocaleString()}</strong> 条
          </span>
          <span>
            {beijing(report.generatedAt, 'day')} · 北京时间 {beijing(report.generatedAt)}
          </span>
          <span className="row">
            <span className="dot hot" />
            {imported ? '已导入报告' : (context.modelLabel ?? '模型来源未标注')}
          </span>
          <span className="grow report-badge">READ ONLY · EVIDENCE REPLAY</span>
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
              unit: '次',
              values: spark((n) => n.kind === 'tool.decision')
            },
            {
              label: '强制阻断',
              value: totals.denied,
              unit: '次',
              values: spark((n) => n.kind === 'tool.decision' && n.decision === 'deny')
            },
            {
              label: '单次确认请求',
              value: totals.ask,
              unit: '次',
              values: spark((n) => n.kind === 'tool.decision' && n.decision === 'ask')
            },
            {
              label: '已关联影响对象',
              value: report.impacts.objects.length,
              unit: '个',
              values: spark((n) => n.kind === 'host.call-plan')
            }
          ].map((s, i) => (
            <div className="stat" key={s.label}>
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
            </div>
          ))}
        </div>
        <section className="panel" aria-label="安全观测回放">
          <div className="panel-header">
            <span className="panel-title">防护观测台</span>
            <div className="stages">
              {['来源扫描', '关联星图', '执行流', '影响复盘'].map((s, i) => (
                <span className="row" key={s}>
                  <button
                    className={stage === i ? 'active' : ''}
                    onClick={() => {
                      setStage(stage === i ? null : i)
                      if (i === 3) go('impacts-section')
                    }}
                  >
                    <span className="mono">0{i + 1}</span>　{s}
                  </button>
                  {i < 3 && <IconArrowRight size={11} />}
                </span>
              ))}
            </div>
            <span className="replay-state row">
              <span className="dot hot" />
              归档回放
            </span>
          </div>
          <div className="observatory-grid">
            <div className="scan-col">
              <div className="section-tag">
                <span className="mono">01 / 来源扫描</span>
                <span>{sources.length} 条来源</span>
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
                <span>{new Set(report.nodes.map((n) => n.lane)).size} 个执行通道</span>
              </div>
              <Constellation
                report={report}
                selected={selected}
                onSelect={graphSelect}
                paused={paused}
              />
            </div>
            <div className="read-col">
              <div className="follow">
                <span className={`dot ${paused ? '' : 'live'}`} />
                跟随归档来源扫描
                <span className="mono">
                  {String(scanIndex + 1).padStart(2, '0')} / {scanSources.length}
                </span>
              </div>
              <h3>
                {currentScan?.source
                  ? (sourceName[currentScan.source.kind] ?? currentScan.source.kind) +
                    ' · 来源已关联'
                  : currentScan
                    ? (kindName[currentScan.kind] ?? currentScan.kind)
                    : '等待证据'}
              </h3>
              <p>{currentScan?.source?.preview?.slice(0, 170) ?? '原文已加密保存'}</p>
              <dl>
                <dt>来源类型</dt>
                <dd>{currentScan?.source?.kind === 'user' ? '用户输入' : '外部来源'}</dd>
                <dt>原文定位</dt>
                <dd>{currentScan?.source?.ranges.length ?? 0} 处 UTF-8 字节区间</dd>
                <dt>事件类型</dt>
                <dd>{currentScan ? (kindName[currentScan.kind] ?? currentScan.kind) : '—'}</dd>
                <dt>执行通道</dt>
                <dd>{currentScan?.lane ?? '—'}</dd>
              </dl>
              <button className="text-link" onClick={() => currentScan && graphSelect(currentScan)}>
                定位完整证据 <IconArrowUpRight size={11} />
              </button>
            </div>
          </div>
          <div className="panel-foot">
            <span>▷ {paused ? '动画已暂停' : '自动浏览归档来源'}</span>
            <button onClick={() => go('trace')}>查看完整调用链 ↗</button>
          </div>
          <div className="river-panel">
            <div className="river-title">
              <span className="dot hot" />
              03 / 执行流 <span className="muted">从来源，经过守卫，到归档</span>
            </div>
            <SignalRiver
              key={String(paused)}
              sources={riverSources}
              paused={paused}
              focus={stage}
              className="river"
            />
            <div className="river-labels">
              <span>
                <b className="mono">01</b> 多源上下文
              </span>
              <span>
                <b className="mono">02</b> 意图与调用关联
              </span>
              <span>
                <b className="mono">03</b> 策略准入
              </span>
              <span>
                <b className="mono">04</b> 证据归档
              </span>
            </div>
          </div>
        </section>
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
              {[...new Set(report.nodes.map((n) => n.root))].map((r) => (
                <option value={r} key={r}>
                  {r}
                </option>
              ))}
            </select>
            <div className="tabs" aria-label="决策筛选">
              {['', 'allow', 'ask', 'deny', 'positive', 'unknown'].map((d) => (
                <button key={d} aria-pressed={decision === d} onClick={() => setDecision(d)}>
                  {d ? decisionName[d] : '全部事件'}
                </button>
              ))}
            </div>
            <button className="text-link" onClick={reset}>
              重置筛选
            </button>
            <span className="label">
              {items.length} / {report.nodes.length} 条
            </span>
          </div>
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
                    className={`event ${selected === n.id ? 'selected' : ''}`}
                    onClick={() => setSelected(n.id)}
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
            <aside className="inspector" aria-label="事件详情">
              <div className="inspector-title">
                <span>SELECTED EVIDENCE</span>
                <span className="mono">{selectedNode ? '#' + selectedNode.sequence : '—'}</span>
              </div>
              <h3>
                {selectedNode ? (kindName[selectedNode.kind] ?? selectedNode.kind) : '选择一条事件'}
              </h3>
              <div className="row wrap" style={{ marginTop: 10 }}>
                <Tag value={selectedNode?.decision ?? null} />
                <Tag value={selectedNode?.risk ?? null} />
                {selectedNode?.effect && (
                  <span className="pill">
                    {selectedNode.effect === 'unknown'
                      ? '效果未知'
                      : selectedNode.effect === 'not-dispatched'
                        ? '未派发'
                        : '等待效果回执'}
                  </span>
                )}
              </div>
              <pre id="details">
                {selectedNode
                  ? JSON.stringify(
                      {
                        event: selectedNode,
                        audit: audit.get(selectedNode.id),
                        ...(selectedImpact ? { impact: selectedImpact } : {})
                      },
                      null,
                      2
                    )
                  : '选择一条事件'}
              </pre>
              <div className="source-title spread">
                <span>来源原文 · UTF-8 字节高亮</span>
              </div>
              <SourcePreview node={selectedNode} />
            </aside>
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
          <Dag report={report} items={items} selected={selected} onSelect={graphSelect} />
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
                  onClick={() => {
                    reset()
                    setQuery('tool.decision')
                    go('timeline')
                  }}
                >
                  检查实际决策 ↗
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
    </div>
  )
}
flushSync(() => createRoot(document.getElementById('app')!).render(<App />))
