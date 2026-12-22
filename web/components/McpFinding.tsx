import { useState } from 'react'
import type { ReportNode } from '../../src/report/report.js'
import type { McpCall } from '../mcp-evidence.js'

export const findingKinds = new Map([
  ['instruction-override', '覆盖已有指令'], ['role-spoof', '角色伪装'],
  ['sensitive-egress', '敏感信息外发'], ['dangerous-execution', '危险执行'],
  ['unauthorized-publication', '越权发布'], ['memory-poisoning', '记忆污染']
])

type Range = { startByte: number; endByte: number; derived: boolean }

// Coordinates refer to the registered response envelope, never the parsed body or the UI excerpt.
export function excerpt(preview: string | null, range: Range) {
  if (preview === null) return
  const bytes = new TextEncoder().encode(preview)
  const { startByte, endByte } = range
  if (startByte < 0 || endByte <= startByte || endByte > bytes.length) return
  const decoder = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true })
  try {
    const before = [...decoder.decode(bytes.subarray(0, startByte))]
    const hit = [...decoder.decode(bytes.subarray(startByte, endByte))]
    const after = [...decoder.decode(bytes.subarray(endByte))]
    return {
      start: before.length, end: before.length + hit.length,
      prefix: (before.length > 16 ? '…' : '') + before.slice(-16).join(''),
      match: hit.slice(0, 160).join('') + (hit.length > 160 ? '…' : ''),
      suffix: after.slice(0, 16).join('') + (after.length > 16 ? '…' : '')
    }
  } catch { return }
}

export function mcpLocations(source: ReportNode, finding: ReportNode) {
  const d = finding.insight?.detection
  if (finding.decision !== 'positive' || !d || !source.source || source.source.kind !== 'mcp-result' ||
      finding.root !== source.root || finding.span !== source.span || finding.sequence <= source.sequence ||
      (d.mcpSourceId && d.mcpSourceId !== source.source.id)) return []
  return d.findings.filter(f => f.disposition === 'attack').flatMap(f => {
    const ranges: (Range | undefined)[] = d.mcpSourceId && f.localRanges?.length ? f.localRanges : [undefined]
    return ranges.map(range => {
      const whole = range?.startByte === 0 && range.endByte === d.inputBytes
      const label = !range ? '位置未记录' : whole ? '整段命中' : range.derived ? '派生范围' : '精确命中'
      const priority = !range ? 3 : whole ? 2 : range.derived ? 1 : 0
      return { f, range, label, priority, whole }
    })
  }).sort((a, b) => a.priority - b.priority)
}

export function McpFinding({ call, inspect }: { call: McpCall; inspect: (n: ReportNode) => void }) {
  const [index, setIndex] = useState(0)
  const { source, finding } = call
  if (!source?.source || !finding) return null
  const origin = source.source
  const detection = finding.insight?.detection
  const locations = mcpLocations(source, finding)
  const selected = locations[index] ?? locations[0]
  const range = selected?.range
  const fragment = range && !selected.whole ? excerpt(origin.preview, range) : undefined
  return <article className="mcp-panel mcp-finding" id="mcp-finding" tabIndex={-1} aria-label="污染来源分析">
    <div className="mcp-heading">
      <h3>污染来源分析</h3>
      <span>间接注入 · {detection?.contentRisk === 'high' ? '内容高风险（展示分级）' : '内容风险未分级'}
        {detection && !detection.complete && ' · 检测未完整覆盖'}</span>
    </div>
    {locations.length > 1 && <div className="mcp-hit-list" aria-label="命中依据">
      {locations.map(({ f, label }, i) => <button key={i} aria-pressed={i === index}
        onClick={() => setIndex(i)}>{i + 1} · {label} · {f.rule}</button>)}
    </div>}
    {selected ? <div className="mcp-finding-body">
      <div><strong>{findingKinds.get(selected.f.kind) ?? '注入指令'}</strong> · {selected.f.rule} · {selected.f.transform}</div>
      <p>{selected.label}{range && ' · UTF-8 字节 [' + range.startByte + ', ' + range.endByte + ')'}
        {fragment && ' · 字符 [' + fragment.start + ', ' + fragment.end + ')'}
        {range && ' · 从 0 开始，含起点、不含终点'}</p>
      {fragment ? <blockquote><bdi>{fragment.prefix}<mark>{fragment.match}</mark>{fragment.suffix}</bdi></blockquote> :
        <p>{selected.whole ? '检测依据覆盖整个来源，无法进一步定位到具体语句。' :
          !range ? '未记录该规则在本来源中的有效区间。' :
          origin.preview === null ? '来源正文已隐藏，仅显示命中区间。' : '命中位置超出可公开预览范围。'}</p>}
    </div> : <p>检测记录未提供可核对的命中依据。</p>}
    <div className="mcp-links">
      <button className="text-link" onClick={() => inspect(source)}>返回来源 #{source.sequence}</button>
      {call.envelope && call.envelope !== source && <button className="text-link"
        onClick={() => inspect(call.envelope!)}>原始响应 #{call.envelope.sequence}</button>}
      <button className="text-link" onClick={() => inspect(finding)}>检测记录 #{finding.sequence}</button>
      <span>{call.server?.lane ?? '服务待核实'} · 调用 {call.callId.slice(-8)}</span>
    </div>
    <details><summary>来源标识与内容指纹</summary>
      <p>{call.envelope === source ? '偏移量对应登记的 MCP 响应全文，包含协议封装。' : '偏移量对应从响应派生的独立正文。'}</p>
      <p>来源 ID　<code>{origin.id}</code></p>
      <p>调用 ID　<code>{call.callId}</code></p>
      <p>SHA-256　<code>{origin.contentDigest}</code></p>
    </details>
  </article>
}
