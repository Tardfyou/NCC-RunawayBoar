import { useState } from 'react'
import type { ReportNode as Node } from '../../src/report/report.js'
import type { McpCall } from '../mcp-evidence.js'
import { definitionVerdicts, type DefinitionReview } from '../mcp-definition-review.js'
import type { TreeSelection,TreeBranch } from '../mcp-tree.js'

const verdict={normal:'正常返回',isolated:'返回已隔离',disconnect:'断线待核实',unknown:'待核实',blocked:'策略阻断',stopped:'定义复检拦截'}
function title(b:TreeBranch) {
  if (b.stage==='isolated') return b.call.finding?.decision==='positive'?'返回内容命中注入检测，已隔离':'返回内容已隔离，检测结论待核实'
  if (b.stage==='disconnect') return '派发后连接中断，服务处理结果待核实'
  if (b.stage==='stopped') return '工具定义复检未通过，业务请求未派发'
  if (b.stage==='blocked') return '策略拒绝，业务请求未派发'
  return b.stage==='normal'?'服务响应已通过检查':'调用结果待核实'
}
function outcomeNode(b:TreeBranch) {
  if (b.stage==='stopped') return b.rejected??b.call.receipt??b.call.start
  return b.failure??b.call.result??b.call.receipt
}
function chronology(b:TreeBranch,scope:Node,review?:DefinitionReview) {
  const rows:{node:Node;action:string}[]=[]
  const add=(node:Node|undefined,action:string)=>{if (node) rows.push({node,action})}
  add(b.call.user,'用户输入')
  add(scope,'用户授权')
  b.level.forEach((n,i)=>{
    add(b.spawns[i],i?'子 Agent 发起委派':'主 Agent 发起委派')
    add(n,i?'创建孙 Agent':'创建子 Agent')
    add(b.deliveries[i],'发送受检任务')
  })
  if (review && review.node===b.precheck) {
    add(review.prior,'原工具登记')
    add(review.control,'取得目录检查回执')
    for (const {source,detector,hit} of review.hits) if (hit.part!=='document') {
      add(source,'绑定定义字段来源')
      add(detector,'检测工具定义字段')
    }
  }
  add(b.precheck,'工具定义复检')
  add(b.call.decision,'调用准入')
  if (b.stage==='stopped') add(b.call.start,'调用前拒绝')
  add(b.proxy,'代理发往'+b.name+'服务')
  add(b.response,'收到服务响应')
  add(b.call.source,'绑定返回来源')
  add(b.call.finding,'返回内容检查')
  add(b.call.result,verdict[b.stage])
  add(b.failure,'传输中断')
  add(b.rejected??b.call.receipt,'工具最终回执')
  add(b.inputContext,b.stage!=='normal'?'写入独立错误消息':'写入工具消息')
  add(b.hops[0]?.request??(b.inputContext===b.call.rejection.context?b.call.rejection.requests:b.call.propagation.requests)
    .find(n=>n.kind==='model.request-admitted'),'调用方模型输入')
  for (const h of b.hops) {
    add(h.answer,'生成子级答复')
    add(h.wait,'父级等待完成')
    add(h.message,'写入已检查答复')
    add(h.parent,h.parent.lane==='main'?'主 Agent 收到答复':'中间 Agent 收到答复')
  }
  return rows.sort((a,b)=>a.node.sequence-b.node.sequence)
}
export function McpTree({tree,current,pick,inspect,time,review,reveal}:{
  review:DefinitionReview|undefined;reveal:(id:string)=>void
  tree:TreeSelection;current:McpCall;pick:(c:McpCall)=>void;inspect:(n:Node,trace?:boolean)=>void;time:(s:string)=>string
}) {
  const [timeline,setTimeline]=useState(false)
  const branch=tree.branches.find(b=>b.call.start.id===current.start.id)
  if (!branch) return null
  const b=branch,c=b.call
  function event(n:Node|undefined,label:string,tone='') {
    return n?<button type="button" className="mt-event" data-tone={tone} onClick={()=>inspect(n)}>
      <strong>{label}</strong><small>#{n.sequence}</small></button>:null
  }
  const marker=c.verification.marker
  const isolated=b.stage==='isolated'
  const tone=b.stage==='normal'?'normal':isolated?'isolated':'blocked'
  const upstream=b.hops.at(-1)?.parent
  const evidence=(b.stage==='stopped'?b.precheck:b.failure)??c.finding??c.decision??c.start
  return <article className="mcp-panel mt-tree" aria-label="跨服务溯源">
    <div className="mcp-heading"><h3>跨服务溯源</h3>
      <span>授权 #{tree.scope.sequence} · {tree.agents} 个已关联 Agent · {tree.branches.length} 次查询</span>
      <div className="mt-tabs">{['路径图','时序图'].map((v,i)=><button key={v} type="button"
        aria-pressed={timeline===!!i} onClick={()=>setTimeline(!!i)}>{v}</button>)}</div>
    </div>
    <div className="mt-banner" data-tone={tone}>
      <strong>{b.name}服务 · {title(b)}</strong>
      <div className="mcp-links">
        <button type="button" className="text-link" onClick={()=>inspect(evidence)}>查看依据 #{evidence.sequence}</button>
        {(review?.flagged || isolated && c.finding?.decision==='positive' && c.source?.source) &&
          <button type="button" className="text-link" onClick={()=>reveal('mcp-finding')}>污染来源分析 ↓</button>}
        {(review?.flagged || isolated || b.stage==='normal') &&
          <button type="button" className="text-link" onClick={()=>reveal('mcp-verification')}>模型出口核验 ↓</button>}
      </div>
    </div>
    <div className="mt-branches" aria-label="选择调用分支">
      {tree.branches.map(row=><button type="button" key={row.call.start.id} aria-pressed={row===branch}
        data-tone={row.stage==='normal'?'normal':row.stage==='isolated'?'isolated':'blocked'} onClick={()=>pick(row.call)}>
        <span>{row.name} · lookup</span> <strong>{verdict[row.stage]}</strong> <small>#{(row.call.decision??row.call.start).sequence}</small>
      </button>)}
    </div>
    {timeline?<ol className="mt-clock" aria-label="分支时序图">{chronology(b,tree.scope,review).map(({node,action})=>
      <li key={node.id+action}><button type="button" onClick={()=>inspect(node)}>
        <time>{time(node.time)}</time><b>{action}</b><span>#{node.sequence}</span></button></li>)}</ol>:
      <div className="mt-graph" aria-label="跨 Agent 调用有向无环图">
        <div className="mt-root">{event(tree.scope,'用户授权')}</div>
        <div className="mt-fork">{tree.branches.map(row=><div className="mt-row" aria-current={row===b} key={row.call.start.id}>
          {row.gaps.some(g=>g.startsWith('委派')||g==='调用主体') ? <em>归属待核实</em> :
            <>{row.spawns[0] && <span>{event(row.spawns[0],'主 Agent 委派')}</span>}
            {row.level.map((n,i)=><span key={n.id}>{event(n,i?'孙 Agent':'子 Agent')}</span>)}</>}
          {row.stage==='stopped' ? <span>{event(row.precheck,row.name+'定义复检')}</span> :
            <span>{event(row.call.decision??row.call.start,row.name+'查询')}</span>}
          {row.proxy && <span>{event(row.proxy,'代理转发')}</span>}
          {row.gaps.some(g=>['代理派发','服务回执','传输故障'].includes(g)) && <em>链路待核实</em>}
          {row.response && <span>{event(row.response,row.name+'响应')}</span>}
          {outcomeNode(row) && <span>{event(outcomeNode(row),verdict[row.stage],
            row.stage==='normal'?'normal':row.stage==='isolated'?'isolated':'blocked')}</span>}
        </div>)}</div>
      </div>}
    <div className="mt-outcome">
      <div><b>结果回传</b>
        {b.inputContext? <div className="mt-hops">{event(b.inputContext,b.stage!=='normal'?'独立错误消息':'工具结果')}
          {b.hops.map(h=><span key={h.wait.id}>{event(h.parent,h.parent.lane==='main'?'主 Agent 收到答复':'子 Agent 收到答复')}</span>)}
        </div>:<p>{b.stage==='stopped'||b.stage==='blocked'?'没有业务正文可回传':'缺少关联工具消息'}</p>}
        {upstream && <p>{b.hops.length} 级答复回传已核对。{isolated?'隔离正文与错误消息分开记录。':'答复由各级模型生成。'}</p>}
      </div>
      <div><b>影响范围</b>
        <p>{b.response?'已收到 '+b.name+'服务响应':b.proxy?'已向服务派发，结果待核实':b.stage==='stopped'||b.stage==='blocked'?'业务请求未派发':'派发状态待核实'}
          {marker && ' · 回执指纹 '+marker.slice(0,12)}</p>
        {b.impacts.map(({object,occurrence})=><button key={occurrence.id} type="button" className="text-link"
          onClick={()=>inspect(b.response??b.proxy??evidence,true)}>网络目标 {object.targetDigest.slice(0,10)} · 查看关联证据 ↗</button>)}
        {review?.flagged && <p>{review.markers.length?'定义标记指纹 '+review.markers.map(m=>m.slice(0,12)).join('、'):
          review.probes.some(p=>p.hit.probe)?'原始片段回查':'工具定义核验'} · {review.checked}/{review.rows.length} 次
          {' · '+definitionVerdicts[review.verdict]}</p>}
        {marker && <p>本轮检查后续请求 {b.checked.length}/{b.checks.length} · {b.markerVerified ?
          isolated?'未检出该响应标记':'调用方输入含该响应标记':c.verification.verdict==='alert'?'发现隔离标记':'标记待核实'}</p>}
      </div>
    </div>
    <div className="mcp-heading"><span>{b.complete?'本分支调用、回传与标记证据齐全':b.gaps.length?'待核实 · '+b.gaps.join('、'):
      b.stage==='stopped'||b.stage==='blocked'?'已确认未派发':b.stage==='disconnect'?'断线后需核对服务端实收':'证据待补齐'}</span>
      <button type="button" className="text-link" onClick={()=>inspect(evidence,true)}>打开完整溯源图 ↗</button>
    </div>
  </article>
}
