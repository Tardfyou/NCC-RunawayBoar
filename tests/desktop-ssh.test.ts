import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { randomUUID, generateKeyPairSync } from 'node:crypto'
import { mkdtempSync, rmSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { parseHostKeys, sshArguments, trustHost } from '../src/desktop/ssh.js'
import { sshConnection, apiCall, apiRoute } from '../src/desktop/contracts.js'

test('tunnel cancellation releases a real reserved port and never spawns after cancellation', { timeout: 15000 }, () => {
  const result = spawnSync(process.execPath, ['--import', import.meta.resolve('tsx'), '--input-type=module', '-e', `
import assert from 'node:assert/strict';import net from 'node:net';import cp from 'node:child_process';import {syncBuiltinESMExports} from 'node:module';
const controller=new AbortController(),originalCreate=net.createServer;let spawns=0,port;
cp.spawn=()=>{spawns++;throw new Error('Canceled reserve must not spawn')};
net.createServer=(...args)=>{const server=originalCreate(...args);server.once('listening',()=>{port=server.address().port;controller.abort(new Error('fixture reserve canceled'))});return server};syncBuiltinESMExports();
const {openTunnel}=await import(${JSON.stringify(new URL('../src/desktop/ssh.ts', import.meta.url).href)});
const spec={id:'21f84e09-a712-4e42-bb16-11e8ec803e25',kind:'ssh',name:'fixture',host:'127.0.0.1',port:22,user:'fixture',remotePort:4180};
await assert.rejects(openTunnel(spec,'.',controller.signal),/fixture reserve canceled/);
assert.equal(spawns,0);assert(Number.isInteger(port));net.createServer=originalCreate;syncBuiltinESMExports();
const rebound=net.createServer();await new Promise((resolve,reject)=>{rebound.once('error',reject);rebound.listen(port,'127.0.0.1',resolve)});await new Promise(resolve=>rebound.close(resolve));
await assert.rejects(openTunnel(spec,'.',controller.signal),/fixture reserve canceled/);assert.equal(spawns,0);
console.log('Canceled reservation released its actual port without starting a child');
`], { encoding: 'utf8', timeout: 10000 })
  assert.equal(result.status, 0, result.stderr)
  assert.match(result.stdout, /reservation released its actual port/u)
})

test('canceling an unready tunnel stops its real owned child before the open promise settles', { timeout: 15000 }, () => {
  const result = spawnSync(process.execPath, ['--import', import.meta.resolve('tsx'), '--input-type=module', '-e', `
import assert from 'node:assert/strict';import cp from 'node:child_process';import {syncBuiltinESMExports} from 'node:module';
const controller=new AbortController(),spawn=cp.spawn;let owned,closed=false;
cp.spawn=(executable,args,options)=>{assert.match(executable,/ssh(?:\\.exe)?$/);owned=spawn(process.execPath,['-e',"setInterval(()=>{},1000);process.stdout.write('fixture-alive');setTimeout(()=>process.exit(0),8000)"],options);owned.once('close',()=>{closed=true});return owned};syncBuiltinESMExports();
const {openTunnel}=await import(${JSON.stringify(new URL('../src/desktop/ssh.ts', import.meta.url).href)});
const pending=openTunnel({id:'21f84e09-a712-4e42-bb16-11e8ec803e25',kind:'ssh',name:'fixture',host:'127.0.0.1',port:22,user:'fixture',remotePort:4180},'.',controller.signal);
const outcome=pending.then(()=>({resolved:true}),error=>({error}));
try {
 const deadline=Date.now()+3000;while(!owned&&Date.now()<deadline)await new Promise(r=>setTimeout(r,5));assert(owned);
 await new Promise((resolve,reject)=>{owned.stdout.once('data',resolve);owned.once('error',reject)});
 controller.abort(new Error('fixture readiness canceled'));
 const result=await Promise.race([outcome,new Promise(resolve=>setTimeout(()=>resolve('timeout'),2000))]);
 assert.notEqual(result,'timeout');assert.match(String(result.error),/fixture readiness canceled/);assert.equal(closed,true);
 console.log('Cancellation reaped only the child owned by the pending tunnel');
} finally {if(owned&&!closed){owned.kill('SIGKILL');await new Promise(resolve=>owned.once('close',resolve))}}
`], { encoding: 'utf8', timeout: 10000 })
  assert.equal(result.status, 0, result.stderr)
  assert.match(result.stdout, /reaped only the child owned/u)
})

test('normal parent exit cannot leave an owned tunnel child that ignores TERM', {
  skip: process.platform === 'win32' ? 'Ignoring POSIX TERM is not a Windows process contract.' : false,
  timeout: 15000
}, async () => {
  const nonce = 'ncc-exit-fixture-' + randomUUID()
  let ownedPid: number | undefined
  const exists = (pid: number) => {
    try { process.kill(pid, 0); return true }
    catch (error) { if ((error as NodeJS.ErrnoException).code === 'ESRCH') return false; throw error }
  }
  try {
    const result = spawnSync(process.execPath, ['--import', import.meta.resolve('tsx'), '--input-type=module', '-e', `
import assert from 'node:assert/strict';import cp from 'node:child_process';import {syncBuiltinESMExports} from 'node:module';
const spawn=cp.spawn;let owned,alive=false,termIgnored=false;
cp.spawn=(executable,args,options)=>{assert.match(executable,/ssh$/);const port=args[args.indexOf('-L')+1].split(':')[1];
const script="const net=require('node:net');process.on('SIGTERM',()=>process.stdout.write('ignored'));net.createServer(s=>s.end()).listen(Number(process.argv[1]),'127.0.0.1',()=>process.stdout.write('alive'));setTimeout(()=>process.exit(0),10000)";
owned=spawn(process.execPath,['-e',script,port,${JSON.stringify(nonce)}],options);owned.stdout.on('data',b=>{const s=b.toString();alive ||= s.includes('alive');termIgnored ||= s.includes('ignored')});return owned};syncBuiltinESMExports();
const {openTunnel}=await import(${JSON.stringify(new URL('../src/desktop/ssh.ts', import.meta.url).href)});
const tunnel=await openTunnel({id:'21f84e09-a712-4e42-bb16-11e8ec803e25',kind:'ssh',name:'fixture',host:'127.0.0.1',port:22,user:'fixture',remotePort:4180},'.');
assert(alive);tunnel.close();const deadline=Date.now()+500;while(!termIgnored&&Date.now()<deadline)await new Promise(r=>setTimeout(r,5));assert(termIgnored);process.kill(owned.pid,0);
console.log(JSON.stringify({pid:owned.pid,nonce:${JSON.stringify(nonce)},termIgnored:true}));process.exit(0);
`], { encoding: 'utf8', timeout: 10000 })
    assert.equal(result.status, 0, result.stderr)
    const record = JSON.parse(result.stdout.trim()) as { pid: number; nonce: string; termIgnored: boolean }
    assert.equal(record.nonce, nonce); assert.equal(record.termIgnored, true)
    ownedPid = record.pid; assert.ok(Number.isInteger(ownedPid) && ownedPid > 0)
    const deadline = Date.now() + 2000
    while (exists(ownedPid) && Date.now() < deadline) await new Promise((accept) => setTimeout(accept, 10))
    assert.equal(exists(ownedPid), false, 'Normal parent exit must not outpace cleanup of its TERM-resistant tunnel')
  } finally {
    if (ownedPid && exists(ownedPid)) {
      // Failure cleanup targets only this fixture's recorded PID after matching
      // its unique argv nonce; it never searches or kills unrelated processes.
      const command = spawnSync('ps', ['-ww', '-p', String(ownedPid), '-o', 'args='], { encoding: 'utf8' })
      if (command.status === 0 && command.stdout.includes(nonce)) {
        process.kill(ownedPid, 'SIGKILL')
        const deadline = Date.now() + 2000
        while (exists(ownedPid) && Date.now() < deadline) await new Promise((accept) => setTimeout(accept, 10))
      }
    }
  }
})

function hostKey() {
  const publicKey = generateKeyPairSync('ed25519')
    .publicKey.export({ type: 'spki', format: 'der' })
    .subarray(-32)
  const type = Buffer.from('ssh-ed25519'),
    size = Buffer.alloc(4),
    keySize = Buffer.alloc(4)
  size.writeUInt32BE(type.length)
  keySize.writeUInt32BE(publicKey.length)
  return parseHostKeys(
    'example.invalid ssh-ed25519 ' +
      Buffer.concat([size, type, keySize, publicKey]).toString('base64')
  )[0]!
}
test('SSH connections reject option/command injection and always pin host keys without agent forwarding', () => {
  const spec = sshConnection.parse({
    id: randomUUID(),
    kind: 'ssh',
    name: 'server',
    host: 'example.invalid',
    user: 'operator'
  })
  for (const host of [
    '-oProxyCommand=touch pwned',
    'host;command',
    'user@host',
    'host\ncommand',
    'host$(command)'
  ])
    assert.equal(sshConnection.safeParse({ ...spec, host }).success, false)
  assert.equal(
    sshConnection.safeParse({ ...spec, user: '-oProxyCommand=cmd' }).success,
    false
  )
  const args = sshArguments(spec, 44180, '/private/known_hosts')
  for (const option of [
    'StrictHostKeyChecking=yes',
    'ForwardAgent=no',
    'ProxyCommand=none',
    'BatchMode=yes',
    'ExitOnForwardFailure=yes'
  ])
    assert.ok(args.includes(option))
  assert.ok(args.includes('127.0.0.1:44180:127.0.0.1:4180'))
  assert.deepEqual(args.slice(-2), ['--', spec.host])
})
test('first host key is retained and a changed saved key cannot replace it', () => {
  const directory = mkdtempSync(join(tmpdir(), 'ncc-hostkeys-'))
  try {
    const spec = sshConnection.parse({
        id: randomUUID(),
        kind: 'ssh',
        name: 'server',
        host: 'example.invalid',
        user: 'operator'
      }),
      first = hostKey()
    trustHost(spec, first, directory)
    trustHost(spec, first, directory)
    assert.throws(() => trustHost(spec, hostKey(), directory), /变化/u)
    assert.equal(
      readFileSync(join(directory, spec.id + '.known_hosts'), 'utf8').trim(),
      first.line
    )
    assert.throws(
      () =>
        trustHost(
          { ...spec, id: randomUUID(), host: 'another.invalid' },
          first,
          directory
        ),
      /不属于/u
    )
  } finally {
    rmSync(directory, { recursive: true, force: true })
  }
})
test('renderer request vocabulary cannot select a destination URL or arbitrary service route', () => {
  assert.equal(
    apiCall.safeParse({ operation: 'fetch', url: 'file:///etc/passwd' })
      .success,
    false
  )
  assert.equal(
    apiCall.safeParse({ operation: 'task', taskId: '../../raw-event' }).success,
    false
  )
  const id = randomUUID()
  assert.deepEqual(apiRoute(apiCall.parse({ operation: 'task', taskId: id })), {
    path: '/tasks/' + id
  })
})
