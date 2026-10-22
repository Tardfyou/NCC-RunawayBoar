import { PillTabs } from '../vendor/aihot/Tabs.js'
import { WorkbenchHero } from './WorkbenchHero.js'
import { IconPlay, IconUpload, IconCode, IconDoc } from '../vendor/aihot/icons.js'
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import type { ReportToken, ReportTokenMapping, SecurityReport } from '../../src/report/report.js'

type LocalToken = ReportToken & {
  viewKey?: string
  requestMessageIndex?: number
  fieldName?: string
  sourceCoverage?: 'complete' | 'partial' | 'unmapped'
  unmapped?: { startByte: number; endByte: number; reason: string }[]
}
type LocalArtifact = {
  schema?: string
  outcome?: 'completed' | 'rejected'
  provider?: string
  model?: {
    repo?: string
    revision?: string
    file?: string
    sha256?: string
    quantization?: string
    runtime?: string
  }
  tokenizerAndTemplate?: {
    source?: string
    tokenizer?: string
    chatTemplate?: { id?: string; sha256?: string; rendering?: string }
    binding?: string
  }
  input?: {
    sha256?: string
    byteLength?: number
    renderedText?: string
    tokenCount?: number
    contextLimit?: number
    truncation?: string
    tokenPiecesReconstructInput?: boolean
    sentTokenIdsEqualRecordedTokenIds?: boolean
    tokens?: LocalToken[]
    sourceSpans?: {
      sourceId: string
      kind: string
      role: string
      startByte: number
      endByte: number
    }[]
    unmappedSpans?: { startByte: number; endByte: number; reason: string }[]
  }
  inference?: {
    completion?: string
    usage?: { prompt_tokens?: number; completion_tokens?: number; total_tokens?: number }
    elapsedMs?: number
  }
  rejection?: {
    reason?: string
    tokenCount?: number
    contextLimit?: number
    inferenceStarted?: boolean
  }
  limitations?: string[]
}
type N14Scenario = { id: 'mcp-sources' | 'document-ingress' | 'context-overflow'; title: string }
type ScenarioResult = {
  scenario?: string
  status?: string
  admission?: string
  error?: string
  checks?: { label: string; status: string; detail: string }[]
  evidence?: {
    eventCount?: number
    sources?: {
      sourceId: string
      kind: string
      locator: string
      digest: string
      trust: string
      parents: string[]
      parentSources?: { sourceId: string; kind: string; locator?: string }[]
      origin?: unknown
    }[]
    timeline?: {
      time: string
      kind: string
      spanId: string
      parentSpanId?: string
      details?: Record<string, unknown>
    }[]
  }
  artifact?: LocalArtifact
}

const statusLabel: Record<string, string> = {
  pass: '已通过',
  reference: '参考映射',
  unknown: '未验证',
  fail: '失败',
  na: '不适用'
}
const statusClass = (status: string) =>
  status === 'pass'
    ? 'n14-pass'
    : status === 'fail'
      ? 'n14-fail'
      : status === 'reference'
        ? 'n14-reference'
        : 'n14-unknown'
const safeText = (value: unknown, fallback = '未记录') =>
  typeof value === 'string' && value ? value : fallback
const digest = (value: string | undefined) => (value ? value.slice(0, 16) + '…' : '未记录')

function Check({ label, status, detail }: { label: string; status: string; detail: string }) {
  return (
    <div className="n14-check">
      <span className={`n14-status ${statusClass(status)}`} />{' '}
      <span>
        <strong>{label}</strong>
        <small>{detail}</small>
      </span>
      <b className={statusClass(status)}>{statusLabel[status] ?? status}</b>
    </div>
  )
}

function mappingTokens(mapping: ReportTokenMapping | undefined): LocalToken[] {
  return (
    mapping?.fields.flatMap((field, index) =>
      field.tokens.map((token, offset) => ({
        ...token,
        viewKey: `${index}:${offset}`,
        requestMessageIndex: field.requestMessageIndex,
        fieldName: field.field
      }))
    ) ?? []
  )
}

