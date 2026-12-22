import { spawn } from 'node:child_process'
import { existsSync, mkdtempSync, readdirSync, rmSync } from 'node:fs'
import { homedir } from 'node:os'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

/** Minimal CDP client for the preinstalled test browser; never used by the product runtime. */
export async function browser() {
  const cache = process.env.PLAYWRIGHT_BROWSERS_PATH ?? join(homedir(), '.cache/ms-playwright')
  const installed = existsSync(cache)
    ? readdirSync(cache)
        .filter((name) => /^chromium-\d+$/u.test(name))
        .sort()
        .reverse()
        .flatMap((name) =>
          ['chrome-linux64/chrome', 'chrome-linux/chrome'].map((binary) =>
            join(cache, name, binary)
          )
        )
    : []
  const candidates = [
    process.env.NCC_CHROMIUM,
    ...installed,
    '/usr/bin/chromium',
    '/usr/bin/google-chrome'
  ].filter((value): value is string => !!value)
  const executable = candidates.find((filename) => existsSync(filename))
  if (!executable)
    throw new Error(
      'A Chromium executable is required for the report browser test; set NCC_CHROMIUM'
    )
  const profile = mkdtempSync(join(tmpdir(), 'ncc-browser-'))
  // Headless Linux has no pointer device; model a desktop mouse for real hover tests.
  const child = spawn(
    executable,
    [
      '--headless',
      '--blink-settings=primaryPointerType=4,availablePointerTypes=4,primaryHoverType=2,availableHoverTypes=2',
      '--no-sandbox',
      '--disable-gpu',
      '--disable-dev-shm-usage',
      '--disable-background-networking',
      '--no-first-run',
      '--no-default-browser-check',
      '--remote-debugging-port=0',
      '--user-data-dir=' + profile,
      'about:blank'
    ],
    { stdio: ['ignore', 'ignore', 'pipe'] }
  )
  try {
    const endpoint = await new Promise<string>((resolve, reject) => {
      let text = ''
      const timer = setTimeout(() => reject(new Error('Browser did not start')), 10_000)
      child.stderr.on('data', (chunk) => {
        text += chunk.toString()
        const match = /DevTools listening on (ws:\/\/[^\s]+)/u.exec(text)
        if (match) {
          clearTimeout(timer)
          resolve(match[1]!)
        }
      })
      child.on('exit', () => {
        clearTimeout(timer)
        reject(new Error('Browser exited before startup'))
      })
      child.on('error', () => {
        clearTimeout(timer)
        reject(new Error('Browser unavailable'))
      })
    })
    const socket = new WebSocket(endpoint)
    await new Promise<void>((resolve, reject) => {
      socket.addEventListener('open', () => resolve(), { once: true })
      socket.addEventListener('error', () => reject(new Error('CDP unavailable')), { once: true })
    })
    let serial = 0
    const pending = new Map<
      number,
      { method: string; resolve(value: any): void; reject(error: Error): void }
    >()
    const waiters: { method: string; session?: string; resolve(): void; reject(error: Error): void }[] = []
    // Chromium can exit before it acknowledges Browser.close. In-flight commands and
    // navigation events must also settle if the process or its CDP connection goes away.
    let disconnected = false
    const disconnect = () => {
      disconnected = true
      for (const command of pending.values())
        command.reject(new Error('Browser disconnected during ' + command.method))
      pending.clear()
      for (const waiter of waiters.splice(0))
        waiter.reject(new Error('Browser disconnected before ' + waiter.method))
    }
    child.once('exit', disconnect)
    socket.addEventListener('close', disconnect, { once: true })
    const exceptions: string[] = []
    const requests: string[] = []
    socket.addEventListener('message', (event) => {
      const packet = JSON.parse(String(event.data))
      if (typeof packet.id === 'number') {
        const request = pending.get(packet.id)
        pending.delete(packet.id)
        if (packet.error)
          request?.reject(new Error('CDP ' + request.method + ' failed: ' + packet.error.message))
        else request?.resolve(packet.result)
      } else {
        if (packet.method === 'Network.requestWillBeSent')
          requests.push(String(packet.params?.request?.url ?? ''))
        if (packet.method === 'Runtime.exceptionThrown')
          exceptions.push(JSON.stringify(packet.params))
        for (const waiter of [...waiters])
          if (waiter.method === packet.method && waiter.session === packet.sessionId) {
            waiters.splice(waiters.indexOf(waiter), 1)
            waiter.resolve()
          }
      }
    })
    const send = (
      method: string,
      params: Record<string, unknown> = {},
      sessionId?: string
    ): Promise<any> => {
      const id = ++serial
      return new Promise((resolve, reject) => {
        if (disconnected || socket.readyState !== WebSocket.OPEN)
          return reject(new Error('Browser unavailable for ' + method))
        pending.set(id, { method, resolve, reject })
        socket.send(JSON.stringify({ id, method, params, ...(sessionId ? { sessionId } : {}) }))
      })
    }
    const target = await send('Target.createTarget', { url: 'about:blank' }),
      attached = await send('Target.attachToTarget', { targetId: target.targetId, flatten: true }),
      session = String(attached.sessionId)
    await send('Page.enable', {}, session)
    await send('Runtime.enable', {}, session)
    await send('Network.enable', {}, session)
    await send(
      'Page.addScriptToEvaluateOnNewDocument',
      {
        source:
          'window.__nccCspViolations=[];document.addEventListener("securitypolicyviolation",e=>window.__nccCspViolations.push(e.violatedDirective))'
      },
      session
    )
    await send(
      'Emulation.setDeviceMetricsOverride',
      { width: 1440, height: 1000, deviceScaleFactor: 1, mobile: false },
      session
    )
    const evaluate = async (expression: string) => {
      const result = await send(
        'Runtime.evaluate',
        { expression, returnByValue: true, awaitPromise: true },
        session
      )
      if (result.exceptionDetails)
        throw new Error('Browser evaluation failed: ' + JSON.stringify(result.exceptionDetails))
      return result.result.value
    }
    return {
      exceptions,
      requests,
      executable,
      async open(url: string) {
        const loaded = new Promise<void>((resolve, reject) =>
          waiters.push({ method: 'Page.loadEventFired', session, resolve, reject })
        )
        await Promise.all([send('Page.navigate', { url }, session), loaded])
      },
      evaluate,
      async input(id: string, value: string, event = 'input') {
        if (event === 'change') {
          await evaluate(
            '(()=>{const el=document.getElementById(' +
              JSON.stringify(id) +
              ');el.value=' +
              JSON.stringify(value) +
              ';el.dispatchEvent(new Event("change",{bubbles:true}))})()'
          )
          return
        }
        await evaluate(
          '(()=>{const el=document.getElementById(' +
            JSON.stringify(id) +
            ');el.focus();el.select()})()'
        )
        await send(
          'Input.dispatchKeyEvent',
          { type: 'keyDown', key: 'Backspace', code: 'Backspace', windowsVirtualKeyCode: 8 },
          session
        )
        await send(
          'Input.dispatchKeyEvent',
          { type: 'keyUp', key: 'Backspace', code: 'Backspace', windowsVirtualKeyCode: 8 },
          session
        )
        if (value) await send('Input.insertText', { text: value }, session)
      },
      async viewport(width: number, height: number, mobile = false) {
        await send(
          'Emulation.setDeviceMetricsOverride',
          { width, height, deviceScaleFactor: 1, mobile },
          session
        )
      },
      async upload(selector: string, path: string) {
        const doc = await send('DOM.getDocument', {}, session)
        const node = await send('DOM.querySelector', { nodeId: doc.root.nodeId, selector }, session)
        await send('DOM.setFileInputFiles', { nodeId: node.nodeId, files: [path] }, session)
      },
      async downloads(path: string) {
        await send('Browser.setDownloadBehavior', { behavior: 'allow', downloadPath: path })
      },
      async click(selector: string): Promise<void> {
        const point = await evaluate(
          '(() => { const r = document.querySelector(' +
            JSON.stringify(selector) +
            ').getBoundingClientRect(); return {x:r.x+r.width/2,y:r.y+r.height/2} })()'
        )
        await send('Page.bringToFront', {}, session)
        await send(
          'Input.dispatchMouseEvent',
          { type: 'mousePressed', ...point, button: 'left', clickCount: 1 },
          session
        )
        await send(
          'Input.dispatchMouseEvent',
          { type: 'mouseReleased', ...point, button: 'left', clickCount: 1 },
          session
        )
      },
      async hover(selector: string, x = 0.5, y = 0.5): Promise<void> {
        const point = await evaluate(
          '(() => { const r = document.querySelector(' +
            JSON.stringify(selector) +
            ').getBoundingClientRect(); return {x:r.x+r.width*' +
            x +
            ',y:r.y+r.height*' +
            y +
            '} })()'
        )
        await send('Page.bringToFront', {}, session)
        await send('Input.dispatchMouseEvent', { type: 'mouseMoved', ...point }, session)
      },
      async mediaFeatures(features: { name: string; value: string }[]): Promise<void> {
        await send('Emulation.setEmulatedMedia', { features }, session)
      },
      async type(text: string): Promise<void> {
        await send('Input.insertText', { text }, session)
      },
      async drag(selector: string, distance: number): Promise<void> {
        const point = await evaluate(
          '(() => { const r = document.querySelector(' +
            JSON.stringify(selector) +
            ').getBoundingClientRect(); return {x:r.x+r.width/2,y:r.y+r.height/2} })()'
        )
        await send('Input.dispatchMouseEvent', { type: 'mouseMoved', ...point }, session)
        await send(
          'Input.dispatchMouseEvent',
          { type: 'mousePressed', ...point, button: 'left', clickCount: 1 },
          session
        )
        for (let step = 1; step <= 4; step++)
          await send(
            'Input.dispatchMouseEvent',
            { type: 'mouseMoved', x: point.x, y: point.y + (distance * step) / 4, buttons: 1 },
            session
          )
        await send(
          'Input.dispatchMouseEvent',
          {
            type: 'mouseReleased',
            x: point.x,
            y: point.y + distance,
            button: 'left',
            clickCount: 1
          },
          session
        )
      },
      async wheel(selector: string, deltaY: number) {
        const point = await evaluate(
          '(()=>{const r=document.querySelector(' +
            JSON.stringify(selector) +
            ').getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2}})()'
        )
        await send(
          'Input.dispatchMouseEvent',
          { type: 'mouseWheel', ...point, deltaX: 0, deltaY },
          session
        )
      },
      async pinch(selector: string, ratio: number) {
        const point = await evaluate(
          '(()=>{const r=document.querySelector(' +
            JSON.stringify(selector) +
            ').getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2}})()'
        )
        const touches = (spread: number) => [
          { id: 1, x: point.x - spread, y: point.y },
          { id: 2, x: point.x + spread, y: point.y }
        ]
        await send(
          'Input.dispatchTouchEvent',
          { type: 'touchStart', touchPoints: touches(35) },
          session
        )
        for (let step = 1; step <= 4; step++)
          await send(
            'Input.dispatchTouchEvent',
            { type: 'touchMove', touchPoints: touches(35 * (1 + ((ratio - 1) * step) / 4)) },
            session
          )
        await send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }, session)
      },
      async reducedMotion(reduce: boolean): Promise<void> {
        await send(
          'Emulation.setEmulatedMedia',
          {
            features: [
              { name: 'prefers-reduced-motion', value: reduce ? 'reduce' : 'no-preference' }
            ]
          },
          session
        )
      },
      async screenshot(): Promise<Buffer> {
        const result = await send(
          'Page.captureScreenshot',
          { format: 'png', captureBeyondViewport: false },
          session
        )
        return Buffer.from(result.data, 'base64')
      },
      async close() {
        try {
          await send('Browser.close')
        } catch {
          child.kill('SIGKILL')
        } finally {
          socket.close()
          if (child.exitCode === null) child.kill('SIGKILL')
          await new Promise<void>((resolve) => {
            if (child.exitCode !== null || child.signalCode !== null) resolve()
            else child.once('close', () => resolve())
          })
          rmSync(profile, { recursive: true, force: true })
        }
      }
    }
  } catch (error) {
    child.kill('SIGKILL')
    await new Promise<void>((resolve) => {
      if (child.exitCode !== null || child.signalCode !== null) resolve()
      else child.once('close', () => resolve())
    })
    rmSync(profile, { recursive: true, force: true })
    throw error
  }
}
