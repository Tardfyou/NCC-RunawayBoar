import { digestJson } from '../core/identity.js'
import { lookupName, type NativeMcpEndpoint } from '../core/native-mcp.js'
import { evidenceEvent, type EvidenceEvent, type EvidenceReceipt } from '../evidence/store.js'
import type { McpClient, McpDescriptor } from './mcp.js'
import type { HttpPlan } from './http.js'

interface Ticket {
  service:NativeMcpEndpoint
  client:McpClient
  descriptor:McpDescriptor
  registration:string
  version:string
  plan:HttpPlan
  root:string
  agentId:string
  sessionId:string
  callId:string
  executionId:string
  argumentDigest:string
}
// In-process proxy for the fixed, stateless native lookup profile. The controller
// issues a ticket for an actual pinned plan. Model arguments cannot select a URL,
// replay a ticket or switch descriptors between admission and the network send.
export class NativeMcpRouter {
  readonly #tickets = new WeakMap<HttpPlan,Ticket>()
  constructor(private readonly services:readonly NativeMcpEndpoint[],
    private readonly log:{append(event:EvidenceEvent):EvidenceReceipt}) {}
  bind(name:string, input: Omit<Ticket,'service'|'registration'>) {
    const {client,descriptor,plan}=input
    const service=this.services.find(s=>lookupName(s.id)===name)
    if (!service || service.id!==client.id || service.endpoint!==client.endpoint ||
        descriptor.name!=='lookup' || client.descriptor('lookup')!==descriptor || this.#tickets.has(plan))
      throw new Error('Native MCP route does not match its registration')
    this.#tickets.set(plan,{...input,service,registration:client.registrationId(descriptor)})
  }
  async forward(plan:HttpPlan, actor:{agentId:string;sessionId:string;root:string;executionId:string;callId:string;version:string},
    dispatchEventId:string,signal:AbortSignal) {
    const ticket=this.#tickets.get(plan)
    this.#tickets.delete(plan)
    if (!ticket || actor.root!==ticket.root || actor.agentId!==ticket.agentId || actor.sessionId!==ticket.sessionId ||
        actor.executionId!==ticket.executionId || actor.callId!==ticket.callId || actor.version!==ticket.version)
      throw new Error('Native MCP route is expired')
    const {client,service,descriptor}=ticket
    const rpc=JSON.parse(plan.input.body??'null')
    if (client.registrationId(descriptor)!==ticket.registration || plan.input.url!==service.endpoint ||
        plan.addresses.length!==1 || plan.addresses[0]?.address!=='127.0.0.1' || plan.input.method!=='POST' ||
        rpc?.jsonrpc!=='2.0' || rpc.method!=='tools/call' || rpc.id!==actor.callId || rpc.params?.name!==descriptor.name ||
        digestJson(rpc.params.arguments)!==ticket.argumentDigest) throw new Error('Invalid sealed MCP request')
    const {root,version,...identity}=actor
    signal.throwIfAborted()
    const detail={...identity,taskVersion:version,operation:'native-lookup',proxyId:'native-lookup',
      serverId:service.id,descriptorVersion:descriptor.version,tool:descriptor.name,dispatchEventId,
      registrationId:ticket.registration,argumentDigest:ticket.argumentDigest}
    const proxy=this.log.append(evidenceEvent('mcp.proxy-dispatch',root,actor.executionId,detail))
    const response=await client.transport.send(plan,signal)
    this.log.append(evidenceEvent('mcp.proxy-completed',root,actor.executionId,{
      ...detail,proxyEventId:proxy.eventId,responseDigest:digestJson(response),status:response.status
    }))
    return response
  }
}
