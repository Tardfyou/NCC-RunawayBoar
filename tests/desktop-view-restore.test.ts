import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { createServer } from 'node:http'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { build } from 'esbuild'
import { projectReport } from '../src/report/report.js'
import { browser } from './fixtures/browser.js'

const ids = {
  remote: 'ac0dc6c7-c207-4960-81d9-6dd4a0ae2216',
  local: '006e163b-8617-41ac-90d2-581478006ae6',
  added: '850db6a0-769b-4051-a7c5-35792b5b22f7',
  instance: 'aa35e740-7e4b-477c-8c85-5f8d85ad10ba',
  changed: 'ca72c9f2-f7d9-4825-9c2f-4587c98726c0',
  localInstance: '87ee6288-5412-4308-aa6a-b823b0dc640f',
  restoration: 'b1bd1473-e96f-4267-adde-bfcfb9365090',
  restored: '74591bab-5e5b-4da5-b962-457981f56c04',
  first: '4d79ad5e-fcfd-40bd-9d2f-31fa736600da',
  second: 'cbe42f2b-0430-4a89-8b07-78cd87b4ed6a'
}
const storageKey = 'ncc-runtime-view-v1'
const report = projectReport([])
const compiled = build({
  stdin: {
    contents: "import './web/main.tsx'",
    resolveDir: process.cwd(),
    sourcefile: 'desktop-view-restore-renderer.tsx',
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

async function fixture() {
  const bundle = (await compiled).outputFiles[0]!.text,
    css = [
      'web/theme.css',
      'web/style.css',
      'web/home.css',
      'web/verification.css',
      'web/runtime.css',
      'web/vendor/academic/liquid-glass.css',
      'web/vendor/aisafety-overview/scan.css',
      'web/overview.css'
    ]
      .map((path) => readFileSync(path, 'utf8'))
      .join('\n'),
    hash = (text: string) =>
      "'sha256-" + createHash('sha256').update(text).digest('base64') + "'",
    config = {
      currentId: ids.remote,
      user: 'owner',
      instanceId: ids.instance,
      restorationId: ids.restoration,
      disconnected: false,
      unavailableStorage: false,
      missingTask: false,
      taskOverride: '',
      holdOperation: ''
    },
    served: string[] = []
  const server = createServer((request, response) => {
    served.push((request.method ?? '') + ' ' + (request.url ?? ''))
    if (
      request.method !== 'GET' ||
      !/^\/(?:\?page=\d+)?$/u.test(request.url ?? '')
    )
      return void response.writeHead(404).end()
    const stub = `
const ids=${JSON.stringify(ids)},initial=${JSON.stringify(config)},report=${JSON.stringify(report)};
const clone=value=>JSON.parse(JSON.stringify(value));
let user=initial.user,revision=0,missingTask=initial.missingTask,taskOverride=initial.taskOverride||null;
const state={platform:'darwin',currentId:initial.currentId,defaultId:initial.currentId,autoConnect:true,background:false,
  connections:[{id:ids.remote,kind:'ssh',name:'Original SSH',instanceId:initial.instanceId,state:initial.disconnected?'error':'connected'},
    {id:ids.local,kind:'local',name:'Local workspace',instanceId:ids.localInstance,state:'disconnected'}],
  local:{state:'available',detail:'Fixture local environment',restorationId:initial.restorationId}};
const calls=[],mutations=[],connects=[],subscriptions=[],held=[],holds=new Set(initial.holdOperation?[initial.holdOperation]:[]),stateListeners=new Set(),eventListeners=new Set();
const publish=()=>{state.local.detail='Fixture revision '+(++revision);for(const callback of stateListeners)callback();};
const refuse=operation=>{mutations.push(operation);throw new Error('Forbidden fixture write: '+operation);};
const task=(connectionId,taskId)=>({id:taskId,instanceId:taskOverride??state.connections.find(item=>item.id===connectionId).instanceId,
  workspaceId:'default',modelId:'default',state:'completed',createdAt:'2026-10-23T00:00:00.000Z',
  updatedAt:'2026-10-23T00:00:00.000Z',root:null,turn:1,materialIds:[]});
const reply=(operation,value)=>holds.delete(operation)?new Promise(resolve=>held.push({operation,value:clone(value),resolve})):clone(value);
window.tianpeng={
 state:async()=>clone(state),
 api:async(connectionId,input)=>{
  calls.push({connectionId,input:clone(input),user,revision,instanceId:state.connections.find(item=>item.id===connectionId)?.instanceId,
    restorationId:state.local.restorationId});
  const connection=state.connections.find(item=>item.id===connectionId);
  if(!connection||connection.state!=='connected')throw new Error('Fixture transport unavailable');
  if(input.operation==='instance')return reply('instance',{protocolVersion:1,instanceId:connection.instanceId,
    identity:{userId:user,role:'observer'},workspaces:[{id:'default',label:'Fixture workspace',models:[{id:'default',label:'Fixture model'}]}]});
  if(input.operation==='tasks')return reply('tasks',{tasks:missingTask?[]:[task(connectionId,ids.first),task(connectionId,ids.second)]});
  if(input.operation==='task'){
    if(missingTask)throw new Error('任务不存在。');
    const value=task(connectionId,input.taskId);
    return reply('task',{task:value,messages:[{cursor:1,id:'7654842d-c0d5-4fe3-b6e1-df379efb5106',taskId:value.id,
      kind:'assistant.message',time:'2026-10-23T00:00:00.000Z',
      data:{text:'PRIVATE CONVERSATION '+user+' '+value.instanceId+' '+value.id}}]});
  }
  if(input.operation==='approvals')return {approvals:[]};
  if(input.operation==='report')return reply('report',report);
  if(input.operation==='capabilities')return {canExecute:false,model:{configured:false},strict:{ready:false,checks:[]}};
  if(input.operation==='model')return {configurable:false,settings:null};
  if(input.operation==='materials')return {batches:[]};
  return refuse(input.operation);
 },
 connect:async connectionId=>{connects.push(connectionId);throw new Error('Restoring views must not connect environments');},
 subscribe:async(connectionId,after)=>{subscriptions.push({connectionId,after});return true;},
 onState:callback=>{stateListeners.add(callback);return ()=>stateListeners.delete(callback);},
 onEvent:callback=>{eventListeners.add(callback);return ()=>eventListeners.delete(callback);},
 saveConnection:()=>refuse('saveConnection'),chooseKey:()=>refuse('chooseKey'),scanHost:()=>refuse('scanHost'),
 trustHost:()=>refuse('trustHost'),disconnect:()=>refuse('disconnect'),preferences:()=>refuse('preferences'),
 local:()=>refuse('local'),localMaintenance:()=>refuse('localMaintenance')
};
window.__viewFixture={ids,state,calls,mutations,connects,held,subscriptions,
 ready:()=>stateListeners.size===1&&eventListeners.size===1,
 currentReady:()=>calls.some(call=>call.revision===revision&&call.connectionId===state.currentId&&call.input.operation==='tasks'),
 hold:operation=>holds.add(operation),
 release:async operation=>{for(const item of held.filter(item=>!operation||item.operation===operation)){
   held.splice(held.indexOf(item),1);item.resolve(item.value);}await new Promise(resolve=>setTimeout(resolve,0));},
 user:value=>{user=value;publish();},
 status:value=>{Object.assign(state.connections.find(item=>item.id===state.currentId),value);publish();},
 restore:value=>{state.local.restorationId=value;publish();},
 select:id=>{state.currentId=id;publish();},
 add:()=>{state.connections.push({id:ids.added,kind:'ssh',name:'Added SSH',instanceId:ids.instance,state:'connected'});publish();},
 remove:id=>{state.connections=state.connections.filter(item=>item.id!==id);if(state.currentId===id)state.currentId=null;publish();},
 readd:()=>{state.connections.push({id:ids.remote,kind:'ssh',name:'Original SSH',instanceId:ids.instance,state:'connected'});state.currentId=ids.remote;publish();},
 badTask:value=>{taskOverride=value;},
 missing:value=>{missingTask=value;},
 publish,
 snapshot:()=>clone({state,user})
};
if(initial.unavailableStorage){Storage.prototype.getItem=()=>{throw new Error('Fixture storage unavailable')};
 Storage.prototype.setItem=()=>{throw new Error('Fixture storage unavailable')};}
`
    const policy = `default-src 'none'; script-src ${hash(stub)} ${hash(bundle)}; style-src ${hash(css)}; style-src-attr 'none'; connect-src 'none'; base-uri 'none'; form-action 'none'; object-src 'none'`
    assert.doesNotMatch(stub + bundle, /<\/script/iu)
    response
      .writeHead(200, {
        'content-type': 'text/html; charset=utf-8',
        'content-security-policy': policy,
        'cache-control': 'no-store'
      })
      .end(
        `<!doctype html><html lang="zh-CN"><meta charset="utf-8"><title>Desktop view restore fixture</title><style>${css}</style><body><div id="app"></div><script type="application/json" id="data">${JSON.stringify(report)}</script><script type="application/json" id="context">{"online":true}</script><script>${stub}</script><script>${bundle}</script></body></html>`
      )
  })
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject)
    server.listen(0, '127.0.0.1', resolve)
  })
  const origin =
      'http://127.0.0.1:' + (server.address() as { port: number }).port,
    page = await browser(),
    scratch = mkdtempSync(join(tmpdir(), 'ncc-view-test-'))
  await page.viewport(1440, 1200)
  let reload = 0
  const evaluate = page.evaluate,
    until = async (condition: string) => {
      const deadline = Date.now() + 5000
      while (!(await evaluate(condition))) {
        if (Date.now() >= deadline)
          assert.fail(
            'View did not settle: ' +
              condition +
              '\n' +
              JSON.stringify({
                exceptions: page.exceptions,
                view: await evaluate(
                  '({text:document.getElementById("app").innerText.slice(-5000),csp:window.__nccCspViolations,fixture:window.__viewFixture?.snapshot(),click:window.__viewClick,calls:window.__viewFixture?.calls.slice(-20)})'
                )
              })
          )
        await new Promise((resolve) => setTimeout(resolve, 10))
      }
    },
    command = (expression: string) =>
      evaluate('window.__viewFixture.' + expression),
    click = async (selector: string) => {
      await evaluate(
        `document.querySelector(${JSON.stringify(selector)}).click()`
      )
    },
    markButton = async (text: string, marker: string) => {
      if (text === '查看示例') {
        await evaluate(
          "document.querySelector('[data-page=environments]').click()"
        )
        await until("!document.getElementById('environments').hidden")
      }
      await evaluate(
        `(()=>{const button=[...document.querySelectorAll('button')].find(button=>!button.closest('[hidden]')&&button.textContent.includes(${JSON.stringify(text)}));if(!button)throw new Error('Missing button '+${JSON.stringify(text)});button.dataset.viewTest=${JSON.stringify(marker)}})()`
      )
      return `button[data-view-test="${marker}"]`
    },
    agent = async () => {
      await evaluate("document.querySelector('[data-page=agent]').click()")
      await until("!document.getElementById('agent').hidden")
    },
    selectTask = async (taskId = ids.first) => {
      await agent()
      await until('window.__viewFixture.currentReady()')
      await until(
        `!![...document.querySelectorAll('.runtime-task-list button')].find(button=>button.textContent.includes(${JSON.stringify(taskId.slice(0, 8))}))`
      )
      await evaluate(
        `(()=>{document.querySelectorAll('button[data-view-test=task]').forEach(button=>delete button.dataset.viewTest);[...document.querySelectorAll('.runtime-task-list button')].find(button=>button.textContent.includes(${JSON.stringify(taskId.slice(0, 8))})).dataset.viewTest='task'})()`
      )
      await click('button[data-view-test="task"]')
      await until(
        `document.querySelector('.runtime-messages').textContent.includes(${JSON.stringify(taskId)})`
      )
    },
    inspect = async () => {
      await agent()
      await click(await markButton('查看检测与证据', 'inspect'))
      await until(
        "location.hash==='#overview'&&document.querySelector('.runtime-location').textContent.includes('任务证据')"
      )
    },
    load = async () => {
      await page.open(origin + '/?page=' + ++reload + '#agent')
      await until('window.__viewFixture?.ready()')
      await until(
        "document.body.textContent.includes('Fixture workspace')||window.__viewFixture.state.connections.find(c=>c.id===window.__viewFixture.state.currentId)?.state!=='connected'"
      )
    },
    stored = () =>
      evaluate(
        `JSON.parse(localStorage.getItem(${JSON.stringify(storageKey)})??'null')`
      ),
    blank =
      "!document.querySelector('.runtime-task-list button.active')&&!document.querySelector('.runtime-messages')?.textContent.includes('PRIVATE CONVERSATION')",
    clean = async () => {
      assert.deepEqual(await command('mutations'), [])
      assert.deepEqual(await command('connects'), [])
      assert.deepEqual(await evaluate('window.__nccCspViolations'), [])
      assert.deepEqual(page.exceptions, [])
    }
  return {
    page,
    config,
    origin,
    evaluate,
    until,
    command,
    click,
    markButton,
    agent,
    selectTask,
    inspect,
    load,
    stored,
    blank,
    clean,
    scratch,
    close: async () => {
      await page.close()
      await new Promise<void>((resolve) => server.close(() => resolve()))
      rmSync(scratch, { recursive: true, force: true })
      assert(served.every((item) => /^GET \/\?page=\d+$/u.test(item)))
    }
  }
}

