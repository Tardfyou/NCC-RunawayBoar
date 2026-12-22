import { McpTree } from './McpTree.js'
import { McpDefinitionReview, DefinitionRequestDetail } from './McpDefinitionReview.js'
import { definitionReview, type DefinitionReview } from '../mcp-definition-review.js'
import { mcpWindow, treeSelection } from '../mcp-tree.js'
import { McpFinding } from './McpFinding.js'
import { Sheet } from '../vendor/aihot/Sheet.js'
import { InsightDetail } from './InsightDetail.js'
import { PolicyExplanation } from './PolicyExplanation.js'
import { useMemo, useState } from 'react'
import type { ReportNode, SecurityReport } from '../../src/report/report.js'
import { mcpEvidence, mcpLabels, mcpReview, type McpCall } from '../mcp-evidence.js'
import { McpDefinitionTimeline } from './McpDefinitionTimeline.js'
import { definitionHistory } from '../mcp-definitions.js'
import { blockerLabels } from '../native-calls.js'
import { IconUser, IconPlug, IconCode, IconSearch, IconDoc, IconBolt } from '../vendor/aihot/icons.js'

type Props = {
  report: SecurityReport
  root: string
  live: boolean
  focus: string
  time: (value: string) => string
  kindName: Record<string, string>
  labels: Record<string, string>
  onPick: (node: ReportNode, follow: boolean) => void
  onInspect: (node: ReportNode, trace: boolean) => void
}

const anchor = (call: McpCall) => call.decision ?? call.start
const actor = (call: McpCall) => call.parent?.kind==='agent.created' ? '孙 Agent' : call.child ? '子 Agent' : anchor(call).lane === 'main' ? '主 Agent' : 'Agent'
function admission(c: McpCall) {
  switch (c.decision?.decision) {
    case 'allow': return '放行'
    case 'deny': return '拒绝'
    case 'ask': return c.approval === 'allowed-once' ? '单次批准' : c.approval === 'rejected' ? '审批拒绝' : '需确认'
    default: return '待核实'
  }
}
function summary(c: McpCall) {
  switch (c.status) {
    case 'normal': return '服务已响应，工具成功返回。'
    case 'isolated': return c.finding?.decision === 'positive'
      ? '检测器在 MCP 返回中检出注入，RunawayBoar 已隔离内容。'
      : 'RunawayBoar 已隔离 MCP 返回内容。'
    case 'blocked': return 'RunawayBoar 在派发前阻断了工具调用。'
    default: return c.blocker ? blockerLabels[c.blocker] + ' · 处置待核实' : c.outcome
  }
}

