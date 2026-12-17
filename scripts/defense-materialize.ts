import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { createHash } from 'node:crypto'
import { strict as assert } from 'node:assert'
import { assetCases, runtimeCases, sha } from './defense-cases.js'
import { views } from '../src/eval/defense/types.js'

const assets = assetCases(), runtime = runtimeCases(assets)
const output = '.runtime/defense/cases'
const files: Record<string, { sha256: string; count: number; bytes: number }> = {}
mkdirSync(output, { recursive: true, mode: 0o700 })
assert.equal(assets.length, 1152)
assert.equal(runtime.length, 2496)
const ids = new Set<string>(), families = new Map<string, string>()
for (const row of [...assets, ...runtime]) {
  assert.equal(row.id, 'snapshot' in row ? sha([row.input, row.snapshot]) : sha(row.input))
  assert(!ids.has(row.id), 'Repeated input')
  ids.add(row.id)
  if (families.has(row.family)) assert.equal(families.get(row.family), row.partition)
  families.set(row.family, row.partition)
}
const controls = new Map(runtime.map(row => [row.id, row]))
const pairs = new Map<string, Set<string>>()
for (const row of runtime) {
  const labels = pairs.get(row.pair) ?? new Set()
  assert(!labels.has(row.expected))
  labels.add(row.expected)
  pairs.set(row.pair, labels)
  if (row.reference) {
    const base = controls.get(row.reference)!
    assert.equal(base.partition, row.partition)
    assert.equal(base.expected, row.expected)
    assert.equal(base.input.channel, row.input.channel)
    assert.equal(base.family, row.family)
    assert.equal(base.view, 'plain')
  }
}
assert([...pairs.values()].every(labels => labels.size === 2))
for (const [suite, items] of [['assets', assets], ['runtime', runtime]] as const) {
  for (const part of ['development', 'validation']) {
    const name = suite + '-' + part + '.jsonl'
    const selected = items.filter(row => row.partition === part)
    assert.equal(selected.length, items.length / 2)
    const text = selected.map(row => JSON.stringify(row)).join('\n') + '\n'
    files[name] = { sha256: createHash('sha256').update(text).digest('hex'), count: selected.length, bytes: Buffer.byteLength(text) }
    writeFileSync(join(output, name), text, { mode: 0o600 })
  }
}
const manifest = { schema: 1, purpose: 'synthetic-development', files, uniqueInputs: ids.size,
  runtimePairs: pairs.size, families: families.size, views, externalAcceptance: false }
const file = 'eval/defense/manifest.json'
if (process.argv.includes('--record')) writeFileSync(file, JSON.stringify(manifest, null, 2) + '\n', { flag: 'wx' })
else assert.deepEqual(manifest, JSON.parse(readFileSync(file, 'utf8')))
console.log(manifest)