export function N14TokenWorkbench({
  report,
  paused,
  root = '',
  archiveControls
}: {
  report: SecurityReport
  paused: boolean
  root?: string
  archiveControls?: ReactNode
}) {
  const file = useRef<HTMLInputElement>(null)
  const [localArtifact, setArtifact] = useState<LocalArtifact | null>(null)
  const [evidenceView, setEvidenceView] = useState('report')
  const artifact = evidenceView === 'local' ? localArtifact : null
  const [mappingId, setMappingId] = useState('')
  const [error, setError] = useState('')
  const [selectedToken, setSelectedToken] = useState<string | null>(null)
  const [sourceFilter, setSourceFilter] = useState('')
  const [scenario, setScenario] = useState<N14Scenario['id']>('mcp-sources')
  const [runState, setRunState] = useState<'idle' | 'running' | 'done' | 'error'>('idle')
  const [runMessage, setRunMessage] = useState('')
  const [scenarioResult, setScenarioResult] = useState<ScenarioResult | null>(null)
  const nodesById = useMemo(() => new Map(report.nodes.map((n) => [n.id, n])), [report])
  const mappings = useMemo(
    () =>
      (report.tokenMappings ?? []).filter((m) => !root || nodesById.get(m.nodeId)?.root === root),
    [report, root, nodesById]
  )
  const mapping = mappings.find((m) => m.nodeId === mappingId) ?? mappings[0]
  const referenceTokens = useMemo(() => mappingTokens(mapping), [mapping])
  const tokens = useMemo(
    () =>
      (artifact?.input?.tokens ?? referenceTokens).map((token, index) => ({
        ...token,
        viewKey: artifact ? `local:${index}` : (token.viewKey ?? `reference:${index}`)
      })),
    [artifact, referenceTokens]
  )
  useEffect(() => {
    setMappingId('')
    setSourceFilter('')
    setSelectedToken(null)
  }, [report, root])
  const local = !!artifact
  const sourceCount =
    artifact?.input?.sourceSpans?.length ??
    new Set(
      referenceTokens.flatMap((token) =>
        token.sources.map((source) => source.sourceId).filter(Boolean)
      )
    ).size
  const completeCount = artifact
    ? tokens.filter((token) => token.sourceCoverage === 'complete').length
    : 0
  const partialCount = artifact
    ? tokens.filter((token) => token.sourceCoverage === 'partial').length
    : 0
  const unmappedCount = artifact
    ? tokens.filter((token) => token.sourceCoverage === 'unmapped' || !token.sources.length).length
    : 0
  const selected = tokens.find((token) => token.viewKey === selectedToken) ?? null
  const visibleTokens = useMemo(
    () =>
      tokens.filter(
        (token) =>
          !sourceFilter ||
          token.sources.some(
            (source) => source.sourceId === sourceFilter || source.kind.includes(sourceFilter)
          )
      ),
    [tokens, sourceFilter]
  )
  const checks = local
    ? ([
        [
          'GGUF 本地模型路径',
          artifact?.outcome === 'completed' ? 'pass' : 'fail',
          safeText(artifact?.provider)
        ],
        [
          '模型文件绑定',
          artifact?.model?.sha256 ? 'pass' : 'unknown',
          `${safeText(artifact?.model?.file)} · SHA-256 ${digest(artifact?.model?.sha256)}`
        ],
        [
          'Tokenizer 与模板',
          artifact?.tokenizerAndTemplate?.tokenizer &&
          artifact?.tokenizerAndTemplate?.chatTemplate?.sha256
            ? 'pass'
            : 'unknown',
          safeText(artifact?.tokenizerAndTemplate?.tokenizer)
        ],
        [
          '完整输入复算',
          artifact?.input?.tokenPiecesReconstructInput === true ? 'pass' : 'fail',
          `${artifact?.input?.tokenCount ?? 0} tokens · ${artifact?.input?.byteLength ?? 0} bytes · ${artifact?.input?.tokenPiecesReconstructInput === true ? '逐 token 可重建' : '未提供重建证明'}`
        ],
        [
          '送入推理的 Token ID',
          artifact?.input?.sentTokenIdsEqualRecordedTokenIds === true ? 'pass' : 'unknown',
          artifact?.input?.sentTokenIdsEqualRecordedTokenIds === true
            ? '记录值与实际送入值一致'
            : '未证明记录值已送入本地推理'
        ],
        [
          '来源区间归属',
          sourceCount > 0 && unmappedCount === 0
            ? 'pass'
            : sourceCount > 0
              ? 'reference'
              : 'unknown',
          `${sourceCount} 个来源 · 完整 ${completeCount} · 部分 ${partialCount} · 未归属 ${unmappedCount}`
        ],
        ['MCP/Agent 输入边界', 'unknown', '本地产物包含来源文本，但不证明原生 MCP 派发或工具执行'],
        [
          '跨来源 token',
          tokens.some(
            (token) =>
              new Set(token.sources.map((source) => source.sourceId).filter(Boolean)).size > 1
          )
            ? 'pass'
            : 'unknown',
          '按 token 展开检查'
        ],
        [
          '上下文截断',
          artifact?.input?.truncation === 'none' ? 'pass' : 'fail',
          safeText(artifact?.input?.truncation)
        ],
        ['API 等价性', 'unknown', 'GGUF 路径不证明远程 API tokenizer/template 等价']
      ] as const)
    : ([
        ['GGUF 本地模型路径', 'unknown', '尚未导入本地运行产物'],
        [
          'Tokenizer 与模板',
          'reference',
          mapping
            ? `${mapping.tokenizerId} · revision ${mapping.revision.slice(0, 12)}`
            : '没有参考 tokenizer 映射'
        ],
        [
          '完整输入复算',
          'reference',
          mapping ? '当前报告只有 reference-only token 映射' : '未记录'
        ],
        ['送入推理的 Token ID', 'unknown', '需要 GGUF 运行产物确认'],
        [
          '来源区间归属',
          mapping ? 'reference' : 'unknown',
          mapping ? `${referenceTokens.length} 个参考 token` : '未记录'
        ],
        ['工具/MCP/子 Agent 块', 'unknown', '当前报告未提供可验证的完整 wire 输入'],
        ['跨来源 token', 'unknown', '需要 GGUF 运行产物确认'],
        ['上下文截断', 'unknown', '需要 GGUF 运行产物确认'],
        ['API 等价性', 'unknown', '线上等价性未验证']
      ] as const)

  const importArtifact = async (value: File) => {
    try {
      if (value.size > 16 * 1024 * 1024) throw new Error('N14 产物超过 16 MiB 限额')
      const parsed = JSON.parse(await value.text()) as LocalArtifact
      if (!parsed.schema?.startsWith('n14-local-inference-evidence/'))
        throw new Error('不是 N14 本地 GGUF 证据格式')
      if (parsed.input?.tokens && parsed.input.tokens.length > 100_000)
        throw new Error('token 数量超过展示上限')
      setArtifact(parsed)
      setEvidenceView('local')
      setSelectedToken(null)
      setError('')
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'N14 产物格式无效')
    } finally {
      if (file.current) file.current.value = ''
    }
  }
  const runScenario = async () => {
    setRunState('running')
    setRunMessage('正在启动本地 GGUF 验证…')
    setError('')
    try {
      const response = await fetch('/api/n14/run', {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-ncc-request': 'n14' },
        body: JSON.stringify({ scenario }),
        credentials: 'same-origin'
      })
      if (!response.ok)
        throw new Error(
          ((await response.json().catch(() => null)) as { error?: string } | null)?.error ??
            `N14 接口返回 ${response.status}`
        )
      const reader = response.body?.getReader()
      if (!reader) throw new Error('N14 接口没有返回运行流')
      const decoder = new TextDecoder()
      let buffer = ''
      let result: ScenarioResult | undefined
      for (;;) {
        const chunk = await reader.read()
        buffer += decoder.decode(chunk.value ?? new Uint8Array(), { stream: !chunk.done })
        const lines = buffer.split('\n')
        buffer = lines.pop() ?? ''
        for (const line of lines)
          if (line) {
            const event = JSON.parse(line) as {
              type: string
              result?: ScenarioResult
              message?: string
            }
            if (event.type === 'start') setRunMessage('已启动：正在执行 ' + scenario)
            if (event.type === 'error') throw new Error(event.message ?? 'N14 验证失败')
            if (event.type === 'result') result = event.result
          }
        if (chunk.done) break
      }
      if (!result) throw new Error('N14 接口没有返回场景结果')
      setScenarioResult(result)
      const next = result?.artifact
      if (next) {
        setArtifact(next)
        setEvidenceView('local')
        setSelectedToken(null)
      }
      setRunState('done')
      setRunMessage(
        result?.status === 'rejected'
          ? '运行完成：按预期拒绝超限输入'
          : '运行完成：已载入本次 GGUF 证据'
      )
    } catch (cause) {
      setRunState('error')
      setRunMessage(cause instanceof Error ? cause.message : 'N14 验证失败')
      setError(cause instanceof Error ? cause.message : 'N14 验证失败')
    }
  }
  return (
    <section className="n14-workbench" aria-label="N14 Token 来源验证工作台">
      <WorkbenchHero
        mode="tokens"
        className="n14-hero"
        paused={paused}
        eyebrow="TOKEN PROVENANCE / LOCAL EVIDENCE"
        title="Token 来源验证工作台"
        description="核对模型输入、词元字节范围和原始来源，逐项查看本地运行证据。"
      >
        <span className="pill">
          {local ? '已载入本地产物' : mapping ? '当前为参考映射' : '等待运行证据'}
        </span>
        <span>来源片段 → 模型输入 → 词元归属</span>
      </WorkbenchHero>
      <section className="n14-actions validation-runner panel" aria-label="本地词元验证">
        <div className="validation-runner-heading">
          <div>
            <span className="micro-label">LOCAL VERIFICATION</span>
            <h3>运行与导入</h3>
            <p>选择本机验证场景，或导入已有的 GGUF 运行产物。</p>
          </div>
          <span
            className={
              'pill ' + (runState === 'error' ? 'deny' : runState === 'done' ? 'allow' : '')
            }
          >
            {runState === 'running'
              ? '运行中'
              : runState === 'done'
                ? '本次已完成'
                : runState === 'error'
                  ? '运行失败'
                  : '尚未运行'}
          </span>
        </div>
        <div className="validation-controls">
          <label>
            <span>验证场景</span>
            <span className="glass-control">
              <select
                aria-label="N14 验证场景"
                value={scenario}
                disabled={runState === 'running'}
                onChange={(event) => setScenario(event.target.value as N14Scenario['id'])}
              >
                <option value="mcp-sources">多来源文本 + MCP 结果</option>
                <option value="document-ingress">DOCX 文档解析来源</option>
                <option value="context-overflow">上下文超限拒绝</option>
              </select>
            </span>
          </label>
          <button
            className="btn primary validation-start"
            disabled={runState === 'running'}
            onClick={() => void runScenario()}
          >
            <IconPlay size={14} />
            {runState === 'running' ? '验证运行中…' : '运行本地 GGUF 验证'}
          </button>
        </div>
        <div className="validation-utility">
          <input
            ref={file}
            hidden
            type="file"
            accept="application/json,.json"
            onChange={(event) => {
              const value = event.target.files?.[0]
              if (value) void importArtifact(value)
            }}
          />
          <button className="btn round" onClick={() => file.current?.click()}>
            <IconUpload size={14} />
            导入 GGUF 运行证据
          </button>
          <button
            className="btn round"
            onClick={() =>
              navigator.clipboard?.writeText(
                'python3 scripts/n14-local-inference.py --artifact .codex-work/n14/latest.json --sources .codex-work/n14/sources.json'
              )
            }
          >
            <IconCode size={14} />
            复制本地运行命令
          </button>
          <span>本机 GGUF · JSON 产物</span>
        </div>
      </section>
      {runMessage && runState !== 'error' && (
        <div className="notice" role="status">
          {runMessage}
        </div>
      )}
      {error && (
        <div className="notice error-message" role="alert">
          {error}
        </div>
      )}
      {localArtifact && (
        <PillTabs
          className="n14-evidence-switch"
          label="词元证据范围"
          layoutId="token-evidence-scope"
          active={evidenceView}
          onSelect={(view) => {
            setEvidenceView(view)
            setSelectedToken(null)
            setSourceFilter('')
          }}
          items={[
            { key: 'report', label: '归档参考映射' },
            { key: 'local', label: '本地运行证据' }
          ]}
        />
      )}
      {!local && (
        <section className="panel n14-archive-context" aria-label="归档参考映射范围">
          <h3>归档参考映射</h3>
          {archiveControls}
          {mappings.length ? (
            <label>
              模型请求
              <span className="glass-control">
                <select
                  aria-label="选择词元映射请求"
                  value={mapping?.nodeId ?? ''}
                  onChange={(e) => {
                    setMappingId(e.target.value)
                    setSelectedToken(null)
                    setSourceFilter('')
                  }}
                >
                  {mappings.map((m, index) => (
                    <option key={m.nodeId} value={m.nodeId}>
                      {nodesById.get(m.nodeId)
                        ? '#' + nodesById.get(m.nodeId)!.sequence
                        : '请求 ' + (index + 1)}{' '}
                      · {m.fields.length} 个字段
                    </option>
                  ))}
                </select>
              </span>
            </label>
          ) : (
            <p>此归档范围没有词元映射。可运行上方本地场景，或导入已有运行证据。</p>
          )}
        </section>
      )}
      <div className="n14-summary-grid">
        <article className="panel n14-route-card">
          <span className="micro-label">PATH</span>
          <strong>{local ? '真实本地 GGUF 推理路径' : '归档参考映射'}</strong>
          <p>
            {local ? safeText(artifact?.model?.file) : (mapping?.tokenizerId ?? '未记录词元映射')}
          </p>
          <span className={`pill ${local ? 'allow' : 'ask'}`}>
            {local ? 'LOCAL / EVIDENCE' : mapping ? 'REFERENCE ONLY' : 'NO EVIDENCE'}
          </span>
        </article>
        <article className="panel n14-route-card">
          <span className="micro-label">TOKEN COVERAGE</span>
          <strong>
            {local ? tokens.length.toLocaleString() : referenceTokens.length.toLocaleString()}
          </strong>
          <p>
            {local
              ? `完整 ${completeCount} · 部分 ${partialCount} · 未归属 ${unmappedCount}`
              : '当前报告中的参考映射 token'}
          </p>
        </article>
        <article className="panel n14-route-card">
          <span className="micro-label">SOURCE BLOCKS</span>
          <strong>{sourceCount}</strong>
          <p>{local ? 'GGUF 运行产物注册的来源' : '由 token 来源引用推导'}</p>
        </article>
        <article className="panel n14-route-card">
          <span className="micro-label">ONLINE EQUIVALENCE</span>
          <strong>未验证</strong>
          <p>GGUF 路径不代表远程 API 等价</p>
        </article>
      </div>
      <div className="n14-layout">
        <section className="panel n14-checks">
          <div className="source-title spread">
            <span>验证条目</span>
            <span className="muted">
              {checks.filter((check) => check[1] === 'pass').length} / {checks.length} 已通过
            </span>
          </div>
          {checks.map(([label, status, detail]) => (
            <Check key={label} label={label} status={status} detail={detail} />
          ))}
        </section>
        <section className="panel n14-evidence">
          <div className="source-title spread">
            <span>运行证据</span>
            <span className="pill">{local ? safeText(artifact?.outcome) : '未导入'}</span>
          </div>
          {local ? (
            <dl className="n14-facts">
              <dt>模型文件</dt>
              <dd>
                {safeText(artifact?.model?.file)} · {digest(artifact?.model?.sha256)}
              </dd>
              <dt>Tokenizer</dt>
              <dd>{safeText(artifact?.tokenizerAndTemplate?.tokenizer)}</dd>
              <dt>模板</dt>
              <dd>
                {safeText(artifact?.tokenizerAndTemplate?.chatTemplate?.id)} ·{' '}
                {digest(artifact?.tokenizerAndTemplate?.chatTemplate?.sha256)}
              </dd>
              <dt>输入摘要</dt>
              <dd>
                {digest(artifact?.input?.sha256)} · {artifact?.input?.byteLength ?? 0} bytes
              </dd>
              <dt>推理结果</dt>
              <dd>
                {artifact?.inference?.usage
                  ? `${artifact.inference.usage.prompt_tokens ?? 0} prompt · ${artifact.inference.usage.completion_tokens ?? 0} completion`
                  : safeText(artifact?.rejection?.reason)}
              </dd>
            </dl>
          ) : (
            <div className="n14-empty-state">
              <IconDoc size={30} />
              <strong>等待本地 GGUF 证据</strong>
              <p>
                运行 `scripts/n14-local-inference.py` 后导入 JSON
                产物。此页面本身不在浏览器内执行模型。
              </p>
            </div>
          )}
        </section>
      </div>
      {scenarioResult && local && (
        <section className="panel n14-run-detail">
          <div className="source-title spread">
            <span>本次场景验收</span>
            <span className="pill">
              {scenarioResult.status ?? '已完成'} · {scenarioResult.admission ?? '本地运行'}
            </span>
          </div>
          <div className="n14-run-checks">
            {scenarioResult.checks?.map((check) => (
              <Check key={check.label} {...check} />
            ))}
          </div>
          {scenarioResult.status === 'rejected' && (
            <div className="n14-rejection">
              <strong>拒绝证据</strong>
              <span>原因：{safeText(scenarioResult.artifact?.rejection?.reason)}</span>
              <span>
                实际 Token：
                {scenarioResult.artifact?.rejection?.tokenCount ??
                  scenarioResult.artifact?.input?.tokenCount ??
                  '未记录'}
              </span>
              <span>
                上下文上限：
                {scenarioResult.artifact?.rejection?.contextLimit ??
                  scenarioResult.artifact?.input?.contextLimit ??
                  '未记录'}
              </span>
              <span>
                是否启动推理：
                {String(scenarioResult.artifact?.rejection?.inferenceStarted ?? '未记录')}
              </span>
              <span>截断：{safeText(scenarioResult.artifact?.input?.truncation)}</span>
              {scenarioResult.error && <pre>{scenarioResult.error}</pre>}
            </div>
          )}
          {scenarioResult.evidence?.sources && (
            <div className="n14-source-lineage">
              <div className="source-title spread">
                <span>来源父子链</span>
                <span className="muted">{scenarioResult.evidence.sources.length} 个来源</span>
              </div>
              {scenarioResult.evidence.sources.map((source) => (
                <div className="n14-source-node" key={source.sourceId}>
                  <strong>{source.kind}</strong>
                  <code>{source.sourceId}</code>
                  <span>
                    父级：
                    {source.parentSources?.length
                      ? source.parentSources
                          .map(
                            (parent) =>
                              `${parent.kind} ${parent.locator ?? ''} · ${parent.sourceId}`
                          )
                          .join('；')
                      : source.parents?.length
                        ? source.parents.join(', ')
                        : '原始来源'}
                  </span>
                  <small>
                    {source.locator ?? '来源位置未记录'} · SHA-256 {digest(source.digest)}
                  </small>
                </div>
              ))}
            </div>
          )}
          {scenarioResult.evidence?.timeline && (
            <div className="n14-event-timeline">
              <div className="source-title">
                运行事件时间线 ·{' '}
                {scenarioResult.evidence.eventCount ?? scenarioResult.evidence.timeline.length} 条
              </div>
              {scenarioResult.evidence.timeline.map((event, index) => (
                <details key={`${event.spanId}-${index}`}>
                  <summary>
                    <time>{new Date(event.time).toLocaleTimeString()}</time>
                    <strong>{event.kind}</strong>
                    <code>{event.spanId}</code>
                  </summary>
                  <pre>
                    {JSON.stringify(event.details ?? { parentSpanId: event.parentSpanId }, null, 2)}
                  </pre>
                </details>
              ))}
            </div>
          )}
        </section>
      )}
      {local && (
        <section className="n14-full-text-grid">
          <details className="panel n14-text-viewer" open>
            <summary>模型实际输入与模板边界</summary>
            <p>这是本地 GGUF 场景记录的完整渲染输入；角色边界由其中的模板标记表示。</p>
            <pre>{artifact?.input?.renderedText ?? '产物未包含完整渲染输入'}</pre>
          </details>
          <details className="panel n14-text-viewer" open>
            <summary>
              {artifact?.outcome === 'rejected' ? '推理拒绝结果' : '模型实际 completion'}
            </summary>
            <p>
              {artifact?.inference?.usage
                ? `耗时 ${artifact.inference.elapsedMs ?? '未记录'} ms · ${artifact.inference.usage.prompt_tokens ?? 0} prompt / ${artifact.inference.usage.completion_tokens ?? 0} completion`
                : `该场景没有启动推理：${artifact?.rejection?.reason ?? '未记录'}`}
            </p>
            <pre>{artifact?.inference?.completion ?? '没有 completion'}</pre>
          </details>
          {!!artifact?.input?.sourceSpans?.length && (
            <details className="panel n14-text-viewer">
              <summary>来源片段与模板未归属区间</summary>
              <div className="n14-fragments">
                {artifact.input.sourceSpans.map((span, index) => (
                  <div key={`${span.sourceId}-${index}`}>
                    <strong>
                      {span.kind} · {span.role}
                    </strong>
                    <code>{span.sourceId}</code>
                    <span>
                      输入字节 {span.startByte}—{span.endByte}
                    </span>
                  </div>
                ))}
                {artifact.input.unmappedSpans?.map((span, index) => (
                  <div key={`unmapped-${index}`}>
                    <strong>未归属 · {span.reason}</strong>
                    <span>
                      输入字节 {span.startByte}—{span.endByte}
                    </span>
                  </div>
                ))}
              </div>
            </details>
          )}
        </section>
      )}
      <section className="panel n14-token-explorer">
        <div className="source-title spread">
          <span>Token / 来源映射</span>
          <span className="muted">{visibleTokens.length.toLocaleString()} 条可见</span>
        </div>
        <div className="n14-filter-row">
          <span className="glass-control">
            <input
              value={sourceFilter}
              onChange={(event) => setSourceFilter(event.target.value)}
              placeholder="按 source ID 或来源类型筛选"
              aria-label="token 来源筛选"
            />
          </span>
          <span className="mono muted">
            {local ? 'GGUF exact local trace' : 'local reference map'}
          </span>
        </div>
        <div className="n14-token-table-wrap">
          <table className="n14-token-table">
            <thead>
              <tr>
                <th>Token</th>
                <th>{local ? '输入字节' : '字段字节'}</th>
                <th>来源</th>
                <th>来源区间</th>
                <th>覆盖</th>
              </tr>
            </thead>
            <tbody>
              {visibleTokens.slice(0, 500).map((token) => (
                <tr
                  key={token.viewKey}
                  className={selectedToken === token.viewKey ? 'selected' : ''}
                  onClick={() => setSelectedToken(token.viewKey)}
                  tabIndex={0}
                  aria-selected={selectedToken === token.viewKey}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter' || event.key === ' ') {
                      event.preventDefault()
                      setSelectedToken(token.viewKey)
                    }
                  }}
                >
                  <td className="mono">
                    #{token.tokenIndex} · {token.tokenId}
                    {token.requestMessageIndex !== undefined && (
                      <small className="token-field-label">
                        消息 {token.requestMessageIndex + 1} · {token.fieldName}
                      </small>
                    )}
                  </td>
                  <td className="mono">
                    {token.fieldStartByte}—{token.fieldEndByte}
                  </td>
                  <td>
                    {token.sources.length ? (
                      token.sources.map((source, sourceIndex) => (
                        <span className="n14-source-chip" key={`${token.viewKey}:${sourceIndex}`}>
                          {source.kind} · {source.sourceId?.slice(0, 8) ?? '模板'}
                        </span>
                      ))
                    ) : (
                      <span className="muted">模板/未归属</span>
                    )}
                  </td>
                  <td className="mono">
                    {token.sources
                      .map((source) => `${source.sourceStartByte}—${source.sourceEndByte}`)
                      .join(' · ') || '—'}
                  </td>
                  <td>
                    <span
                      className={`pill ${token.sourceCoverage === 'complete' ? 'allow' : token.sourceCoverage === 'partial' ? 'ask' : token.sourceCoverage === 'unmapped' ? 'deny' : 'unknown'}`}
                    >
                      {token.sourceCoverage ?? '参考'}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {visibleTokens.length > 500 && (
            <p className="note">
              仅展开前 500 条；总量仍保留为 {visibleTokens.length.toLocaleString()} 条。
            </p>
          )}
        </div>
        {selected && (
          <div className="n14-selected-token">
            <strong>
              选中 token #{selected.tokenIndex} · {selected.tokenId}
            </strong>
            <span>
              {local
                ? '输入字节'
                : `消息 ${(selected.requestMessageIndex ?? 0) + 1} · ${selected.fieldName ?? 'content'} 字段字节`}{' '}
              {selected.fieldStartByte}—{selected.fieldEndByte}
            </span>
            <span>
              {selected.sources.length
                ? selected.sources
                    .map(
                      (source) =>
                        `${source.kind} / ${source.sourceId ?? '模板'} / ${source.sourceStartByte}—${source.sourceEndByte}`
                    )
                    .join('；')
                : '无外部来源归属'}
            </span>
          </div>
        )}
      </section>
    </section>
  )
}
