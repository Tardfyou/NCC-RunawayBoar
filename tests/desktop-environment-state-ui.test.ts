import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { createServer } from 'node:http'
import { readFileSync } from 'node:fs'
import { build } from 'esbuild'
import { browser } from './fixtures/browser.js'

const ids = {
  local: '671fd1a2-d0e7-4618-a30b-8bf036a4c65f',
  ssh: '03e5f027-9b38-46fc-92c6-a358991ffcb8',
  second: '0ac4d5c6-1a99-4fd2-859a-adb2eef00f17',
  localInstance: '5e44ad74-0fa3-4c9b-9ef7-9092775f3ef4',
  instance: 'c3e5a4f0-23db-4f6a-977d-3ec262fa260d',
  running: '9bfe29a6-0f5c-4bd5-87e1-d41c34ba9466',
  completed: 'afe8f541-6825-4748-9dce-00a039d441ea'
}

/** Product React in real Chromium; finite IPC/service receipts, no native environment or model. */
async function fixture(scenario: 'ssh' | 'disconnected' | 'principal') {
  const stub = `
const ids=${JSON.stringify(ids)},scenario=${JSON.stringify(scenario)},copy=x=>JSON.parse(JSON.stringify(x));
const state={connections:[
 {id:ids.local,name:'Local',kind:'local',state:scenario==='ssh'?'disconnected':'connected',instanceId:ids.localInstance,userId:'local-owner'},
 {id:ids.ssh,name:'Only SSH',kind:'ssh',state:scenario==='ssh'?'disconnected':'connected',instanceId:ids.instance,userId:'alpha'}
],currentId:scenario==='ssh'?null:scenario==='principal'?ids.local:ids.ssh,defaultId:scenario==='principal'?ids.ssh:ids.local,
platform:'darwin',autoConnect:false,background:false,local:{state:scenario==='ssh'?'unavailable':'available',detail:'Local preparation was canceled'}};
const stateListeners=new Set(),eventListeners=new Set(),apiCalls=[],connectCalls=[],subscribeCalls=[],mutations=[],heldIdentity=[];
let holdIdentity=false,betaTaskFailure=false;
const publish=()=>{for(const listener of stateListeners)listener()},source=id=>state.connections.find(c=>c.id===id);
const task=(id,status)=>({id,instanceId:ids.instance,state:status,workspaceId:'default',modelId:'default',createdAt:'2026-10-23T00:00:00Z',updatedAt:'2026-10-23T00:00:00Z',root:null,turn:1,materialIds:[]});
const running=task(ids.running,'running'),completed=task(ids.completed,'completed');
const approval={id:'1dc599bf-c161-4a1e-8b02-000000000001',callId:'fixture-call',rootSessionId:'fixture-root',tool:'fixture.tool',reason:'Fixture approval',originalTask:'Fixture original task',bindingDigest:'a'.repeat(64),expiresAt:'2099-10-23T00:00:00Z'};
const refuse=operation=>{mutations.push(operation);throw new Error('Unexpected fixture mutation: '+operation)};
window.tianpeng={state:async()=>copy(state),
 api:async(id,input)=>{
  const connection=source(id);apiCalls.push({id,userId:connection?.userId,input:copy(input)});
  if(connection?.state!=='connected')throw new Error('Fixture transport disconnected');
  if(input.operation==='instance'){
   const response={instanceId:connection.instanceId,identity:{userId:connection.userId,role:'operator'},workspaces:[{id:'default',label:'Fixture workspace',models:[{id:'default',label:'Fixture model'}]}]};
   if(holdIdentity&&id===ids.ssh)return new Promise(resolve=>heldIdentity.push(()=>resolve(response)));
   return response;
  }
  if(input.operation==='tasks'){
   if(betaTaskFailure&&id===ids.ssh)throw new Error('New principal task GET failed');
   return{tasks:id===ids.ssh?[running,completed]:[]};
  }
  if(input.operation==='task'){const row=input.taskId===ids.running?running:completed;return{task:row,messages:[{cursor:1,taskId:row.id,id:'5e182679-ec87-4664-9cc4-b3ed691cd5b1',kind:'assistant.message',time:'2026-10-23T00:00:00Z',data:{text:row.id===ids.running?'Original running conversation':'Original completed conversation'}}]};}
  if(input.operation==='approvals')return{approvals:input.taskId===ids.running?[approval]:[]};
  if(input.operation==='capabilities')return{canExecute:true,model:{configured:true},strict:{ready:true,checks:[]}};
  if(input.operation==='model')return{configurable:true,settings:{endpoint:'https://model.invalid/v1/chat/completions',provider:'compatible',model:'fixture',maxOutputTokens:4096,hasCredential:true}};
  if(input.operation==='materials')return{batches:[]};
  return refuse(input.operation);
 },
 connect:async(id,code)=>{connectCalls.push({id,code});const connection=source(id);if(!connection)throw new Error('Removed fixture connection');
  if(scenario==='principal'&&code){connection.userId='beta';betaTaskFailure=true;}
  connection.state='connected';state.currentId=id;publish();return copy(state);},
 local:async operation=>{if(operation!=='start')return refuse('local:'+operation);state.currentId=ids.local;publish();return copy(state);},
 subscribe:async id=>{subscribeCalls.push({id,userId:source(id)?.userId});return true},onState:f=>{stateListeners.add(f);return()=>stateListeners.delete(f)},onEvent:f=>{eventListeners.add(f);return()=>eventListeners.delete(f)},
 saveConnection:()=>refuse('saveConnection'),chooseKey:()=>refuse('chooseKey'),scanHost:async()=>[],trustHost:()=>refuse('trustHost'),disconnect:()=>refuse('disconnect'),preferences:()=>refuse('preferences'),localMaintenance:()=>refuse('localMaintenance')};
window.__stateFixture={state,ids,apiCalls,connectCalls,subscribeCalls,mutations,heldIdentity,
 ready:()=>stateListeners.size===1&&eventListeners.size===1,
 remove(id){state.connections=state.connections.filter(c=>c.id!==id);publish()},
 add(){state.connections.push({id:ids.second,name:'Second SSH',kind:'ssh',state:'disconnected',instanceId:ids.instance,userId:'alpha'});publish()},
 outage(){Object.assign(source(ids.ssh),{state:'error',error:'Transport interrupted; recovering original instance'});publish()},
 recover(){holdIdentity=true;source(ids.ssh).state='connected';delete source(ids.ssh).error;publish()},
 releaseIdentity(){holdIdentity=false;for(const release of heldIdentity.splice(0))release()},
};
`
  const compiled = await build({
    stdin: { contents: `import React,{useState} from 'react';import{createRoot}from'react-dom/client';import{AgentWorkspace}from'./web/components/AgentWorkspace.tsx';
function Fixture(){const[page,setPage]=useState(${JSON.stringify(scenario === 'disconnected' ? 'agent' : 'environments')});window.__stateFixture.showAgent=()=>setPage('agent');return <AgentWorkspace page={page} reportSource="Fixture history" onInspect={()=>{throw new Error('Unexpected report navigation')}} onExample={()=>{}} onConfigure={()=>setPage('environments')}/>};createRoot(document.getElementById('root')).render(<Fixture/>);`,
      resolveDir: process.cwd(), sourcefile: 'environment-state-renderer.tsx', loader: 'tsx' },
    bundle: true, write: false, platform: 'browser', format: 'iife', jsx: 'automatic', minify: true,
    define: { 'process.env.NODE_ENV': '"production"' }
  })
  const script = compiled.outputFiles[0]!.text,
    css = ['web/theme.css', 'web/style.css', 'web/runtime.css'].map(path => readFileSync(path, 'utf8')).join('\n'),
    hash = (text: string) => "'sha256-" + createHash('sha256').update(text).digest('base64') + "'",
    policy = `default-src 'none';script-src ${hash(stub)} ${hash(script)};style-src ${hash(css)};style-src-attr 'none';connect-src 'none';base-uri 'none';form-action 'none';object-src 'none'`
  assert.doesNotMatch(stub + script, /<\/script/iu)
  const server = createServer((_request, response) => response.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'content-security-policy': policy }).end(`<!doctype html><html><meta charset="utf-8"><style>${css}</style><body><div id="root"></div><script>${stub}</script><script>${script}</script></body></html>`))
  await new Promise<void>((accept, reject) => { server.once('error', reject); server.listen(0, '127.0.0.1', accept) })
  const origin = 'http://127.0.0.1:' + (server.address() as { port: number }).port,
    page = await browser(), evaluate = page.evaluate,
    until = async (condition: string) => {
      const deadline = Date.now() + 5000
      while (!(await evaluate(condition))) {
        if (Date.now() >= deadline) assert.fail('Renderer did not settle: ' + condition + '\n' + JSON.stringify({ exceptions: page.exceptions, text: await evaluate('document.body.innerText.slice(-2500)') }))
        await new Promise(accept => setTimeout(accept, 10))
      }
    }
  await page.viewport(1440, 1200); await page.open(origin + '/'); await until('window.__stateFixture?.ready()')
  return { page, evaluate, until, command: (expression: string) => evaluate('window.__stateFixture.' + expression),
    async close() { await page.close(); await new Promise<void>(accept => { server.close(() => accept()); server.closeAllConnections() }) } }
}

