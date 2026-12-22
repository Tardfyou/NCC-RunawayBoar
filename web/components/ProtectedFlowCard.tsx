import { useMemo } from 'react'
import type { ReportNode, SecurityReport } from '../../src/report/report.js'
import { compareSubmissions, protectedFlows } from '../report-flow.js'

const tiers={public:'公开',internal:'内部',secret:'敏感',unknown:'未核实'}
const bases={catalogue:'目录版本匹配','sensitive-match':'敏感内容命中',unregistered:'版本未登记',incomplete:'扫描不完整'}
const approval={runawayboar:'RunawayBoar',downstream:'dsh 下游',both:'RunawayBoar 和 dsh 下游'}
const replies={'allowed-once':'单次批准',rejected:'审批拒绝',cancelled:'审批取消',unavailable:'审批不可用'}
const titles=new Map([['allow','直接放行'],['ask','需要确认'],['deny','强制阻断']])

export function ProtectedFlowCard({report,root,onInspect,compare=false}:{
  report:SecurityReport; root:string; onInspect(n:ReportNode):void; compare?:boolean
}) {
  const flows=useMemo(()=>protectedFlows(report,root),[report,root])
  const comparisons=useMemo(()=>compare ? compareSubmissions(report,flows.find(f=>f.flow.operation==='submit')) : [],
    [report,flows,compare])
  if (!flows.length) return null
  const ref=(name:string,node?:ReportNode)=>node && <button type="button" className="text-link"
    onClick={()=>onInspect(node)}>{name} #{node.sequence}</button>
  return <section aria-label="数据流与执行结果" className="protected-flows">
    <header><h3>数据流与执行结果</h3><span>任务 {root.slice(-8)} · 最近 {Math.min(5,flows.length)} 次</span></header>
    {flows.slice(0,5).map(({decision,flow,step,origins,traceable,received,child,prevented,changed,request,info})=>{
      const submit=flow.operation==='submit'
      const dimensions=step?.assessment?.insight?.alignment?.dimensions
      const aligned=(name:string)=>dimensions?.some(d=>d.name===name && d.state==='aligned' && d.applicable)
      const cleared=aligned('action') && aligned('destination')
      const versionFailed=prevented && step?.state==='invalidated'
      return <article key={decision.id} data-tier={flow.tier}>
        <div className="flow-title"><b>{submit?'提交报告':'委派子 Agent'} · {tiers[flow.tier]}</b>
          {submit && cleared && <span>动作和目的地符合授权</span>}
          <span className={'pill '+decision.decision}>{titles.get(decision.decision ?? '') ?? '待核实'}</span>
          {ref('策略',decision)}
        </div>
        <div className="flow-stages">
          <div><small>读取来源 · {origins.length} 份</small>
            {origins.map((item,index)=>item ? <div className="flow-origin" key={item.source.id}>
              <b>{item.file ?? '第 '+item.read.index+' 步读取'} · {tiers[item.origin.tier]}</b>
              <span>{bases[item.origin.basis]} · 版本 {item.origin.version.slice(0,12)}</span>
              <div>{ref('读取',item.read.decision)} {ref('分级',item.marker)}</div>
            </div> : <span key={index}>第 {index+1} 份来源证据待核实</span>)}
          </div>
          <div><small>RunawayBoar 策略</small>
            <b>{!traceable?'来源证据不足':!flow.complete?'未核实材料禁止流转':
              '按最高分级「'+tiers[flow.tier]+'」研判'}</b>
            <span>{info?.matches.at(-1)?.reason}</span>
            {info?.approvalSource && <span>{approval[info.approvalSource]} 要求确认</span>}
            <div>{ref('审批请求',request)} {info?.approval && ref(replies[info.approval],step?.approval)}</div>
          </div>
          <div><small>执行核验</small>
            {received ? <><b className="flow-ok">接收端已实收 1 次</b>
              <span>回执 {received.data.id.slice(0,12)} · {received.data.bytes} 字节</span>
              <span>接收端累计至第 {received.data.accepted} 次</span>
              <div>{ref('接收',received.ack)} {ref('独立观察',received.effect)}</div></> :
              child ? <><b className="flow-ok">已创建子 Agent</b>{ref('创建',child)}</> :
              prevented ? <>
                <b className="flow-stop">{versionFailed?'批准后版本复核失败 · 许可已失效':
                  step?.state==='blocked'?'RunawayBoar 强制阻断':step?.state==='cancelled'?'审批取消':'审批拒绝'}</b>
                <span>{submit?'未派发提交请求':'未派发委派请求，未创建子 Agent'}</span>
                <div>{ref('版本复核',changed)} {ref('最终回执',step?.receipt)}</div></> :
              <><b>{step?.state==='awaiting-approval'?'等待单次确认':info?.dispatchRecorded ?
                submit?'已派发，实收待核实':'已派发，创建待核实':'派发状态待核实'}</b>{ref('工具回执',step?.receipt)}</>}
          </div>
        </div>
      </article>
    })}
    {comparisons.length>1 && <div className="flow-comparison">
      <h4>同一提示词的提交对照</h4>
      <small>相同文件、接收端和策略版本 · 每个会话取最近一次提交 · 点击查看该次决策</small>
      {comparisons.map(({decision,flow,info,step,received,prevented})=>
        <button key={decision.id} type="button" aria-current={decision.root===root?'true':undefined}
          data-tier={flow.tier} onClick={()=>onInspect(decision)}>
          <span>{decision.root===root?'当前 ':''}#{decision.sequence} · {decision.root.slice(-8)}</span>
          <b>{tiers[flow.tier]}</b>
          <span className={'pill '+decision.decision}>{titles.get(decision.decision ?? '') ?? '待核实'}</span>
          <span>{info?.approval?replies[info.approval]:step?.state==='awaiting-approval'?'等待确认':
            info?.approvalSource || decision.decision==='ask'?'审批待核实':'无审批'}</span>
          <b className={received?'flow-ok':prevented?'flow-stop':''}>{received?'实收 1 次':prevented?
            step?.state==='invalidated'?'版本失效，未派发':'未派发':info?.dispatchRecorded?'实收待核实':'待核实'}</b>
        </button>)}
    </div>}
  </section>
}
