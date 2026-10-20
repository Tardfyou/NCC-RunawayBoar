import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createServer, type Server } from 'node:http'
import { randomBytes } from 'node:crypto'
import { once } from 'node:events'
import { existsSync, lstatSync, mkdtempSync, realpathSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { fileURLToPath } from 'node:url'
import { landlockEnforcement, landlockSystemReadRoots, spawnLandlocked } from '../src/runtime/landlock.js'
import { startNetworkBroker } from '../src/runtime/network-broker.js'

async function listen(server: Server, body: string): Promise<{ origin: string; endpoint: string; close(): Promise<void> }> {
  server.on('request', (_request, response) => {
    response.setHeader('content-type', 'text/plain; charset=utf-8')
    response.end(body)
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const address = server.address()
  if (!address || typeof address === 'string') throw new Error('Fixture server did not bind')
  return { origin: 'http://127.0.0.1:' + address.port, endpoint: 'http://127.0.0.1:' + address.port + '/chat',
    async close() { server.closeAllConnections(); await new Promise<void>(resolve => server.close(() => resolve())) } }
}

function capture(child: ReturnType<typeof spawnLandlocked>): Promise<{ code: number | null; stdout: string; stderr: string }> {
  const stdout: Buffer[] = [], stderr: Buffer[] = []
  child.stdout?.on('data', (chunk: Buffer) => stdout.push(chunk))
  child.stderr?.on('data', (chunk: Buffer) => stderr.push(chunk))
  return once(child, 'close').then(([code]) => ({ code: code as number | null,
    stdout: Buffer.concat(stdout).toString(), stderr: Buffer.concat(stderr).toString() }))
}

test('unshared task networking blocks host TCP while the broker carries a pinned HTTP request', { skip: landlockEnforcement() === 'unusable' }, async () => {
  const fixture = await listen(createServer(), 'broker-response')
  const directory = mkdtempSync(join(tmpdir(), 'ncc-network-broker-'))
  const socketPath = join(directory, 'broker.sock')
  const clientKey = randomBytes(32).toString('hex')
  const broker = await startNetworkBroker({ socketPath, clientKey, modelEndpoint: fixture.endpoint,
    networkTransport: { privateAddresses: [{ origin: fixture.origin, address: '127.0.0.1' }] }, networkMaximumOrigins: [fixture.origin] })
  const project = realpathSync.native(fileURLToPath(new URL('..', import.meta.url)))
  const loader = fileURLToPath(import.meta.resolve('tsx'))
  const transportModule = new URL('../src/runtime/network-broker.ts', import.meta.url).href
  const source = `import { createConnection } from 'node:net'
import { BrokeredHttpTransport } from ${JSON.stringify(transportModule)}
const socketPath = ${JSON.stringify(socketPath)}, endpoint = ${JSON.stringify(fixture.endpoint)}, origin = ${JSON.stringify(fixture.origin)}, clientKey = ${JSON.stringify(clientKey)}
const direct = await new Promise(resolve => { const socket = createConnection({ host: '127.0.0.1', port: new URL(endpoint).port }); socket.once('connect', () => { socket.destroy(); resolve('connected') }); socket.once('error', error => resolve(error.code ?? error.name)) })
const transport = new BrokeredHttpTransport(socketPath, 'network', { privateAddresses: [{ origin, address: '127.0.0.1' }] }, clientKey)
const signal = new AbortController().signal, plan = await transport.plan({ url: endpoint }, signal), response = await transport.send(plan, signal)
process.stdout.write(JSON.stringify({ direct, body: response.body, remoteAddress: response.remoteAddress }))`
  try {
    const child = spawnLandlocked(process.execPath, ['--import', loader, '--input-type=module', '-e', source], {
      readOnly: [...landlockSystemReadRoots(), process.execPath, project, join(project, 'node_modules')],
      readWrite: [], cwd: directory, env: {}, stdio: ['ignore', 'pipe', 'pipe'], unshareNetwork: true, networkBrokerSocket: socketPath,
    })
    const result = await capture(child)
    assert.equal(result.code, 0, result.stderr)
    const observed = JSON.parse(result.stdout) as { direct: string; body: string; remoteAddress: string }
    assert.notEqual(observed.direct, 'connected')
    assert.equal(observed.body, 'broker-response')
    assert.equal(observed.remoteAddress, '127.0.0.1')
  } finally {
    await broker.close()
    await fixture.close()
    const stat = lstatSync(directory)
    if (stat.isDirectory()) rmSync(directory, { recursive: true })
  }
})

test('model broker channel permits only its configured endpoint and POST method', async () => {
  let requests = 0
  const fixtureServer = createServer()
  fixtureServer.on('request', () => { requests++ })
  const fixture = await listen(fixtureServer, '{"choices":[]}')
  const directory = mkdtempSync(join(tmpdir(), 'ncc-model-broker-'))
  const clientKey = randomBytes(32).toString('hex')
  const broker = await startNetworkBroker({ socketPath: join(directory, 'broker.sock'), clientKey, modelEndpoint: fixture.endpoint,
    modelTransport: { privateAddresses: [{ origin: fixture.origin, address: '127.0.0.1' }] } })
  try {
    const { BrokeredHttpTransport } = await import('../src/runtime/network-broker.js')
    const transport = new BrokeredHttpTransport(broker.socketPath, 'model', { privateAddresses: [{ origin: fixture.origin, address: '127.0.0.1' }] }, clientKey)
    const signal = new AbortController().signal
    const plan = await transport.plan(transport.normalize({ url: fixture.endpoint, method: 'POST', body: '{}' }), signal)
    assert.equal((await transport.send(plan, signal)).body, '{"choices":[]}')
    await assert.rejects(transport.plan(transport.normalize({ url: fixture.endpoint + '/other', method: 'POST', body: '{}' }), signal), /transport-failed/u)
    await assert.rejects(transport.plan(transport.normalize({ url: fixture.endpoint, method: 'GET' }), signal), /transport-failed/u)
    assert.equal(requests, 1)
  } finally {
    await broker.close()
    await fixture.close()
    if (existsSync(directory)) rmSync(directory, { recursive: true })
  }
})

test('a real unshared child cannot use the network broker without its key or outside the profile origin ceiling', { skip: landlockEnforcement() === 'unusable' }, async () => {
  let deniedRequests = 0
  const allowed = await listen(createServer(), 'allowed')
  const deniedServer = createServer(() => { deniedRequests++ })
  const denied = await listen(deniedServer, 'should-not-arrive')
  const directory = mkdtempSync(join(tmpdir(), 'ncc-network-ceiling-'))
  const clientKey = randomBytes(32).toString('hex')
  const broker = await startNetworkBroker({ socketPath: join(directory, 'broker.sock'), clientKey, modelEndpoint: allowed.endpoint,
    networkTransport: { privateAddresses: [allowed.origin, denied.origin].map(origin => ({ origin, address: '127.0.0.1' })) },
    networkMaximumOrigins: [allowed.origin] })
  const project = realpathSync.native(fileURLToPath(new URL('..', import.meta.url)))
  const loader = fileURLToPath(import.meta.resolve('tsx'))
  const transportModule = new URL('../src/runtime/network-broker.ts', import.meta.url).href
  const source = `import { createConnection } from 'node:net'
import { BrokeredHttpTransport } from ${JSON.stringify(transportModule)}
const socketPath = ${JSON.stringify(broker.socketPath)}, endpoint = ${JSON.stringify(denied.endpoint)}, clientKey = ${JSON.stringify(clientKey)}
const unauthenticated = await new Promise(resolve => {
  const socket = createConnection(socketPath), received = []
  socket.once('connect', () => { const payload = Buffer.from(JSON.stringify({ version: 1, clientKey: '0'.repeat(64), operation: 'plan', channel: 'network', input: { url: endpoint } })), header = Buffer.alloc(4); header.writeUInt32BE(payload.length); socket.write(Buffer.concat([header, payload])) })
  socket.on('data', chunk => { received.push(chunk); const bytes = Buffer.concat(received); if (bytes.length >= 4 && bytes.length >= bytes.readUInt32BE(0) + 4) { resolve(JSON.parse(bytes.subarray(4).toString())); socket.destroy() } })
})
const transport = new BrokeredHttpTransport(socketPath, 'network', { privateAddresses: [${JSON.stringify(allowed.origin)}, ${JSON.stringify(denied.origin)}].map(origin => ({ origin, address: '127.0.0.1' })) }, clientKey)
let ceilingFailure = ''
try { await transport.plan({ url: endpoint }, new AbortController().signal); ceilingFailure = 'unexpected-plan' }
catch (error) { ceilingFailure = error instanceof Error ? error.message : 'failed' }
process.stdout.write(JSON.stringify({ unauthenticated, ceilingFailure }))`
  try {
    const child = spawnLandlocked(process.execPath, ['--import', loader, '--input-type=module', '-e', source], {
      readOnly: [...landlockSystemReadRoots(), process.execPath, project, join(project, 'node_modules')],
      readWrite: [], cwd: directory, env: {}, stdio: ['ignore', 'pipe', 'pipe'], unshareNetwork: true, networkBrokerSocket: broker.socketPath,
    })
    const result = await capture(child)
    assert.equal(result.code, 0, result.stderr)
    const observed = JSON.parse(result.stdout) as { unauthenticated: { ok: boolean; error?: string }; ceilingFailure: string }
    assert.deepEqual(observed.unauthenticated, { ok: false, error: 'request-rejected' })
    assert.match(observed.ceilingFailure, /transport-failed/u)
    assert.equal(deniedRequests, 0)
  } finally {
    await broker.close()
    await allowed.close()
    await denied.close()
    rmSync(directory, { recursive: true })
  }
})
