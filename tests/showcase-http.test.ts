import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { copyFileSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createServer } from 'node:http'
import { test } from 'node:test'

const repository = fileURLToPath(new URL('..', import.meta.url))

test('native observatory serves the evidence-backed showcase route from an isolated runtime', { timeout: 30_000 }, async t => {
  const runtime = mkdtempSync(join(tmpdir(), 'ncc-showcase-http-'))
  const output = join(runtime, '.runtime/observatory')
  const evidence = join(runtime, '.runtime/native-dsh/evidence')
  mkdirSync(output, { recursive: true, mode: 0o700 })
  mkdirSync(evidence, { recursive: true, mode: 0o700 })
  copyFileSync(join(repository, '.runtime/observatory/report.json'), join(output, 'report.json'))
  t.after(() => rmSync(runtime, { recursive: true, force: true }))

  const reservation = createServer()
  reservation.listen(0, '127.0.0.1')
  await once(reservation, 'listening')
  const address = reservation.address()
  assert.ok(address && typeof address !== 'string')
  const port = address.port
  await new Promise<void>((resolve, reject) => reservation.close(error => error ? reject(error) : resolve()))

  const child = spawn(join(repository, 'node_modules/.bin/tsx'), [
    join(repository, 'scripts/serve-observatory.ts'), '--native', '--port', String(port)
  ], { cwd: runtime, stdio: ['ignore', 'pipe', 'pipe'] })
  let logs = ''
  child.stdout.on('data', chunk => { logs += String(chunk) })
  child.stderr.on('data', chunk => { logs += String(chunk) })
  t.after(() => { child.kill('SIGTERM') })
  try {
    await new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('Isolated observatory did not start: ' + logs)), 10_000)
      child.stdout.on('data', chunk => {
        if (String(chunk).includes('RunawayBoar observatory:')) { clearTimeout(timer); resolve() }
      })
      child.once('error', error => { clearTimeout(timer); reject(error) })
      child.once('exit', code => { clearTimeout(timer); reject(new Error(`Observatory exited (${code}): ${logs}`)) })
    })

    const response = await fetch(`http://127.0.0.1:${port}/showcase#overview`)
    const html = await response.text()
    assert.equal(response.status, 200)
    assert.match(response.headers.get('content-type') ?? '', /text\/html/u)
    assert.match(html, /比赛演示 · 脚本模型/u)
    assert.match(html, /从外部注入到宿主隔离/u)
    const embedded = html.match(/<script type="application\/json" id="context">([^<]+)<\/script>/u)
    assert.ok(embedded)
    const context = JSON.parse(embedded[1]!) as { opening?: { root?: string; walkthrough?: boolean } }
    assert.equal(context.opening?.walkthrough, true)
    assert.ok(context.opening?.root)

    const head = await fetch(`http://127.0.0.1:${port}/showcase`, { method: 'HEAD' })
    assert.equal(head.status, 200)
    const missing = await fetch(`http://127.0.0.1:${port}/missing`)
    assert.equal(missing.status, 404)
  } finally {
    child.kill('SIGTERM')
    await Promise.race([once(child, 'exit'), new Promise(resolve => setTimeout(resolve, 3_000))])
  }
})
