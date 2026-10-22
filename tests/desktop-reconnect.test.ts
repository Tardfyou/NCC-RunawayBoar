import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { once } from 'node:events'
import { randomUUID } from 'node:crypto'
import { ServiceClient, ServiceIdentityError } from '../src/desktop/client.js'

test('event recovery resumes the persisted cursor and detects an unavailable pinned service without mutations', async () => {
  const instanceId = randomUUID(),
    controller = new AbortController(),
    requests: string[] = [],
    events: number[] = []
  let subscriptions = 0
  const server = createServer((request, response) => {
    requests.push(request.method + ' ' + request.url)
    assert.equal(request.headers['x-ncc-instance'], instanceId)
    assert.equal(request.headers.host, '127.0.0.1:4180')
    if (request.url?.startsWith('/api/v1/events?after=')) {
      subscriptions++
      const cursor = subscriptions === 1 ? 8 : 9
      assert.equal(request.url, '/api/v1/events?after=' + (cursor - 1))
      response.writeHead(200, { 'content-type': 'text/event-stream' })
      response.end(
        'data: ' +
          JSON.stringify({
            cursor,
            id: randomUUID(),
            taskId: randomUUID(),
            kind: 'task.state',
            time: new Date().toISOString(),
            data: { state: 'running' }
          }) +
          '\n\n'
      )
    } else if (request.url === '/api/v1/instance') {
      response.writeHead(subscriptions === 1 ? 200 : 503, {
        'content-type': 'application/json'
      })
      response.end(
        JSON.stringify(
          subscriptions === 1
            ? { protocolVersion: 1, instanceId }
            : { error: 'fixture service stopped' }
        )
      )
    } else {
      response.writeHead(500)
      response.end()
    }
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const address = server.address()
  assert.ok(address && typeof address !== 'string')
  const client = new ServiceClient(address.port, 'a'.repeat(43), instanceId)
  try {
    await assert.rejects(
      client.followEvents(7, controller.signal, (event) => {
        events.push(event.cursor)
      }),
      /fixture service stopped/u
    )
    assert.deepEqual(events, [8, 9])
    assert.deepEqual(requests, [
      'GET /api/v1/events?after=7',
      'GET /api/v1/instance',
      'GET /api/v1/events?after=8',
      'GET /api/v1/instance'
    ])
  } finally {
    controller.abort()
    server.closeAllConnections()
    await new Promise<void>((resolve) => server.close(() => resolve()))
  }
})

test('event recovery stops on a changed instance and cancellation does not trigger a health request', async () => {
  const instanceId = randomUUID(),
    requests: string[] = []
  const server = createServer((request, response) => {
    requests.push(request.method + ' ' + request.url)
    if (request.url?.startsWith('/api/v1/events')) {
      response.writeHead(503)
      response.end()
    } else {
      response.writeHead(200, { 'content-type': 'application/json' })
      response.end(
        JSON.stringify({ protocolVersion: 1, instanceId: randomUUID() })
      )
    }
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const address = server.address()
  assert.ok(address && typeof address !== 'string')
  const client = new ServiceClient(address.port, 'a'.repeat(43), instanceId)
  try {
    await assert.rejects(
      client.followEvents(0, new AbortController().signal, () => assert.fail()),
      /实例或协议版本/u
    )
    const controller = new AbortController()
    controller.abort()
    await client.followEvents(0, controller.signal, () => assert.fail())
    assert.deepEqual(requests, [
      'GET /api/v1/events?after=0',
      'GET /api/v1/instance'
    ])
  } finally {
    server.closeAllConnections()
    await new Promise<void>((resolve) => server.close(() => resolve()))
  }
})

test('revoked credentials stop stream recovery instead of obtaining a new token', async () => {
  const requests: string[] = [],
    instanceId = randomUUID()
  const server = createServer((request, response) => {
    requests.push(request.method + ' ' + request.url)
    response.writeHead(401, { 'content-type': 'application/json' })
    response.end(JSON.stringify({ error: 'credential revoked' }))
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const address = server.address()
  assert.ok(address && typeof address !== 'string')
  const client = new ServiceClient(address.port, 'a'.repeat(43), instanceId)
  try {
    await assert.rejects(
      client.followEvents(11, new AbortController().signal, () =>
        assert.fail()
      ),
      ServiceIdentityError
    )
    assert.deepEqual(requests, [
      'GET /api/v1/events?after=11',
      'GET /api/v1/instance'
    ])
  } finally {
    server.closeAllConnections()
    await new Promise<void>((resolve) => server.close(() => resolve()))
  }
})
