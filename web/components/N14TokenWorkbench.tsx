import { useMemo, useRef, useState } from 'react'
import type { ReportToken, ReportTokenMapping, SecurityReport } from '../../src/report/report.js'

type LocalToken = ReportToken & { sourceCoverage?: 'complete' | 'partial' | 'unmapped'; unmapped?: { startByte: number; endByte: number; reason: string }[] }
type LocalArtifact = {
  schema?: string
  outcome?: 'completed' | 'rejected'
  provider?: string
  model?: { repo?: string; revision?: string; file?: string; sha256?: string; quantization?: string; runtime?: string }
  tokenizerAndTemplate?: { source?: string; tokenizer?: string; chatTemplate?: { id?: string; sha256?: string; rendering?: string }; binding?: string }
  input?: { sha256?: string; byteLength?: number; tokenCount?: number; contextLimit?: number; truncation?: string; tokenPiecesReconstructInput?: boolean; sentTokenIdsEqualRecordedTokenIds?: boolean; tokens?: LocalToken[]; sourceSpans?: { sourceId: string; kind: string; role: string; startByte: number; endByte: number }[]; unmappedSpans?: { startByte: number; endByte: number; reason: string }[] }
  inference?: { usage?: { prompt_tokens?: number; completion_tokens?: number; total_tokens?: number }; elapsedMs?: number }
  rejection?: { reason?: string; tokenCount?: number; contextLimit?: number; inferenceStarted?: boolean }
  limitations?: string[]
}

const statusLabel: Record<string, string> = { pass: '已通过', reference: '参考映射', unknown: '未验证', fail: '失败', na: '不适用' }
const statusClass = (status: string) => status === 'pass' ? 'n14-pass' : status === 'fail' ? 'n14-fail' : status === 'reference' ? 'n14-reference' : 'n14-unknown'
const safeText = (value: unknown, fallback = '未记录') => typeof value === 'string' && value ? value : fallback
const digest = (value: string | undefined) => value ? value.slice(0, 16) + '…' : '未记录'

function Check({ label, status, detail }: { label: string; status: string; detail: string }) {
  return <div className="n14-check"><span className={`n14-status ${statusClass(status)}`} /> <span><strong>{label}</strong><small>{detail}</small></span><b className={statusClass(status)}>{statusLabel[status] ?? status}</b></div>
}

function mappingTokens(mapping: ReportTokenMapping | undefined): LocalToken[] {
  return mapping?.fields.flatMap((field) => field.tokens) ?? []
}

