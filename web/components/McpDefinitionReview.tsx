import { useState } from 'react'
import type { ReportNode as Node } from '../../src/report/report.js'
import { definitionReasons } from '../../src/report/mcp-definition.js'
import { definitionVerdicts, type DefinitionReview } from '../mcp-definition-review.js'
import { phases } from '../mcp-definitions.js'
import { IconBolt, IconCode, IconDoc, IconPlug, IconSearch, IconUser } from '../vendor/aihot/icons.js'
import { findingKinds } from './McpFinding.js'

type Props = {
  review: DefinitionReview
  inspect: (node:Node,trace?:boolean)=>void
  actor: string
  reveal: (id:string)=>void
}
type Hit = DefinitionReview['hits'][number]
const field = ({hit}:Hit) => hit.part==='document'?'完整定义':hit.field==='other'?'其他字段（名称隐藏）':hit.field
const part = ({hit}:Hit) => hit.part==='document'?'整份定义':hit.part==='key'?'字段名':'字段值'
const channel = { system:'系统提示', messages:'消息', tools:'工具定义' }
function verdictTone(r: DefinitionReview) {
  if (r.verdict==='alert') return 'blocked'
  return r.verdict==='clear' || r.verdict==='fragment-only' ? 'normal' : 'isolated'
}

export function DefinitionRequestDetail({review:r,node}:{review:DefinitionReview;node:Node}) {
  if (r.context===node) return <><dt>上下文</dt><dd>定义准入拒绝后的独立错误消息</dd></>
  const row=r.rows.find(row=>row.request===node)
  if (!row || !r.flagged) return null
  return <>
    <dt>定义检查</dt><dd>#{r.node.sequence} · {phases[r.d.phase]}</dd>
    <dt>关联关系</dt><dd>{row.relation}</dd>
    <dt>定义出口核验</dt><dd>{row.present?'检出相同内容':row.checked?'未检出':'未完整核验'}</dd>
    <dt>核验对象</dt><dd>{r.markers.length?'原始命中片段与定义标记':'原始命中片段'}
      {r.markers.map(m=><span key={m}> · 指纹 {m.slice(0,12)}</span>)}</dd>
    {row.checked && <><dt>核验范围</dt><dd>系统提示、消息、工具定义</dd></>}
    {!!row.fragments.length && <><dt>片段出现位置</dt><dd>{row.fragments.map(k=>channel[k]).join('、')}</dd></>}
    {!!row.matched.length && <><dt>标记出现位置</dt><dd>{row.matched.map(k=>channel[k]).join('、')}</dd></>}
  </>
}
function evidence(inspect:Props['inspect']) {
  return (node:Node|undefined,title:string) => node &&
    <button type="button" className="text-link" onClick={()=>inspect(node)}>{title} #{node.sequence}</button>
}

function DefinitionFinding({review:r,inspect}:Pick<Props,'review'|'inspect'>) {
  const [index,setIndex]=useState(0)
  const active=r.hits[index]??r.hits[0]
  const link=evidence(inspect)
  return <article id="mcp-finding" className="mcp-panel mcp-finding" tabIndex={-1} aria-label="污染来源分析">
    <div className="mcp-heading"><h3>污染来源分析</h3><span>工具定义 · {r.d.lookup?'lookup':'服务目录'} · {phases[r.d.phase]}</span></div>
    {active ? <>
      <div className="mcp-hit-list" aria-label="命中依据">
        {r.hits.map((h,i)=><button type="button" key={i} aria-pressed={h===active} onClick={()=>setIndex(i)}>
          {field(h)} · {h.hit.outcome==='positive'?'命中':'待核实'} {h.source && '#'+h.source.sequence}
        </button>)}
      </div>
      <div className="mcp-finding-body">
        <strong>{part(active)} · {field(active)}</strong>
        {active.findings.map((f,i)=><div key={i}>
          <div>{findingKinds.get(f.kind)??'注入指令'} · {f.rule} · {f.transform}</div>
          {f.localRanges?.length ? f.localRanges.map((range,j)=><p key={j}>
            {range.derived?'派生范围':range.startByte===0 && range.endByte===active.scans?.inputBytes?'整段命中':'精确命中'}
            {' · UTF-8 字节 ['+range.startByte+', '+range.endByte+')'}
            {range.startChar!==undefined && range.endChar!==undefined &&
              ' · 字符 ['+range.startChar+', '+range.endChar+')'}
          </p>) : <p>未保存可核实的命中区间。</p>}
        </div>)}
        {!active.findings.length && <p>缺少可关联的规则和定位记录。</p>}
        <p>位置相对于所选{part(active)}，从 0 开始，含起点、不含终点。工具定义原文已隐藏。</p>
        {r.d.truncated && <p>当前仅展示部分命中字段。</p>}
      </div>
      <div className="mcp-links">
        {link(active.source,'定义来源')}{link(active.detector,'检测记录')}{link(r.node,'定义检查')}{link(r.control,'目录响应')}
      </div>
      {active.source?.source && <details><summary>来源标识与内容指纹</summary>
        <p>来源 ID　<code>{active.source.source.id}</code></p>
        <p>SHA-256　<code>{active.source.source.contentDigest}</code></p>
      </details>}
    </> : <p>存在定义隔离记录，缺少可公开的字段定位证据。</p>}
  </article>
}