/** Real product App + Chromium, finite IPC service replies, no model, VM, or business writes. */
test(
  'reopening restores only authenticated bounded task/report references and respects explicit blank/example/import choices',
  { timeout: 60_000 },
  async () => {
    const f = await fixture()
    try {
      await f.load()
      assert.equal(
        await f.command(
          "calls.some(call=>call.input.operation==='task'||call.input.operation==='report')"
        ),
        false
      )
      await f.selectTask()
      await f.inspect()
      const saved = await f.stored()
      assert.deepEqual(saved, {
        schemaVersion: 1,
        views: [
          {
            connectionId: ids.remote,
            instanceId: ids.instance,
            userId: 'owner',
            restorationId: null,
            taskId: ids.first,
            reportTaskId: ids.first
          }
        ]
      })
      assert.doesNotMatch(
        JSON.stringify(saved),
        /PRIVATE|token|key|text|messages|approval/iu
      )
      await f.load()
      await f.until("location.hash==='#overview'")
      await f.until(
        `document.querySelector('.runtime-messages').textContent.includes(${JSON.stringify(ids.first)})`
      )
      const calls = await f.command('calls')
      const taskAt = calls.findIndex(
          (call: any) => call.input.operation === 'task'
        ),
        reportAt = calls.findIndex(
          (call: any) => call.input.operation === 'report'
        )
      assert(
        taskAt > 0 &&
          calls
            .slice(0, taskAt)
            .some((call: any) => call.input.operation === 'instance')
      )
      assert(
        reportAt > taskAt &&
          calls
            .slice(taskAt, reportAt)
            .some((call: any) => call.input.operation === 'instance')
      )

      // Preserve the reference across transport loss, including a disconnected reload.
      await f.command("status({state:'error'})")
      assert.deepEqual(await f.stored(), saved)
      f.config.disconnected = true
      await f.load()
      assert.deepEqual(await f.stored(), saved)
      assert.equal(
        await f.command(
          "calls.some(call=>call.input.operation==='task'||call.input.operation==='report')"
        ),
        false
      )
      await f.command("status({state:'connected'})")
      await f.until("location.hash==='#overview'")
      f.config.disconnected = false

      // Explicit blank is persisted; reload must not choose the first task automatically.
      await f.agent()
      await f.click(await f.markButton('新建对话', 'blank'))
      await f.until(f.blank)
      assert.equal((await f.stored()).views[0].taskId, null)
      await f.load()
      await f.until(f.blank)
      assert.equal(
        await f.command(
          "calls.some(call=>call.input.operation==='task'||call.input.operation==='report')"
        ),
        false
      )

      // Example and offline imports clear only the report reference; task selection remains.
      await f.selectTask()
      await f.inspect()
      await f.agent()
      await f.click(await f.markButton('查看示例', 'example'))
      await f.until("location.hash==='#home'")
      assert.equal((await f.stored()).views[0].reportTaskId, null)
      await f.load()
      await f.until(
        `document.querySelector('.runtime-messages').textContent.includes(${JSON.stringify(ids.first)})`
      )
      assert.equal(
        await f.command("calls.some(call=>call.input.operation==='report')"),
        false
      )
      assert.equal(await f.evaluate('location.hash'), '#agent')
      await f.inspect()
      const imported = join(f.scratch, 'offline-report.json')
      writeFileSync(imported, JSON.stringify(report))
      await f.page.upload('input[aria-label="导入脱敏证据报告"]', imported)
      await f.until(
        "document.querySelector('.runtime-location').textContent.includes('导入的脱敏报告')"
      )
      assert.equal((await f.stored()).views[0].reportTaskId, null)
      await f.load()
      await f.until(
        `document.querySelector('.runtime-messages').textContent.includes(${JSON.stringify(ids.first)})`
      )
      assert.equal(
        await f.command("calls.some(call=>call.input.operation==='report')"),
        false
      )
      await f.clean()
    } finally {
      await f.close()
    }
  }
)

