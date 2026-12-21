import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { createServer } from 'node:http'
import { once } from 'node:events'
import { spawn } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { browser } from './fixtures/browser.js'
import { EvidenceStore, evidenceEvent } from '../src/evidence/store.js'

test('fixed observatory URL works with empty browser storage, expired links and a server restart', { timeout: 60_000 }, async t => {
  const cwd = mkdtempSync(join(tmpdir(), 'native-fixed-'))
  t.after(() => rmSync(cwd, { recursive: true, force: true }))
  const evidence = join(cwd, '.runtime/native-dsh/evidence')
  for (const dir of [evidence, join(cwd, '.runtime/observatory')]) mkdirSync(dir, { recursive: true, mode: 0o700 })
  const key = randomBytes(32)
  writeFileSync(join(evidence, 'evidence.key'), key, { mode: 0o600 })
  const writer = new EvidenceStore(evidence, key)
  t.after(() => writer.close())
  writer.append(evidenceEvent('tool.decision', 'first', 'read', {}))
  const reservation = createServer()
  reservation.listen(0, '127.0.0.1')
  await once(reservation, 'listening')
  const port = (reservation.address() as { port: number }).port
  await new Promise<void>(done => reservation.close(() => done()))
  const url = 'http://127.0.0.1:' + port + '/'
  async function launch() {
    const child = spawn(process.execPath, ['--import', import.meta.resolve('tsx'), resolve('scripts/serve-observatory.ts'), '--native', '--port', String(port)], { cwd, stdio: ['ignore', 'pipe', 'inherit'] })
    const stop = async () => {
      if (child.exitCode !== null || child.signalCode !== null) return
      const exit = once(child, 'exit')
      child.kill()
      await exit
    }
    t.after(stop)
    let ready = false
    for await (const chunk of child.stdout) if (String(chunk).includes('RunawayBoar observatory:')) { ready = true; break }
    assert.ok(ready)
    return stop
  }
  const stop = await launch()
  const page = await browser()
  t.after(() => page.close())
  const until = async (n: number) => {
    const deadline = Date.now() + 10000
    while (!await page.evaluate('document.querySelector(".native-feed")?.innerText.includes("实时同步 · ' + n + ' 条事件")')) {
      if (Date.now() > deadline) assert.fail('Expected live view: ' + n)
      await new Promise(done => setTimeout(done, 100))
    }
  }
  assert.equal((await fetch(url + 'api/native')).status, 403)
  await page.open(url)
  await until(1)
  assert.equal(await page.evaluate('sessionStorage.getItem("ncc-native-view")'), null)
  assert.equal(await page.evaluate('fetch("/api/native/remember",{method:"POST",headers:{"X-NCC-Request":"native"}}).then(r=>r.status)'), 403)
  await stop()
  writer.append(evidenceEvent('tool.decision', 'second', 'read', {}))
  await launch()
  await until(2)
  await page.evaluate('sessionStorage.setItem("ncc-native-view","a".repeat(64))')
  await page.open(url + '?reload=1#timeline')
  await until(2)
  assert.equal(await page.evaluate('sessionStorage.getItem("ncc-native-view")'), null)
  assert.deepEqual(page.exceptions, [])
})