function DefinitionVerification({review:r,inspect}:Pick<Props,'review'|'inspect'>) {
  const link=evidence(inspect)
  return <article className="mcp-panel mcp-verification" id="mcp-verification" tabIndex={-1} aria-label="模型出口核验">
    <div className="mcp-heading" data-tone={verdictTone(r)}><h3>模型出口核验</h3>
      <strong>{r.flagged?definitionVerdicts[r.verdict]:'无定义污染命中，未执行污染片段核验'}</strong></div>
    {r.flagged && <>
      <p>{r.markers.length ? '定义标记指纹 '+r.markers.map(m=>m.slice(0,12)).join('、')+' · 同时核对原始命中片段'
        : r.probes.some(p=>p.hit.probe)?'原始片段回查 · 本轮没有独立定义标记':'缺少可核验的原始片段或快照'}
        {' · 定义检查后已核对 '+r.checked+'/'+r.rows.length+' 次请求'}</p>
      {!r.rows.length && <p>本轮未观察到定义检查之后的模型请求，无法验证出口。</p>}
      {r.verdict==='incomplete' && <p>部分字段、请求快照或错误消息关联证据不完整，不能判定核验通过。</p>}
      {r.rows.map(row=><div key={row.request.id} className="mcp-check">
        {link(row.request,row.request.kind==='model.request-admitted'?'准入':'拒绝')}
        <span>{row.relation}</span>
        <b data-tone={row.present?'blocked':row.checked?'normal':'isolated'}>
          {row.present?'检出相同内容':row.checked?'未检出':'未完整核验'}</b>
        <span>
          {row.matched.length>0 && '标记 · '+row.matched.map(k=>channel[k]).join('、')+' '}
          {row.fragments.length>0 && '原片段 · '+row.fragments.map(k=>channel[k]).join('、')}
          {!row.present && row.checked && '系统提示、消息、工具定义'}
        </span>
      </div>)}
      <p>核验范围为本轮授权中定义检查后的本地请求快照。精确匹配不能识别语义改写，也无法确认远端接收情况。</p>
    </>}
  </article>
}

