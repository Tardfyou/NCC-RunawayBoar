import { test } from 'node:test'
import assert from 'node:assert/strict'
import { taskPulse } from '../web/components/task-pulse.js'
import type { ReportNode } from '../src/report/report.js'
test('task pulse uses real exclusive time windows without duplicating or inventing events', () => {
  const start = Date.parse('2026-10-21T00:00:00.000Z')
  const nodes = [0, 0, 1, 11, 12, 23, 24, 501, 1000].map((ms, i) => ({
    id: String(i),
    sequence: i + 1,
    time: new Date(start + ms).toISOString(),
    root: 'root',
    lane: 'main',
    kind: 'source.register',
    span: String(i),
    decision: null,
    risk: null,
    effect: null,
    blocker: null,
    source: null
  })) satisfies ReportNode[]
  for (const count of [12, 24]) {
    const points = taskPulse(nodes, count)
    assert.equal(
      points.reduce((n, p) => n + p.count, 0),
      nodes.length
    )
    for (const p of points)
      assert.equal(
        p.count,
        nodes.filter((n) => Date.parse(n.time) >= p.start && Date.parse(n.time) < p.end).length
      )
    assert.ok(points.at(-1)!.end > start + 1000)
  }
  assert.deepEqual(taskPulse([]), [])
  assert.equal(
    taskPulse([nodes[0]!]).reduce((n, p) => n + p.count, 0),
    1
  )
})