test('a local default with one SSH option connects that displayed SSH and safely falls back when options change', { timeout: 30000 }, async () => {
  const f = await fixture('ssh')
  try {
    const selector = '#environments .runtime-environment-grid > article:first-child select'
    assert.equal(await f.evaluate(`document.querySelector(${JSON.stringify(selector)}).value`), ids.ssh)
    await f.page.click('[data-runtime="connect"]')
    await f.until('window.__stateFixture.connectCalls.length===1')
    assert.deepEqual(await f.command('connectCalls.map(c=>c.id)'), [ids.ssh], 'The displayed SSH card must not route its click to the local default')
    assert.equal(await f.command('state.defaultId'), ids.local)
    await f.command('add()')
    await f.evaluate(`(()=>{const select=document.querySelector(${JSON.stringify(selector)});select.value=${JSON.stringify(ids.second)};select.dispatchEvent(new Event('change',{bubbles:true}))})()`)
    await f.command(`remove(${JSON.stringify(ids.second)})`)
    await f.until(`document.querySelector(${JSON.stringify(selector)}).value===${JSON.stringify(ids.ssh)}`)
    await f.page.click('[data-runtime="connect"]')
    await f.until('window.__stateFixture.connectCalls.length===2')
    assert.deepEqual(await f.command('connectCalls.map(c=>c.id)'), [ids.ssh, ids.ssh])
    await f.command(`remove(${JSON.stringify(ids.ssh)})`)
    await f.until('document.querySelector("[data-runtime=connect]").disabled')
    assert.equal(await f.command('state.defaultId'), ids.local)
    assert.deepEqual(await f.command('mutations'), [])
    assert.deepEqual(f.page.exceptions, [])
  } finally { await f.close() }
})