test(
  'scope changes, deleted connections, corrupt storage, and late reads cannot restore or overwrite another view',
  { timeout: 75_000 },
  async () => {
    const f = await fixture()
    try {
      await f.load()
      await f.selectTask()
      await f.inspect()
      await f.command('add()')
      await f.command(`select(${JSON.stringify(ids.added)})`)
      await f.until(f.blank)
      assert.equal(
        await f.command(
          `calls.some(call=>call.connectionId===${JSON.stringify(ids.added)}&&['task','report'].includes(call.input.operation))`
        ),
        false
      )
      await f.command(`select(${JSON.stringify(ids.remote)})`)
      await f.until(
        "location.hash==='#overview'&&document.querySelector('.runtime-location').textContent.includes('Original SSH')"
      )
      await f.command(`remove(${JSON.stringify(ids.remote)})`)
      await f.until(
        `!JSON.parse(localStorage.getItem(${JSON.stringify(storageKey)})).views.some(entry=>entry.connectionId===${JSON.stringify(ids.remote)})`
      )
      await f.command('readd()')
      await f.until(f.blank)

      // The same task UUID on a different service instance is never a restored selection.
      await f.selectTask()
      await f.inspect()
      f.config.instanceId = ids.changed
      await f.load()
      await f.until(f.blank)
      assert.equal(
        await f.command(
          "calls.some(call=>['task','report'].includes(call.input.operation))"
        ),
        false
      )
      assert.deepEqual((await f.stored()).views, [])
      await f.selectTask()
      await f.inspect()
      f.config.user = 'second_owner'
      await f.load()
      await f.until(f.blank)
      assert.equal(
        await f.command(
          "calls.some(call=>['task','report'].includes(call.input.operation))"
        ),
        false
      )
      assert.deepEqual((await f.stored()).views, [])

      // A local restore keeps instance UUID but invalidates the previous machine view.
      f.config.currentId = ids.local
      f.config.instanceId = ids.instance
      // Local connection is explicitly selected/connected in the fixture, never by the renderer.
      await f.load()
      await f.command("status({state:'connected'})")
      await f.selectTask()
      await f.inspect()
      f.config.restorationId = ids.restored
      await f.load()
      assert.deepEqual((await f.stored()).views, [])
      assert.equal(
        await f.command(
          "calls.some(call=>['task','report'].includes(call.input.operation))"
        ),
        false
      )
      await f.command("status({state:'connected'})")
      await f.selectTask()
      await f.agent()

      // Delayed old report is discarded on selection changes and on local restoration changes.
      await f.command("hold('report')")
      await f.click(await f.markButton('查看检测与证据', 'delayed'))
      await f.until(
        "window.__viewFixture.held.some(item=>item.operation==='report')"
      )
      await f.selectTask(ids.second)
      await f.command("release('report')")
      await f.until('!window.__viewFixture.held.length')
      assert.equal(await f.evaluate('location.hash'), '#agent')
      assert.equal((await f.stored()).views[0].taskId, ids.second)
      assert.equal((await f.stored()).views[0].reportTaskId, null)
      await f.command("hold('report')")
      await f.click(await f.markButton('查看检测与证据', 'restore-delayed'))
      await f.until(
        "window.__viewFixture.held.some(item=>item.operation==='report')"
      )
      await f.command(`restore(${JSON.stringify(ids.restoration)})`)
      await f.until(f.blank)
      await f.command("release('report')")
      assert.equal(await f.evaluate('location.hash'), '#agent')
      assert.deepEqual((await f.stored()).views, [])

      // A task-list response from before a restoration must not repopulate old rows.
      await f.command("hold('tasks')")
      await f.command('publish()')
      await f.until(
        "window.__viewFixture.held.some(item=>item.operation==='tasks')"
      )
      await f.command('missing(true)')
      await f.command(`restore(${JSON.stringify(ids.restored)})`)
      await f.until(
        "document.querySelector('.runtime-task-list').textContent.includes('还没有任务')"
      )
      await f.command("release('tasks')")
      assert.equal(
        await f.evaluate(
          "document.querySelectorAll('.runtime-task-list button').length"
        ),
        1
      )

      // Delayed responses from old service users or instances also lose their context.
      await f.command('missing(false)')
      await f.command('publish()')
      await f.selectTask()
      await f.command("hold('report')")
      await f.click(await f.markButton('查看检测与证据', 'user-delayed'))
      await f.until(
        "window.__viewFixture.held.some(item=>item.operation==='report')"
      )
      await f.command("user('third_owner')")
      await f.until(f.blank)
      await f.command("release('report')")
      assert.equal(await f.evaluate('location.hash'), '#agent')
      await f.selectTask()
      await f.command("hold('report')")
      await f.click(await f.markButton('查看检测与证据', 'instance-delayed'))
      await f.until(
        "window.__viewFixture.held.some(item=>item.operation==='report')"
      )
      await f.command(`status({instanceId:${JSON.stringify(ids.changed)}})`)
      await f.until(f.blank)
      await f.command("release('report')")
      assert.equal(await f.evaluate('location.hash'), '#agent')

      // Explicit example/import cancel reports already in flight as well.
      await f.selectTask()
      await f.command("hold('report')")
      await f.click(await f.markButton('查看检测与证据', 'example-delayed'))
      await f.until(
        "window.__viewFixture.held.some(item=>item.operation==='report')"
      )
      await f.click(await f.markButton('查看示例', 'late-example'))
      await f.command("release('report')")
      await f.until("location.hash==='#home'")
      assert.equal((await f.stored()).views[0].reportTaskId, null)
      await f.agent()
      await f.command("hold('report')")
      await f.click(await f.markButton('查看检测与证据', 'import-delayed'))
      await f.until(
        "window.__viewFixture.held.some(item=>item.operation==='report')"
      )
      const imported = join(f.scratch, 'offline-late.json')
      writeFileSync(imported, JSON.stringify(report))
      await f.page.upload('input[aria-label="导入脱敏证据报告"]', imported)
      await f.until(
        "document.querySelector('.runtime-location').textContent.includes('导入的脱敏报告')"
      )
      await f.command("release('report')")
      assert.equal((await f.stored()).views[0].reportTaskId, null)
      assert.equal(
        await f.evaluate(
          "document.querySelector('.runtime-location').textContent.includes('导入的脱敏报告')"
        ),
        true
      )

      // Invalid task ownership and missing references show no remembered conversation/report.
      f.config.currentId = ids.remote
      f.config.user = 'owner'
      f.config.instanceId = ids.instance
      await f.load()
      await f.selectTask()
      await f.inspect()
      f.config.missingTask = true
      await f.load()
      await f.until("document.body.textContent.includes('任务不存在')")
      await f.until(f.blank)
      assert.equal(
        await f.command("calls.some(call=>call.input.operation==='report')"),
        false
      )
      f.config.missingTask = false
      await f.load()
      await f.until("location.hash==='#overview'")
      f.config.taskOverride = ids.changed
      await f.load()
      await f.until(
        "document.body.textContent.includes('上次任务不属于当前服务实例')"
      )
      await f.until(f.blank)
      assert.deepEqual((await f.stored()).views, [])
      assert.equal(
        await f.command("calls.some(call=>call.input.operation==='report')"),
        false
      )
      f.config.taskOverride = ''
      await f.load()
      await f.selectTask()
      await f.inspect()
      // A deliberate blank also wins while the saved conversation itself is still loading.
      f.config.holdOperation = 'task'
      await f.load()
      await f.until(
        "window.__viewFixture.held.some(item=>item.operation==='task')"
      )
      await f.click(await f.markButton('新建对话', 'loading-blank'))
      await f.command("release('task')")
      await f.until(f.blank)
      assert.equal((await f.stored()).views[0].taskId, null)
      assert.equal(
        await f.command("calls.some(call=>call.input.operation==='report')"),
        false
      )
      f.config.holdOperation = ''
      await f.evaluate(
        `localStorage.setItem(${JSON.stringify(storageKey)},'{broken')`
      )
      await f.load()
      await f.until(f.blank)
      assert.equal(
        await f.command(
          "calls.some(call=>['task','report'].includes(call.input.operation))"
        ),
        false
      )
      await f.clean()
      f.config.unavailableStorage = true
      await f.load()
      await f.selectTask()
      await f.inspect()
      await f.agent()
      await f.click(await f.markButton('新建对话', 'storage-blank'))
      await f.until(f.blank)
      await f.clean()
    } finally {
      await f.close()
    }
  }
)

