import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createHash, randomUUID } from 'node:crypto'
import {
  existsSync,
  mkdtempSync,
  mkdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync
} from 'node:fs'
import { connect } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { spawnSync } from 'node:child_process'
import { build } from 'esbuild'
import { LocalEnvironment } from '../src/desktop/local.js'

const unsupportedFixture =
  process.platform === 'win32'
    ? 'The simulated controller uses a POSIX executable shebang.'
    : false

function fixture(pretendDarwin = true) {
  const root = realpathSync.native(
      mkdtempSync(join(tmpdir(), 'ncc-local-lifecycle-'))
    ),
    directory = join(root, 'local-environment'),
    materials = join(root, 'local'),
    executable = join(materials, 'lima', 'bin', 'limactl'),
    log = join(root, 'operations.jsonl'),
    running = join(root, 'running'),
    entered = join(root, 'start-entered'),
    release = join(root, 'release-start'),
    block = join(root, 'block-start'),
    buildId = randomUUID(),
    installationId = randomUUID(),
    code = 'lifecycle-fixture-pairing-code'
  mkdirSync(join(materials, 'lima', 'bin'), { recursive: true })
  mkdirSync(directory)
  const guest = join(directory, 'lima', 'tianpeng'),
    configuration = {
      vmType: 'vz',
      arch: process.arch === 'arm64' ? 'aarch64' : 'x86_64',
      cpus: 2,
      memory: '2GiB',
      disk: '8GiB',
      images: [
        {
          location: join(directory, 'image-' + 'a'.repeat(64)),
          arch: process.arch === 'arm64' ? 'aarch64' : 'x86_64',
          digest: 'sha256:' + 'a'.repeat(64)
        }
      ],
      user: {
        name: 'ncc-desktop',
        uid: 1000,
        home: '/home/ncc-desktop',
        shell: '/bin/bash'
      },
      mounts: [],
      ssh: { forwardAgent: false, forwardX11: false },
      containerd: { system: false, user: false },
      portForwards: [
        {
          guestIP: '0.0.0.0',
          guestIPMustBeZero: false,
          proto: 'any',
          guestPortRange: [1, 65535],
          ignore: true
        }
      ]
    }
  mkdirSync(guest, { recursive: true, mode: 0o700 })
  mkdirSync(join(directory, 'lima', '_config'), { mode: 0o700 })
  writeFileSync(join(guest, 'lima.yaml'), JSON.stringify(configuration))
  writeFileSync(join(guest, 'disk'), 'RAW0 synthetic lifecycle disk')
  writeFileSync(join(guest, 'lima-version'), '2.2.1\n')
  writeFileSync(join(guest, 'vz-identifier'), 'synthetic lifecycle identity')
  writeFileSync(join(directory, 'lima', '_config', 'user'), 'synthetic transport credential')
  writeFileSync(join(directory, 'lima', '_config', 'user.pub'), 'synthetic public transport credential')
  // An actual child executable records observable lifecycle effects. It does not
  // invoke Lima, virtualization, SSH, a service or a model.
  const script = String.raw`#!${process.execPath}
const fs = require('node:fs');
const { setTimeout: delay } = require('node:timers/promises');
const paths = ${JSON.stringify({ log, running, entered, release, block })};
const identity = ${JSON.stringify({ buildId, installationId, architecture: process.arch })};
const args = process.argv.slice(2);
const record = (operation) => fs.appendFileSync(paths.log, JSON.stringify({ operation, args }) + '\n');
async function main() {
  if (args[0] === 'start') {
    record('vm.start.begin');
    if (fs.existsSync(paths.block)) {
      fs.writeFileSync(paths.entered, 'entered');
      const deadline = Date.now() + 10000;
      while (!fs.existsSync(paths.release)) {
        if (Date.now() > deadline) throw new Error('Fixture start was not released');
        await delay(5);
      }
    }
    fs.writeFileSync(paths.running, 'running');
    record('vm.start.end');
  } else if (args[0] === 'stop') {
    record('vm.stop');
    fs.rmSync(paths.running, { force: true });
  } else if (args[0] === 'list') {
    record('vm.status');
    process.stdout.write(JSON.stringify({ status: fs.existsSync(paths.running) ? 'Running' : 'Stopped' }));
  } else if (args[0] === 'shell') {
    const helper = args.indexOf('/usr/local/libexec/ncc-local-control');
    const operation = args[helper + 1];
    if (helper < 0) throw new Error('Unexpected guest command');
    record('guest.' + operation);
    if (operation === 'identify') process.stdout.write(JSON.stringify(identity));
    else if (operation === 'pair') process.stdout.write(JSON.stringify({ code: ${JSON.stringify(code)} }));
    else if (operation === 'relay') process.stdin.pipe(process.stdout);
    else if (!['start', 'stop'].includes(operation)) throw new Error('Unexpected guest operation');
  } else throw new Error('Unexpected host command');
}
main().catch((error) => { process.stderr.write(String(error)); process.exitCode = 1; });
`
  writeFileSync(executable, script, { mode: 0o755 })
  writeFileSync(
    join(directory, 'owned.json'),
    JSON.stringify({
      schemaVersion: 1,
      name: 'tianpeng',
      version: 'lifecycle-fixture',
      imageSha256: 'a'.repeat(64),
      buildId,
      installationId,
      tools: [
        {
          path: 'lima/bin/limactl',
          sha256: createHash('sha256').update(script).digest('hex')
        }
      ]
    })
  )
  const platform = Object.getOwnPropertyDescriptor(process, 'platform')!
  // Node's test runner isolates this file in its own process. Only the finite
  // desktop dispatch is exercised as Darwin; the child is the native host Node.
  if (pretendDarwin)
    Object.defineProperty(process, 'platform', { ...platform, value: 'darwin' })
  const local = new LocalEnvironment(directory, materials)
  return {
    root,
    directory,
    local,
    code,
    block,
    entered,
    release,
    running,
    operations: () =>
      (existsSync(log) ? readFileSync(log, 'utf8') : '')
        .trim()
        .split('\n')
        .filter(Boolean)
        .map(
          (line) => JSON.parse(line) as { operation: string; args: string[] }
        ),
    close: () => {
      local.closeRelay()
      Object.defineProperty(process, 'platform', platform)
      rmSync(root, { recursive: true, force: true })
    }
  }
}