export function McpDefinitionReview({review:r,inspect,actor,reveal}:Props) {
  const {node,call,d,flagged,confirmed,requested,context,outcome}=r
  const link=evidence(inspect)
  const hit=r.hits[0]
  const anchor=call?.decision??call?.start??node
  const why=flagged?'工具定义隔离':'定义准入未通过'
  const conclusion=confirmed?'业务请求未派发':!requested?'本次检查未请求业务调用':'业务派发待核实'
  const propagation=context?'独立错误消息':!requested?'未请求业务调用':confirmed?'拒绝回执已记录':'执行回执待核实'
  const tone=flagged?'blocked':'isolated'
  function step(event:Node|undefined,title:string,detail:string,Icon:typeof IconUser,warning=false) {
    return event && <button type="button" className="mcp-step" data-tone={warning?tone:undefined}
      onClick={()=>event===hit?.detector && flagged?reveal('mcp-finding'):inspect(event)}>
      <i><Icon /></i><span><strong>{title}</strong><small>{detail}</small></span><b>#{event.sequence}</b>
    </button>
  }
  return <>
    <article className="mcp-panel mcp-summary" aria-label="定义准入结论">
      <div className="mcp-heading"><h3>{actor} · {why} · #{anchor.sequence}</h3>
        <span>{conclusion}</span></div>
      <div className="mcp-summary-grid">
        <button type="button" data-tone={tone} onClick={()=>flagged?reveal('mcp-finding'):inspect(node)}>
          <span>工具定义与检测</span><strong>{flagged?'定义污染':definitionReasons[d.reason]}</strong>
          <small>{hit?field(hit)+' · ':''}{phases[d.phase]} #{node.sequence}</small>
        </button>
        <button type="button" data-tone="isolated" onClick={()=>reveal('mcp-propagation')}>
          <span>处置与传播</span><strong>{propagation}</strong>
          <small>{context?'消息 #'+context.sequence:conclusion}{r.hops.length>0 && ' · '+r.hops.length+' 级答复回传'}</small>
        </button>
        <button type="button" data-tone={verdictTone(r)} onClick={()=>reveal('mcp-verification')}>
          <span>本地模型出口核验</span><strong>{flagged?definitionVerdicts[r.verdict]:'无污染片段可核验'}</strong>
          <small>{flagged ? '已检查 '+r.checked+'/'+r.rows.length+' 次 · '+(r.markers.length?'定义标记与原始片段':
            r.probes.some(p=>p.hit.probe)?'原始片段回查':'未取得可核验片段') : '仅检查定义准入'}</small>
        </button>
      </div>
    </article>
    <div className="mcp-layout">
      <article className="mcp-panel">
        <div className="mcp-heading"><h3>调用路径</h3><span>定义检查 · {node.lane}</span></div>
        <div className="mcp-path" aria-label="MCP 定义检查路径">
          {step(call?.child,actor,'执行者',IconUser)}
          {step(r.prior,'工具登记','原授权版本',IconCode)}
          {step(r.control,'目录检查','tools/list',IconPlug)}
          {step(hit?.source,'定义来源',hit?field(hit):'',IconDoc)}
          {step(hit?.detector,'字段检测',hit?.hit.outcome==='positive'?'命中注入':'待核实',IconSearch,true)}
          {step(node,phases[d.phase],flagged?'定义隔离':'准入未通过',IconCode,true)}
          {step(outcome.receipt,'执行证据',confirmed?'未派发':'待核实',IconBolt,true)}
        </div>
        <div className="mcp-links">{link(r.scope,'本轮授权')}{link(r.prior,'原登记')}
          <button type="button" className="text-link" onClick={()=>inspect(node,true)}>查看任务全图 ↗</button>
        </div>
      </article>
      <aside className="mcp-panel mcp-verdict" id="mcp-decision" data-tone={tone}>
        <div className="mcp-heading"><h3>防护研判</h3><strong>{why}</strong></div>
        <p>{definitionReasons[d.reason]}</p>
        <dl>
          <div><dt>停止位置</dt><dd>{phases[d.phase]}</dd></div>
          <div><dt>实际影响</dt><dd>{conclusion}</dd></div>
          <div><dt>业务响应</dt><dd>{confirmed || !requested?'无':'待核实'}</dd></div>
        </dl>
        <div className="mcp-links">{link(node,'准入依据')}{link(outcome.receipt,'执行证据')}</div>
      </aside>
    </div>
    {flagged && <DefinitionFinding key={node.id} review={r} inspect={inspect}/>}
    <article className="mcp-panel mcp-propagation" id="mcp-propagation" tabIndex={-1} aria-label="内容传播关系">
      <div className="mcp-heading"><h3>内容传播关系</h3><strong>{propagation}</strong></div>
      <p>{!requested?'此次定义检查没有关联的业务调用或回执。':context?
        '准入拒绝后，dsh 收到独立错误消息。下方按消息和模型请求的实际关联展示回传。':
        '缺少可关联的独立错误消息，无法确认错误如何进入后续上下文。'}</p>
      <div className="mcp-propagation-grid">
        <div><b>定义与检测</b>{link(hit?.source,'定义来源')}{link(hit?.detector,'检测记录')}{link(node,'定义检查')}</div>
        {requested && <div><b>处置与上下文</b>{link(outcome.receipt,'执行证据')}{link(r.rejection?.receipt,'拒绝回执')}
          {link(context,'独立错误消息')}</div>}
        {requested && <div><b>关联模型请求与答复回传</b>
          {r.rows.filter(row=>row.linked).map(row=>link(row.request,'引用错误消息'))}
          {r.hops.map(h=>link(h.parent,h.parent.lane==='main'?'主 Agent 收到答复':'子 Agent 收到答复'))}
          {!r.rows.some(row=>row.linked) && '暂无可核实的关联请求'}
        </div>}
      </div>
    </article>
    <DefinitionVerification review={r} inspect={inspect}/>
  </>
}
