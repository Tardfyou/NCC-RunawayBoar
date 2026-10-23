import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { createSocket, type Socket, type SocketType } from 'node:dgram'
import { existsSync, lstatSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'

function entries(text: string) {
  return text.split('\n').flatMap((line) => {
    try {
      return [JSON.parse(line)]
    } catch {
      return []
    }
  })
}
/** Parses the actual Lima event formats observed in the retained old-rule run. */
export function limaPortEvidence(
  stderr: string,
  stdout: string,
  port?: number,
  protocol: 'udp' | 'tcp' = 'udp'
) {
  const discoveries: { time: string; message: string }[] = [],
    attempts: unknown[] = []
  for (const entry of entries(stderr)) {
    const message = entry.msg
    if (typeof message !== 'string') continue
    if (port !== undefined && message.startsWith('guest agent ')) {
      const added = [...message.matchAll(/added_local_ports:\{([^}]+)\}/gu)]
      if (
        added.some(
          (value) =>
            new RegExp('protocol:\\s*\"' + protocol + '\"', 'u').test(
              value[1]!
            ) && new RegExp('\\bport:\\s*' + port + '\\b', 'u').test(value[1]!)
        )
      )
        discoveries.push({ time: entry.time, message })
    }
    if (
      new RegExp('^Forwarding ' + protocol.toUpperCase() + '\\b', 'u').test(
        message
      ) &&
      (port === undefined ||
        new RegExp(':' + port + '(?:\\D|$)', 'u').test(message))
    )
      attempts.push({ source: 'ha.stderr.log', time: entry.time, message })
  }
  for (const entry of entries(stdout)) {
    const forward = entry.status?.portForward
    if (
      forward?.type === 'forwarding' &&
      forward.protocol === protocol &&
      (port === undefined || String(forward.guestAddr).endsWith(':' + port))
    )
      attempts.push({ source: 'ha.stdout.log', time: entry.time, ...forward })
  }
  return { discoveries, attempts }
}

interface Context {
  lima: string
  env: NodeJS.ProcessEnv
  localRoot: string
  command(executable: string, args: string[], timeout?: number): Promise<string>
}
const close = (socket: Socket) =>
  new Promise<void>((resolve) => {
    try {
      socket.close(() => resolve())
    } catch {
      resolve()
    }
  })
async function bind(socket: Socket, port: number, address: string) {
  await new Promise<void>((resolve, reject) => {
    const failed = (error: Error) => reject(error)
    socket.once('error', failed)
    socket.bind(port, address, () => {
      socket.removeListener('error', failed)
      resolve()
    })
  })
}
function readLog(context: Context, name: string) {
  const path = join(context.localRoot, 'lima', 'tianpeng', name)
  if (!existsSync(path)) return ''
  const stat = lstatSync(path)
  assert(
    stat.isFile() &&
      !stat.isSymbolicLink() &&
      stat.nlink === 1 &&
      stat.size < 4 * 1024 * 1024
  )
  return readFileSync(path, 'utf8')
}
export function currentLimaPortEvidence(
  context: Context,
  port?: number,
  protocol: 'udp' | 'tcp' = 'udp'
) {
  return limaPortEvidence(
    readLog(context, 'ha.stderr.log'),
    readLog(context, 'ha.stdout.log'),
    port,
    protocol
  )
}
async function guestControl(
  context: Context,
  type: SocketType,
  port: number,
  nonce: string,
  stop = false
) {
  const settings = {
    type,
    port,
    nonce,
    stop,
    address: type === 'udp6' ? '::1' : '127.0.0.1'
  }
  const program = `const d=require('node:dgram'),c=${JSON.stringify(settings)},s=d.createSocket(c.type);
const timer=setTimeout(()=>{process.stderr.write('Guest loopback control timed out');s.close();process.exitCode=1},5000);
s.on('error',e=>{clearTimeout(timer);process.stderr.write(e.code||'UDP error');s.close();process.exitCode=1});
s.on('message',m=>{if(m.toString()===(c.stop?'closed:':'guest:')+c.nonce){clearTimeout(timer);s.close();process.stdout.write('fixture-control-ok\\n')}});
s.send((c.stop?'stop:':'')+c.nonce,c.port,c.address);`
  assert.match(
    await context.command(
      context.lima,
      [
        'shell',
        '--workdir=/',
        'tianpeng',
        '/opt/ncc/runtime/bin/node',
        '-e',
        program
      ],
      15000
    ),
    /fixture-control-ok/u
  )
}

