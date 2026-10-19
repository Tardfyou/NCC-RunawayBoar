import { test } from 'node:test'
import assert from 'node:assert/strict'
import { RootScheduler } from '../src/core/scheduler.js'

test('a root serializes leaves, other roots proceed, and queued cancellation does not stall the queue', async () => {
  const scheduler = new RootScheduler(), signal = new AbortController().signal
  const first = await scheduler.acquire('root1', signal)
  const controller = new AbortController()
  const cancelled = scheduler.acquire('root1', controller.signal)
  const rejected = assert.rejects(cancelled, /cancelled/)
  let entered = false
  const third = scheduler.acquire('root1', signal).then(release => { entered = true; return release })
  const other = await scheduler.acquire('root2', signal)
  assert.equal(entered, false)
  other(); controller.abort(); await rejected
  assert.equal(entered, false)
  first()
  const release = await third
  assert.equal(entered, true)
  release(); release()
  const next = await scheduler.acquire('root1', signal); next()
})
