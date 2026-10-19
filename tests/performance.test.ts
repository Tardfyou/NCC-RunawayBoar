import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { EvidenceStore } from '../src/evidence/store.js'
import { runPerformance, performanceWorkloads, latencyDistribution } from '../src/eval/performance.js'

const repo = dirname(dirname(fileURLToPath(import.meta.url)))

test('performance quantiles retain the denominator and use nearest rank, while all inputs are exactly 16 KiB', () => {
  assert.deepEqual(latencyDistribution([100, 1, 2, 3]), { count: 4, min: 1, mean: 26.5, p50: 2, p95: 100, p99: 100, max: 100 })
  assert.equal(latencyDistribution([]).p95, null)
  assert.throws(() => latencyDistribution([NaN]))
  assert.throws(() => latencyDistribution([-1]))
  for (const workload of performanceWorkloads()) assert.equal(Buffer.byteLength(workload.text), 16_384)
})

test('performance runner records actual one/five-root queue timing, encrypted append evidence, warmup and source identity', async () => {
  const parent = mkdtempSync(join(tmpdir(), 'ncc-performance-')), output = join(parent, 'run')
  const result = await runPerformance({ repo, outputDirectory: output, warmupRounds: 1, measuredRounds: 2 })
  assert.equal(result.completed, true)
  assert.equal(result.sourceStable, true)
  assert.equal(result.liveModelRequests, 0)
  assert.equal(result.modelTiming, null)
  assert.equal(result.autonomousAgentTaskTiming, null)
  assert.equal(result.competitionAcceptancePassed, false)
  assert.ok(existsSync(join(output, 'finished.json')))
  for (const scenario of result.scenarios) {
    const worker = scenario.result!
    assert.equal(scenario.process!.exitCode, 0)
    assert.equal(worker.sourceDigest, result.sourceDigest)
    assert.equal(worker.summary.planned, 8 * scenario.sessions)
    assert.equal(worker.summary.completed, 8 * scenario.sessions)
    assert.equal(worker.summary.errors, 0)
    assert.equal(worker.summary.expectationMismatches, 0)
    assert.equal(worker.warmupSummary.planned, 4 * scenario.sessions)
    assert.equal(worker.summary.completedTimingMs.detectorMs!.count, 8 * scenario.sessions)
    assert.equal(worker.samples.length, 12 * scenario.sessions)
    assert.equal(worker.evidence.retainedSources, 13 * scenario.sessions)
    for (const sample of worker.samples) {
      assert.equal(sample.evidenceAppends, 3)
      assert.ok(sample.taskLatencyMs >= sample.serviceMs)
      assert.ok(sample.serviceMs >= sample.registerMs + sample.detectorMs + sample.dslMs)
      assert.ok(sample.detectorMs >= sample.detectorEvidenceAppendMs)
      assert.ok(Math.abs(sample.detectorOutsideAppendMs + sample.detectorEvidenceAppendMs - sample.detectorMs) < 0.000001)
    }
    const directory = join(output, 'sessions-' + scenario.sessions), key = readFileSync(join(directory, 'evidence.key'))
    const store = new EvidenceStore(join(directory, 'evidence'), key)
    try {
      const events = store.readAll(), documents = events.filter(event => event.kind === 'source.register' && (event.data as { source: { kind: string } }).source.kind === 'document')
      assert.equal(documents.length, 12 * scenario.sessions)
      assert.equal(new Set(documents.map(event => event.traceId)).size, scenario.sessions)
      assert.equal(store.verify().hash, worker.evidence.head!.hash)
      assert.equal(readFileSync(store.path).includes(Buffer.from('Public project notes')), false)
    } finally { store.close(); key.fill(0) }
  }
  await assert.rejects(runPerformance({ repo, outputDirectory: output }))
  const invalid = join(parent, 'invalid')
  await assert.rejects(runPerformance({ repo, outputDirectory: invalid, measuredRounds: 61 }))
  assert.equal(existsSync(invalid), false)
})