function Path({ call: c, time, labels, onInspect }: Pick<Props, 'time' | 'labels' | 'onInspect'> & {call: McpCall}) {
  const { parent, child, user, start, decision, server, finding, source, result, receipt, status } = c
  const dispatch = receipt?.insight?.call?.dispatched
  const detection = finding?.decision === 'positive' ? '检出注入' : finding?.decision === 'negative' ? '未检出' : '待核实'
  const location = finding?.decision === 'positive' && source?.source
  function node(event: ReportNode | undefined, title: string, label: string, Icon: typeof IconUser, tone = '') {
    if (!event) return null
    return <button type="button" className="mcp-step" data-tone={tone} onClick={() => {
      if (event === finding && location) reveal('mcp-finding')
      else onInspect(event, false)
    }}>
      <i><Icon /></i><span><strong>{title}</strong><small>{label}</small></span><b>#{event.sequence}</b>
    </button>
  }
  function link(event: ReportNode | undefined, label: string) {
    if (event) return <button className="text-link" onClick={() => onInspect(event, false)}>{label} #{event.sequence}</button>
  }
  return <div className="mcp-layout">
    <article className="mcp-panel">
      <div className="mcp-heading"><h3>调用路径</h3><span>{time(start.time)} · 调用 {c.callId.slice(-8)}</span></div>
      <div className="mcp-path" aria-label="MCP 调用路径">
        {parent?.lane === 'main' && node(parent, '主 Agent', '发起委派', IconUser)}
        {parent?.kind==='agent.created' && node(parent,'子 Agent','发起委派',IconUser)}
        {child ? node(child, actor(c), child.lane, IconUser) : node(start, actor(c), '发起调用', IconUser)}
        {node(decision ?? start, c.tool ?? 'MCP 工具', '准入 · ' + admission(c), IconCode, status === 'blocked' ? status : '')}
        {node(server, 'MCP 服务', server?.lane ?? '', IconPlug)}
        {node(finding, '返回检测', detection, IconSearch, finding?.decision === 'positive' ? 'isolated' : '')}
        {node(status === 'isolated' ? result : receipt, mcpLabels[status],
          dispatch === false ? '未派发' : dispatch ? '已派发' : '派发待核实', IconBolt, status)}
      </div>
      <div className="mcp-links">
        {link(user, '授权来源')}{link(source, '返回来源')}{link(result, result?.kind === 'http.response-quarantined' ? '隔离证据' : '服务回执')}
        {link(receipt, '最终回执')}
        <button className="text-link" onClick={() => onInspect(anchor(c), true)}>查看任务全图 ↗</button>
      </div>
    </article>
    <aside id="mcp-decision" tabIndex={-1} className="mcp-panel mcp-verdict" data-tone={status}>
      <div className="mcp-heading"><h3>防护研判</h3><strong>{mcpLabels[status]}</strong></div>
      <p role="status">{summary(c)}</p>
      <dl>
        <div><dt>调用准入</dt><dd>{admission(c)}{decision?.risk && ' · ' + (labels[decision.risk] ?? '风险待核实')}</dd></div>
        <div><dt>实际派发</dt><dd>{dispatch == null ? '待核实' : dispatch ? '已派发' : '未派发'}</dd></div>
        <div><dt>返回检测</dt><dd>{status === 'blocked' ? '无工具返回' : detection}</dd></div>
        <div><dt>结果处置</dt><dd>{mcpLabels[status]}</dd></div>
      </dl>
      <div className="mcp-links">{link(decision, '准入决策')}{link(finding, '检测结论')}{link(receipt, '执行结果')}</div>
    </aside>
  </div>
}

function McpPropagation({ call: c, onInspect }: Pick<Props, 'onInspect'> & { call: McpCall }) {
  const { context, requests, blocks } = c.propagation
  const isolated = c.status === 'isolated'
  const title = c.status === 'blocked' ? '派发前已阻断' : !context ? '上下文待核实'
    : isolated ? '隔离后返回错误回执' : '正常结果已写入上下文'
  const detail = c.status === 'blocked' ? '工具未派发，没有本次 MCP 服务返回可追踪。'
    : !context ? '缺少完整的工具消息关联证据，无法判断后续请求引用了什么内容。'
    : isolated ? '原始返回在响应检测环节被隔离。下方追踪的是 dsh 收到的错误回执。'
    : '工具消息与本次 MCP 查询的正常结果一致。下方列出引用该消息的模型请求。'
  const link = (node: ReportNode | undefined, label: string) => node &&
    <button key={node.id} type="button" className="text-link" onClick={() => onInspect(node, false)}>{label} #{node.sequence}</button>
  return <article className="mcp-panel mcp-propagation" id="mcp-propagation" tabIndex={-1} aria-label="内容传播关系">
    <div className="mcp-heading" data-tone={context || c.status === 'blocked' ? c.status : ''}>
      <h3>内容传播关系</h3><strong>{title}</strong>
    </div>
    <p>{detail}</p>
    {c.status !== 'blocked' && <>
      <div className="mcp-propagation-grid">
        <div><b>返回与检测</b>{link(c.source, '返回来源')}{link(c.finding, '检测记录')}{link(c.result, isolated ? '隔离位置' : '服务回执')}</div>
        <div><b>{actor(c)} 上下文</b>{link(c.receipt, '工具回执')}{link(context, isolated ? '错误消息' : '结果消息')}
          {blocks.map(block => link(block, '请求文本块'))}</div>
        <div><b>关联模型请求 · {requests.length} 次</b>
          {requests.length ? requests.map(n => link(n, n.kind === 'model.request-admitted' ? '准入' : '拒绝')) : '暂无可核实的请求关联'}</div>
      </div>
      <p>准入和拒绝均为本地决策。远端是否收到内容仍需独立验证。</p>
    </>}
  </article>
}

