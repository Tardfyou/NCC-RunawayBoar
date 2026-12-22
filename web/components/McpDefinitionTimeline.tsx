import { lookupService, serviceNames } from '../../src/core/native-mcp.js'
import type { ReportNode } from '../../src/report/report.js'
import { definitionReasons } from '../../src/report/mcp-definition.js'
import { definitionIssue, definitionLabel, phases, type Entry, type History } from '../mcp-definitions.js'

const changes = { initial:'初始定义', added:'新增工具', modified:'定义变化', unchanged:'版本一致', removed:'工具移除', unavailable:'未取得完整定义' }
const categories = { parameters:'参数', schema:'参数约束', description:'工具描述', metadata:'元数据' }
const tone = (node: ReportNode) => node.mcpDefinition?.reason === 'definition-flagged' ? 'blocked' :
  definitionIssue(node) ? 'isolated' : 'normal'
const field = (name: string) => name === 'document' ? '完整定义' : name === 'other' ? '其他字段（已隐藏）' : name
function tool({d,call}:Entry) {
  const service = lookupService(call?.tool)
  return d.lookup ? (service?serviceNames[service]+' · ':'')+'lookup' : d.tool ? '工具 '+d.tool.slice(0,8) : '服务目录'
}
const version = (v: string | null) => v ? v.slice(0,12) : '无'

export function McpDefinitionTimeline({ history, current:local, selected, time, pick, inspect, reveal }: {
  reveal: (id:string) => void
  history: History; current: Entry[]; selected: Entry | undefined
  time: (value: string) => string; pick: (node: ReportNode) => void; inspect: (node: ReportNode) => void
}) {
  const { records, byId } = history
  const link = (id: string | null, title: string) => {
    const n = id && byId.get(id)
    return n ? <button className="text-link" onClick={() => inspect(n)}>{title} #{n.sequence}</button> : null
  }
  const d = selected?.d
  return <article className="mcp-panel mcp-definition-panel" aria-label="MCP 工具定义变化">
    <div className="mcp-heading">
      <h3>工具定义与准入</h3>
      {records.length > 0 && <div className="mcp-picker"><label htmlFor="mcp-definition-history">定义历史</label>
        <span className="glass-control"><select id="mcp-definition-history" value={selected?.node.id ?? ''}
          onChange={event => { const n = byId.get(event.currentTarget.value); if (n) pick(n) }}>
          {!selected && <option value="">选择历史检查</option>}
          {records.map(r => <option key={r.node.id} value={r.node.id}>
            #{r.node.sequence} · {phases[r.d.phase]} · {definitionLabel(r.node)} · {tool(r)} · 任务 {r.node.root.slice(-8)} · {time(r.node.time)}
          </option>)}
        </select></span></div>}
    </div>
    {local.length > 0 && <div className="mcp-definition-layout">
      <div className="mcp-definition-list" aria-label="当前任务定义检查，最新在前">
        {local.map(r => <button type="button" key={r.node.id} aria-pressed={selected === r}
          data-tone={tone(r.node)} onClick={() => pick(r.node)}>
          <strong>#{r.node.sequence} · {phases[r.d.phase]} · {definitionLabel(r.node)}</strong>
          <span>{tool(r)} · {changes[r.d.change]} · {time(r.node.time)}</span>
        </button>)}
      </div>
      {selected && d ? <div className="mcp-definition-detail" data-tone={tone(selected.node)}>
        <div className="mcp-definition-verdict"><strong>{definitionReasons[d.reason]}</strong>
          <span>{phases[d.phase]} · {tool(selected)} · {selected.node.lane} · {selected.call?.parent?.kind==='agent.created'?'孙 Agent':{main:'主 Agent',child:'下级 Agent',unknown:'主体待核实'}[d.actor]}</span>
        </div>
        <dl className="mcp-definition-facts">
          <div><dt>业务请求 · tools/call</dt><dd>{selected.outcome.label}</dd></div>
          <div><dt>授权状态</dt><dd>{d.reason === 'registered' ? '已登记' : d.dispatch === 'pending' ? '版本复核通过' :
            d.dispatch === 'not-dispatched' ? d.change === 'unavailable' ? '本次复核失败' : '原授权失效' :
            d.phase === 'pre-call' || d.phase === 'post-approval' ? '非目标工具' : '未登记'}</dd></div>
          <div><dt>上次观察 → 本次 · {changes[d.change]}</dt><dd>{version(d.previousVersion)} → {d.version ? version(d.version) :
            d.change === 'removed' ? '已移除' : '未取得'}</dd></div>
          <div><dt>调用依据的登记版本</dt><dd>{version(d.boundVersion)}</dd></div>
        </dl>
        {!!d.changes.length && <div className="mcp-definition-evidence"><b>版本差异</b>
          <ul>{d.changes.map((c,i) => <li key={i}>{categories[c.category]} · {{added:'新增',removed:'删除',modified:'修改'}[c.kind]} <code>{field(c.field)}</code></li>)}</ul>
        </div>}
        {!!d.hits.length && <div className="mcp-definition-evidence"><b>命中字段与检测结果</b>
          <ul>{d.hits.map((h,i) => <li key={i}><code>{field(h.field)}</code> · {{document:'整份',key:'字段名',value:'字段值'}[h.part]} · {h.outcome === 'positive' ? '命中' : '未知'} {link(h.source,'来源')}</li>)}</ul>
        </div>}
        {d.truncated && <small>仅展示部分字段，其余保存在私有证据库。</small>}
        <div className="mcp-definition-actions">
          {link(selected.node.id,'本次检查')}{link(d.bound,'原登记')}{d.previous !== d.bound && link(d.previous,'上次观察')}
          {link(d.control,'控制请求证据')}{link(selected.outcome.receipt?.id ?? null,'执行证据')}
        </div>
        {d.reason==='definition-flagged' && <div className="mcp-links">
          <button type="button" className="text-link" onClick={()=>reveal('mcp-finding')}>污染来源分析 ↓</button>
          <button type="button" className="text-link" onClick={()=>reveal('mcp-propagation')}>内容传播关系 ↓</button>
          <button type="button" className="text-link" onClick={()=>reveal('mcp-verification')}>模型出口核验 ↓</button>
        </div>}
      </div> : <p className="muted">当前调用没有可关联的定义检查。选择左侧记录可单独查看。</p>}
    </div>}
    {!local.length && <p className="muted">当前任务没有可展示的定义检查。旧报告或缺失记录无法证明定义安全。</p>}
  </article>
}