for (const choice of ['cancel', 'keep', 'stop'] as const)
  test(
    `the actual main waits for a pending local start before the ${choice} quit choice`,
    { timeout: 30_000, skip: unsupportedFixture },
    async () => {
      const state = fixture(false),
        entry = join(state.root, 'main.mjs'),
        instanceId = randomUUID(),
        response = { cancel: 0, keep: 1, stop: 2 }[choice]
      writeFileSync(state.block, 'blocked')
      try {
        await build({
          entryPoints: ['src/desktop/main.ts'], outfile: entry, bundle: true,
          platform: 'node', format: 'esm', target: 'node24', external: ['electron'],
          banner: { js: "import {createRequire} from 'node:module';const require=createRequire(import.meta.url);" }
        })
        const electron = `
const g=globalThis.__localQuit={handlers:new Map(),events:new Map(),dialogs:[],localChoices:[],errors:0,quitCommitted:false};
export const app={isPackaged:true,on(n,f){g.events.set(n,f);return this},requestSingleInstanceLock(){return true},whenReady(){return Promise.resolve()},getPath(){return ${JSON.stringify(state.root)}},getName(){return 'fixture'},getAppPath(){return ${JSON.stringify(state.root)}},quit(){let prevented=false;g.events.get('before-quit')?.({preventDefault(){prevented=true}});if(!prevented)g.quitCommitted=true}};
export const protocol={registerSchemesAsPrivileged(){},handle(){}};
export class BrowserWindow{constructor(){g.window=this;this.webContents={mainFrame:{url:'tianpeng://app/index.html'},setWindowOpenHandler(){},on(){},send(){}}}on(){}isDestroyed(){return false}show(){}loadURL(){g.opened=true;return Promise.resolve()}}
export const ipcMain={handle(n,f){g.handlers.set(n,f)}},dialog={showErrorBox(){g.errors++},showMessageBox(...args){const options=args.at(-1);if(options.title==='退出天蓬巡迹'){g.dialogs.push(options);return new Promise(resolve=>{g.answerQuit=()=>resolve({response:${response}})})}if(g.holdLocalChoices&&['准备本机环境','修复本机接入','停止本机环境'].includes(options.title))return new Promise(resolve=>g.localChoices.push(()=>resolve({response:1})));if(options.title==='停止本机环境')return Promise.resolve({response:1});throw new Error('Unexpected fixture dialog')}},Menu={buildFromTemplate(){return{}},setApplicationMenu(){}},nativeImage={createFromPath(){return{isEmpty(){return true}}}},powerMonitor={on(name,callback){if(name==='resume')g.resume=callback}},session={defaultSession:{setPermissionRequestHandler(){},setPermissionCheckHandler(){}}};
export const safeStorage={getSelectedStorageBackend(){return 'gnome_libsecret'},async isAsyncEncryptionAvailable(){return true},async encryptStringAsync(){return Buffer.from('synthetic encrypted local credentials')}};
export class Tray{}
`
        const result = spawnSync(process.execPath, ['--input-type=module', '-e', `
import assert from 'node:assert/strict';import {registerHooks,syncBuiltinESMExports} from 'node:module';import {pathToFileURL} from 'node:url';import {Readable} from 'node:stream';import fs from 'node:fs';import http from 'node:http';
const root=${JSON.stringify(state.root)},running=${JSON.stringify(state.running)},entered=${JSON.stringify(state.entered)},release=${JSON.stringify(state.release)},log=${JSON.stringify(join(state.root, 'operations.jsonl'))};
const operations=()=>fs.existsSync(log)?fs.readFileSync(log,'utf8').trim().split('\\n').filter(Boolean).map(line=>JSON.parse(line).operation):[];
const wait=async(predicate,label)=>{const deadline=Date.now()+5000;while(!(await predicate())&&Date.now()<deadline)await new Promise(r=>setTimeout(r,5));assert(await predicate(),label)};
Object.defineProperty(process,'platform',{value:'darwin'});Object.defineProperty(process,'resourcesPath',{value:root});
http.request=(options,callback)=>({on(){return this},end(){queueMicrotask(()=>{const g=globalThis.__localQuit,failed=options.path.endsWith('/instance')&&g.failNextHealth;if(failed){g.failNextHealth=false;g.healthFailed=true}const value=failed?{error:'synthetic connection interruption'}:options.path.endsWith('/pair')?{token:'n'.repeat(43),instanceId:${JSON.stringify(instanceId)}}:options.path.endsWith('/tasks')?{tasks:[{state:'running'}]}:{protocolVersion:1,instanceId:${JSON.stringify(instanceId)},identity:{userId:'owner'}};callback(Object.assign(Readable.from([Buffer.from(JSON.stringify(value))]),{statusCode:failed?503:200,headers:{}}))})}});
syncBuiltinESMExports();
const hooks=registerHooks({resolve(s,c,next){return s==='electron'?{url:${JSON.stringify('data:text/javascript;base64,' + Buffer.from(electron).toString('base64'))},shortCircuit:true}:next(s,c)}});
try {
 await import(pathToFileURL(${JSON.stringify(entry)}).href);await wait(()=>globalThis.__localQuit.opened,'main must open');
 const g=globalThis.__localQuit,event={sender:g.window.webContents,senderFrame:g.window.webContents.mainFrame},invoke=(operation,input)=>g.handlers.get('tianpeng:'+operation)(event,input);
 const initial=await invoke('state'),localId=initial.connections.find(connection=>connection.kind==='local').id;
 const starting=invoke('local',{operation:'start'}),outcome=starting.then(value=>({value}),error=>({error}));
 await wait(()=>fs.existsSync(entered),'owned start must reach its real process barrier');
 g.holdLocalChoices=true;
 const alreadyConfirming=['prepare','repair','stop'].map(operation=>invoke('local',{operation}).then(value=>({value}),error=>({error})));
 await wait(()=>g.localChoices.length===3,'local confirmations must be open before quit');
 const {app}=await import('electron');app.quit();
 await new Promise(resolve=>setTimeout(resolve,500));
 assert.equal(g.quitCommitted,false,'quit must wait for the pending local start rather than treating it as stopped');
 assert.equal(g.dialogs.length,0,'the runtime choice must use the stabilized guest status');
 assert.deepEqual(operations(),['vm.start.begin']);
 await assert.rejects(invoke('connect',{id:localId}),/退出/);
 for(const operation of ['start','stop','prepare','repair','cancel'])await assert.rejects(invoke('local',{operation}),/退出/);
 g.holdLocalChoices=false;for(const answer of g.localChoices)answer();
 const lateChoices=await Promise.race([Promise.all(alreadyConfirming),new Promise(resolve=>setTimeout(()=>resolve('not-refused'),500))]);
 assert.notEqual(lateChoices,'not-refused','quit must reject already-open lifecycle confirmations before they queue mutations');
 for(const result of lateChoices)assert.match(String(result.error),/退出/);
 assert.deepEqual(operations(),['vm.start.begin']);
 fs.writeFileSync(release,'continue');await wait(()=>g.dialogs.length===1,'quit must offer the owned running guest choice');
 assert.deepEqual(g.dialogs[0].buttons,['取消','退出并保留本机运行','停止本机环境并退出']);
 assert.equal(fs.existsSync(running),true);
 if(${choice === 'cancel'}){
   const started=await outcome;assert.equal(started.error,undefined,String(started.error));g.failNextHealth=true;g.resume();
   await wait(async()=>g.healthFailed&&(await invoke('state')).connections.find(connection=>connection.id===localId).state==='error','interrupted transport must remain disconnected while quitting');
   assert.equal(operations().filter(operation=>operation==='vm.start.begin').length,1);g.answerQuit();
   await wait(async()=>(await invoke('state')).connections.find(connection=>connection.id===localId).state==='connected','canceling quit must restore the desired connection');
   assert.equal(g.quitCommitted,false);assert.equal(fs.existsSync(running),true);
   assert.equal(operations().filter(operation=>operation==='guest.pair').length,1,'transport recovery must not re-pair');
   await outcome;await invoke('local',{operation:'stop'});assert.equal(fs.existsSync(running),false);
 }else{
   g.answerQuit();
   await wait(()=>g.quitCommitted,'chosen exit must commit');
   assert.equal(fs.existsSync(running),${choice === 'keep'});
 }
 await outcome;assert.equal(g.errors,0);
 assert.equal(operations().filter(operation=>operation==='vm.start.begin').length,${choice === 'cancel' ? 2 : 1});
 const stopped=operations().indexOf('vm.stop');
 if(${choice === 'stop' || choice === 'cancel'})assert(operations().indexOf('guest.stop')<stopped&&stopped>=0);
 else assert.equal(stopped,-1);
 console.log('Actual main stabilized the owned local start and respected the ${choice} choice without extra starts');
}finally{fs.writeFileSync(release,'continue');hooks.deregister()}
`], { cwd: process.cwd(), encoding: 'utf8', timeout: 20_000 })
        assert.equal(result.status, 0, result.stderr)
        assert.match(result.stdout, /Actual main stabilized the owned local start/u)
      } finally {
        writeFileSync(state.release, 'continue')
        state.close()
      }
    }
  )