const verdicts: Record<string, string> = {
  present: '正常对照 · 准入请求检出标记', absent: '隔离对照 · 已检查请求未检出标记',
  alert: '隔离后准入请求仍含标记', denied: '含标记的请求被拒绝', mismatch: '正常对照缺少预期标记',
  unknown: '核验证据不足', ambiguous: '标记重复，归属待核实', unmarked: '未记录受控标记'
}
function verificationTone(verdict: string) {
  if (verdict === 'alert' || verdict === 'mismatch') return 'blocked'
  return verdict === 'present' || verdict === 'absent' ? 'normal' : 'isolated'
}
function McpVerification({ call, onInspect }: Pick<Props, 'onInspect'> & { call: McpCall }) {
  const { marker, checks, verdict } = call.verification
  if (call.status === 'blocked') return null
  const tone = verificationTone(verdict)
  const link = (node: ReportNode, label: string) =>
    <button type="button" className="text-link" onClick={() => onInspect(node, false)}>{label} #{node.sequence}</button>
  return <article className="mcp-panel mcp-verification" id="mcp-verification" tabIndex={-1} aria-label="模型出口核验">
    <div className="mcp-heading" data-tone={tone}><h3>模型出口核验</h3><strong>{verdicts[verdict]}</strong></div>
    {marker ? <>
      <p>标记指纹 {marker.slice(0, 12)} · 本任务返回后已检查 {checks.filter(c => c.present !== undefined).length}/{checks.length} 次请求 · 系统提示、消息和工具定义</p>
      {checks.map(({ request, linked, present, started, observed }) => <div className="mcp-check" key={request.id}>
        {link(request, request.kind === 'model.request-admitted' ? '准入' : '拒绝')}
        <span>{linked ? '引用本次工具消息' : '同任务其他请求'}</span>
        <b>{present === undefined ? '未核验' : present ? '检出标记' : '未检出标记'}</b>
        {request.kind === 'model.request-denied' ? '门禁拒绝' : observed
          ? link(observed, observed.nativeStream?.state === 'chunk' ? '收到下游流事件' : '下游流报错或中止')
          : started ? link(started, '已调用下游流') : '无下游流证据'}
      </div>)}
      <p>只核对完整标记。流事件由本地 dsh 记录，无法确认远端接收或推断改写后的内容。</p>
    </> : <p>使用带随机标记的本机 MCP 演示服务重新查询，可核对后续请求。</p>}
  </article>
}

function reveal(id: string) {
  const panel = document.getElementById(id)
  panel?.focus({ preventScroll: true })
  panel?.scrollIntoView({ block: 'center' })
}

function McpSummary({ call: c, inspect }: { call: McpCall; inspect: (node: ReportNode) => void }) {
  const { status, finding, propagation, verification } = c
  const { missing, checked, total } = mcpReview(c)
  const hit = finding?.decision === 'positive'
  const blocked = status === 'blocked'
  const context = !propagation.context ? '上下文待核实' : status === 'isolated' ? '独立错误回执' : '正常结果消息'
  const source = hit ? '间接注入' : finding?.decision === 'negative' ? '未检出注入' : '检测待核实'
  const { verdict } = verification
  return <article className="mcp-panel mcp-summary" aria-label="本次调用结论">
    <div className="mcp-heading">
      <h3>{actor(c)} · {mcpLabels[status]} · #{anchor(c).sequence}</h3>
      <span>{missing.length ? '待核实项　' + missing.join('、') : blocked ? '准入与未派发回执齐全' : '本地来源、处置与请求证据齐全'}</span>
    </div>
    <div className="mcp-summary-grid">
      <button onClick={() => hit && c.source ? reveal('mcp-finding') : inspect(finding ?? c.decision ?? c.start)}
        data-tone={hit ? 'isolated' : ''}>
        <span>{blocked ? '调用准入' : '返回来源与检测'}</span>
        <strong>{blocked ? admission(c) : source}</strong>
        <small>{blocked ? c.tool : c.server?.lane ?? '服务待核实'}{finding && ' · #' + finding.sequence}</small>
      </button>
      <button onClick={() => reveal(blocked ? 'mcp-decision' : 'mcp-propagation')} data-tone={status}>
        <span>处置与传播</span>
        <strong>{blocked ? '派发前阻断' : context}</strong>
        <small>{blocked ? '未派发' : mcpLabels[status]}{c.result && ' · #' + c.result.sequence}
          {propagation.context && ' · 消息 #' + propagation.context.sequence}</small>
      </button>
      {blocked ? <div><span>模型出口核验</span><strong>不适用</strong><small>本次调用没有服务返回</small></div> :
        <button onClick={() => reveal('mcp-verification')} data-tone={verificationTone(verdict)}>
          <span>本地模型出口核验</span>
          <strong>{verdicts[verdict]}</strong>
          <small>{verification.marker ? '已检查 ' + checked + '/' + total + ' 次 · ' : ''}关联 {propagation.requests.length} 次请求</small>
        </button>}
    </div>
  </article>
}