export async function probeUdpIsolation(context: Context, type: SocketType) {
  const address = type === 'udp6' ? '::1' : '127.0.0.1',
    reservation = createSocket(type)
  let port: number
  try {
    await bind(reservation, 0, address)
    port = reservation.address().port
    assert(port > 1024)
  } catch (error) {
    if (
      type === 'udp6' &&
      ['EAFNOSUPPORT', 'EADDRNOTAVAIL', 'EPROTONOSUPPORT'].includes(
        (error as NodeJS.ErrnoException).code ?? ''
      )
    )
      return {
        family: type,
        tested: false,
        reason: 'Host IPv6 loopback unavailable',
        code: (error as NodeJS.ErrnoException).code
      }
    throw error
  } finally {
    // The target port is released before the guest starts. No host listener
    // occupies it during discovery or the no-forwarding observation window.
    await close(reservation)
  }
  const nonce = randomUUID(),
    settings = {
      type,
      port,
      nonce,
      address: type === 'udp6' ? '::' : '0.0.0.0'
    }
  const server = `const d=require('node:dgram'),c=${JSON.stringify(settings)},s=d.createSocket({type:c.type,ipv6Only:c.type==='udp6'});
const timer=setTimeout(()=>{s.close();process.exitCode=1},90000);timer.unref();
s.on('error',e=>{clearTimeout(timer);console.log('NCC_UDP_READY '+JSON.stringify({unavailable:e.code||'UDP_ERROR'}));try{s.close()}catch{}process.exitCode=1});
s.on('message',(m,r)=>{const value=m.toString();if(value===c.nonce)s.send('guest:'+c.nonce,r.port,r.address);else if(value==='stop:'+c.nonce && (r.address==='127.0.0.1'||r.address==='::1'))s.send('closed:'+c.nonce,r.port,r.address,()=>{clearTimeout(timer);s.close()})});
s.bind(c.port,c.address,()=>console.log('NCC_UDP_READY '+JSON.stringify({port:c.port,pid:process.pid})));`
  const child = spawn(
    context.lima,
    [
      'shell',
      '--workdir=/',
      'tianpeng',
      '/opt/ncc/runtime/bin/node',
      '-e',
      server
    ],
    { env: context.env, stdio: ['ignore', 'pipe', 'pipe'] }
  )
  let closed = false,
    output = '',
    stderr = '',
    ready = false
  const exited = new Promise<number | null>((resolve) =>
    child.once('close', (code) => {
      closed = true
      resolve(code)
    })
  )
  child.stderr.on('data', (chunk) => {
    stderr = (stderr + chunk.toString()).slice(-2048)
  })
  const started = new Promise<{ port?: number; unavailable?: string }>(
    (resolve, reject) => {
      const timer = setTimeout(
        () => reject(new Error('Guest UDP fixture did not become ready')),
        20000
      )
      child.once('error', (error) => {
        clearTimeout(timer)
        reject(error)
      })
      child.once('close', (code) => {
        clearTimeout(timer)
        reject(
          new Error(
            'Guest UDP fixture exited before readiness: ' + code + ' ' + stderr
          )
        )
      })
      child.stdout.on('data', (chunk) => {
        output = (output + chunk.toString()).slice(-4096)
        const line = output
          .split('\n')
          .slice(0, -1)
          .find((value) => value.startsWith('NCC_UDP_READY '))
        if (line) {
          clearTimeout(timer)
          resolve(JSON.parse(line.slice('NCC_UDP_READY '.length)))
        }
      })
    }
  )
  try {
    const status = await started
    if (status.unavailable) {
      if (
        type === 'udp6' &&
        ['EAFNOSUPPORT', 'EADDRNOTAVAIL', 'EPROTONOSUPPORT'].includes(
          status.unavailable
        )
      )
        return {
          family: type,
          tested: false,
          reason: 'Guest IPv6 UDP unavailable',
          code: status.unavailable
        }
      throw new Error('Guest UDP fixture failed: ' + status.unavailable)
    }
    ready = true
    assert.equal(status.port, port)
    await guestControl(context, type, port, nonce)
    const deadline = Date.now() + 30000
    let evidence = currentLimaPortEvidence(context, port)
    while (!evidence.discoveries.length) {
      assert(!closed, 'Guest UDP listener exited before discovery')
      if (Date.now() >= deadline)
        throw new Error('No actual Lima guest UDP port discovery was observed')
      await delay(200)
      evidence = currentLimaPortEvidence(context, port)
    }
    let client: Socket | undefined,
      responses = 0
    try {
      for (let attempt = 0; attempt < 3; attempt++) {
        client = createSocket(type)
        client.on('error', () => {})
        await bind(client, 0, address)
        if (client.address().port !== port) break
        await close(client)
        client = undefined
      }
      assert(
        client && client.address().port !== port,
        'Host observer must not occupy the target port'
      )
      client.on('message', (message) => {
        if (message.toString() === 'guest:' + nonce) responses++
      })
      for (let tick = 0; tick < 17; tick++) {
        client.send(nonce, port, address)
        await delay(300)
      }
    } finally {
      if (client) await close(client)
    }
    assert.equal(
      responses,
      0,
      'The guest UDP echo was forwarded onto the host loopback port'
    )
    assert(
      !closed,
      'The guest UDP listener must stay alive throughout observation'
    )
    await guestControl(context, type, port, nonce)
    const exclusive = createSocket(type)
    try {
      await bind(exclusive, port, address)
    } finally {
      await close(exclusive)
    }
    // This check follows real guest port discovery and the whole unoccupied
    // observation window. Releasing the brief bind precedes the final log read.
    await delay(300)
    evidence = currentLimaPortEvidence(context, port)
    assert.deepEqual(
      evidence.attempts,
      [],
      'Lima attempted to forward the discovered fixture UDP port'
    )
    return {
      family: type,
      tested: true,
      port,
      guestLoopbackControlPassed: true,
      actualLimaDiscovery: evidence.discoveries[0],
      hostForwardedEchoResponses: responses,
      hostTargetUnoccupiedDuringObservation: true,
      hostExclusiveBindAfterDiscoveryPassed: true,
      forwardingAttempts: evidence.attempts
    }
  } finally {
    if (ready && !closed)
      await guestControl(context, type, port, nonce, true).catch(() => {})
    if (!closed) await Promise.race([exited, delay(5000)])
    if (!closed) {
      child.kill()
      await Promise.race([exited, delay(1000)])
    }
    if (!closed) child.kill('SIGKILL')
  }
}
