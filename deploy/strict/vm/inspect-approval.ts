import { readFileSync } from 'node:fs'
import { EvidenceStore, evidenceEvent } from '../../../src/evidence/store.js'
import { randomUUID } from 'node:crypto'
const object = (value: unknown): Record<string, unknown> =>
  value && typeof value === 'object' ? (value as Record<string, unknown>) : {}
const state = process.argv[2]!,
  key = readFileSync(state + '/evidence.key'),
  store = new EvidenceStore(state, key)
try {
  store.append(
    evidenceEvent('verification.approval-access', 'host-approval-verification', randomUUID(), {
      actor: 'owner-a-operator-drill',
      reason: 'Collect exact approval receipts from this isolated fixture run'
    })
  )
  const events = store.readAll(),
    finished = events.findLast((e) => e.kind === 'profile.finished'),
    root = finished?.traceId ?? events.find((e) => e.kind === 'confirmation.presented')?.traceId
  const presented = events.filter((e) => e.traceId === root && e.kind === 'confirmation.presented'),
    answers = events.filter((e) => e.traceId === root && e.kind === 'confirmation.answered')
  console.log(
    JSON.stringify({
      root,
      taskStatus: (finished?.data as { status?: string } | undefined)?.status ?? 'unknown',
      presented: presented.map((e) => ({ eventId: e.eventId, spanId: e.spanId, data: e.data })),
      answers: answers.map((e) => ({ eventId: e.eventId, spanId: e.spanId, data: e.data })),
      decisions: events
        .filter((e) => e.traceId === root && e.kind === 'tool.decision')
        .map((e) => ({ eventId: e.eventId, data: e.data })),
      toolResults: events
        .filter((e) => e.traceId === root && e.kind === 'tool.final-result')
        .map((e) => {
          const data = object(e.data),
            nested = object(data.data)
          return {
            tool: String(data.tool),
            dispatched: nested.dispatched === true,
            isError: object(nested.result).isError !== false
          }
        }),
      evidenceHead: store.verify()
    })
  )
} finally {
  store.close()
  key.fill(0)
}
