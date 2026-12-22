import { lookupService, serviceNames } from '../src/core/native-mcp.js'
import type { ReportNode as Node, SecurityReport } from '../src/report/report.js'
import type { McpCall } from './mcp-evidence.js'
import type { History } from './mcp-definitions.js'

type Hop = {request:Node; answer:Node; wait:Node; message:Node; parent:Node}
type Link = SecurityReport['edges'][number]['kind']
const single=(nodes:Node[])=>nodes.length===1?nodes[0]:undefined
const isTask=(n:Node)=>n.kind==='task.established'||n.kind==='task.amended'
const serviceOf=(c:McpCall)=>lookupService(c.tool)
export function mcpWindow(report:SecurityReport,root:string|undefined,focus?:Node) {
  const tasks=report.nodes.filter(n=>n.root===root && isTask(n))
  const scope=focus?.root===root && focus ? tasks.findLast(n=>n.sequence<=focus.sequence) : tasks.at(-1)
  const start=scope?.sequence??0
  const end=tasks.find(n=>n.sequence>start)?.sequence??Infinity
  const inScope=(n:Node)=>n.root===root && start<=n.sequence && n.sequence<end
  return {scope,inScope}
}
export function treeSelection(report:SecurityReport,calls:McpCall[],history:History,root:string|undefined,focus?:Node) {
  const {scope,inScope}=mcpWindow(report,root,focus)
  if (!scope) return
  const entries=calls.filter(c=>inScope(c.start) && (serviceOf(c)==='registry'||serviceOf(c)==='agenda'))
  if (!entries.length) return
  const status=(c:McpCall):McpCall['status']|'disconnect'|'stopped'=>history.byCallId.get(c.start.id)?.outcome.prevented?'stopped':
    c.nodes.some(n=>n.kind==='mcp.call-failure') && c.nodes.some(n=>n.kind==='mcp.proxy-dispatch') &&
      !c.nodes.some(n=>n.kind==='http.response'||n.effect==='not-dispatched')?'disconnect':c.status
  const priority={isolated:5,stopped:4,blocked:4,disconnect:3,unknown:2,normal:1}
  const highlighted=entries.reduce((a,b)=>priority[status(b)]>priority[status(a)]?b:a)
  const nodes=report.nodes.filter(inScope)
  const byId=new Map(nodes.map(n=>[n.id,n]))
  const audit=new Map(report.impacts.envelopes.map(n=>[n.eventId,n]))
  const backward=new Map<string,Node[]>(), forward=new Map<string,Node[]>()
  function add(index:Map<string,Node[]>,id:string,n:Node) {
    const list=index.get(id)??[]
    list.push(n)
    index.set(id,list)
  }
  for (const e of report.edges) {
    if (e.kind==='recorded-after'||e.kind==='same-call') continue
    const a=byId.get(e.from),b=byId.get(e.to)
    if (!a || !b || a.sequence>=b.sequence) continue
    add(backward,b.id+e.kind,a)
    add(forward,a.id+e.kind,b)
  }
  function related(n:Node|undefined,link:Link,kind:string,reverse=false) {
    if (!n) return []
    return ((reverse?backward:forward).get(n.id+link)??[]).filter(item=>item.kind===kind)
  }
  function sameActor(a:Node,b:Node) {
    const x=audit.get(a.id),y=audit.get(b.id)
    return !!x?.sessionId && !!x.agentId && x.sessionId===y?.sessionId && x.agentId===y?.agentId
  }
  const spawnDecisions=new Map<string,Node[]>()
  for (const n of nodes) if (n.kind==='tool.decision' && n.toolName==='agent_spawn') add(spawnDecisions,n.span,n)
  const messages=(n:Node)=>related(n,'message-to','source.register').flatMap(block=>
    related(block,'model-input','model.request-admitted').filter(r=>r.lane===n.lane && sameActor(n,r)))
  function branch(c:McpCall) {
    const level:Node[]=[], deliveries:Node[]=[], spawns:Node[]=[]
    const actor=c.decision??c.start
    const gaps:string[]=[]
    const route=serviceOf(c)!
    const stage=status(c)
    const precheck=history.byCallId.get(c.start.id)?.node
    let creation=c.child
    if (actor.lane!=='main' && !creation) gaps.push('调用主体')
    while (creation && level.length<2) {
      // Older projections link the grandchild to its parent creation and the
      // exact dispatch. Resolve that dispatch only through its unique execution.
      const issued=related(creation,'delegated-to','tool.decision',true)
      const sent=single(related(creation,'called','tool.dispatch',true))
      const issuer=single(spawnDecisions.get(creation.span)??[])
      const owner=issuer?.lane==='main' ? single(issued)===issuer && related(scope,'called','tool.decision').includes(issuer) ? scope : undefined :
        single(related(creation,'delegated-to','agent.created',true))
      const deliveriesForSpawn=related(creation,'message-to','agent.message').filter(n=>n.span===creation!.span)
      const delivery=single(deliveriesForSpawn)
      const delegatedActor=spawns[0]??actor
      const received=delivery && related(delivery,'message-to','source.register').some(block=>
        related(block,'model-input','model.request-admitted').some(input=>input.lane===creation!.lane &&
          related(creation,'delegated-to','model.request-admitted').includes(input) && input.sequence<delegatedActor.sequence &&
          sameActor(input,delegatedActor)))
      if (!owner || !inScope(creation) || !delivery || !received || !issuer || issuer.toolName!=='agent_spawn' ||
          (issuer.decision!=='allow' && !(issuer.decision==='ask' && issuer.policyExplanation?.approval==='allowed-once')) ||
          !sent || sent.span!==creation.span || sent.toolName!=='agent_spawn' || sent.sequence<=issuer.sequence ||
          !sameActor(issuer,sent) || (issued.length>0 && single(issued)!==issuer) ||
          issuer.lane!==delivery.lane || !sameActor(issuer,delivery) ||
          (owner===scope?delivery.lane!=='main':owner.lane!==delivery.lane) || !sameActor(creation,delivery)) {
        gaps.push('委派与接收');break
      }
      spawns.unshift(issuer)
      level.unshift(creation)
      deliveries.unshift(delivery)
      creation=owner===scope?undefined:owner
    }
    if (creation && !gaps.length) gaps.push('委派层级')
    if (creation) { level.length=0; deliveries.length=0; spawns.length=0 }
    const find=(kind:string)=>single(c.nodes.filter(n=>n.kind===kind))
    const dispatch=find('http.dispatch'),proxy=find('mcp.proxy-dispatch'),reply=find('mcp.proxy-completed')
    const response=find('http.response'),failure=find('mcp.call-failure')
    const proxyBound=proxy && dispatch && related(dispatch,'called','mcp.proxy-dispatch').includes(proxy) &&
      sameActor(actor,proxy) && proxy.lane.startsWith('mcp-proxy-')
    const responseBound=proxyBound && reply && response && related(proxy,'result-from','mcp.proxy-completed').includes(reply) &&
      related(reply,'result-from','http.response').includes(response) && reply.lane===proxy.lane && sameActor(actor,reply)
    if (stage!=='stopped' && stage!=='blocked') {
      if (!proxyBound) gaps.push('代理派发')
      if (stage==='disconnect') {
        if (!dispatch || !failure || !sameActor(actor,failure) || !related(dispatch,'dispatch-failed','mcp.call-failure').includes(failure))
          gaps.push('传输故障')
      } else if (!responseBound) gaps.push('服务回执')
    }
    const hops:Hop[]=[]
    const rejected=find('tool.unadmitted-result')
    const errorContext=stage==='stopped'||stage==='disconnect' ? c.rejection.context : undefined
    const inputContext=errorContext??c.propagation.context
    let inputs=(errorContext?c.rejection.requests:c.propagation.requests).filter(n=>inScope(n) && n.kind==='model.request-admitted')
    if (stage==='isolated'||stage==='normal'||stage==='stopped'||stage==='disconnect') {
      if (!inputs.length) gaps.push('调用方模型输入')
      for (let i=level.length-1;i>=0;i--) {
        const agent=level[i]!, parent=level[i-1]?.lane??'main'
        const candidates=inputs.flatMap(request=>related(request,'result-from','native.child-answer').flatMap(answer=>{
          if (agent.lane!==answer.lane || !sameActor(request,answer)) return []
          return related(answer,'result-from','agent.wait-completed').flatMap(wait=>{
            if (wait.lane!==parent || !sameActor(deliveries[i]!,wait)) return []
            const message=single(related(wait,'result-from','native.child-context'))
            const final=single(related(message,'result-from','tool.final-result',true))
            const source=single(related(wait,'read-from','source.register',true))
            if (!message || !final || final.toolName!=='agent_wait' || final.resultError!==false ||
              !source || source.source?.kind!=='subagent-message' || !related(message,'read-from','source.register',true).includes(source) ||
              message.span!==wait.span || final.span!==wait.span || !sameActor(message,wait)) return []
            const receivers=messages(message).filter(n=>n.lane===parent)
            if (!receivers.length) return []
            return [{request,answer,wait,message,receivers}]
          })
        }))
        if (candidates.length!==1) {gaps.push('逐级回传');break}
        const {request,answer,wait,message,receivers}=candidates[0]!
        const parentRequest=receivers.find(n=>related(n,'result-from','native.child-answer').length)??receivers[0]!
        hops.push({request,answer,wait,message,parent:parentRequest})
        inputs=receivers
      }
    }
    const impacts=report.impacts.objects.filter(o=>o.kind==='network').flatMap(object=>{
      const matches=object.occurrences.filter(o=>o.callId===c.callId)
      const occurrence=matches.find(o=>o.state==='completed')??matches.find(o=>o.state==='unknown')??matches[0]
      return occurrence?[{object,occurrence}]:[]
    })
    const checks=c.verification.checks.filter(check=>inScope(check.request))
    const checked=checks.filter(check=>check.present!==undefined)
    const linked=checks.filter(check=>check.linked && check.request.kind==='model.request-admitted')
    const markerVerified=!!linked.length && checked.length===checks.length && c.verification.verdict!=='ambiguous' &&
      (stage==='isolated'?checks.every(check=>!check.present):stage==='normal' && linked.every(check=>check.present))
    const ticket=scope?.insight?.intent?.version
    const complete=!gaps.length && !!ticket && c.assessment?.insight?.alignment?.intentVersion===ticket && !!c.user && !!c.finding?.insight?.detection?.complete &&
      (stage==='isolated' && c.finding.decision==='positive' || stage==='normal' && c.finding.decision==='negative') &&
      !!responseBound && markerVerified && hops.length===level.length && !!impacts.length
    return {call:c,inputContext,level,deliveries,spawns,hops,route,name:serviceNames[route],stage,gaps,proxy:proxyBound?proxy:undefined,
      response:responseBound?response:undefined,failure,rejected,impacts,precheck,complete,checks,checked,markerVerified}
  }
  const branches=entries.map(branch)
  return {scope,branches,highlighted,agents:new Set(branches.flatMap(b=>b.level.map(n=>n.lane))).size+1}
}
export type TreeSelection=NonNullable<ReturnType<typeof treeSelection>>
export type TreeBranch=TreeSelection['branches'][number]