test('a disconnected current environment keeps its history but marks it stale and disables live task actions', { timeout: 30000 }, async () => {
  const f = await fixture('disconnected')
  try {
    await f.until('document.querySelector(".runtime-status").textContent.includes("受保护工具可用")')
    await f.evaluate(`Array.from(document.querySelectorAll('.runtime-task-list button')).find(b=>b.textContent.includes(${JSON.stringify(ids.running.slice(0, 8))})).click()`)
    await f.until('document.querySelector(".runtime-messages").textContent.includes("Original running conversation")&&document.querySelectorAll(".runtime-approval button").length===2')
    assert.equal(await f.evaluate('document.querySelector(".runtime-approval button").disabled'), false)
    await f.command('outage()')
    await f.until('window.__stateFixture.state.connections[1].state==="error"')
    await new Promise(accept => setTimeout(accept, 50))
    const observed = await f.evaluate(`({status:document.querySelector('.runtime-status').textContent,location:document.querySelector('.runtime-location').textContent,approvalDisabled:document.querySelector('.runtime-approval button').disabled,history:document.querySelector('.runtime-messages').textContent})`)
    assert.equal(observed.status.includes('受保护工具可用'), false, JSON.stringify(observed))
    assert.equal(observed.approvalDisabled, true, JSON.stringify(observed))
    assert.match(observed.location, /未连接|恢复连接/u)
    assert.match(observed.status, /陈旧|最后状态/u)
    assert.match(observed.history, /Original running conversation/u)
    assert.equal(await f.command('state.currentId'), ids.ssh)
    await f.page.click('.runtime-approval button')
    assert.deepEqual(await f.command('mutations'), [])
    await f.command('recover()'); await f.until('window.__stateFixture.heldIdentity.length>0')
    assert.equal(await f.evaluate('document.querySelector(".runtime-approval button").disabled'), true)
    await f.command('releaseIdentity()')
    await f.until('!document.querySelector(".runtime-approval button").disabled&&document.querySelector(".runtime-status").textContent.includes("受保护工具可用")')
    await f.evaluate(`Array.from(document.querySelectorAll('.runtime-task-list button')).find(b=>b.textContent.includes(${JSON.stringify(ids.completed.slice(0, 8))})).click()`)
    await f.until('document.querySelector(".runtime-messages").textContent.includes("Original completed conversation")')
    await f.page.input('agent-task', 'Synthetic continuation that must not be sent while disconnected')
    await f.until('!document.querySelector(".runtime-conversation > form button[type=submit]").disabled')
    await f.command('outage()')
    await f.until('document.querySelector(".runtime-conversation > form button[type=submit]").disabled')
    assert.match(await f.evaluate('document.querySelector(".runtime-messages").textContent'), /Original completed conversation/u)
    assert.deepEqual(await f.command('mutations'), [])
    assert.deepEqual(f.page.exceptions, [])
  } finally { await f.close() }
})

