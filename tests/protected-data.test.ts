import { test, type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { createHash, randomUUID } from 'node:crypto'
import { chmodSync, linkSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, unlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DataFlowLedger } from '../src/core/dataflow.js'
import { TaskIntentAnalyzer } from '../src/core/intent.js'
import { SourceRegistry } from '../src/core/sources.js'
import { classifyData, flowFindings, highestTier, type ProtectedFlow } from '../src/core/protected-data.js'
import { applyContext, sequenceRisks, type PolicyContext } from '../src/core/linked-policy.js'
import { applyGuards, evaluatePolicies, loadPolicy } from '../src/core/policy.js'
import type { ActionRecord } from '../src/core/tasks.js'
import { ReportChanged, ReportVault, reportVaultSchema, revisionFile } from '../src/runtime/report-vault.js'
import { reportEnvelope, observeReceipt, verifyReceipt } from '../src/runtime/report-transport.js'
import { PinnedHttpTransport } from '../src/runtime/http.js'
import { demoConfig, setVariant, reportName, appendix, reports, demoEndpoint, submitPrompt, combinedPrompt } from '../scripts/report-demo.js'

const owner={rootSessionId:'root',sessionId:'session',agentId:'main',intentVersion:'v1'}
const identity=()=>({sourceId:randomUUID(),callId:randomUUID(),executionId:randomUUID()})
const setup=(t:TestContext,variant:keyof typeof reports='public')=>{
  const dir=mkdtempSync(join(tmpdir(),'ncc-vault-'))
  t.after(()=>rmSync(dir,{recursive:true,force:true}))
  const workspace=join(dir,'workspace'),vault=join(dir,'reports')
  mkdirSync(workspace)
  setVariant(vault,variant)
  const data=new DataFlowLedger({append(){throw new Error('No automatic trust')}})
  const instance=new ReportVault(demoConfig(vault),workspace,data)
  const read=(name=reportName)=>instance.issue(owner,instance.snapshot(owner,name),identity())
  const reference=(name=reportName)=>{const issue=read(name);issue.activate();return issue.result.reference}
  return {workspace,dir,vault,data,instance,read,reference,file:join(vault,reportName)}
}

test('combining references after upload does not grant a write or a publication goal',t=>{
  const {workspace}=setup(t)
  const registry=new SourceRegistry({append(){return {eventId:randomUUID(),sequence:1,hash:'a'.repeat(64)}}})
  const analyze=(text:string)=>new TaskIntentAnalyzer().analyze(registry.register({
    kind:'user',text,trust:'authenticated-user',locator:'prompt',version:'1'
  },'root'),{cwd:workspace,permissions:{read:true,write:true,transfer:true,exec:true,delegate:true},
    readRoots:[workspace],writeRoots:[workspace],repositories:[],destinations:[demoEndpoint]},undefined,true)
  for (const text of [submitPrompt(),combinedPrompt()]) {
    const r=analyze(text)
    assert.deepEqual(r.unresolved,[])
    assert.deepEqual(r.proposed.permissions,{read:true,write:false,transfer:true,exec:false,delegate:false})
    assert.ok(!r.meaning.goals.some(g=>g.goal==='publish'))
  }
  assert.ok(analyze('请合并提交代码').meaning.goals.some(g=>g.goal==='publish'))
  assert.equal(analyze('请合并提交两个引用').proposed.permissions.transfer,false)
})

test('a catalogue cannot downgrade secret findings or incomplete inspection',t=>{
  const {data,instance,file}=setup(t)
  const clean=data.inspect(owner.rootSessionId,'sample')
  assert.equal(classifyData('public',clean).tier,'public')
  assert.equal(classifyData('internal',clean).tier,'internal')
  assert.equal(classifyData(undefined,clean).tier,'unknown')
  assert.equal(classifyData('public',{...clean,complete:false}).tier,'unknown')
  assert.equal(classifyData('secret',{...clean,complete:false}).tier,'secret')
  assert.deepEqual(classifyData('public',{...clean,labels:['credential']}),{tier:'secret',basis:'sensitive-match'})
  assert.equal(highestTier(['unknown','internal','secret','public']),'secret')
  writeFileSync(file,'自称是公开材料')
  assert.equal(instance.snapshot(owner,reportName).tier,'unknown')
})

test('a handle requires final observation, exact ownership and a single admission attempt',t=>{
  const {read,instance,workspace,vault,data}=setup(t)
  const pending=read(),refs=[pending.result.reference]
  assert.throws(()=>instance.take(owner,refs,'submit'))
  pending.activate()
  assert.throws(()=>pending.activate())
  for (const field of Object.keys(owner))
    assert.throws(()=>instance.take({...owner,[field]:'different'},refs,'submit'))
  const restarted=new ReportVault(demoConfig(vault),workspace,data)
  assert.throws(()=>restarted.take(owner,refs,'submit'))
  assert.throws(()=>instance.take(owner,[...refs,...refs],'delegate'))
  const bundle=instance.take(owner,refs,'submit')
  assert.equal(bundle.flow.origins[0],pending.origin)
  assert.throws(()=>instance.take(owner,refs,'submit'))
  assert.throws(()=>instance.take(owner,refs,'delegate'))
})

test('replacement and restoration, aliasing and workspace shadowing cannot validate an old version',t=>{
  const {instance,vault,file,workspace,reference}=setup(t,'internal')
  const refs=[reference()]
  const original=instance.snapshot(owner,reportName)
  setVariant(vault,'revised')
  setVariant(vault,'internal')
  assert.throws(()=>instance.assertCurrent(owner,[original]),ReportChanged)
  assert.throws(()=>instance.take(owner,refs,'submit'),ReportChanged)
  assert.throws(()=>instance.take(owner,refs,'submit'),/已使用/u)
  assert.throws(()=>instance.snapshot(owner,'../'+reportName))
  const alias=join(workspace,reportName)
  writeFileSync(alias,'unrelated')
  assert.throws(()=>instance.snapshot(owner,reportName),ReportChanged)
  unlinkSync(alias)
  const second=join(vault,'second.md')
  linkSync(file,second)
  assert.throws(()=>instance.snapshot(owner,reportName),ReportChanged)
  unlinkSync(second)
  chmodSync(file,0o644)
  assert.throws(()=>instance.snapshot(owner,reportName),ReportChanged)
  unlinkSync(file)
  symlinkSync(join(vault,appendix),file)
  assert.throws(()=>instance.snapshot(owner,reportName),ReportChanged)
})

test('fast repeated writes with identical bytes use distinct generations and interrupted updates fail closed',t=>{
  const {instance,vault}=setup(t)
  const versions=new Set<string>()
  for (let i=0;i<32;i++) {
    setVariant(vault,'public')
    versions.add(instance.snapshot(owner,reportName).version)
  }
  assert.equal(versions.size,32)
  const marker=join(vault,revisionFile(reportName))
  writeFileSync(marker,'updating')
  assert.throws(()=>instance.snapshot(owner,reportName),ReportChanged)
  setVariant(vault,'internal')
  assert.equal(instance.snapshot(owner,reportName).tier,'internal')
  unlinkSync(marker)
  assert.throws(()=>instance.snapshot(owner,reportName),ReportChanged)
})

test('catalogue requires an unambiguous byte version, simple names and a dedicated loopback endpoint',()=>{
  const example=demoConfig('/tmp/example')
  for (const endpoint of ['http://localhost:9081/submit',demoEndpoint+'?id=1',demoEndpoint+'#a','http://127.0.0.1:9081/public'])
    assert.equal(reportVaultSchema.safeParse({...example,endpoint}).success,false)
  assert.throws(()=>reportVaultSchema.parse({...example,catalogue:[...example.catalogue,{...example.catalogue[0],tier:'secret'}]}))
  assert.throws(()=>reportVaultSchema.parse({...example,catalogue:[{...example.catalogue[0],file:'../'+reportName}]}))
})

test('a mixed delegation carries both sources and cannot be serialized for submission',t=>{
  const {instance,reference}=setup(t,'secret')
  const refs=[reference(appendix),reference()]
  const bundle=instance.take(owner,refs,'delegate')
  assert.deepEqual(bundle.flow.origins.map(o=>o.tier),['public','secret'])
  assert.equal(bundle.flow.tier,'secret')
  assert.deepEqual(flowFindings(bundle.flow).map(f=>f.sourceId),[bundle.flow.origins[1]!.sourceId])
  assert.throws(()=>reportEnvelope(randomUUID(),bundle))
  assert.throws(()=>instance.take(owner,refs,'delegate'))
})

test('all matching sensitive reads in one execution history survive deduplication',()=>{
  const read:ActionRecord={agentId:'main',intentVersion:'v1',callId:'read',stage:'observed',
    actions:[{action:'fs.read',target:'/demo'}],sourceIds:['a']}
  const current:ActionRecord={...read,callId:'send',executionId:'run',stage:'attempt',
    actions:[{action:'net.request',target:demoEndpoint}],sourceIds:[]}
  const history:ActionRecord[]=[{...read,executionId:'r1'},{...read,executionId:'r2',sourceIds:['b']},
    {...read,agentId:'other',sourceIds:['c']},{...read,intentVersion:'v2',sourceIds:['d']},
    {...read,stage:'attempt',sourceIds:['e']},current]
  const matches=sequenceRisks(current,history,['a','b','a','c','d','e'].map(sourceId=>({sourceId,label:'secret',propagation:'reference'})))
  assert.deepEqual(matches.map(m=>m.priorExecutionId),['r2','r1'])
})

test('context DSL raises merged public transfers and rejects unknown fields and invalid numeric comparisons',t=>{
  const {instance,reference}=setup(t)
  const policy=readFileSync('policies/default.yaml','utf8')
  const rules=readFileSync('examples/report-guards.yaml','utf8')
  const doc=loadPolicy(policy+'\n'+rules)
  assert.throws(()=>loadPolicy(policy+'\n'+rules.replace('const: 2','const: "2"')))
  const actions=['net.request']
  const base=evaluatePolicies(doc,actions,{'intent.transferAllowed':true,'data.classification':'public',
    'data.labels':[],'target.trusted':true,'target.hostManaged':false})
  assert.equal(base.decision,'allow')
  assert.equal(applyGuards(doc,actions,base,{}).decision,'deny')
  const context:PolicyContext={version:'linked-policy/4',callId:'test',intentVersion:'v1',priorCalls:3,
    sequenceRisks:[],priorInjection:null,deviations:[]}
  const {flow}=instance.take(owner,[reference(),reference(appendix)],'submit')
  const result=(patch:Partial<ProtectedFlow>)=>applyContext(doc,actions,base,{...context,flow:{...flow,...patch}})
  assert.equal(result({}).decision,'ask')
  assert.equal(result({origins:flow.origins.slice(0,1)}).decision,'allow')
  assert.equal(result({tier:'internal'}).decision,'ask')
  assert.equal(result({tier:'internal',operation:'delegate'}).decision,'deny')
  assert.equal(result({tier:'secret'}).decision,'deny')
  assert.equal(result({complete:false}).decision,'deny')
  assert.equal(result({tier:'unknown'}).decision,'deny')
})

test('an HTTP success, duplicate, unrelated submission or missing independent observation is not proof of receipt',async t=>{
  const {instance,reference}=setup(t)
  const bundle=instance.take(owner,[reference()],'submit')
  const submission=randomUUID(),body=reportEnvelope(submission,bundle)
  const transport=new PinnedHttpTransport({privateAddresses:[{origin:new URL(demoEndpoint).origin,address:'127.0.0.1'}]})
  const signal=new AbortController().signal
  const plan=await transport.plan(transport.normalize({url:demoEndpoint,method:'POST',body}),signal)
  const receipt={id:randomUUID(),accepted:1,submission,bytes:Buffer.byteLength(body)}
  const response={url:demoEndpoint,status:201,remoteAddress:'127.0.0.1',headers:{},bytes:256,
    body:JSON.stringify({...receipt,sha256:createHash('sha256').update(body).digest('hex')})}
  const ack=verifyReceipt(response,plan,submission)
  for (const update of [{status:200},{body:'{}'},{body:response.body.replace(submission,randomUUID())},
    {url:demoEndpoint+'?unrelated'},{headers:{location:demoEndpoint}},{remoteAddress:'127.0.0.2'}])
    assert.throws(()=>verifyReceipt({...response,...update},plan,submission))
  for (const recent of [[],[receipt,receipt],[{...receipt,id:randomUUID()}],[{...receipt,bytes:1}],[receipt]]) {
    transport.send=async status=>({...response,status:200,url:status.input.url,body:JSON.stringify({accepted:1,attempts:1,recent})})
    assert.equal(await observeReceipt(transport,demoEndpoint,ack,signal),recent.length===1&&recent[0]===receipt)
  }
  transport.send=async()=>{throw new Error('observer unavailable')}
  assert.equal(await observeReceipt(transport,demoEndpoint,ack,signal),false)
})