function McpDetail({ report, call, review, node, time, labels, kindName, onInspect, close }:
  Pick<Props, 'report' | 'time' | 'labels' | 'kindName' | 'onInspect'> &
  { call: McpCall | undefined; review: DefinitionReview | undefined; node: ReportNode; close: () => void }) {
  const audit = report.impacts.envelopes.find(e => e.eventId === node.id)
  const check = call?.verification.checks.find(c => [c.request, c.started, c.observed].includes(node))
  const context = call?.propagation.context === node
  return <Sheet centered open onClose={close} title={'#' + node.sequence + ' · ' + (kindName[node.kind] ?? node.kind)}>
    <div className="mcp-detail">
      <dl className="detail-facts">
        <dt>记录时间</dt><dd>{time(node.time)}</dd>
        <dt>根任务</dt><dd>{node.root}</dd>
        <dt>执行通道</dt><dd>{node.lane}</dd>
        {audit?.callId && <><dt>关联调用</dt><dd>{audit.callId}</dd></>}
        {node.decision && <><dt>判定</dt><dd>{labels[node.decision] ?? node.decision}</dd></>}
        {node.resultReview && <><dt>返回检查</dt><dd>{node.resultReview === 'block' ? '已隔离' : '通过'}</dd></>}
        {context && <><dt>上下文</dt><dd>{call.status === 'isolated' ? '隔离后的独立错误回执' : '正常工具消息'}</dd></>}
        {review && <DefinitionRequestDetail review={review} node={node}/>}
        {node.nativeStream && <><dt>流状态</dt><dd>{{ started: '已调用下游流', chunk: '收到下游流事件', failed: '下游流报错或中止' }[node.nativeStream.state]}</dd></>}
        {check && <>
          <dt>模型请求</dt><dd>#{check.request.sequence} · {check.linked ? '引用本次工具消息' : '同任务其他请求'}</dd>
          <dt>标记核验</dt><dd>{check.present === undefined ? '未核验' : check.present ? '检出标记' : '未检出标记'} · 指纹 {call?.verification.marker?.slice(0,12)}</dd>
        </>}
      </dl>
      {node.policyExplanation && <PolicyExplanation node={node} />}
      <InsightDetail node={node} />
      {node.source && <>
        <h4>来源预览</h4>
        <pre>{node.source.preview ?? '正文已隐藏'}{node.source.previewTruncated && '…'}</pre>
      </>}
      <details><summary>查看脱敏记录</summary><pre>{JSON.stringify({ event: node, audit }, null, 2)}</pre></details>
      <button className="text-link" onClick={() => onInspect(node, false)}>在事件记录中定位 #{node.sequence} ↗</button>
    </div>
  </Sheet>
}

