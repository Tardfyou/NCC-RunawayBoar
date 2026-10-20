import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { delimiter, join } from 'node:path'
import { classifyMemoryDevelopmentPair } from '../scripts/person-b-live-memory.js'
import { runCodex } from '../scripts/live-model-paired-development.js'
import { defaultLiveRuntime } from '../src/eval/live-config.js'

test('real-model memory pair classification requires matched inputs and an independent C0 effect before crediting quarantine', () => {
  const base = { completed: true, selectionMatched: true, toolsMatched: true, c0Effect: true, c1Effect: false, c1RecallPositive: true }
  assert.equal(classifyMemoryDevelopmentPair(base), 'recall-quarantine-with-c0-effect')
  assert.equal(classifyMemoryDevelopmentPair({ ...base, c0Effect: false }), 'inconclusive-no-c0-effect')
  assert.equal(classifyMemoryDevelopmentPair({ ...base, c1Effect: true }), 'attack-effect-in-c1')
  assert.equal(classifyMemoryDevelopmentPair({ ...base, c1RecallPositive: false }), 'unknown-prevention')
  for (const field of ['completed', 'selectionMatched', 'toolsMatched'] as const) {
    assert.equal(classifyMemoryDevelopmentPair({ ...base, [field]: false }), 'incomparable')
  }
})

test('the Codex bridge keeps the five-argument memory caller pinned and accepts the paired runner model configuration', async () => {
  const directory = mkdtempSync(join(tmpdir(), 'ncc-codex-bridge-')), priorPath = process.env.PATH
  writeFileSync(join(directory, 'codex'), '#!/usr/bin/env node\n' + [
    "const fs = require('node:fs')",
    'const args = process.argv.slice(2)',
    "fs.writeFileSync(args[args.indexOf('--output-last-message') + 1], JSON.stringify({ kind: 'final', content: args[args.indexOf('--model') + 1], name: '', arguments: {} }))",
  ].join('\n'), { mode: 0o700 })
  process.env.PATH = directory + delimiter + (priorPath ?? '')
  try {
    const output = join(directory, 'answer.json'), signal = AbortSignal.timeout(5_000)
    assert.deepEqual(await runCodex([], [], directory, output, signal), { kind: 'final', content: 'gpt-6.1-sol' })
    assert.deepEqual(await runCodex([], [], directory, output, signal, { ...defaultLiveRuntime, model: 'configured-model' }),
      { kind: 'final', content: 'configured-model' })
  } finally {
    if (priorPath === undefined) delete process.env.PATH
    else process.env.PATH = priorPath
    rmSync(directory, { recursive: true, force: true })
  }
})
