import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createHash, randomUUID } from 'node:crypto'
import { createServer, type ServerResponse } from 'node:http'
import { build } from 'esbuild'
import { browser } from './fixtures/browser.js'

const browserId = '45e860d8-d58b-4536-aef3-95098b55fddf'
const originalInstance = '81fc11c7-6931-4c01-b80c-100bc701d058'
const replacementInstance = '0457cd12-2bb6-4d42-be31-cad63264d083'
const taskId = '7fdc47cb-7869-472f-866c-59e56cf25c05'
const pairingCode = (name: string) => 'browser-fixture-pairing-code-' + name
const tokenFor = (code: string) =>
  createHash('sha256').update(code).digest('base64url')

async function until(
  condition: () => boolean | Promise<boolean>,
  message: string,
  timeout = 5000
) {
  const deadline = Date.now() + timeout
  while (!(await condition())) {
    if (Date.now() >= deadline) assert.fail(message)
    await new Promise((resolve) => setTimeout(resolve, 10))
  }
}

/** A real same-origin HTTP/SSE server. Only synthetic fixture state is written. */
async function fixture() {
  const compiled = await build({
    stdin: {
      contents: `
import './web/import.ts';
import { runtimeClient } from './web/runtime-client.ts';
window.__browserClient=runtimeClient;
window.__browserStates=[];window.__browserEvents=[];window.__browserOutcomes=[];
runtimeClient.onState(()=>{void runtimeClient.state().then(state=>window.__browserStates.push(state));});
runtimeClient.onEvent(packet=>window.__browserEvents.push(packet));
window.__browserReady=true;
`,
      resolveDir: process.cwd(),
      sourcefile: 'browser-session-http-fixture.ts',
      loader: 'ts'
    },
    bundle: true,
    write: false,
    format: 'iife',
    platform: 'browser',
    define: { 'process.env.NODE_ENV': '"production"' },
    minify: true
  })
  const bundle = compiled.outputFiles[0]!.text,
    scriptHash = createHash('sha256').update(bundle).digest('base64'),
    policy = `default-src 'none'; script-src 'sha256-${scriptHash}'; connect-src 'self'; base-uri 'none'; form-action 'none'; object-src 'none'`,
    html = `<!doctype html><html><meta charset="utf-8"><title>Browser session fixture</title><body><script>${bundle}</script></body></html>`
  assert.doesNotMatch(bundle, /<\/script/iu)
  const config = {
    offline: false,
    status: 0,
    instanceId: originalInstance,
    reportedInstance: '',
    protocolVersion: 1,
    userId: 'owner',
    holdPath: '',
    truncatePath: '',
    dropCreation: false
  }
  const requests: {
      method: string
      path: string
      at: number
      authorization: string
      instanceId: string
      status?: number
    }[] = [],
    mutations: string[] = [],
    rejections = new Map<string, { status: number; error: string }>(),
    issued = new Map<string, string>(),
    held: { response: ServerResponse; status: number; value: unknown }[] = [],
    streams = new Map<
      ServerResponse,
      { after: number; timer: ReturnType<typeof setInterval> }
    >(),
    events: {
      cursor: number
      taskId: string
      id: string
      kind: string
      time: string
      data: unknown
    }[] = []
  const json = (response: ServerResponse, status: number, value: unknown) => {
    if (response.destroyed) return
    response
      .writeHead(status, { 'content-type': 'application/json' })
      .end(JSON.stringify(value))
  }
  const closeStreams = () => {
    for (const response of streams.keys()) response.end()
  }
  const server = createServer(async (request, response) => {
    const path = request.url ?? '/',
      method = request.method ?? 'GET'
    if (path === '/' && method === 'GET') {
      response
        .writeHead(200, {
          'content-type': 'text/html; charset=utf-8',
          'content-security-policy': policy,
          'cache-control': 'no-store'
        })
        .end(html)
      return
    }
    const record = {
      method,
      path,
      at: Date.now(),
      authorization: String(request.headers.authorization ?? ''),
      instanceId: String(request.headers['x-ncc-instance'] ?? '')
    }
    requests.push(record)
    const reply = (status: number, value: unknown) => {
      Object.assign(record, { status })
      if (config.holdPath === path) {
        config.holdPath = ''
        held.push({ response, status, value })
      } else if (config.truncatePath === path) {
        config.truncatePath = ''
        response.writeHead(status, { 'content-type': 'application/json' })
        response.write('{"error":')
      } else json(response, status, value)
    }
    try {
      assert.equal(request.headers['x-ncc-request'], 'desktop-v1')
      assert.match(String(request.headers.host), /^127\.0\.0\.1:[0-9]+$/u)
      if (request.headers.origin)
        assert.equal(request.headers.origin, 'http://' + request.headers.host)
      if (path === '/api/v1/pair' && method === 'POST') {
        const chunks: Buffer[] = []
        for await (const chunk of request) chunks.push(Buffer.from(chunk))
        const input = JSON.parse(Buffer.concat(chunks).toString()) as {
          code: string
        }
        assert.ok(input.code.length >= 20 && input.code.length <= 128)
        const token = tokenFor(input.code)
        issued.set(token, config.instanceId)
        reply(200, {
          token,
          instanceId: config.instanceId,
          identity: { userId: config.userId, role: 'operator' }
        })
        return
      }
      if (config.offline) {
        reply(503, { error: 'Fixture transport temporarily unavailable' })
        return
      }
      if (config.status) {
        reply(config.status, { error: 'Fixture authentication invalidated' })
        return
      }
      const token = /^Bearer (.+)$/u.exec(
          String(request.headers.authorization)
        )?.[1],
        pinned = token && issued.get(token)
      if (!pinned) {
        reply(401, { error: 'Fixture pairing required' })
        return
      }
      if (
        pinned !== config.instanceId ||
        request.headers['x-ncc-instance'] !== config.instanceId
      ) {
        reply(409, { error: 'Fixture service instance changed' })
        return
      }
      const rejection = rejections.get(method + ' ' + path)
      if (rejection) {
        if (method === 'POST') mutations.push(path)
        reply(rejection.status, { error: rejection.error })
        return
      }
      if (path === '/api/v1/instance' && method === 'GET') {
        reply(200, {
          instanceId: config.reportedInstance || config.instanceId,
          protocolVersion: config.protocolVersion,
          identity: { userId: config.userId, role: 'operator' },
          workspaces: []
        })
        return
      }
      if (path.startsWith('/api/v1/events?after=') && method === 'GET') {
        const after = Number(
          new URL(path, 'http://localhost').searchParams.get('after')
        )
        assert.ok(Number.isSafeInteger(after) && after >= 0)
        Object.assign(record, { status: 200 })
        response.writeHead(200, {
          'content-type': 'text/event-stream; charset=utf-8',
          'cache-control': 'no-store'
        })
        response.write(': keepalive\n\n')
        const stream = {
          after,
          timer: setInterval(() => response.write(': keepalive\n\n'), 200)
        }
        stream.timer.unref()
        streams.set(response, stream)
        for (const event of events)
          if (event.cursor > stream.after) {
            stream.after = event.cursor
            response.write('data: ' + JSON.stringify(event) + '\n\n')
          }
        response.once('close', () => {
          clearInterval(stream.timer)
          streams.delete(response)
        })
        return
      }
      if (path === '/api/v1/tasks' && method === 'GET') {
        reply(200, {
          tasks: [
            { id: taskId, instanceId: config.instanceId, state: 'running' }
          ]
        })
        return
      }
      if (method === 'POST') {
        // These responses only model receipts. No task, approval engine or model runs.
        mutations.push(path)
        if (path === '/api/v1/tasks' && config.dropCreation) {
          config.dropCreation = false
          config.offline = true
          closeStreams()
          response.destroy()
          return
        }
        reply(200, { recorded: true })
        return
      }
      reply(404, { error: 'Fixture route not found' })
    } catch (cause) {
      reply(500, {
        error: cause instanceof Error ? cause.message : 'Fixture failure'
      })
    }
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
    await page.open(origin + '/')
    const evaluate = page.evaluate
    await until(
      () => evaluate('window.__browserReady===true'),
      'Browser session module did not load'
    )
    const state = () => evaluate('window.__browserClient.state()'),
      connect = (name: string) =>
        evaluate(
          `window.__browserClient.connect(${JSON.stringify(browserId)},${JSON.stringify(pairingCode(name))})`
        ),
      api = (input: unknown) =>
        evaluate(
          `window.__browserClient.api(${JSON.stringify(browserId)},${JSON.stringify(input)}).then(value=>({ok:true,value}),error=>({ok:false,message:error.message}))`
        ),
      disconnect = () =>
        evaluate(
          `window.__browserClient.disconnect(${JSON.stringify(browserId)})`
        ),
      subscribe = (after = 0) =>
        evaluate(
          `window.__browserClient.subscribe(${JSON.stringify(browserId)},${after})`
        ),
      begin = (expression: string) =>
        evaluate(
          `void (${expression}).then(value=>window.__browserOutcomes.push({ok:true,value}),error=>window.__browserOutcomes.push({ok:false,message:error.message}))`
        )
    return {
      config,
      requests,
      mutations,
      rejections,
      held,
      streams,
      page,
      evaluate,
      state,
      connect,
      api,
      disconnect,
      subscribe,
      begin,
      closeStreams,
      release(status?: number, value?: unknown) {
        for (const item of held.splice(0))
          json(item.response, status ?? item.status, value ?? item.value)
      },
      emit() {
        const event = {
          cursor: events.length + 1,
          taskId,
          id: randomUUID(),
          kind: 'task.state',
          time: new Date().toISOString(),
          data: { state: 'running' }
        }
        events.push(event)
        for (const [response, stream] of streams)
          if (event.cursor > stream.after) {
            stream.after = event.cursor
            response.write('data: ' + JSON.stringify(event) + '\n\n')
          }
        return event
      },
      async close() {
        closeStreams()
        for (const stream of streams.values()) clearInterval(stream.timer)
        for (const item of held.splice(0)) item.response.destroy()
        await page!.close()
        await new Promise<void>((resolve) => {
          server.close(() => resolve())
          server.closeAllConnections()
        })
      }
    }
  } catch (cause) {
    await page?.close()
    await new Promise<void>((resolve) => {
      server.close(() => resolve())
      server.closeAllConnections()
    })
    throw cause
  }
}

test(
  'browser ignores repeated SSE events without losing later events or reconnecting',
  { timeout: 10_000 },
  async () => {
    const item = await fixture()
    try {
      await item.connect('duplicate-events')
      await item.subscribe()
      await until(() => item.streams.size === 1, 'SSE did not open')
      const first = item.emit()
      await until(
        async () =>
          (await item.evaluate('window.__browserEvents.length')) === 1,
        'Initial event did not arrive'
      )
      const before = item.requests.length
      for (const response of item.streams.keys())
        response.write('data: ' + JSON.stringify(first) + '\n\n')
      item.emit()
      await until(
        async () =>
          (await item.evaluate('window.__browserEvents.length')) === 2,
        'Later event did not arrive after a duplicate'
      )
      await new Promise((resolve) => setTimeout(resolve, 1300))
      assert.deepEqual(
        await item.evaluate(
          'window.__browserEvents.map(packet=>packet.event.cursor)'
        ),
        [1, 2]
      )
      assert.equal((await item.state()).connections[0].state, 'connected')
      assert.equal(
        item.requests.length,
        before,
        'Duplicate events triggered recovery requests'
      )
      assert.equal(item.streams.size, 1)
      assert.deepEqual(item.mutations, [])
    } finally {
      await item.close()
    }
  }
)

test(
  'browser recovers transient HTTP/SSE loss with its original cursor and exponential delay without replaying writes',
  { timeout: 30_000 },
  async () => {
    const item = await fixture()
    try {
      await item.connect('original')
      assert.equal((await item.state()).connections[0].state, 'connected')
      await item.subscribe()
      await until(
        () => item.streams.size === 1,
        'Original SSE stream was not opened'
      )
      item.emit()
      await until(
        async () =>
          (await item.evaluate('window.__browserEvents.length')) === 1,
        'Original event was not received'
      )
      const approve = await item.api({
        operation: 'approve',
        taskId,
        approvalId: randomUUID(),
        input: {
          requestId: randomUUID(),
          bindingDigest: 'a'.repeat(64),
          allow: false
        }
      })
      assert.equal(approve.ok, true)
      assert.equal(
        (
          await item.api({
            operation: 'save-model',
            workspaceId: 'default',
            modelId: 'default',
            input: {
              endpoint: 'https://fixture.invalid/v1/chat/completions',
              provider: 'fixture',
              model: 'fixture',
              maxOutputTokens: 128
            }
          })
        ).ok,
        true
      )
      item.config.dropCreation = true
      const created = await item.api({
        operation: 'create',
        input: {
          requestId: randomUUID(),
          workspaceId: 'default',
          modelId: 'default',
          text: 'Synthetic unknown receipt fixture'
        }
      })
      assert.equal(created.ok, false)
      const disconnected = await item.state()
      assert.equal(disconnected.connections[0].state, 'error')
      assert.match(disconnected.connections[0].error, /最后同步：[0-9]{4}-/u)
      assert.equal(
        disconnected.currentId,
        browserId,
        'A transient loss must preserve its authenticated workspace context'
      )
      assert.equal(
        (
          await item.api({
            operation: 'create',
            input: {
              requestId: randomUUID(),
              workspaceId: 'default',
              modelId: 'default',
              text: 'Must refuse while disconnected'
            }
          })
        ).ok,
        false
      )
      await until(
        () =>
          item.requests.some(
            (request) =>
              request.path === '/api/v1/instance' && request.status === 503
          ),
        'Read-only retry did not observe the outage'
      )
      const failedAttempt = item.requests.findLast(
        (request) =>
          request.path === '/api/v1/instance' && request.status === 503
      )!
      item.config.offline = false
      await until(
        async () => (await item.state()).connections[0].state === 'connected',
        'Browser did not recover the pinned service',
        5000
      )
      await until(() => item.streams.size === 1, 'SSE was not recovered')
      const recovered = item.requests.find(
        (request) =>
          request.path === '/api/v1/instance' &&
          request.at > failedAttempt.at &&
          request.status === 200
      )!
      assert.ok(
        recovered.at - failedAttempt.at >= 1500,
        'The second recovery attempt must use a longer backoff'
      )
      assert.ok(
        item.requests.some(
          (request) => request.path === '/api/v1/events?after=1'
        )
      )
      item.emit()
      await until(
        async () =>
          (await item.evaluate('window.__browserEvents.length')) === 2,
        'Recovered event was not received'
      )
      assert.deepEqual(
        await item.evaluate(
          'window.__browserEvents.map(packet=>packet.event.cursor)'
        ),
        [1, 2]
      )
      assert.equal((await item.api({ operation: 'tasks' })).ok, true)
      assert.equal(item.mutations.length, 3)
      assert.equal(
        item.mutations.filter((path) => path === '/api/v1/tasks').length,
        1
      )
      assert.equal(
        item.requests.filter((request) => request.path === '/api/v1/pair')
          .length,
        1
      )
      assert.ok(
        item.requests
          .filter((request) => request.path !== '/api/v1/pair')
          .every(
            (request) =>
              request.authorization ===
                'Bearer ' + tokenFor(pairingCode('original')) &&
              request.instanceId === originalInstance
          )
      )

      // Revocation ends an established stream cleanly; the next identity check is
      // terminal rather than another transport recovery attempt.
      item.config.status = 401
      item.closeStreams()
      await until(
        async () => (await item.state()).currentId === null,
        'Revoked authentication was not cleared'
      )
      const terminalCount = item.requests.length
      await new Promise((resolve) => setTimeout(resolve, 1200))
      assert.equal(item.requests.length, terminalCount)
      assert.equal((await item.api({ operation: 'tasks' })).ok, false)
      assert.match((await item.state()).connections[0].error, /重新配对/u)
      assert.deepEqual(await item.evaluate('window.__nccCspViolations'), [])
      assert.deepEqual(item.page.exceptions, [])
      assert.equal(
        await item.evaluate('localStorage.length+sessionStorage.length'),
        0
      )
    } finally {
      await item.close()
    }
  }
)

test(
  'browser terminates identity/protocol failures and fences delayed pairing or API replies after cancellation and new pairing',
  { timeout: 30_000 },
  async () => {
    const item = await fixture()
    try {
      for (const failure of ['403', '409', 'instance', 'protocol']) {
        item.config.status = 0
        item.config.reportedInstance = ''
        item.config.protocolVersion = 1
        await item.connect('before-' + failure)
        if (failure === 'instance')
          item.config.reportedInstance = replacementInstance
        else if (failure === 'protocol') item.config.protocolVersion = 2
        else item.config.status = Number(failure)
        if (failure === '403') {
          await item.subscribe()
          await until(
            async () => (await item.state()).currentId === null,
            'Rejected SSE authentication did not terminate the session'
          )
        } else
          assert.equal((await item.api({ operation: 'instance' })).ok, false)
        assert.equal((await item.state()).currentId, null)
        const count = item.requests.length
        assert.equal((await item.api({ operation: 'tasks' })).ok, false)
        await new Promise((resolve) => setTimeout(resolve, 1100))
        assert.equal(item.requests.length, count, failure)
      }
      item.config.status = 0
      item.config.reportedInstance = ''
      item.config.protocolVersion = 1

      item.config.holdPath = '/api/v1/pair'
      await item.begin(
        `window.__browserClient.connect(${JSON.stringify(browserId)},${JSON.stringify(pairingCode('cancelled-pair'))})`
      )
      await until(() => item.held.length === 1, 'Pairing response was not held')
      assert.equal((await item.state()).connections[0].state, 'connecting')
      await item.disconnect()
      await item.connect('after-cancel')
      item.release(403, {
        error: 'Old pairing response must not invalidate the new session'
      })
      await until(
        async () =>
          (await item.evaluate('window.__browserOutcomes.length')) === 1,
        'Cancelled pairing did not settle'
      )
      assert.equal((await item.state()).connections[0].state, 'connected')
      assert.equal(
        (await item.evaluate('window.__browserOutcomes[0]')).ok,
        false
      )

      item.config.holdPath = '/api/v1/instance'
      await item.begin(
        `window.__browserClient.connect(${JSON.stringify(browserId)},${JSON.stringify(pairingCode('held-validation'))})`
      )
      await until(
        () => item.held.length === 1,
        'Pairing identity validation was not held'
      )
      await item.connect('newer-validation')
      item.release(401, {
        error: 'Old validation must not clear newer credentials'
      })
      await until(
        async () =>
          (await item.evaluate('window.__browserOutcomes.length')) === 2,
        'Superseded validation did not settle'
      )
      assert.equal((await item.state()).connections[0].state, 'connected')
      assert.equal((await item.api({ operation: 'tasks' })).ok, true)
      assert.equal(
        item.requests.at(-1)?.authorization,
        'Bearer ' + tokenFor(pairingCode('newer-validation'))
      )

      item.config.holdPath = '/api/v1/tasks'
      await item.begin(
        `window.__browserClient.api(${JSON.stringify(browserId)},{operation:'tasks'})`
      )
      await until(() => item.held.length === 1, 'Old task read was not held')
      await item.disconnect()
      item.config.instanceId = replacementInstance
      await item.connect('replacement')
      item.release()
      await until(
        async () =>
          (await item.evaluate('window.__browserOutcomes.length')) === 3,
        'Cancelled old task read did not settle'
      )
      assert.equal(
        (await item.evaluate('window.__browserOutcomes[2]')).ok,
        false
      )
      assert.equal(
        (await item.state()).connections[0].instanceId,
        replacementInstance
      )
      const tasks = await item.api({ operation: 'tasks' })
      assert.equal(tasks.value.tasks[0].instanceId, replacementInstance)
      await item.subscribe()
      await until(
        () => item.streams.size === 1,
        'Replacement SSE did not connect'
      )
      item.config.offline = true
      item.closeStreams()
      await until(
        async () => (await item.state()).connections[0].state === 'error',
        'Disconnect did not start a retry'
      )
      await item.disconnect()
      item.config.offline = false
      const afterCancel = item.requests.length
      await new Promise((resolve) => setTimeout(resolve, 1200))
      assert.equal(
        item.requests.length,
        afterCancel,
        'Disconnect must cancel the scheduled retry'
      )
      assert.equal((await item.state()).connections[0].state, 'disconnected')
      assert.deepEqual(item.mutations, [])
      assert.deepEqual(await item.evaluate('window.__nccCspViolations'), [])
      assert.deepEqual(item.page.exceptions, [])
      assert.equal(
        await item.evaluate('localStorage.length+sessionStorage.length'),
        0
      )
    } finally {
      await item.close()
    }
  }
)

test(
  'browser preserves healthy pairing after business HTTP 403/409 and never replays the refused writes',
  { timeout: 20_000 },
  async () => {
    const item = await fixture()
    try {
      await item.connect('business-refusals')
      await item.subscribe()
      await until(() => item.streams.size === 1, 'SSE did not open')
      const cases = [
        {
          path: 'GET /api/v1/tasks/' + taskId + '/report',
          status: 409,
          error: '报告尚未就绪。',
          input: { operation: 'report', taskId }
        },
        {
          path: 'POST /api/v1/model?workspaceId=default&modelId=default',
          status: 403,
          error: '此模型由管理员配置。',
          input: {
            operation: 'save-model',
            workspaceId: 'default',
            modelId: 'default',
            input: {
              endpoint: 'https://fixture.invalid/v1/chat/completions',
              provider: 'fixture',
              model: 'fixture',
              maxOutputTokens: 128
            }
          }
        },
        {
          path: 'POST /api/v1/tasks/' + taskId + '/approvals/' + taskId,
          status: 409,
          error: '审批已处理、过期或内容已变化。',
          input: {
            operation: 'approve',
            taskId,
            approvalId: taskId,
            input: {
              requestId: randomUUID(),
              bindingDigest: 'a'.repeat(64),
              allow: false
            }
          }
        },
        {
          path: 'POST /api/v1/tasks',
          status: 409,
          error: '请先配置当前模型。保存设置不会调用模型。',
          input: {
            operation: 'create',
            input: {
              requestId: randomUUID(),
              workspaceId: 'default',
              modelId: 'default',
              text: 'Synthetic refused task'
            }
          }
        }
      ]
      for (const scenario of cases) {
        item.rejections.set(scenario.path, scenario)
        const before = item.requests.length
        const result = await item.api(scenario.input)
        assert.equal(result.ok, false)
        assert.equal(result.message, scenario.error)
        assert.equal((await item.state()).currentId, browserId)
        assert.equal((await item.state()).connections[0].state, 'connected')
        assert.equal(item.streams.size, 1)
        assert.deepEqual(
          item.requests
            .slice(before)
            .map(({ method, path }) => method + ' ' + path),
          [scenario.path, 'GET /api/v1/instance']
        )
      }
      assert.equal((await item.api({ operation: 'tasks' })).ok, true)
      const afterRefusals = item.requests.length
      await new Promise((resolve) => setTimeout(resolve, 1200))
      assert.equal(item.requests.length, afterRefusals)
      assert.equal(item.mutations.length, 3)
      assert.ok(
        item.requests
          .filter((request) => request.path !== '/api/v1/pair')
          .every(
            (request) =>
              request.authorization ===
                'Bearer ' + tokenFor(pairingCode('business-refusals')) &&
              request.instanceId === originalInstance
          )
      )

      // A real authentication failure is terminal without another identity probe.
      item.rejections.set('GET /api/v1/tasks', {
        status: 401,
        error: '请先配对此服务。'
      })
      const beforeRevocation = item.requests.length
      assert.equal((await item.api({ operation: 'tasks' })).ok, false)
      assert.equal((await item.state()).currentId, null)
      await new Promise((resolve) => setTimeout(resolve, 1200))
      assert.equal(item.requests.length, beforeRevocation + 1)
      assert.deepEqual(item.page.exceptions, [])
      assert.deepEqual(await item.evaluate('window.__nccCspViolations'), [])
    } finally {
      await item.close()
    }
  }
)

test(
  'browser stops after a business refusal when the pinned identity check is rejected or changes instance',
  { timeout: 20_000 },
  async () => {
    const item = await fixture()
    try {
      for (const [businessStatus, identityStatus] of [
        [403, 409],
        [409, 403],
        [409, 200]
      ]) {
        item.rejections.clear()
        item.config.reportedInstance = ''
        const name = 'refused-identity-' + businessStatus + '-' + identityStatus
        await item.connect(name)
        item.rejections.set('POST /api/v1/tasks', {
          status: businessStatus!,
          error: '任务业务拒绝。'
        })
        if (identityStatus === 200)
          item.config.reportedInstance = replacementInstance
        else
          item.rejections.set('GET /api/v1/instance', {
            status: identityStatus!,
            error: '服务身份已失效。'
          })
        const before = item.requests.length
        assert.equal(
          (
            await item.api({
              operation: 'create',
              input: {
                requestId: randomUUID(),
                workspaceId: 'default',
                modelId: 'default',
                text: 'Synthetic rejected identity fixture'
              }
            })
          ).ok,
          false
        )
        assert.equal((await item.state()).currentId, null)
        assert.match((await item.state()).connections[0].error, /重新配对/u)
        const attempted = item.requests.slice(before)
        assert.deepEqual(
          attempted.map(({ method, path }) => method + ' ' + path),
          ['POST /api/v1/tasks', 'GET /api/v1/instance']
        )
        assert.ok(
          attempted.every(
            (request) =>
              request.authorization ===
                'Bearer ' + tokenFor(pairingCode(name)) &&
              request.instanceId === originalInstance
          )
        )
        const stopped = item.requests.length
        await new Promise((resolve) => setTimeout(resolve, 1100))
        assert.equal(item.requests.length, stopped)
      }
      assert.equal(item.mutations.length, 3)
      assert.deepEqual(item.page.exceptions, [])
    } finally {
      await item.close()
    }
  }
)

test(
  'browser recovers an unavailable identity probe after a business refusal using reads only',
  { timeout: 20_000 },
  async () => {
    const item = await fixture()
    try {
      await item.connect('refusal-probe-outage')
      await item.subscribe()
      await until(() => item.streams.size === 1, 'SSE did not open')
      item.emit()
      await until(
        async () =>
          (await item.evaluate('window.__browserEvents.length')) === 1,
        'Initial cursor did not arrive'
      )
      item.rejections.set('POST /api/v1/tasks', {
        status: 409,
        error: '请先配置当前模型。'
      })
      item.rejections.set('GET /api/v1/instance', {
        status: 503,
        error: '身份核验暂不可用。'
      })
      const before = item.requests.length
      assert.equal(
        (
          await item.api({
            operation: 'create',
            input: {
              requestId: randomUUID(),
              workspaceId: 'default',
              modelId: 'default',
              text: 'Synthetic identity probe outage'
            }
          })
        ).ok,
        false
      )
      assert.equal((await item.state()).currentId, browserId)
      assert.equal((await item.state()).connections[0].state, 'error')
      await until(
        () =>
          item.requests
            .slice(before)
            .filter(
              (request) =>
                request.path === '/api/v1/instance' && request.status === 503
            ).length === 2,
        'Read-only retry did not check the original service'
      )
      const failedProbe = item.requests.at(-1)!
      item.rejections.delete('GET /api/v1/instance')
      await until(
        async () => (await item.state()).connections[0].state === 'connected',
        'Identity probe did not recover'
      )
      await until(() => item.streams.size === 1, 'SSE did not resume')
      const recoveredProbe = item.requests.find(
        (request) =>
          request.path === '/api/v1/instance' &&
          request.at > failedProbe.at &&
          request.status === 200
      )!
      assert.ok(recoveredProbe.at - failedProbe.at >= 1500)
      assert.ok(
        item.requests.some(
          (request) => request.path === '/api/v1/events?after=1'
        )
      )
      assert.equal(item.mutations.length, 1)
      assert.equal(
        item.requests
          .slice(before)
          .filter((request) => request.method === 'POST').length,
        1
      )
      assert.equal(
        item.requests.filter((request) => request.path === '/api/v1/pair')
          .length,
        1
      )
      assert.deepEqual(item.page.exceptions, [])
    } finally {
      await item.close()
    }
  }
)

test(
  'browser verifies SSE HTTP 403/409 with the pinned identity and backs off until the stream recovers',
  { timeout: 30_000 },
  async () => {
    const item = await fixture()
    try {
      for (const status of [403, 409]) {
        const name = 'stream-refusal-' + status
        await item.connect(name)
        const before = item.requests.length
        item.rejections.set('GET /api/v1/events?after=0', {
          status,
          error: '事件通道暂不可用。'
        })
        if (status === 403)
          item.rejections.set('GET /api/v1/instance', {
            status: 503,
            error: '事件拒绝后的身份核验暂不可用。'
          })
        item.config.truncatePath = '/api/v1/events?after=0'
        await item.subscribe()
        const refusals = () =>
          item.requests
            .slice(before)
            .filter(
              (request) =>
                request.path === '/api/v1/events?after=0' &&
                request.status === status
            )
        await until(
          async () =>
            refusals().length === 1 &&
            (await item.state()).connections[0].state === 'error',
          'Rejected SSE remained falsely connected'
        )
        assert.equal((await item.state()).currentId, browserId)
        assert.equal(item.config.truncatePath, '')
        if (status === 403) {
          await until(
            () =>
              item.requests
                .slice(before)
                .some(
                  (request) =>
                    request.path === '/api/v1/instance' &&
                    request.status === 503
                ),
            'Unavailable SSE identity probe was not observed'
          )
          item.rejections.delete('GET /api/v1/instance')
        }
        await until(
          () => refusals().length === 2,
          'SSE did not retry with backoff'
        )
        const [first, second] = refusals()
        assert.ok(second!.at - first!.at >= 750)
        await until(
          async () => (await item.state()).connections[0].state === 'error',
          'Repeated SSE rejection was left connected'
        )
        await until(
          () =>
            item.requests
              .slice(before)
              .some(
                (request) =>
                  request.path === '/api/v1/instance' && request.status === 200
              ),
          'SSE identity was not rechecked after recovery'
        )
        item.rejections.delete('GET /api/v1/events?after=0')
        await until(
          () => item.streams.size === 1,
          'Healthy SSE did not recover'
        )
        assert.equal((await item.state()).connections[0].state, 'connected')
        const accepted = item.requests.findLast(
          (request) =>
            request.path === '/api/v1/events?after=0' && request.status === 200
        )!
        assert.ok(accepted.at - second!.at >= 1500)
        assert.ok(
          item.requests
            .slice(before)
            .every(
              (request) =>
                request.method === 'GET' &&
                request.authorization ===
                  'Bearer ' + tokenFor(pairingCode(name)) &&
                request.instanceId === originalInstance
            )
        )
        await item.disconnect()
        await until(
          () => item.streams.size === 0,
          'Disconnected stream remained open'
        )
      }
      assert.deepEqual(item.mutations, [])
      assert.equal(
        item.requests.filter((request) => request.path === '/api/v1/pair')
          .length,
        2
      )
      assert.deepEqual(item.page.exceptions, [])
      assert.deepEqual(await item.evaluate('window.__nccCspViolations'), [])
    } finally {
      await item.close()
    }
  }
)

test(
  'browser terminates refused SSE when its identity probe is rejected and fences a cancelled business-error probe',
  { timeout: 20_000 },
  async () => {
    const item = await fixture()
    try {
      for (const [streamStatus, identityStatus] of [
        [403, 409],
        [409, 403]
      ]) {
        item.rejections.clear()
        await item.connect('stream-identity-' + streamStatus)
        item.rejections.set('GET /api/v1/events?after=0', {
          status: streamStatus!,
          error: '事件通道拒绝。'
        })
        item.rejections.set('GET /api/v1/instance', {
          status: identityStatus!,
          error: '原服务身份已失效。'
        })
        const before = item.requests.length
        await item.subscribe()
        await until(
          async () => (await item.state()).currentId === null,
          'SSE identity rejection did not clear authentication'
        )
        assert.deepEqual(
          item.requests
            .slice(before)
            .map(({ method, path }) => method + ' ' + path),
          ['GET /api/v1/events?after=0', 'GET /api/v1/instance']
        )
        const stopped = item.requests.length
        await new Promise((resolve) => setTimeout(resolve, 1100))
        assert.equal(item.requests.length, stopped)
      }

      item.rejections.clear()
      await item.connect('old-business-probe')
      item.rejections.set('POST /api/v1/tasks', {
        status: 409,
        error: '任务拒绝。'
      })
      item.config.holdPath = '/api/v1/instance'
      await item.begin(
        `window.__browserClient.api(${JSON.stringify(browserId)},{operation:'create',input:{requestId:${JSON.stringify(randomUUID())},workspaceId:'default',modelId:'default',text:'Synthetic cancelled verification'}})`
      )
      await until(
        () => item.held.length === 1,
        'Business-error identity probe was not held'
      )
      await item.disconnect()
      item.rejections.clear()
      item.config.instanceId = replacementInstance
      await item.connect('new-business-probe')
      item.release(401, { error: '旧核验回执不得清除新配对。' })
      await until(
        async () =>
          (await item.evaluate('window.__browserOutcomes.length')) === 1,
        'Cancelled business-error probe did not settle'
      )
      assert.equal(
        (await item.evaluate('window.__browserOutcomes[0]')).ok,
        false
      )
      assert.equal((await item.state()).connections[0].state, 'connected')
      assert.equal(
        (await item.state()).connections[0].instanceId,
        replacementInstance
      )
      assert.equal((await item.api({ operation: 'tasks' })).ok, true)
      assert.equal(
        item.requests.at(-1)?.authorization,
        'Bearer ' + tokenFor(pairingCode('new-business-probe'))
      )
      assert.equal(item.mutations.length, 1)
      assert.deepEqual(item.page.exceptions, [])
    } finally {
      await item.close()
    }
  }
)

test('credential session warnings remain visible independently from unsaved connection settings', async () => {
  const state = {
    connections: [], currentId: null, defaultId: null, platform: 'win32',
    autoConnect: false, background: false,
    local: { state: 'uninstalled', detail: 'Synthetic fixture' },
    credentialStorage: 'session-only', connectionSettingsUnsaved: true
  }
  const compiled = await build({
    stdin: { contents: `
import './web/import.ts';
import React from 'react';import {createRoot} from 'react-dom/client';
import {AgentWorkspace} from './web/components/AgentWorkspace.tsx';
createRoot(document.getElementById('root')).render(React.createElement(AgentWorkspace,{page:'environments',reportSource:'',onInspect(){},onExample(){},onConfigure(){}}));
`, resolveDir: process.cwd(), loader: 'tsx' },
    bundle: true, write: false, platform: 'browser', format: 'iife', minify: true,
    define: { 'process.env.NODE_ENV': '"production"' },
    banner: { js: `window.__credentialState=${JSON.stringify(state)};window.__credentialListeners=new Set();window.__credentialApiCalls=0;window.tianpeng={state:async()=>window.__credentialState,onState(fn){window.__credentialListeners.add(fn);return()=>window.__credentialListeners.delete(fn)},onEvent(){return()=>{}},api(){window.__credentialApiCalls++;throw new Error('No service call permitted')}};window.__credentialUpdate=(credentials,settings)=>{window.__credentialState={...window.__credentialState,credentialStorage:credentials?'session-only':undefined,connectionSettingsUnsaved:settings||undefined};for(const fn of window.__credentialListeners)fn()};` }
  })
  const script = compiled.outputFiles[0]!.text
  const hash = createHash('sha256').update(script).digest('base64')
  const server = createServer((_request, response) => {
    response.writeHead(200, { 'content-type': 'text/html', 'content-security-policy': `default-src 'none';script-src 'sha256-${hash}';base-uri 'none';form-action 'none'` })
    response.end('<!doctype html><meta charset="utf-8"><div id="root"></div><script>' + script + '</script>')
  })
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve))
  const page = await browser()
  try {
    await page.open('http://127.0.0.1:' + (server.address() as { port: number }).port)
    const visible = () => page.evaluate(`Array.from(document.querySelectorAll('#environments [role="status"]')).filter(p=>p.getClientRects().length).map(p=>p.textContent).join(' ')`)
    await until(async () => (await visible()).includes('重启后请手动配对'), 'Credential session warning did not render')
    assert.match(await visible(), /部分本机设置未能保存/u)
    await page.evaluate('window.__credentialUpdate(false,true)')
    await until(async () => !(await visible()).includes('重启后请手动配对'), 'A persistent credential was misreported as session only')
    assert.match(await visible(), /部分本机设置未能保存/u)
    await page.evaluate('window.__credentialUpdate(false,false)')
    await until(async () => !(await visible()).includes('部分本机设置未能保存'), 'Resolved settings warning did not clear')
    assert.equal(await page.evaluate('window.__credentialApiCalls'), 0)
    assert.deepEqual(page.exceptions, [])
    assert.deepEqual(await page.evaluate('window.__nccCspViolations'), [])
  } finally {
    await page.close()
    await new Promise<void>(resolve => server.close(() => resolve()))
  }
})

