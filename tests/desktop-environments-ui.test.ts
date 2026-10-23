import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { createServer } from 'node:http'
import { readFileSync } from 'node:fs'
import { build } from 'esbuild'
import { browser } from './fixtures/browser.js'

/** Real Chromium and product components; finite read-only service/connection fixtures, no VM or model. */
test(
  'other environments retain task and approval snapshots, return to the authenticated original task, and reject stale instance replies',
  { timeout: 40_000 },
  async () => {
    const localId = '671fd1a2-d0e7-4618-a30b-8bf036a4c65f',
      remoteId = '03e5f027-9b38-46fc-92c6-a358991ffcb8',
      secondId = '0ac4d5c6-1a99-4fd2-859a-adb2eef00f17',
      localInstance = '5e44ad74-0fa3-4c9b-9ef7-9092775f3ef4',
      remoteInstance = 'c3e5a4f0-23db-4f6a-977d-3ec262fa260d',
      newInstance = '843cd8ea-e12b-47f5-b50e-2d6d5629f708',
      secondInstance = 'a59aee02-c147-4f5f-b4ea-851ae97c13f7',
      taskId = '9bfe29a6-0f5c-4bd5-87e1-d41c34ba9466',
      queuedId = 'afe8f541-6825-4748-9dce-00a039d441ea',
      stoppingId = '91fa4cda-d608-4bfe-93be-97cac3605802',
      secondTaskId = '7fc622a9-76b8-4c72-a9bf-f8fbfb47ddbf'
    const stub = `
const ids=${JSON.stringify({ localId, remoteId, secondId, localInstance, remoteInstance, newInstance, secondInstance, taskId, queuedId, stoppingId, secondTaskId })};
const clone=value=>JSON.parse(JSON.stringify(value));
let revision=0;
const state={connections:[
  {id:ids.localId,name:'Local workspace',kind:'local',state:'connected',userId:'owner',instanceId:ids.localInstance},
  {id:ids.remoteId,name:'Original SSH',kind:'ssh',state:'connected',userId:'owner',instanceId:ids.remoteInstance},
  {id:ids.secondId,name:'Second SSH',kind:'ssh',state:'connected',userId:'owner',instanceId:ids.secondInstance}
],currentId:ids.localId,defaultId:ids.localId,autoConnect:false,background:false,
platform:'darwin',local:{state:'available',detail:'Environment revision 0'}};
const task=(id,instanceId,state)=>({id,instanceId,state,workspaceId:'default',modelId:'default',
  createdAt:'2026-10-23T00:00:00.000Z',updatedAt:'2026-10-23T00:00:00.000Z',root:null,turn:1,materialIds:[]});
const data=new Map([
  [ids.localId,[]],
  [ids.remoteId,[task(ids.taskId,ids.remoteInstance,'running'),task(ids.queuedId,ids.remoteInstance,'queued'),task(ids.stoppingId,ids.remoteInstance,'stopping')]],
  [ids.secondId,[task(ids.secondTaskId,ids.secondInstance,'running')]]
]);
const pending=new Map([[ids.taskId,1],[ids.stoppingId,0],[ids.secondTaskId,1]]);
const stateListeners=new Set(),eventListeners=new Set(),apiCalls=[],connectCalls=[],mutations=[];
const failedApprovals=new Set(),holdTasks=new Set(),held=[],nextConnectInstances=new Map(),taskInstanceOverrides=new Map();
let cursor=0;
const instance=connectionId=>state.connections.find(item=>item.id===connectionId)?.instanceId;
const publish=()=>{revision++;state.local.detail='Environment revision '+revision;for(const listener of stateListeners)listener();};
const refuse=operation=>{mutations.push(operation);throw new Error('Unexpected fixture mutation: '+operation);};
const approval=(index)=>({id:'1dc599bf-c161-4a1e-8b02-'+String(index+1).padStart(12,'0'),callId:'fixture-call-'+index,
  rootSessionId:'fixture-root',tool:'fixture.tool',reason:'Fixture review',originalTask:'Fixture task',
  bindingDigest:'a'.repeat(64),expiresAt:'2099-10-23T00:00:00.000Z'});
window.tianpeng={
  state:async()=>clone(state),
  api:async(connectionId,input)=>{
    apiCalls.push({connectionId,input:clone(input)});
    const connection=state.connections.find(item=>item.id===connectionId);
    if(!connection||connection.state!=='connected')throw new Error('Fixture disconnected');
    if(input.operation==='instance')return {instanceId:instance(connectionId),identity:{userId:'owner',role:'observer'},
      workspaces:[{id:'default',label:'Fixture workspace',models:[{id:'default',label:'Fixture model'}]}]};
    if(input.operation==='tasks'){
      const value={tasks:clone(data.get(connectionId)??[])};
      if(holdTasks.delete(connectionId))return new Promise(resolve=>held.push({connectionId,value,resolve}));
      return value;
    }
    if(input.operation==='task'){
      const found=(data.get(connectionId)??[]).find(item=>item.id===input.taskId);
      if(!found)throw new Error('Fixture task is not owned by this service');
      const row=clone(found);
      if(taskInstanceOverrides.has(connectionId))row.instanceId=taskInstanceOverrides.get(connectionId);
      return {task:row,messages:[{cursor:1,taskId:row.id,id:'5e182679-ec87-4664-9cc4-b3ed691cd5b1',
        kind:'assistant.message',time:'2026-10-23T00:00:00.000Z',
        data:{text:row.instanceId===ids.newInstance?'New instance task conversation':'Original SSH task conversation'}}]};
    }
    if(input.operation==='approvals'){
      if(input.taskId===ids.queuedId)throw new Error('Queued tasks must not need approval detail queries');
      if(failedApprovals.has(connectionId))throw new Error('Fixture approval query interrupted');
      return {approvals:Array.from({length:pending.get(input.taskId)??0},(_,index)=>approval(index))};
    }
    if(input.operation==='capabilities')return {canExecute:false,model:{configured:false},strict:{ready:false,checks:[]}};
    if(input.operation==='model')return {configurable:false,settings:null};
    if(input.operation==='materials')return {batches:[]};
    return refuse(input.operation);
  },
  connect:async connectionId=>{
    connectCalls.push(connectionId);
    const connection=state.connections.find(item=>item.id===connectionId);
    if(!connection)throw new Error('Fixture connection was removed');
    if(nextConnectInstances.has(connectionId)){
      connection.instanceId=nextConnectInstances.get(connectionId);nextConnectInstances.delete(connectionId);
      data.set(connectionId,[task(ids.taskId,connection.instanceId,'queued')]);
    }
    connection.state='connected';state.currentId=connectionId;publish();return clone(state);
  },
  subscribe:async()=>true,
  onState:callback=>{stateListeners.add(callback);return ()=>stateListeners.delete(callback);},
  onEvent:callback=>{eventListeners.add(callback);return ()=>eventListeners.delete(callback);},
  saveConnection:()=>refuse('saveConnection'),chooseKey:()=>refuse('chooseKey'),scanHost:()=>refuse('scanHost'),
  trustHost:()=>refuse('trustHost'),disconnect:()=>refuse('disconnect'),preferences:()=>refuse('preferences'),
  local:()=>refuse('local'),localMaintenance:()=>refuse('localMaintenance')
};
window.__environmentFixture={ids,apiCalls,connectCalls,mutations,held,
  ready:()=>stateListeners.size===1&&eventListeners.size===1,
  select(connectionId){state.currentId=connectionId;publish();},
  status(connectionId,value){Object.assign(state.connections.find(item=>item.id===connectionId),value);publish();},
  remove(connectionId){state.connections=state.connections.filter(item=>item.id!==connectionId);publish();},
  pending(taskId,count){pending.set(taskId,count);},
  failApprovals(connectionId,fail){fail?failedApprovals.add(connectionId):failedApprovals.delete(connectionId);},
  hold(connectionId){holdTasks.add(connectionId);},
  release(){for(const item of held.splice(0))item.resolve(item.value);},
  changeOnConnect(connectionId,instanceId){nextConnectInstances.set(connectionId,instanceId);},
  taskInstance(connectionId,instanceId){instanceId?taskInstanceOverrides.set(connectionId,instanceId):taskInstanceOverrides.delete(connectionId);},
  emit(connectionId,kind){const packet={connectionId,instanceId:instance(connectionId),event:{cursor:++cursor,
    taskId:(data.get(connectionId)??[])[0]?.id??ids.taskId,id:crypto.randomUUID(),kind,
    time:'2026-10-23T00:00:00.000Z',data:{}}};for(const listener of eventListeners)listener(packet);}
};
window.__environmentCsp=[];
document.addEventListener('securitypolicyviolation',event=>window.__environmentCsp.push(event.violatedDirective));
`
    const compiled = await build({
      stdin: {
        contents: `
import './web/import.ts';
import React from 'react';
import { createRoot } from 'react-dom/client';
import { AgentWorkspace } from './web/components/AgentWorkspace.tsx';
createRoot(document.getElementById('root')).render(<AgentWorkspace page="agent" reportSource="Renderer fixture"
  onInspect={()=>{throw new Error('Unexpected report navigation');}} onExample={()=>{}} onConfigure={()=>{}} />);
`,
        resolveDir: process.cwd(),
        sourcefile: 'desktop-environments-renderer-fixture.tsx',
        loader: 'tsx'
      },
      bundle: true,
      write: false,
      platform: 'browser',
      format: 'iife',
      jsx: 'automatic',
      define: { 'process.env.NODE_ENV': '"production"' },
      minify: true
    })
    const bundle = compiled.outputFiles[0]!.text,
      hash = (script: string) =>
        "'sha256-" + createHash('sha256').update(script).digest('base64') + "'",
      css = ['web/theme.css', 'web/style.css', 'web/runtime.css']
        .map((path) => readFileSync(path, 'utf8'))
        .join('\n'),
      policy = `default-src 'none'; script-src ${hash(stub)} ${hash(bundle)}; style-src ${hash(css)}; style-src-attr 'none'; connect-src 'none'; base-uri 'none'; form-action 'none'; object-src 'none'`,
      served: string[] = []
    assert.doesNotMatch(stub + bundle, /<\/script/iu)
    const html = `<!doctype html><html lang="zh-CN"><meta charset="utf-8"><title>Environment task renderer fixture</title><style>${css}</style><body><main id="root"></main><script>${stub}</script><script>${bundle}</script></body></html>`
    const server = createServer((request, response) => {
      served.push((request.method ?? '') + ' ' + (request.url ?? ''))
      if (request.method !== 'GET' || request.url !== '/') {
        response.writeHead(404).end()
        return
      }
      response
        .writeHead(200, {
          'content-type': 'text/html; charset=utf-8',
          'content-security-policy': policy,
          'cache-control': 'no-store'
        })
        .end(html)
    })
    await new Promise<void>((resolve, reject) => {
      server.once('error', reject)
      server.listen(0, '127.0.0.1', resolve)
    })
    const origin =
      'http://127.0.0.1:' + (server.address() as { port: number }).port
    let page: Awaited<ReturnType<typeof browser>> | undefined
    try {
      page = await browser()
      await page.viewport(1440, 1200)
      const evaluate = page.evaluate,
        until = async (condition: string) => {
          const deadline = Date.now() + 4000
          while (!(await evaluate(condition))) {
            if (Date.now() >= deadline)
              assert.fail(
                'Environment renderer did not settle: ' +
                  condition +
                  '\n' +
                  JSON.stringify({
                    exceptions: page!.exceptions,
                    view: await evaluate(
                      '({text:document.body.textContent.slice(-3000),csp:window.__environmentCsp,ready:window.__environmentFixture?.ready()})'
                    )
                  })
              )
            await new Promise((resolve) => setTimeout(resolve, 10))
          }
        },
        command = (expression: string) =>
          evaluate('window.__environmentFixture.' + expression),
        row = (connectionId: string, taskId: string) =>
          `document.querySelector('button[data-environment="${connectionId}"][data-task="${taskId}"]')?.closest('li')`,
        rowText = (connectionId: string, taskId: string) =>
          `(${row(connectionId, taskId)}?.textContent??'')`,
        clickReturn = async (connectionId: string, taskId: string) => {
          const selector = `button[data-environment="${connectionId}"][data-task="${taskId}"]`
          await evaluate(
            `document.querySelector(${JSON.stringify(selector)}).scrollIntoView({block:'center'})`
          )
          await page!.click(selector)
        },
        currentTask = (text: string) =>
          `document.querySelector('.runtime-messages')?.textContent.includes(${JSON.stringify(text)})`
      await page.open(origin + '/')
      await until('window.__environmentFixture?.ready()')
      await until(`${rowText(remoteId, taskId)}.includes('1 项待审批')`)
      await until(`${rowText(remoteId, stoppingId)}.includes('正在停止')`)
      await until(`${rowText(remoteId, queuedId)}.includes('排队中')`)
      await until(`${rowText(secondId, secondTaskId)}.includes('1 项待审批')`)
      assert.equal(
        await evaluate('window.__environmentFixture.connectCalls.length'),
        0
      )
      assert.equal(
        await evaluate(
          `window.__environmentFixture.apiCalls.some(call=>call.input.operation==='approvals'&&call.input.taskId===${JSON.stringify(queuedId)})`
        ),
        false
      )

      await clickReturn(remoteId, taskId)
      await until(currentTask('Original SSH task conversation'))
      assert.equal(
        await evaluate(
          `document.querySelector('.runtime-task-list button.active')?.textContent.includes(${JSON.stringify(taskId.slice(0, 8))})`
        ),
        true
      )
      assert.deepEqual(
        await evaluate('window.__environmentFixture.connectCalls'),
        [remoteId]
      )
      await command(`select(${JSON.stringify(localId)})`)
      await until(`${rowText(remoteId, taskId)}.includes('1 项待审批')`)

      await command(`pending(${JSON.stringify(taskId)},2)`)
      await command(`emit(${JSON.stringify(remoteId)},'approval.pending')`)
      await until(`${rowText(remoteId, taskId)}.includes('2 项待审批')`)
      await command(`pending(${JSON.stringify(taskId)},0)`)
      await command(`emit(${JSON.stringify(remoteId)},'approval.closed')`)
      await until(`${rowText(remoteId, taskId)}.includes('0 项待审批')`)
      await command(`pending(${JSON.stringify(taskId)},1)`)
      await command(`emit(${JSON.stringify(remoteId)},'approval.pending')`)
      await until(`${rowText(remoteId, taskId)}.includes('1 项待审批')`)
      await command(`failApprovals(${JSON.stringify(remoteId)},true)`)
      await command(`emit(${JSON.stringify(remoteId)},'approval.closed')`)
      await until(
        `${row(remoteId, taskId)}?.closest('ul')?.parentElement.textContent.includes('状态待同步')`
      )
      assert.equal(
        await evaluate(`${rowText(remoteId, taskId)}.includes('1 项待审批')`),
        true
      )
      await command(`failApprovals(${JSON.stringify(remoteId)},false)`)
      await command(
        `status(${JSON.stringify(remoteId)},{state:'disconnected'})`
      )
      await until(
        `${row(remoteId, taskId)}?.closest('ul')?.parentElement.textContent.includes('未连接，保留最后状态')`
      )
      assert.equal(
        await evaluate(
          `${row(remoteId, taskId)}?.closest('ul')?.parentElement.textContent.includes('最后同步')`
        ),
        true
      )
      assert.equal(
        await evaluate(`${rowText(remoteId, taskId)}.includes('1 项待审批')`),
        true
      )
      await command(`pending(${JSON.stringify(secondTaskId)},2)`)
      await command(`emit(${JSON.stringify(secondId)},'approval.pending')`)
      await until(`${rowText(secondId, secondTaskId)}.includes('2 项待审批')`)
      assert.equal(
        await evaluate(`${rowText(remoteId, taskId)}.includes('1 项待审批')`),
        true
      )

      // Keep an old instance's real asynchronous response pending across reconnect
      // and a user-requested connect that authenticates a replacement instance.
      await command(`hold(${JSON.stringify(remoteId)})`)
      await command(`status(${JSON.stringify(remoteId)},{state:'connected'})`)
      await until('window.__environmentFixture.held.length===1')
      await command(
        `changeOnConnect(${JSON.stringify(remoteId)},${JSON.stringify(newInstance)})`
      )
      const beforeReplacement = await evaluate(
        `window.__environmentFixture.apiCalls.filter(call=>call.connectionId===${JSON.stringify(remoteId)}&&call.input.operation==='task').length`
      )
      await clickReturn(remoteId, taskId)
      await until(
        `document.querySelector('[role="alert"]')?.textContent.includes('实例已变化')`
      )
      assert.equal(
        await evaluate(
          `window.__environmentFixture.apiCalls.filter(call=>call.connectionId===${JSON.stringify(remoteId)}&&call.input.operation==='task').length`
        ),
        beforeReplacement
      )
      await command('release()')
      await command(`select(${JSON.stringify(localId)})`)
      await until(`${rowText(remoteId, taskId)}.includes('排队中')`)
      assert.equal(
        await evaluate(`${rowText(remoteId, taskId)}.includes('0 项待审批')`),
        true
      )
      assert.equal(
        await evaluate(`${rowText(remoteId, taskId)}.includes('运行中')`),
        false
      )

      // Even after matching connection authentication, a foreign task response
      // must never become the selected conversation.
      await command(
        `taskInstance(${JSON.stringify(remoteId)},${JSON.stringify(remoteInstance)})`
      )
      await clickReturn(remoteId, taskId)
      await until(
        `document.querySelector('[role="alert"]')?.textContent.includes('归属已变化')`
      )
      assert.equal(
        await evaluate(currentTask('Original SSH task conversation')),
        false
      )
      assert.equal(
        await evaluate(
          '!!document.querySelector(".runtime-task-list button.active")'
        ),
        false
      )
      await command(`taskInstance(${JSON.stringify(remoteId)},null)`)
      await command(`select(${JSON.stringify(localId)})`)
      await until(`${rowText(remoteId, taskId)}.includes('排队中')`)
      await clickReturn(remoteId, taskId)
      await until(currentTask('New instance task conversation'))
      await command(`select(${JSON.stringify(localId)})`)
      await command(`remove(${JSON.stringify(secondId)})`)
      await until(`!${row(secondId, secondTaskId)}`)
      await until(`${rowText(remoteId, taskId)}.includes('排队中')`)
      const observed =
        await evaluate(`({apiCalls:window.__environmentFixture.apiCalls,
        mutations:window.__environmentFixture.mutations,csp:window.__environmentCsp})`)
      assert.deepEqual(observed.mutations, [])
      assert.ok(
        observed.apiCalls.every((call: { input: { operation: string } }) =>
          [
            'instance',
            'tasks',
            'task',
            'approvals',
            'capabilities',
            'model',
            'materials'
          ].includes(call.input.operation)
        )
      )
      assert.deepEqual(observed.csp, [])
      assert.deepEqual(page.exceptions, [])
      assert.ok(page.requests.every((url) => url === origin + '/'))
      assert.deepEqual(served, ['GET /'])
    } finally {
      await page?.close()
      await new Promise<void>((resolve) => {
        server.close(() => resolve())
        server.closeAllConnections()
      })
    }
  }
)