async function waitFor(path: string) {
  const deadline = Date.now() + 5000
  while (!existsSync(path)) {
    if (Date.now() > deadline)
      assert.fail('Fixture command did not reach its barrier')
    await delay(5)
  }
}

function echo(port: number, text: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const socket = connect(port, '127.0.0.1')
    let output = ''
    socket.setTimeout(5000, () =>
      socket.destroy(new Error('Fixture relay timed out'))
    )
    socket.once('connect', () => socket.write(text))
    socket.on('data', (chunk: Buffer) => {
      output += chunk.toString()
      if (output.length >= text.length) socket.end()
    })
    socket.once('error', reject)
    socket.once('close', () => resolve(output))
  })
}

async function refused(port: number) {
  await assert.rejects(
    echo(port, 'closed'),
    (error: NodeJS.ErrnoException) => error.code === 'ECONNREFUSED'
  )
}

test(
  'local stop waits for an in-flight start and leaves the guest stopped without automatic pairing',
  { timeout: 20_000, skip: unsupportedFixture },
  async () => {
    const state = fixture()
    writeFileSync(state.block, 'blocked')
    const starting = state.local.start(false)
    let stopping: Promise<void> | undefined
    try {
      await waitFor(state.entered)
      stopping = state.local.stop()
      const outcome = await Promise.race([
        stopping.then(() => 'stopped'),
        delay(150).then(() => 'waiting')
      ])
      assert.equal(
        outcome,
        'waiting',
        'stop must not report success while start is blocked'
      )
      assert.deepEqual(
        state.operations().map((item) => item.operation),
        ['vm.start.begin']
      )
      writeFileSync(state.release, 'continue')
      const connection = await starting
      assert.equal(connection.code, undefined)
      await stopping
      assert.deepEqual(
        state.operations().map((item) => item.operation),
        [
          'vm.start.begin',
          'vm.start.end',
          'guest.identify',
          'guest.start',
          'vm.status',
          'guest.identify',
          'guest.stop',
          'vm.stop'
        ]
      )
      assert.equal(existsSync(state.running), false)
      await refused(connection.port)
    } finally {
      writeFileSync(state.release, 'continue')
      await Promise.allSettled([starting, ...(stopping ? [stopping] : [])])
      state.close()
    }
  }
)

test(
  'a stale local transport close cannot close a newly recovered relay or trigger another pairing',
  { timeout: 20_000, skip: unsupportedFixture },
  async () => {
    const state = fixture()
    try {
      const original = await state.local.start()
      assert.equal(original.code, state.code)
      assert.equal(await echo(original.port, 'original'), 'original')
      const recovered = await state.local.start(false)
      assert.equal(recovered.code, undefined)
      assert.equal(await echo(recovered.port, 'recovered'), 'recovered')
      original.close()
      assert.equal(await echo(recovered.port, 'still-open'), 'still-open')
      const operations = state.operations().map((item) => item.operation)
      assert.equal(
        operations.filter((operation) => operation === 'guest.pair').length,
        1
      )
      assert.equal(
        operations.filter((operation) => operation === 'guest.relay').length,
        3
      )
      recovered.close()
      await refused(recovered.port)
      await state.local.stop()
      assert.equal(existsSync(state.running), false)
    } finally {
      state.close()
    }
  }
)