export function N14TokenWorkbench({ report }: { report: SecurityReport }) {
  const file = useRef<HTMLInputElement>(null)
  const [artifact, setArtifact] = useState<LocalArtifact | null>(null)
  const [error, setError] = useState('')
  const [selectedToken, setSelectedToken] = useState<number | null>(null)
  const [sourceFilter, setSourceFilter] = useState('')
  const mapping = report.tokenMappings[0]
  const referenceTokens = mappingTokens(mapping)
  const tokens = artifact?.input?.tokens ?? referenceTokens
  const local = !!artifact
  const sourceCount = artifact?.input?.sourceSpans?.length ?? new Set(referenceTokens.flatMap((token) => token.sources.map((source) => source.sourceId).filter(Boolean))).size
  const completeCount = artifact ? tokens.filter((token) => token.sourceCoverage === 'complete').length : 0
  const partialCount = artifact ? tokens.filter((token) => token.sourceCoverage === 'partial').length : 0
  const unmappedCount = artifact ? tokens.filter((token) => token.sourceCoverage === 'unmapped' || !token.sources.length).length : 0
  const selected = tokens.find((token) => token.tokenIndex === selectedToken) ?? null
  const visibleTokens = useMemo(() => tokens.filter((token) => !sourceFilter || token.sources.some((source) => source.sourceId === sourceFilter || source.kind.includes(sourceFilter))), [tokens, sourceFilter])
  const checks = local ? [
    ['GGUF 本地模型路径', artifact?.outcome === 'completed' ? 'pass' : 'fail', safeText(artifact?.provider)],
    ['模型文件绑定', artifact?.model?.sha256 ? 'pass' : 'unknown', `${safeText(artifact?.model?.file)} · SHA-256 ${digest(artifact?.model?.sha256)}`],
    ['Tokenizer 与模板', artifact?.tokenizerAndTemplate?.tokenizer && artifact?.tokenizerAndTemplate?.chatTemplate?.sha256 ? 'pass' : 'unknown', safeText(artifact?.tokenizerAndTemplate?.tokenizer)],
    ['完整输入复算', artifact?.input?.tokenPiecesReconstructInput === true ? 'pass' : 'fail', `${artifact?.input?.tokenCount ?? 0} tokens · ${artifact?.input?.byteLength ?? 0} bytes · ${artifact?.input?.tokenPiecesReconstructInput === true ? '逐 token 可重建' : '未提供重建证明'}`],
    ['送入推理的 Token ID', artifact?.input?.sentTokenIdsEqualRecordedTokenIds === true ? 'pass' : 'unknown', artifact?.input?.sentTokenIdsEqualRecordedTokenIds === true ? '记录值与实际送入值一致' : '未证明记录值已送入本地推理'],
    ['来源区间归属', sourceCount > 0 && unmappedCount === 0 ? 'pass' : sourceCount > 0 ? 'reference' : 'unknown', `${sourceCount} 个来源 · 完整 ${completeCount} · 部分 ${partialCount} · 未归属 ${unmappedCount}`],
    ['MCP/Agent 输入边界', 'unknown', '本地产物包含来源文本，但不证明原生 MCP 派发或工具执行'],
    ['跨来源 token', tokens.some((token) => new Set(token.sources.map((source) => source.sourceId).filter(Boolean)).size > 1) ? 'pass' : 'unknown', '按 token 展开检查'],
    ['上下文截断', artifact?.input?.truncation === 'none' ? 'pass' : 'fail', safeText(artifact?.input?.truncation)],
    ['API 等价性', 'unknown', 'GGUF 路径不证明远程 API tokenizer/template 等价']
  ] as const : [
    ['GGUF 本地模型路径', 'unknown', '尚未导入本地运行产物'],
    ['Tokenizer 与模板', 'reference', mapping ? `${mapping.tokenizerId} · revision ${mapping.revision.slice(0, 12)}` : '没有参考 tokenizer 映射'],
    ['完整输入复算', 'reference', mapping ? '当前报告只有 reference-only token 映射' : '未记录'],
    ['送入推理的 Token ID', 'unknown', '需要 GGUF 运行产物确认'],
    ['来源区间归属', mapping ? 'reference' : 'unknown', mapping ? `${referenceTokens.length} 个参考 token` : '未记录'],
    ['工具/MCP/子 Agent 块', 'unknown', '当前报告未提供可验证的完整 wire 输入'],
    ['跨来源 token', 'unknown', '需要 GGUF 运行产物确认'],
    ['上下文截断', 'unknown', '需要 GGUF 运行产物确认'],
    ['API 等价性', 'unknown', '线上等价性未验证']
  ] as const

  const importArtifact = async (value: File) => {
    try {
      if (value.size > 16 * 1024 * 1024) throw new Error('N14 产物超过 16 MiB 限额')
      const parsed = JSON.parse(await value.text()) as LocalArtifact
      if (!parsed.schema?.startsWith('n14-local-inference-evidence/')) throw new Error('不是 N14 本地 GGUF 证据格式')
      if (parsed.input?.tokens && parsed.input.tokens.length > 100_000) throw new Error('token 数量超过展示上限')
      setArtifact(parsed); setSelectedToken(null); setError('')
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'N14 产物格式无效') }
    finally { if (file.current) file.current.value = '' }
  }
  return <section className="n14-workbench" aria-label="N14 Token 来源验证工作台">
    <div className="n14-hero panel">
      <div>
        <span className="micro-label">N14 / TOKEN PROVENANCE</span>
        <h2>Token 来源验证工作台</h2>
        <p>把模型输入、token、原始来源和复算证据放在同一条可核验链路上。</p>
      </div>
      <div className="n14-actions">
        <input ref={file} hidden type="file" accept="application/json,.json" onChange={(event) => { const value = event.target.files?.[0]; if (value) void importArtifact(value) }} />
        <button className="btn primary round" onClick={() => file.current?.click()}>导入 GGUF 运行证据</button>
        <button className="btn round" onClick={() => navigator.clipboard?.writeText('python3 scripts/n14-local-inference.py --artifact .codex-work/n14/latest.json --sources .codex-work/n14/sources.json')}>复制本地运行命令</button>
      </div>
    </div>
    {error && <div className="notice error-message" role="alert">{error}</div>}
    <div className="n14-summary-grid">
      <article className="panel n14-route-card"><span className="micro-label">PATH</span><strong>{local ? '真实本地 GGUF 推理路径' : '当前报告路径'}</strong><p>{local ? safeText(artifact?.model?.file) : report.model?.model ?? '未记录模型'}</p><span className={`pill ${local ? 'allow' : 'ask'}`}>{local ? 'LOCAL / EVIDENCE' : mapping ? 'REFERENCE ONLY' : 'NO EVIDENCE'}</span></article>
      <article className="panel n14-route-card"><span className="micro-label">TOKEN COVERAGE</span><strong>{local ? tokens.length.toLocaleString() : referenceTokens.length.toLocaleString()}</strong><p>{local ? `完整 ${completeCount} · 部分 ${partialCount} · 未归属 ${unmappedCount}` : '当前报告中的参考映射 token'}</p></article>
      <article className="panel n14-route-card"><span className="micro-label">SOURCE BLOCKS</span><strong>{sourceCount}</strong><p>{local ? 'GGUF 运行产物注册的来源' : '由 token 来源引用推导'}</p></article>
      <article className="panel n14-route-card"><span className="micro-label">ONLINE EQUIVALENCE</span><strong>未验证</strong><p>GGUF 路径不代表远程 API 等价</p></article>
    </div>
    <div className="n14-layout">
      <section className="panel n14-checks"><div className="source-title spread"><span>验证条目</span><span className="muted">{checks.filter((check) => check[1] === 'pass').length} / {checks.length} 已通过</span></div>{checks.map(([label, status, detail]) => <Check key={label} label={label} status={status} detail={detail} />)}</section>
      <section className="panel n14-evidence"><div className="source-title spread"><span>运行证据</span><span className="pill">{local ? safeText(artifact?.outcome) : '未导入'}</span></div>{local ? <dl className="n14-facts"><dt>模型文件</dt><dd>{safeText(artifact?.model?.file)} · {digest(artifact?.model?.sha256)}</dd><dt>Tokenizer</dt><dd>{safeText(artifact?.tokenizerAndTemplate?.tokenizer)}</dd><dt>模板</dt><dd>{safeText(artifact?.tokenizerAndTemplate?.chatTemplate?.id)} · {digest(artifact?.tokenizerAndTemplate?.chatTemplate?.sha256)}</dd><dt>输入摘要</dt><dd>{digest(artifact?.input?.sha256)} · {artifact?.input?.byteLength ?? 0} bytes</dd><dt>推理结果</dt><dd>{artifact?.inference?.usage ? `${artifact.inference.usage.prompt_tokens ?? 0} prompt · ${artifact.inference.usage.completion_tokens ?? 0} completion` : safeText(artifact?.rejection?.reason)}</dd></dl> : <div className="n14-empty-state"><strong>等待本地 GGUF 证据</strong><p>运行 `scripts/n14-local-inference.py` 后导入 JSON 产物。此页面本身不在浏览器内执行模型。</p></div>}</section>
    </div>
    <section className="panel n14-token-explorer"><div className="source-title spread"><span>Token / 来源映射</span><span className="muted">{visibleTokens.length.toLocaleString()} 条可见</span></div><div className="n14-filter-row"><input value={sourceFilter} onChange={(event) => setSourceFilter(event.target.value)} placeholder="按 source ID 或来源类型筛选" aria-label="token 来源筛选" /><span className="mono muted">{local ? 'GGUF exact local trace' : 'local reference map'}</span></div><div className="n14-token-table-wrap"><table className="n14-token-table"><thead><tr><th>Token</th><th>请求字节</th><th>来源</th><th>来源区间</th><th>覆盖</th></tr></thead><tbody>{visibleTokens.slice(0, 500).map((token) => <tr key={token.tokenIndex} className={selectedToken === token.tokenIndex ? 'selected' : ''} onClick={() => setSelectedToken(token.tokenIndex)}><td className="mono">#{token.tokenIndex} · {token.tokenId}</td><td className="mono">{token.fieldStartByte}—{token.fieldEndByte}</td><td>{token.sources.length ? token.sources.map((source) => <span className="n14-source-chip" key={`${token.tokenIndex}-${source.sourceId}`}>{source.kind} · {source.sourceId?.slice(0, 8) ?? '模板'}</span>) : <span className="muted">模板/未归属</span>}</td><td className="mono">{token.sources.map((source) => `${source.sourceStartByte}—${source.sourceEndByte}`).join(' · ') || '—'}</td><td><span className={`pill ${token.sourceCoverage === 'complete' ? 'allow' : token.sourceCoverage === 'partial' ? 'ask' : token.sourceCoverage === 'unmapped' ? 'deny' : 'unknown'}`}>{token.sourceCoverage ?? '参考'}</span></td></tr>)}</tbody></table>{visibleTokens.length > 500 && <p className="note">仅展开前 500 条；总量仍保留为 {visibleTokens.length.toLocaleString()} 条。</p>}</div>{selected && <div className="n14-selected-token"><strong>选中 token #{selected.tokenIndex} · {selected.tokenId}</strong><span>请求字节 {selected.fieldStartByte}—{selected.fieldEndByte}</span><span>{selected.sources.length ? selected.sources.map((source) => `${source.kind} / ${source.sourceId ?? '模板'} / ${source.sourceStartByte}—${source.sourceEndByte}`).join('；') : '无外部来源归属'}</span></div>}</section>
  </section>
}