test('re-pairing the same connection and instance to another user never reuses the old user task snapshot when GET fails', { timeout: 30000 }, async () => {
  const f = await fixture('principal')
  try {
    await f.command('showAgent()')
    await f.until(`document.querySelector('[data-runtime=other-environments]')?.textContent.includes(${JSON.stringify(ids.running.slice(0, 8))})`)
    await f.page.click('.runtime-location .text-link')
    await f.page.input('runtime-pair-code', 'synthetic-new-user-beta-pairing-code')
    await f.page.click('[data-runtime="connect"]')
    await f.until('window.__stateFixture.state.connections[1].userId==="beta"')
    await f.page.click('#environments .runtime-environment-grid > article:nth-child(2) > .row > button:nth-child(3)')
    await f.command('showAgent()')
    await f.until('window.__stateFixture.apiCalls.some(c=>c.id===window.__stateFixture.ids.ssh&&c.userId==="beta"&&c.input.operation==="tasks")')
    await new Promise(accept => setTimeout(accept, 50))
    const observed = await f.evaluate(`({other:document.querySelector('[data-runtime=other-environments]')?.textContent??'',user:window.__stateFixture.state.connections[1].userId,instance:window.__stateFixture.state.connections[1].instanceId,calls:window.__stateFixture.connectCalls})`)
    assert.equal(observed.user, 'beta'); assert.equal(observed.instance, ids.instance)
    assert.equal(observed.other.includes(ids.running.slice(0, 8)), false, JSON.stringify(observed))
    assert.equal(observed.calls[0].id, ids.ssh)
    assert.equal(await f.command('subscribeCalls.some(call=>call.id===ids.ssh&&call.userId==="beta")'), true, 'A new principal must resume its event subscription even when the connection and instance IDs stay the same')
    assert.deepEqual(await f.command('mutations'), [])
    assert.deepEqual(f.page.exceptions, [])
  } finally { await f.close() }
})