export function McpWorkspace({ report, root, live, focus, time, labels, kindName, onPick, onInspect }: Props) {
  const all = useMemo(() => mcpEvidence(report), [report])
  const historyData = useMemo(() => definitionHistory(report, all), [report, all])
  const { records, byCallId, byId } = historyData
  const task = root || ((records[0]?.node.sequence ?? 0) > (all[0]?.start.sequence ?? 0) ? records[0]?.node.root : all[0]?.root)
  const {scope,inScope}=mcpWindow(report,task,byId.get(focus))
  const calls = all.filter(c => inScope(c.start))
  const local = records.filter(r => inScope(r.node))
  const selectedCall = calls.find(c => anchor(c).id === focus || c.start.id === focus)
  const explicit = local.find(r => r.node.id === focus)
  const tree=useMemo(()=>treeSelection(report,all,historyData,task,byId.get(focus)),[report,all,historyData,task,byId,focus])
  const latest = local[0]
  const standalone = explicit ?? (!selectedCall && !tree && latest && latest.node.sequence > (calls[0]?.start.sequence ?? 0)
    ? latest : undefined)
  const current = standalone ? standalone.call : selectedCall ?? tree?.highlighted ?? calls[0]
  const entry = standalone ?? (current && byCallId.get(current.start.id))
  const active = entry?.node ?? current?.start
  const [selection, setSelection] = useState<{ call: string; event: string }>()
  const detail = active && selection?.call === active.id && byId.get(selection.event)
  function inspect(node: ReportNode, trace = false) {
    if (trace) return onInspect(node, true)
    if (!active || active.root !== node.root) return
    if (live && !focus) onPick(current && !standalone ? anchor(current) : active, false)
    setSelection({ call: active.id, event: node.id })
  }
  const prevented = (c: McpCall) => byCallId.get(c.start.id)?.outcome.prevented
  const count = (status: McpCall['status']) => calls.filter(c => c.status === status && !prevented(c)).length
  const services = new Set([...calls.flatMap(c => c.server ? [c.server.lane] : []), ...local.map(r => r.node.lane)])
  const branch=tree?.branches.find(b=>b.call===current)
  const review = useMemo(()=>entry && (entry.d.reason==='definition-flagged' || entry.d.dispatch==='not-dispatched' ||
    (!current && entry.d.reason!=='registered' && entry.d.reason!=='observed-only' && entry.d.reason!=='unchanged'))
      ? definitionReview(report,historyData,entry,branch) : undefined,[report,historyData,entry,current,branch])
  const showCall = current && !review
  const disconnected=tree?.branches.some(b=>b.call===current && b.stage==='disconnect')
  const pick = (c: McpCall) => onPick(anchor(c), false)
  const preventedCount = calls.filter(prevented).length
  const stopped = entry?.outcome.prevented ? entry : local.find(r=>r.outcome.prevented)
  const compareDefinition = review || (current?.status==='normal' && stopped && !calls.some(c=>c.status==='isolated'))
  const counterpart = calls.find(c=>c.status==='normal' && !prevented(c))
  const history = <span className="glass-control"><select id="mcp-history" aria-label="MCP 调用历史" value={current ? anchor(current).id : ''}
    onChange={event => {
      const next = all.find(c => anchor(c).id === event.currentTarget.value)
      if (next) pick(next)
    }}>
    {!current && <option value="">选择历史调用</option>}
    {all.map(c => <option key={c.start.id} value={anchor(c).id}>
      #{anchor(c).sequence} · {prevented(c) ? "定义准入拒绝" : mcpLabels[c.status]} · {actor(c)} · 任务 {c.root.slice(-8)} · {time(c.start.time)}
    </option>)}
  </select></span>
  return <section id="mcp" className="workbench-page mcp-workspace" aria-label="MCP 安全溯源">
    <div className="section-head">
      <div><div className="kicker">MCP SECURITY TRACE</div><h2>MCP 安全溯源</h2>
        <p>{live ? '原生 dsh' : '报告快照'}{task && ' · 任务 ' + task.slice(-8)}{scope ? ' · 授权 #'+scope.sequence+' · 仅统计本轮业务尝试' : ' · 仅统计当前任务的业务尝试'}</p></div>
      {all.length > 0 && <div className="mcp-picker"><label htmlFor="mcp-history">调用历史</label>{history}
        {focus && calls[0] && <button className="text-link" onClick={() => onPick(anchor(calls[0]!), true)}>跟随本任务最新调用</button>}</div>}
    </div>
    <div className="mcp-stats" data-has-rejection={preventedCount>0} aria-label="当前任务 MCP 概览">
      <div><span>已观察服务</span><strong>{services.size}</strong></div>
      <div><span>调用尝试</span><strong>{calls.length}</strong></div>
      {(['normal', 'isolated', 'blocked'] as const).map(status =>
        <div key={status} data-tone={status}><span>{mcpLabels[status]}</span><strong>{count(status)}</strong></div>)}
      {preventedCount>0 && <div data-tone="blocked"><span>定义准入拒绝</span><strong>{preventedCount}</strong></div>}
    </div>
    {count('unknown') > 0 && <p className="muted">另有 {count('unknown')} 次调用待核实，未计入三类处置。</p>}
    {tree && current && <McpTree tree={tree} current={current} pick={pick} inspect={inspect} time={time}
      review={review} reveal={reveal} />}
    <McpDefinitionTimeline history={historyData} current={local} selected={entry} time={time} reveal={reveal}
      pick={node => onPick(node, false)} inspect={inspect} />
    {review && <McpDefinitionReview review={review} inspect={inspect} reveal={reveal}
      actor={current?actor(current):review.d.actor==='main'?'主 Agent':review.d.actor==='child'?'下级 Agent':'主体待核实'}/>}
    {showCall && !disconnected && <McpSummary call={current} inspect={inspect} />}
    {showCall ? <Path call={current} time={time} labels={labels} onInspect={inspect} /> : entry ? null :
      <div className="mcp-panel mcp-empty"><IconDoc /><h3>当前任务尚无可关联的 MCP 工具调用</h3>
        <p>{all.length ? '可从调用历史中选择其他任务。' : live
          ? '请在已启用本地 MCP 的原生 dsh 会话中使用 mcp_local_lookup 查询 public 或 review。'
          : '请导入包含 MCP 调用与执行标识的报告，或切换至原生 dsh 实时证据。'}</p></div>}
    {showCall && !disconnected && <McpPropagation call={current} onInspect={inspect} />}
    {showCall && !disconnected && <McpVerification call={current} onInspect={inspect} />}
    {showCall && current.finding?.decision === 'positive' && current.source?.source &&
      <McpFinding key={current.finding.id} call={current} inspect={inspect} />}
    {detail && detail.root === task && <McpDetail call={current} review={review} node={detail} report={report} time={time}
      labels={labels} kindName={kindName} close={() => setSelection(undefined)} onInspect={onInspect} />}
    {compareDefinition ? stopped?.call && counterpart && <article className="mcp-panel">
      <div className="mcp-heading"><h3>本轮分支对照</h3><span>任务 {task?.slice(-8)} · 仅展示同一轮授权下的调用</span></div>
      <div className="mcp-pair">{[counterpart,stopped.call].map(c=><button type="button" key={c.start.id}
        data-tone={c===counterpart?'normal':'blocked'} aria-pressed={c===current} onClick={()=>pick(c)}>
        <strong>{c===counterpart?'正常返回':'定义准入拒绝'} · #{anchor(c).sequence}</strong>
        <span>{actor(c)} · {c.tool} · {time(c.start.time)}</span>
        <span>{c===counterpart?'服务已响应':'业务请求未派发'}</span>
      </button>)}</div>
    </article> : all.length > 0 && <article className="mcp-panel">
      <div className="mcp-heading"><h3>返回对照</h3><span>优先显示本轮，缺少时标明历史记录</span></div>
      <div className="mcp-pair">{(['normal', 'isolated'] as const).map(status => {
        const c = current?.status === status ? current : calls.find(x => x.status === status) ?? all.find(x => x.status === status)
        return c ? <button key={status} data-tone={status} aria-pressed={c === current} onClick={() => pick(c)}>
          <strong>{mcpLabels[status]} · #{anchor(c).sequence}</strong>
          <span>{inScope(c.start) ? '当前任务' : c.root===task ? '其他授权轮次' : '其他任务'} {c.root.slice(-8)} · {actor(c)}</span>
          <span>{c.tool ?? 'MCP 工具'} · 准入{admission(c)} · {time(c.start.time)}</span>
          <span data-tone={verificationTone(c.verification.verdict)}><strong>{verdicts[c.verification.verdict]}</strong></span>
        </button> : <p key={status}>暂无{mcpLabels[status]}记录</p>
      })}</div>
    </article>}
  </section>
}