test(
  'new task input and explicit navigation win over pending restore while normal continuation and manual reports remain selected',
  { timeout: 60_000 },
  async () => {
    const f = await fixture()
    try {
      await f.load()
      await f.selectTask()
      await f.inspect()
      f.config.holdOperation = 'task'
      await f.load()
      await f.until(
        "window.__viewFixture.held.some(item=>item.operation==='task')"
      )
      const prompt = 'A new task entered while the remembered task is loading'
      await f.page.input('agent-task', prompt)
      await f.command("release('task')")
      await f.until('!window.__viewFixture.held.length')
      await f.until(f.blank)
      assert.equal(await f.evaluate('location.hash'), '#agent')
      assert.equal(
        await f.evaluate(
          "document.querySelector('label[for=agent-task]').textContent"
        ),
        '任务内容'
      )
      assert.equal(
        await f.evaluate("document.getElementById('agent-task').value"),
        prompt
      )
      assert.equal((await f.stored()).views[0].taskId, null)
      assert.equal((await f.stored()).views[0].reportTaskId, null)
      assert.equal(
        await f.command("calls.some(call=>call.input.operation==='report')"),
        false
      )

      // Existing conversations keep their continuation semantics and manual reports.
      f.config.holdOperation = ''
      await f.selectTask()
      await f.page.input(
        'agent-task',
        'Continue the explicitly selected conversation'
      )
      assert.match(
        await f.evaluate(
          "document.querySelector('label[for=agent-task]').textContent"
        ),
        /继续此对话/u
      )
      assert.equal((await f.stored()).views[0].taskId, ids.first)
      await f.inspect()
      assert.equal((await f.stored()).views[0].reportTaskId, ids.first)
      await f.agent()
      await f.page.input(
        'agent-task',
        'Normal continuation retains the already shown report'
      )
      await f.command('publish()')
      await f.until('window.__viewFixture.currentReady()')
      assert.equal((await f.stored()).views[0].taskId, ids.first)
      assert.equal((await f.stored()).views[0].reportTaskId, ids.first)

      // A deliberate page change cancels only the pending automatic report.
      f.config.holdOperation = 'report'
      await f.load()
      await f.until(
        "window.__viewFixture.held.some(item=>item.operation==='report')"
      )
      await f.evaluate("document.querySelector('[data-page=policies]').click()")
      await f.until("location.hash==='#policies'")
      await f.command("release('report')")
      await f.until('!window.__viewFixture.held.length')
      assert.equal(await f.evaluate('location.hash'), '#policies')
      assert.equal((await f.stored()).views[0].taskId, ids.first)
      assert.equal((await f.stored()).views[0].reportTaskId, null)
      await f.clean()
    } finally {
      await f.close()
    }
  }
)