test(
  'browser pins its authenticated principal through transient loss, stops on a same-session user change, and accepts an explicitly paired new user',
  { timeout: 15_000 },
  async () => {
    const item = await fixture()
    try {
      const first = await item.connect('principal-owner')
      assert.equal(first.connections[0].instanceId, originalInstance)
      await item.subscribe()
      await until(() => item.streams.size === 1, 'Original stream did not open')
      item.emit()
      await until(
        async () => (await item.evaluate('window.__browserEvents.length')) === 1,
        'Original authenticated event did not arrive'
      )

      item.config.offline = true
      item.closeStreams()
      await until(
        async () => (await item.state()).connections[0].state === 'error',
        'Transient loss was not reflected in the browser state'
      )
      const disconnected = await item.state()
      assert.equal(disconnected.currentId, browserId)
      assert.equal(disconnected.connections[0].instanceId, originalInstance)

      // The same accepted token and instance now advertise another application
      // user. Recovery must fail closed rather than relabel this session.
      item.config.userId = 'beta'
      item.config.offline = false
      await until(
        async () => (await item.state()).currentId === null,
        'A changed principal did not terminate read-only recovery'
      )
      assert.equal(first.connections[0].userId, 'owner')
      assert.equal(disconnected.connections[0].userId, 'owner')
      const terminal = await item.state()
      assert.equal(terminal.connections[0].userId, undefined)
      assert.match(terminal.connections[0].error, /重新配对/u)
      assert.equal((await item.api({ operation: 'tasks' })).ok, false)
      const terminalCount = item.requests.length
      await new Promise((resolve) => setTimeout(resolve, 1200))
      assert.equal(item.requests.length, terminalCount)
      await until(() => item.streams.size === 0, 'Old stream remained open')

      // Explicit pairing is a new identity decision. Do not publish the previous
      // principal while the new /instance authentication is still pending.
      item.config.holdPath = '/api/v1/instance'
      await item.begin(
        `window.__browserClient.connect(${JSON.stringify(browserId)},${JSON.stringify(pairingCode('principal-beta'))})`
      )
      await until(() => item.held.length === 1, 'New identity was not held')
      const connecting = await item.state()
      assert.equal(connecting.connections[0].state, 'connecting')
      assert.equal(connecting.connections[0].userId, undefined)
      assert.equal(connecting.currentId, null)
      item.release()
      await until(
        async () => (await item.evaluate('window.__browserOutcomes.length')) === 1,
        'Explicit new-principal pairing did not settle'
      )
      assert.equal((await item.evaluate('window.__browserOutcomes[0]')).ok, true)
      const second = await item.state()
      assert.equal(second.currentId, browserId)
      assert.equal(second.connections[0].userId, 'beta')
      assert.equal(second.connections[0].instanceId, originalInstance)
      await item.subscribe()
      await until(() => item.streams.size === 1, 'New principal stream did not open')
      assert.equal((await item.api({ operation: 'tasks' })).ok, true)
      assert.equal(item.requests.at(-1)?.authorization,
        'Bearer ' + tokenFor(pairingCode('principal-beta')))

      item.config.userId = 'invalid principal'
      assert.equal((await item.api({ operation: 'instance' })).ok, false)
      assert.equal((await item.state()).currentId, null)
      assert.deepEqual(item.mutations, [])
      assert.deepEqual(item.page.exceptions, [])
      assert.equal(await item.evaluate('localStorage.length+sessionStorage.length'), 0)
    } finally {
      await item.close()
    }
  }
)
