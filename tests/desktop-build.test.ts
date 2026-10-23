import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { lstatSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { resolve } from 'node:path'
import { build } from 'esbuild'

test(
  'the actual desktop ESM bundle loads all Node dependencies before entering the application lifecycle',
  { timeout: 30_000 },
  () => {
    const buildEnvironment = { ...process.env }
    delete buildEnvironment.TIANPENG_RELEASE_TAG
    const built = spawnSync(
      process.execPath,
      ['--import', import.meta.resolve('tsx'), 'scripts/build-desktop.ts'],
      { cwd: process.cwd(), env: buildEnvironment, encoding: 'utf8' }
    )
    assert.equal(built.status, 0, built.stderr)
    // Only Electron is substituted. Its single-instance lock ends startup before
    // any window, user configuration, transport, virtualization or model is used.
    // All bundled Node dependencies execute as delivered in the real main.mjs.
    const electron = `
globalThis.__desktopBundleGate={entered:0,quit:0};
export const app={
  on(){return this},
  requestSingleInstanceLock(){globalThis.__desktopBundleGate.entered++;return false},
  quit(){globalThis.__desktopBundleGate.quit++},
  whenReady(){throw new Error('Fixture must not initialize Electron')}
};
export const protocol={registerSchemesAsPrivileged(){}};
export const BrowserWindow=class {constructor(){throw new Error('Fixture must not create a window')}};
export const dialog={},ipcMain={},Menu={},nativeImage={},powerMonitor={},safeStorage={},session={},Tray={};
`
    const imported = spawnSync(
      process.execPath,
      [
        '--input-type=module',
        '-e',
        `
import {registerHooks} from 'node:module';
import {pathToFileURL} from 'node:url';
const electron=${JSON.stringify('data:text/javascript;base64,' + Buffer.from(electron).toString('base64'))};
const hooks=registerHooks({resolve(specifier,context,next){
  return specifier==='electron'?{url:electron,shortCircuit:true}:next(specifier,context);
}});
try {
  await import(pathToFileURL(${JSON.stringify(resolve('.runtime/desktop-app/main.mjs'))}).href);
  if(globalThis.__desktopBundleGate?.entered!==1||globalThis.__desktopBundleGate?.quit!==1)
    throw new Error('Generated desktop entrypoint did not reach the guarded lifecycle');
  console.log('Generated desktop entrypoint loaded its real Node dependencies');
} finally {hooks.deregister()}
`
      ],
      { cwd: process.cwd(), env: buildEnvironment, encoding: 'utf8' }
    )
    assert.equal(imported.status, 0, imported.stderr)
    assert.match(imported.stdout, /loaded its real Node dependencies/)
  }
)

test('a rejected OS credential decrypt preserves ciphertext and opens the actual main bundle for manual connection', { timeout: 30000 }, () => {
  const root = mkdtempSync(resolve(tmpdir(), 'ncc-credential-startup-'))
  const ciphertext = Buffer.from('synthetic encrypted credential fixture')
  const file = resolve(root, 'credentials.enc')
  writeFileSync(file, ciphertext)
  const before = lstatSync(file, { bigint: true })
  const environmentId = '21f84e09-a712-4e42-bb16-11e8ec803e25'
  writeFileSync(resolve(root, 'connections.json'), JSON.stringify({
    schemaVersion: 1,
    connections: [{ id: environmentId, name: 'fixture', kind: 'ssh', host: '127.0.0.1', port: 22, user: 'fixture', remotePort: 4180 }],
    defaultId: environmentId, autoConnect: true, background: false
  }))
  mkdirSync(resolve(root, 'resources'))
  const buildEnvironment = { ...process.env }
  delete buildEnvironment.TIANPENG_RELEASE_TAG
  try {
    const built = spawnSync(process.execPath, ['--import', import.meta.resolve('tsx'), 'scripts/build-desktop.ts'], {
      cwd: process.cwd(), env: buildEnvironment, encoding: 'utf8'
    })
    assert.equal(built.status, 0, built.stderr)
    const electron = `
const gate=globalThis.__credentialGate={handlers:new Map(),windows:0,errorBoxes:0,quits:0,externalCommands:0,decrypts:0};
export const app={isPackaged:false,on(){return this},requestSingleInstanceLock(){return true},whenReady(){return Promise.resolve()},
 getPath(){return ${JSON.stringify(root)}},getName(){return 'fixture'},getAppPath(){return ${JSON.stringify(resolve('.runtime/desktop-app'))}},quit(){gate.quits++}};
export const protocol={registerSchemesAsPrivileged(){},handle(){}};
export class BrowserWindow {
 constructor(){gate.windows++;gate.window=this;this.webContents={mainFrame:{url:'tianpeng://app/index.html'},setWindowOpenHandler(){},on(){},send(){}};}
 on(){} isDestroyed(){return false} loadURL(){gate.opened=true;return Promise.resolve()}
}
export const ipcMain={handle(name,callback){gate.handlers.set(name,callback)}};
export const dialog={showErrorBox(){gate.errorBoxes++}};
export const Menu={buildFromTemplate(){return{}},setApplicationMenu(){}};
export const nativeImage={createFromPath(){return{isEmpty(){return true}}}};
export const powerMonitor={on(){}};
export const safeStorage={getSelectedStorageBackend(){return 'gnome_libsecret'},async isAsyncEncryptionAvailable(){return true},async decryptStringAsync(){gate.decrypts++;throw new Error('synthetic private OS diagnostic must not surface')},async encryptStringAsync(){throw new Error('Blocked store must not be written')}};
export const session={defaultSession:{setPermissionRequestHandler(){},setPermissionCheckHandler(){}}};
export class Tray{}
`
    const opened = spawnSync(process.execPath, ['--input-type=module', '-e', `
import assert from 'node:assert/strict';
import {registerHooks,syncBuiltinESMExports} from 'node:module';
import {pathToFileURL} from 'node:url';
import childProcess from 'node:child_process';
let externalCommands=0;
childProcess.spawn=()=>{externalCommands++;throw new Error('External commands are forbidden in this startup fixture')};
childProcess.spawnSync=()=>{externalCommands++;throw new Error('External commands are forbidden in this startup fixture')};
syncBuiltinESMExports();
Object.defineProperty(process,'resourcesPath',{value:${JSON.stringify(resolve(root, 'resources'))}});
const hooks=registerHooks({resolve(specifier,context,next){return specifier==='electron'?{url:${JSON.stringify('data:text/javascript;base64,' + Buffer.from(electron).toString('base64'))},shortCircuit:true}:next(specifier,context)}});
try {
 await import(pathToFileURL(${JSON.stringify(resolve('.runtime/desktop-app/main.mjs'))}).href);
 const deadline=Date.now()+5000;
 while(!globalThis.__credentialGate.opened && !globalThis.__credentialGate.errorBoxes && Date.now()<deadline)await new Promise(r=>setTimeout(r,5));
 const gate=globalThis.__credentialGate;
 assert.equal(gate.windows,1);assert.equal(gate.errorBoxes,0);assert.equal(gate.quits,0);assert.equal(gate.decrypts,1);
 const event={sender:gate.window.webContents,senderFrame:gate.window.webContents.mainFrame};
 const state=await gate.handlers.get('tianpeng:state')(event,undefined);
 assert.equal(state.credentialStorage,'session-only');assert.equal(state.currentId,null);
 assert(state.connections.every(c=>c.state==='disconnected'));
 assert.equal(externalCommands,0);
 console.log('Actual main opened with a session-only warning; no automatic external connection or fatal OS diagnostic');
} finally {hooks.deregister()}
`], { cwd: process.cwd(), env: buildEnvironment, encoding: 'utf8', timeout: 15000 })
    assert.equal(opened.status, 0, opened.stderr)
    assert.match(opened.stdout, /Actual main opened with a session-only warning/u)
    assert.doesNotMatch(opened.stdout + opened.stderr, /synthetic private OS diagnostic must not surface/u)
    assert.deepEqual(readFileSync(file), ciphertext)
    const after = lstatSync(file, { bigint: true })
    assert.equal(after.dev, before.dev); assert.equal(after.ino, before.ino)
  } finally { rmSync(root, { recursive: true, force: true }) }
})

test('authenticated connections survive a pin-settings write failure without misreporting successfully encrypted credentials', { timeout: 30000 }, async () => {
  const root = mkdtempSync(resolve(tmpdir(), 'ncc-credential-connect-'))
  const environmentId = '21f84e09-a712-4e42-bb16-11e8ec803e25'
  const instanceId = '812a93d8-d657-4d90-9312-797e5d7b592d'
  try {
    const entry = resolve(root, 'main.mjs')
    // Real main/client/credential code; replace only SSH transport and Electron.
    // HTTP below is an in-process fixture and cannot contact a real service.
    await build({
      entryPoints: ['src/desktop/main.ts'], outfile: entry, bundle: true,
      platform: 'node', format: 'esm', target: 'node24', external: ['electron'],
      banner: { js: "import {createRequire} from 'node:module';const require=createRequire(import.meta.url);" },
      plugins: [{ name: 'no-native-ssh', setup(build) {
        build.onResolve({ filter: /^\.\/ssh\.js$/ }, () => ({ path: 'ssh', namespace: 'credential-fixture' }))
        build.onLoad({ filter: /.*/, namespace: 'credential-fixture' }, () => ({ contents: `
export class SshIdentityError extends Error{};
export const scanHost=async()=>[],trustHost=()=>{};
export async function openTunnel(){return{port:4180,close(){},child:{once(){}}}};
`, loader: 'js' }))
      } }]
    })
    for (const failSettings of [false, true]) {
      const profile = resolve(root, String(failSettings)); mkdirSync(profile)
      const configPath = resolve(profile, 'connections.json')
      writeFileSync(configPath, JSON.stringify({ schemaVersion: 1,
        connections: [{ id: environmentId, name: 'fixture', kind: 'ssh', host: '127.0.0.1', port: 22, user: 'fixture', remotePort: 4180 }],
        defaultId: environmentId, autoConnect: false, background: false }))
      mkdirSync(resolve(profile, 'resources'))
      if (failSettings) mkdirSync(configPath + '.new')
      const electron = `
const gate=globalThis.__credentialGate={handlers:new Map(),errorBoxes:0,encrypts:0};
export const app={isPackaged:false,on(){return this},requestSingleInstanceLock(){return true},whenReady(){return Promise.resolve()},getPath(){return ${JSON.stringify(profile)}},getName(){return 'fixture'},getAppPath(){return ${JSON.stringify(root)}},quit(){}};
export const protocol={registerSchemesAsPrivileged(){},handle(){}};
export class BrowserWindow {constructor(){gate.window=this;this.webContents={mainFrame:{url:'tianpeng://app/index.html'},setWindowOpenHandler(){},on(){},send(){}}}on(){}isDestroyed(){return false}loadURL(){gate.opened=true;return Promise.resolve()}}
export const ipcMain={handle(n,f){gate.handlers.set(n,f)}},dialog={showErrorBox(){gate.errorBoxes++}},Menu={buildFromTemplate(){return{}},setApplicationMenu(){}},nativeImage={createFromPath(){return{isEmpty(){return true}}}},powerMonitor={on(){}},session={defaultSession:{setPermissionRequestHandler(){},setPermissionCheckHandler(){}}};
export const safeStorage={getSelectedStorageBackend(){return 'gnome_libsecret'},async isAsyncEncryptionAvailable(){return true},async encryptStringAsync(value){gate.encrypts++;return Buffer.from('opaque-synthetic-ciphertext:'+value.length)},async decryptStringAsync(){throw new Error('There is no stored credential in this fixture')}};
export class Tray{}
`
      const result = spawnSync(process.execPath, ['--input-type=module', '-e', `
import assert from 'node:assert/strict';import {registerHooks,syncBuiltinESMExports} from 'node:module';import {pathToFileURL} from 'node:url';import {Readable} from 'node:stream';import fs from 'node:fs';import http from 'node:http';import cp from 'node:child_process';
let externalCommands=0,instanceRequests=0,principal='alpha',holdInstance=false,releaseInstance;
const wait=async(predicate,label)=>{const deadline=Date.now()+3000;while(!predicate()&&Date.now()<deadline)await new Promise(r=>setTimeout(r,5));assert(predicate(),label)};
cp.spawn=()=>{externalCommands++;throw new Error('Native process forbidden')};cp.spawnSync=cp.spawn;
http.request=(options,callback)=>({on(){return this},end(){if(options.path.endsWith('/instance'))instanceRequests++;const reply=()=>callback(Object.assign(Readable.from([Buffer.from(JSON.stringify(options.path.endsWith('/pair')?{token:'x'.repeat(43),instanceId:${JSON.stringify(instanceId)}}:{protocolVersion:1,instanceId:${JSON.stringify(instanceId)},identity:{userId:principal}}))]),{statusCode:200,headers:{}}));if(holdInstance&&options.path.endsWith('/instance'))releaseInstance=reply;else queueMicrotask(reply)}});
syncBuiltinESMExports();Object.defineProperty(process,'resourcesPath',{value:${JSON.stringify(resolve(profile, 'resources'))}});
const hooks=registerHooks({resolve(s,c,next){return s==='electron'?{url:${JSON.stringify('data:text/javascript;base64,' + Buffer.from(electron).toString('base64'))},shortCircuit:true}:next(s,c)}});
try {
 await import(pathToFileURL(${JSON.stringify(entry)}).href);
 const deadline=Date.now()+5000;while(!globalThis.__credentialGate.opened&&!globalThis.__credentialGate.errorBoxes&&Date.now()<deadline)await new Promise(r=>setTimeout(r,5));
 const g=globalThis.__credentialGate;assert.equal(g.errorBoxes,0);assert(g.opened);
 const event={sender:g.window.webContents,senderFrame:g.window.webContents.mainFrame};
 const invoke=(operation,input)=>g.handlers.get('tianpeng:'+operation)(event,input);
 const first=await invoke('connect',{id:${JSON.stringify(environmentId)},code:'synthetic-pairing-code-long-enough'});
 assert.equal(first.currentId,${JSON.stringify(environmentId)});assert.equal(first.connections[0].state,'connected');
 assert.equal(first.connections[0].userId,'alpha');
 assert.equal(first.credentialStorage,undefined);assert.equal(first.connectionSettingsUnsaved,${failSettings ? 'true' : 'undefined'});
 assert(fs.statSync(${JSON.stringify(resolve(profile, 'credentials.enc'))}).isFile());assert.equal(g.encrypts,1);
 if(${JSON.stringify(failSettings)})fs.rmdirSync(${JSON.stringify(configPath + '.new')});
 else fs.mkdirSync(${JSON.stringify(configPath + '.new')});
 await invoke('disconnect',{id:${JSON.stringify(environmentId)}});
 assert.equal((await invoke('state')).connections[0].userId,'alpha');
 holdInstance=true;const reconnecting=invoke('connect',{id:${JSON.stringify(environmentId)}});await wait(()=>releaseInstance,'same-credential reconnect must reach authentication');
 assert.equal((await invoke('state')).connections[0].userId,'alpha');
 holdInstance=false;releaseInstance();releaseInstance=undefined;const again=await reconnecting;
 assert.equal(again.connections[0].state,'connected');assert.equal(again.credentialStorage,undefined);assert.equal(again.connectionSettingsUnsaved,undefined);
 assert.equal(again.connections[0].userId,'alpha');
 assert.equal(JSON.parse(fs.readFileSync(${JSON.stringify(configPath)},'utf8')).connections[0].instanceId,${JSON.stringify(instanceId)});
 const settingsBefore=fs.readFileSync(${JSON.stringify(configPath)}),credentialBefore=fs.readFileSync(${JSON.stringify(resolve(profile, 'credentials.enc'))}),encryptsBefore=g.encrypts;
 if(!fs.existsSync(${JSON.stringify(configPath + '.new')}))fs.mkdirSync(${JSON.stringify(configPath + '.new')});
 const candidate={defaultId:${JSON.stringify(environmentId)},autoConnect:true,background:true};
 await assert.rejects(invoke('preferences',candidate),error=>error.code==='EISDIR');
 const rejected=await invoke('state');
 assert.equal(rejected.autoConnect,false,'failed settings IO must not change in-memory autoConnect');
 assert.equal(rejected.background,false,'failed settings IO must not change in-memory background mode');
 assert.deepEqual(fs.readFileSync(${JSON.stringify(configPath)}),settingsBefore);
 assert.deepEqual(fs.readFileSync(${JSON.stringify(resolve(profile, 'credentials.enc'))}),credentialBefore);assert.equal(g.encrypts,encryptsBefore);
 fs.rmdirSync(${JSON.stringify(configPath + '.new')});
 const saved=await invoke('preferences',candidate),persisted=JSON.parse(fs.readFileSync(${JSON.stringify(configPath)},'utf8'));
 assert.equal(saved.autoConnect,true);assert.equal(saved.background,true);
 assert.equal(persisted.autoConnect,true);assert.equal(persisted.background,true);assert.equal(persisted.defaultId,candidate.defaultId);
 assert.deepEqual(fs.readFileSync(${JSON.stringify(resolve(profile, 'credentials.enc'))}),credentialBefore);assert.equal(g.encrypts,encryptsBefore);
 await invoke('disconnect',{id:${JSON.stringify(environmentId)}});
 principal='beta';
 await assert.rejects(invoke('connect',{id:${JSON.stringify(environmentId)}}),/服务用户身份已变化/);
 const changedPrincipal=await invoke('state');assert.equal(changedPrincipal.connections[0].state,'error');assert.equal(changedPrincipal.connections[0].userId,'alpha');
 assert.deepEqual(fs.readFileSync(${JSON.stringify(resolve(profile, 'credentials.enc'))}),credentialBefore);assert.equal(g.encrypts,encryptsBefore);
 const requestsAfterMismatch=instanceRequests;await new Promise(resolve=>setTimeout(resolve,1200));assert.equal(instanceRequests,requestsAfterMismatch,'principal mismatch must not schedule read-only recovery');
 principal='beta';holdInstance=true;
 const pairing=invoke('connect',{id:${JSON.stringify(environmentId)},code:'synthetic-new-user-pairing-code'}),pairOutcome=pairing.then(value=>({value}),error=>({error}));
 await wait(()=>releaseInstance,'new pairing must reach authentication');
 assert.equal((await invoke('state')).connections[0].userId,undefined,'new pairing must not claim the previous authenticated principal');
 await invoke('disconnect',{id:${JSON.stringify(environmentId)}});holdInstance=false;releaseInstance();releaseInstance=undefined;
 assert.match(String((await pairOutcome).error),/取消/);
 assert.equal((await invoke('state')).connections[0].userId,undefined);
 assert.deepEqual(fs.readFileSync(${JSON.stringify(resolve(profile, 'credentials.enc'))}),credentialBefore);assert.equal(g.encrypts,encryptsBefore);
 const switched=await invoke('connect',{id:${JSON.stringify(environmentId)},code:'synthetic-new-user-pairing-code'});
 assert.equal(switched.connections[0].userId,'beta');assert.equal(switched.connections[0].state,'connected');
 await invoke('disconnect',{id:${JSON.stringify(environmentId)}});principal='invalid principal';
 await assert.rejects(invoke('connect',{id:${JSON.stringify(environmentId)}}),/服务用户身份无效/);
 const invalid=await invoke('state');assert.equal(invalid.connections[0].state,'error');assert.equal(invalid.connections[0].userId,'beta');
 assert.equal(externalCommands,0);console.log('Authenticated session and saved credential state preserved; pin setting writes follow actual need');
} finally {hooks.deregister()}
`], { cwd: process.cwd(), encoding: 'utf8', timeout: 15000 })
      assert.equal(result.status, 0, result.stderr)
      assert.match(result.stdout, /Authenticated session and saved credential state preserved/u)
    }
  } finally { rmSync(root, { recursive: true, force: true }) }
})

for (const phase of ['tunnel-readiness', 'credential-encryption', 'credential-encryption-before-quit'])
test(`quitting the actual main bundle cancels ${phase} without an orphan child or a credential commit`, { timeout: 30000 }, async () => {
  const root = mkdtempSync(resolve(tmpdir(), 'ncc-pending-quit-')),
    id = '21f84e09-a712-4e42-bb16-11e8ec803e25', instance = '812a93d8-d657-4d90-9312-797e5d7b592d',
    ciphertext = Buffer.from('original synthetic encrypted credentials'), file = resolve(root, 'credentials.enc'),
    oldCredential = { token: 'o'.repeat(43), instanceId: instance }, entry = resolve(root, 'main.mjs')
  writeFileSync(file, ciphertext)
  const before = lstatSync(file, { bigint: true })
  writeFileSync(resolve(root, 'connections.json'), JSON.stringify({ schemaVersion: 1,
    connections: [{ id, name: 'fixture', kind: 'ssh', host: '127.0.0.1', port: 22, user: 'fixture', remotePort: 4180 }],
    defaultId: id, autoConnect: false, background: false }))
  mkdirSync(resolve(root, 'resources'))
  try {
    // Keep the real main, SSH, client and credential code. Only Electron, HTTP
    // responses and the owned SSH executable are fixtures; TCP readiness is real.
    await build({ entryPoints: ['src/desktop/main.ts'], outfile: entry, bundle: true,
      platform: 'node', format: 'esm', target: 'node24', external: ['electron'],
      banner: { js: "import {createRequire} from 'node:module';const require=createRequire(import.meta.url);" } })
    const electron = `
const g=globalThis.__quitGate={handlers:new Map(),events:new Map(),errorBoxes:0,encrypts:0,quits:0};
export const app={isPackaged:false,on(n,f){g.events.set(n,f);return this},requestSingleInstanceLock(){return true},whenReady(){return Promise.resolve()},getPath(){return ${JSON.stringify(root)}},getName(){return 'fixture'},getAppPath(){return ${JSON.stringify(root)}},quit(){g.quits++;if(${phase === 'credential-encryption-before-quit'}&&g.quits===2){g.finishQuit=()=>{g.events.get('before-quit')?.({preventDefault(){throw new Error('Quit was already accepted')}});g.quitCommitted=true};return}let prevented=false;g.events.get('before-quit')?.({preventDefault(){prevented=true}});if(!prevented)g.quitCommitted=true}};
export const protocol={registerSchemesAsPrivileged(){},handle(){}};
export class BrowserWindow{constructor(){g.window=this;this.webContents={mainFrame:{url:'tianpeng://app/index.html'},setWindowOpenHandler(){},on(){},send(){}}}on(){}isDestroyed(){return false}show(){}loadURL(){g.opened=true;return Promise.resolve()}}
export const ipcMain={handle(n,f){g.handlers.set(n,f)}},dialog={showErrorBox(){g.errorBoxes++}},Menu={buildFromTemplate(){return{}},setApplicationMenu(){}},nativeImage={createFromPath(){return{isEmpty(){return true}}}},powerMonitor={on(){}},session={defaultSession:{setPermissionRequestHandler(){},setPermissionCheckHandler(){}}};
export const safeStorage={getSelectedStorageBackend(){return 'gnome_libsecret'},async isAsyncEncryptionAvailable(){return true},async decryptStringAsync(){return{result:${JSON.stringify(JSON.stringify([[id, oldCredential]]))},shouldReEncrypt:false}},async encryptStringAsync(value){g.encrypts++;g.encryptionEntered=true;return new Promise(resolve=>{g.finishEncryption=()=>resolve(Buffer.from('new synthetic candidate ciphertext'))})}};
export class Tray{}
`
    const result = spawnSync(process.execPath, ['--input-type=module', '-e', `
import assert from 'node:assert/strict';import {registerHooks,syncBuiltinESMExports} from 'node:module';import {pathToFileURL} from 'node:url';import {Readable} from 'node:stream';import fs from 'node:fs';import http from 'node:http';import cp from 'node:child_process';
const nativeSpawn=cp.spawn;let owned,closed=false,sshStarts=0,fixtureAlive=false;
const wait=async(predicate,label)=>{const deadline=Date.now()+3000;while(!predicate()&&Date.now()<deadline)await new Promise(r=>setTimeout(r,5));assert(predicate(),label)};
cp.spawn=(executable,args,options)=>{
 assert.match(executable,/ssh(?:\\.exe)?$/);sshStarts++;
 const port=Number(args[args.indexOf('-L')+1].split(':')[1]);
 const script="const net=require('node:net');const hold=setInterval(()=>{},1000);if(process.argv[2]!=='tunnel-readiness')net.createServer(s=>s.end()).listen(Number(process.argv[1]),'127.0.0.1');process.stdout.write('fixture-alive');setTimeout(()=>process.exit(0),10000)";
 owned=nativeSpawn(process.execPath,['-e',script,String(port),${JSON.stringify(phase)}],options);owned.stdout.on('data',()=>{fixtureAlive=true});owned.once('close',()=>{closed=true});return owned;
};cp.spawnSync=()=>{throw new Error('No other external command is allowed')};
http.request=(options,callback)=>({on(){return this},end(){queueMicrotask(()=>callback(Object.assign(Readable.from([Buffer.from(JSON.stringify(options.path.endsWith('/pair')?{token:'n'.repeat(43),instanceId:${JSON.stringify(instance)}}:{protocolVersion:1,instanceId:${JSON.stringify(instance)},identity:{userId:'owner'}}))]),{statusCode:200,headers:{}})))}});
syncBuiltinESMExports();Object.defineProperty(process,'resourcesPath',{value:${JSON.stringify(resolve(root, 'resources'))}});
const hooks=registerHooks({resolve(s,c,next){return s==='electron'?{url:${JSON.stringify('data:text/javascript;base64,' + Buffer.from(electron).toString('base64'))},shortCircuit:true}:next(s,c)}});
try {
 await import(pathToFileURL(${JSON.stringify(entry)}).href);await wait(()=>globalThis.__quitGate.opened,'main must open');
 const g=globalThis.__quitGate,event={sender:g.window.webContents,senderFrame:g.window.webContents.mainFrame},invoke=(operation,input)=>g.handlers.get('tianpeng:'+operation)(event,input);
 const pending=invoke('connect',{id:${JSON.stringify(id)},code:'synthetic-pairing-code-long-enough'}),outcome=pending.then(value=>({value}),error=>({error}));
 await wait(()=>${phase !== 'tunnel-readiness' ? 'g.encryptionEntered' : 'fixtureAlive'},'connection must reach the interrupted phase');
 const {app}=await import('electron');app.quit();await wait(()=>g.quitCommitted||g.finishQuit,'quit must be accepted');
 if(g.finishQuit){
   // The application has set quitting, while the fixture holds delivery of the
   // second before-quit event. No generation/disconnect guard can mask this gap.
   assert.equal(closed,false);g.finishEncryption();
   const early=await outcome;assert.match(String(early.error),/取消/);
   assert.equal(fs.readFileSync(${JSON.stringify(file)}).toString(),'original synthetic encrypted credentials');g.finishQuit();
 }
 await wait(()=>closed,'pending owned SSH child must close on quit');
 if(g.finishEncryption)g.finishEncryption();
 const result=await Promise.race([outcome,new Promise(resolve=>setTimeout(()=>resolve('timeout'),3000))]);
 assert.notEqual(result,'timeout');assert.match(String(result.error),/取消/);
 const state=await invoke('state');assert.equal(state.currentId,null);assert.notEqual(state.connections[0].state,'connected');
 if(${phase !== 'credential-encryption-before-quit'})assert.equal(state.connections[0].state,'disconnected');
 await assert.rejects(invoke('connect',{id:${JSON.stringify(id)},code:'synthetic-pairing-code-long-enough'}),/退出|取消/);assert.equal(sshStarts,1);assert.equal(g.errorBoxes,0);
 assert.equal(fs.readFileSync(${JSON.stringify(file)}).toString(),'original synthetic encrypted credentials');
 console.log('Quit canceled the actual pending connection, preserved credentials and reaped its owned process');
} finally {hooks.deregister();if(owned&&!closed){owned.kill('SIGKILL');await new Promise(resolve=>owned.once('close',resolve))}}
`], { cwd: process.cwd(), encoding: 'utf8', timeout: 15000 })
    assert.equal(result.status, 0, result.stderr)
    assert.match(result.stdout, /Quit canceled the actual pending connection/u)
    assert.deepEqual(readFileSync(file), ciphertext)
    const after = lstatSync(file, { bigint: true })
    assert.equal(after.dev, before.dev); assert.equal(after.ino, before.ino)
  } finally { rmSync(root, { recursive: true, force: true }) }
})
