import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { createServer } from 'node:http'
import { build } from 'esbuild'
import { browser } from './fixtures/browser.js'

/** Real renderer and finite fixture IPC only; native dialogs, disks and virtualization are not exercised. */
test(
  'local maintenance UI gates passwords and state, sends finite IPC, and clears secrets without persisting them',
  { timeout: 30_000 },
  async () => {
    const stub = String.raw`
window.__maintenanceCalls=[];
window.__maintenancePending=[];
window.__maintenanceBusy=[];
window.__maintenanceCompleted=0;
window.__maintenanceStorageWrites=[];
const originalSetItem=Storage.prototype.setItem;
Storage.prototype.setItem=function(key,value){
  window.__maintenanceStorageWrites.push({key:String(key),value:String(value)});
  return originalSetItem.call(this,key,value);
};
window.tianpeng={localMaintenance(input){
  window.__maintenanceCalls.push(JSON.parse(JSON.stringify(input)));
  return new Promise((resolve,reject)=>window.__maintenancePending.push({resolve,reject}));
}};
`
    const compiled = await build({
      stdin: {
        contents: `
import './web/import.ts'; // Reuse the product's CSP-compatible schema initialization.
import React, { useLayoutEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { LocalMaintenance } from './web/components/LocalMaintenance.tsx';
function Harness() {
  const [local,setLocal]=useState({state:'available',detail:'Renderer fixture'});
  const [disabled,setDisabled]=useState(false);
  useLayoutEffect(()=>{window.__maintenanceHarness={setLocal,setDisabled};},[]);
  return <LocalMaintenance local={local} disabled={disabled}
    onBusyChange={busy=>window.__maintenanceBusy.push(busy)}
    onComplete={async()=>{window.__maintenanceCompleted++;}} />;
}
createRoot(document.getElementById('root')).render(<Harness />);
`,
        resolveDir: process.cwd(),
        loader: 'tsx',
        sourcefile: 'desktop-maintenance-renderer-fixture.tsx'
      },
      bundle: true,
      write: false,
      format: 'iife',
      platform: 'browser',
      jsx: 'automatic',
      define: { 'process.env.NODE_ENV': '"production"' },
      minify: true
    })
    const bundle = compiled.outputFiles[0]!.text
    assert.doesNotMatch(stub + bundle, /<\/script/iu)
    const hash = (script: string) =>
      "'sha256-" + createHash('sha256').update(script).digest('base64') + "'"
    const policy = `default-src 'none'; script-src ${hash(stub)} ${hash(bundle)}; connect-src 'none'; base-uri 'none'; form-action 'none'; object-src 'none'`
    const html = `<!doctype html><html lang="zh-CN"><meta charset="utf-8"><title>Local maintenance renderer fixture</title><body><main id="root"></main><script>${stub}</script><script>${bundle}</script></body></html>`
    const served: { method: string | undefined; path: string | undefined }[] =
      []
    const server = createServer((request, response) => {
      served.push({ method: request.method, path: request.url })
      if (request.url !== '/' || request.method !== 'GET') {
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
    const address = server.address() as { port: number },
      origin = 'http://127.0.0.1:' + address.port
    let page: Awaited<ReturnType<typeof browser>> | undefined
    try {
      page = await browser()
      const evaluate = page.evaluate
      const until = async (expression: string) => {
        const deadline = Date.now() + 3000
        while (!(await evaluate(expression))) {
          if (Date.now() >= deadline)
            assert.fail('Renderer condition did not settle: ' + expression)
          await new Promise((resolve) => setTimeout(resolve, 10))
        }
      }
      const snapshot = () =>
        evaluate(`({
      passwords:[...document.querySelectorAll('input[type="password"]')].map(input=>({value:input.value,disabled:input.disabled,autocomplete:input.autocomplete})),
      buttons:[...document.querySelectorAll('button')].map(button=>button.disabled),
      calls:window.__maintenanceCalls,
      busy:window.__maintenanceBusy,
      completed:window.__maintenanceCompleted,
      alert:document.querySelector('[role="alert"]')?.textContent??'',
      localStorage:localStorage.length,sessionStorage:sessionStorage.length,
      storageWrites:window.__maintenanceStorageWrites,cookie:document.cookie,
      csp:window.__nccCspViolations
    })`)
      const passwords = async (passphrase: string, confirmation?: string) => {
        await evaluate(
          `document.querySelectorAll('input[type="password"]').forEach((input,index)=>input.id='maintenance-password-'+index)`
        )
        await page!.input('maintenance-password-0', passphrase)
        if (confirmation !== undefined)
          await page!.input('maintenance-password-1', confirmation)
        await until(
          `document.querySelector('input[type="password"]').value===${JSON.stringify(passphrase)}`
        )
      }
      const cleared = async (completed: number) => {
        await until(
          `window.__maintenanceCompleted===${completed}&&window.__maintenanceBusy.at(-1)===false&&[...document.querySelectorAll('input[type="password"]')].every(input=>input.value==='')`
        )
      }
      const secret = 'renderer-fixture-passphrase'
      await page.open(origin + '/')
      await until(
        '!!window.__maintenanceHarness&&document.querySelectorAll("button").length===3'
      )
      await page.click('summary')
      assert.deepEqual((await snapshot()).buttons, [true, true, true])

      await passwords('12345678901', '12345678901')
      assert.deepEqual((await snapshot()).buttons, [true, true, true])
      await passwords(secret, secret + '-mismatch')
      assert.deepEqual((await snapshot()).buttons, [true, true, true])
      assert.equal(
        await evaluate(
          'document.body.innerText.includes("两次输入的密码不一致")'
        ),
        true
      )
      await passwords(secret, secret)
      await until('!document.querySelector("button").disabled')
      assert.deepEqual((await snapshot()).buttons, [false, false, true])
      await page.click('button:nth-of-type(1)')
      await until(
        'window.__maintenanceCalls.length===1&&document.querySelector("button").disabled'
      )
      let state = await snapshot()
      assert.deepEqual(state.calls, [
        { operation: 'backup', passphrase: secret }
      ])
      assert.deepEqual(state.buttons, [true, true, true])
      assert.ok(
        state.passwords.every(
          (input: { disabled: boolean; autocomplete: string }) =>
            input.disabled && input.autocomplete === 'off'
        )
      )
      await evaluate('document.querySelector("button").click()')
      assert.equal((await snapshot()).calls.length, 1)
      await evaluate('window.__maintenancePending.shift().resolve({})')
      await cleared(1)

      await passwords(secret, secret)
      await until('!document.querySelector("button:nth-of-type(2)").disabled')
      await page.click('button:nth-of-type(2)')
      await until('window.__maintenanceCalls.length===2')
      await evaluate(
        'window.__maintenancePending.shift().reject(new Error("Fixture maintenance failed"))'
      )
      await cleared(1)
      state = await snapshot()
      assert.equal(state.alert, 'Fixture maintenance failed')
      assert.deepEqual(state.calls[1], {
        operation: 'backup-remove',
        passphrase: secret
      })

      await passwords(secret, secret)
      await page.click('summary')
      await until(
        '!document.querySelector("details").open&&[...document.querySelectorAll("input")].every(input=>input.value==="")'
      )
      await page.click('summary')
      assert.deepEqual(
        (await snapshot()).passwords.map(
          (input: { value: string }) => input.value
        ),
        ['', '']
      )
      await evaluate(
        'window.__maintenanceHarness.setLocal({state:"uninstalled",detail:"Renderer fixture"})'
      )
      await until(
        'document.querySelectorAll("input[type=password]").length===1'
      )
      await passwords('12345678901')
      assert.deepEqual((await snapshot()).buttons, [true, true, true])
      await passwords(secret)
      await until('!document.querySelector("button:nth-of-type(3)").disabled')
      assert.deepEqual((await snapshot()).buttons, [true, true, false])
      await page.click('button:nth-of-type(3)')
      await until('window.__maintenanceCalls.length===3')
      assert.deepEqual((await snapshot()).buttons, [true, true, true])
      await evaluate('window.__maintenancePending.shift().resolve({})')
      await cleared(2)

      for (const localState of ['unavailable', 'preparing']) {
        await evaluate(
          `window.__maintenanceHarness.setLocal({state:${JSON.stringify(localState)},detail:'Renderer fixture'})`
        )
        await passwords(secret)
        assert.deepEqual((await snapshot()).buttons, [true, true, true])
      }
      await evaluate(
        'window.__maintenanceHarness.setLocal({state:"available",detail:"Renderer fixture",maintenance:{operation:"backup",phase:"copying",detail:"Fixture maintenance pending"}})'
      )
      await until('document.querySelector("input").disabled')
      assert.deepEqual((await snapshot()).buttons, [true, true, true])
      await evaluate(
        'window.__maintenanceHarness.setLocal({state:"uninstalled",detail:"Renderer fixture"});window.__maintenanceHarness.setDisabled(true)'
      )
      await until('document.querySelector("input").disabled')
      assert.deepEqual((await snapshot()).buttons, [true, true, true])

      state = await snapshot()
      assert.deepEqual(state.calls, [
        { operation: 'backup', passphrase: secret },
        { operation: 'backup-remove', passphrase: secret },
        { operation: 'restore', passphrase: secret }
      ])
      assert.ok(
        state.calls.every(
          (input: object) =>
            Object.keys(input).sort().join(',') === 'operation,passphrase'
        )
      )
      assert.deepEqual(state.busy, [true, false, true, false, true, false])
      assert.deepEqual(
        [
          state.localStorage,
          state.sessionStorage,
          state.cookie,
          state.storageWrites
        ],
        [0, 0, '', []]
      )
      assert.deepEqual(state.csp, [])
      await page.open(origin + '/')
      await until(
        '!!window.__maintenanceHarness&&document.querySelectorAll("input").length===2'
      )
      state = await snapshot()
      assert.ok(
        state.passwords.every((input: { value: string }) => input.value === '')
      )
      assert.deepEqual(
        [
          state.localStorage,
          state.sessionStorage,
          state.cookie,
          state.storageWrites
        ],
        [0, 0, '', []]
      )
      assert.deepEqual(state.csp, [])
      assert.deepEqual(page.exceptions, [])
      assert.ok(page.requests.every((url) => url === origin + '/'))
      assert.ok(
        served.every(
          (request) => request.method === 'GET' && request.path === '/'
        )
      )
    } finally {
      await page?.close()
      await new Promise<void>((resolve) => {
        server.close(() => resolve())
        server.closeAllConnections()
      })
    }
  }
)

test(
  'restoring a local snapshot resets its renderer cursor once while ordinary reconnects and SSH retain their cursors',
  { timeout: 30_000 },
  async () => {
    const localId = '671fd1a2-d0e7-4618-a30b-8bf036a4c65f',
      sshId = '03e5f027-9b38-46fc-92c6-a358991ffcb8',
      localInstance = '5e44ad74-0fa3-4c9b-9ef7-9092775f3ef4',
      sshInstance = 'c3e5a4f0-23db-4f6a-977d-3ec262fa260d'
    const stub = `
const localId=${JSON.stringify(localId)},sshId=${JSON.stringify(sshId)};
const localInstance=${JSON.stringify(localInstance)},sshInstance=${JSON.stringify(sshInstance)};
let revision=0;
let state={
  connections:[
    {id:localId,name:'Fixture local',kind:'local',state:'connected',instanceId:localInstance},
    {id:sshId,name:'Fixture SSH',kind:'ssh',state:'connected',instanceId:sshInstance}
  ],
  currentId:localId,defaultId:localId,autoConnect:false,background:false,
  platform:'darwin',local:{state:'available',detail:'Renderer state revision 0'}
};
const stateListeners=new Set(),eventListeners=new Set();
const subscriptions=[],apiCalls=[],unexpected=[];
const clone=value=>JSON.parse(JSON.stringify(value));
const refuse=(operation)=>{unexpected.push(operation);throw new Error('Unexpected fixture mutation: '+operation);};
window.tianpeng={
  state:async()=>clone(state),
  api:async(connectionId,input)=>{
    apiCalls.push({connectionId,input:clone(input)});
    if(input.operation==='instance')return {
      instanceId:connectionId===localId?localInstance:sshInstance,
      identity:{userId:'owner',role:'observer'},
      workspaces:[{id:'default',label:'Fixture workspace',models:[{id:'default',label:'Fixture model'}]}]
    };
    if(input.operation==='tasks')return {tasks:[]};
    if(input.operation==='capabilities')return {canExecute:false,model:{configured:false},strict:{ready:false,checks:[]}};
    if(input.operation==='model')return {configurable:false,settings:null};
    if(input.operation==='materials')return {batches:[]};
    return refuse(input.operation);
  },
  subscribe:async(connectionId,after)=>{subscriptions.push({revision,connectionId,after});return true;},
  onState:callback=>{stateListeners.add(callback);return ()=>stateListeners.delete(callback);},
  onEvent:callback=>{eventListeners.add(callback);return ()=>eventListeners.delete(callback);},
  saveConnection:()=>refuse('saveConnection'),chooseKey:()=>refuse('chooseKey'),
  scanHost:()=>refuse('scanHost'),trustHost:()=>refuse('trustHost'),
  connect:()=>refuse('connect'),disconnect:()=>refuse('disconnect'),
  preferences:()=>refuse('preferences'),local:()=>refuse('local'),
  localMaintenance:()=>refuse('localMaintenance')
};
window.__workspaceFixture={subscriptions,apiCalls,unexpected,
  ready:()=>stateListeners.size===1&&eventListeners.size===1,
  state:()=>clone(state),
  publish(connected,restorationId){
    revision++;
    state.connections[0].state=connected?'connected':'disconnected';
    state.currentId=connected?localId:null;
    state.local.detail='Renderer state revision '+revision;
    if(restorationId!==undefined)state.local.restorationId=restorationId;
    for(const callback of stateListeners)callback();
    return revision;
  },
  emit(connectionId,cursor){
    const instanceId=connectionId===localId?localInstance:sshInstance;
    const packet={connectionId,instanceId,event:{cursor,taskId:'9bfe29a6-0f5c-4bd5-87e1-d41c34ba9466',
      id:crypto.randomUUID(),kind:'evidence',time:'2026-10-23T00:00:00.000Z',
      data:{node:{kind:'fixture.event',decision:null,effect:'observed'}}}};
    for(const callback of eventListeners)callback(packet);
  }
};
`
    const compiled = await build({
      stdin: {
        contents: `
import './web/import.ts';
import React from 'react';
import { createRoot } from 'react-dom/client';
import { AgentWorkspace } from './web/components/AgentWorkspace.tsx';
createRoot(document.getElementById('root')).render(<AgentWorkspace page="environments"
  reportSource="Renderer fixture" onInspect={()=>{}} onExample={()=>{}} onConfigure={()=>{}} />);
`,
        resolveDir: process.cwd(),
        loader: 'tsx',
        sourcefile: 'desktop-restoration-cursor-renderer-fixture.tsx'
      },
      bundle: true,
      write: false,
      format: 'iife',
      platform: 'browser',
      jsx: 'automatic',
      define: { 'process.env.NODE_ENV': '"production"' },
      minify: true
    })
    const bundle = compiled.outputFiles[0]!.text,
      hash = (script: string) =>
        "'sha256-" + createHash('sha256').update(script).digest('base64') + "'",
      policy = `default-src 'none'; script-src ${hash(stub)} ${hash(bundle)}; connect-src 'none'; base-uri 'none'; form-action 'none'; object-src 'none'`
    assert.doesNotMatch(stub + bundle, /<\/script/iu)
    const html = `<!doctype html><html lang="zh-CN"><meta charset="utf-8"><title>Restoration cursor renderer fixture</title><body><main id="root"></main><script>${stub}</script><script>${bundle}</script></body></html>`,
      served: string[] = [],
      server = createServer((request, response) => {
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
      const evaluate = page.evaluate,
        until = async (expression: string) => {
          const deadline = Date.now() + 3000
          while (!(await evaluate(expression))) {
            if (Date.now() >= deadline)
              assert.fail(
                'Cursor renderer condition did not settle: ' + expression
              )
            await new Promise((resolve) => setTimeout(resolve, 10))
          }
        },
        subscriptionsAt = (revision: number) =>
          evaluate(
            `window.__workspaceFixture.subscriptions.filter(item=>item.revision===${revision})`
          ),
        publish = async (connected: boolean, restorationId?: string) => {
          const revision = await evaluate(
            `window.__workspaceFixture.publish(${connected},${JSON.stringify(restorationId)})`
          )
          await until(
            `document.body.textContent.includes('Renderer state revision ${revision}')`
          )
          return revision as number
        },
        checkSubscriptions = async (
          revision: number,
          expected: { connectionId: string; after: number }[]
        ) => {
          await until(
            `window.__workspaceFixture.subscriptions.filter(item=>item.revision===${revision}).length===${expected.length}`
          )
          assert.deepEqual(
            (await subscriptionsAt(revision)).map(
              ({
                connectionId,
                after
              }: {
                connectionId: string
                after: number
              }) => ({ connectionId, after })
            ),
            expected
          )
        }
      await page.open(origin + '/')
      await until(
        '!!window.__workspaceFixture&&window.__workspaceFixture.ready()'
      )
      await checkSubscriptions(0, [
        { connectionId: localId, after: 0 },
        { connectionId: sshId, after: 0 }
      ])
      await evaluate(
        `window.__workspaceFixture.emit(${JSON.stringify(localId)},50);window.__workspaceFixture.emit(${JSON.stringify(sshId)},70)`
      )

      const disconnected = await publish(false)
      await checkSubscriptions(disconnected, [
        { connectionId: sshId, after: 70 }
      ])
      const reconnected = await publish(true)
      await checkSubscriptions(reconnected, [
        { connectionId: localId, after: 50 },
        { connectionId: sshId, after: 70 }
      ])

      const restorationId = '5decc9eb-c526-4fc2-8fbd-d795536e9270'
      await publish(true, restorationId)
      const restoredDisconnect = await publish(false)
      await checkSubscriptions(restoredDisconnect, [
        { connectionId: sshId, after: 70 }
      ])
      const restoredReconnect = await publish(true)
      await checkSubscriptions(restoredReconnect, [
        { connectionId: localId, after: 0 },
        { connectionId: sshId, after: 70 }
      ])

      // A later state refresh with the same receipt must keep new events already read.
      await evaluate(
        `window.__workspaceFixture.emit(${JSON.stringify(localId)},8)`
      )
      await publish(true, restorationId)
      const laterDisconnect = await publish(false)
      await checkSubscriptions(laterDisconnect, [
        { connectionId: sshId, after: 70 }
      ])
      const laterReconnect = await publish(true)
      await checkSubscriptions(laterReconnect, [
        { connectionId: localId, after: 8 },
        { connectionId: sshId, after: 70 }
      ])

      const observed = await evaluate(
        `({state:window.__workspaceFixture.state(),apiCalls:window.__workspaceFixture.apiCalls,unexpected:window.__workspaceFixture.unexpected,csp:window.__nccCspViolations})`
      )
      assert.deepEqual(
        observed.state.connections.map(
          (connection: { instanceId: string }) => connection.instanceId
        ),
        [localInstance, sshInstance]
      )
      assert.equal(observed.state.local.restorationId, restorationId)
      assert.ok(observed.apiCalls.length > 0)
      assert.ok(
        observed.apiCalls.every((call: { input: { operation: string } }) =>
          ['instance', 'tasks', 'capabilities', 'model', 'materials'].includes(
            call.input.operation
          )
        )
      )
      assert.deepEqual(observed.unexpected, [])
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
