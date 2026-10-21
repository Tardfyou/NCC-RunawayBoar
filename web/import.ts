import { z } from 'zod'
import type { SecurityReport } from '../src/report/report.js'

// The offline report deliberately disallows eval. Disable schema JIT before constructing
// objects so validation never attempts a CSP-forbidden Function probe.
z.config({ jitless: true })
const id = z.string().min(1).max(512),
  text = z.string().max(16384),
  nullable = id.nullable(),
  count = z.number().int().nonnegative().max(1_000_000)
const alignmentState = z.enum(['aligned', 'deviated', 'unknown'])
const digest = z.string().regex(/^[a-f0-9]{64}$/u)
const byteOffset = z.number().int().nonnegative().max(1_048_576)
const scopes = z.object({
  read: z.array(digest).max(128),
  write: z.array(digest).max(128),
  excludedRead: z.array(digest).max(128),
  excludedWrite: z.array(digest).max(128),
  repositories: z.array(digest).max(128),
  destinations: z.array(digest).max(128)
})
const ref = z.object({ eventId: id, sequence: count, pointer: text, digest: id })
const schema = z.object({
  schemaVersion: z.literal(1),
  generatedAt: z.iso.datetime(),
  missingReferences: count,
  textRedaction: text,
  tokenMapping: text,
  nodes: z
    .array(
      z.object({
        id,
        sequence: count,
        time: z.iso.datetime(),
        root: id,
        lane: id,
        kind: id,
        span: id,
        decision: nullable,
        risk: nullable,
        effect: nullable,
        insight: z
          .object({
            intent: z
              .object({
                category: id,
                version: digest.nullable().optional(),
                previousVersion: digest.nullable().optional(),
                scopes: scopes.optional(),
                permissions: z.record(
                  z.enum(['read', 'write', 'exec', 'transfer', 'delegate']),
                  z.boolean()
                )
              })
              .optional(),
            source: z
              .object({
                trust: z.enum(['authenticated-user', 'external', 'derived', 'unknown']),
                bytes: byteOffset.nullable(),
                versionDigest: digest.nullable()
              })
              .optional(),
            plan: z
              .object({ sourceDigest: digest.nullable(), intentVersion: digest.nullable() })
              .optional(),
            memory: z
              .object({
                operation: z.enum(['write', 'seed', 'recall', 'unknown']),
                entryDigest: digest.nullable(),
                namespace: z.enum(['memory', 'knowledge', 'unknown']),
                mode: z.enum(['memory', 'vector', 'unknown']),
                queryDigest: digest.nullable(),
                rank: z.number().int().min(1).max(16).nullable(),
                limit: z.number().int().min(1).max(16).nullable(),
                score: z.number().min(-1).max(1).nullable(),
                sensitive: z.boolean().nullable(),
                disposition: z.enum(['scanned-write', 'untrusted-seed', 'unknown']),
                outcome: z.enum(['positive', 'negative', 'unknown']),
                origin: z.enum(['same-task', 'other-task', 'unknown'])
              })
              .refine(
                (m) => m.rank === null || m.limit === null || m.rank <= m.limit,
                '召回排名超出数量上限'
              )
              .optional(),
            alignment: z
              .object({
                overall: alignmentState,
                dimensions: z
                  .array(
                    z.object({
                      name: z.enum([
                        'action',
                        'resource',
                        'destination',
                        'delegation',
                        'sequence',
                        'plan'
                      ]),
                      state: alignmentState,
                      applicable: z.boolean()
                    })
                  )
                  .max(6),
                history: count,
                planObserved: z.boolean(),
                intentVersion: digest.nullable().optional(),
                planSourceDigest: digest.nullable().optional()
              })
              .optional(),
            detection: z
              .object({
                complete: z.boolean(),
                inputBytes: byteOffset.nullable().optional(),
                findings: z
                  .array(
                    z.object({
                      kind: id,
                      transform: id,
                      disposition: id,
                      rule: id,
                      ruleDigest: id,
                      position: z.enum(['head', 'middle', 'tail']).nullable().optional()
                    })
                  )
                  .max(128)
              })
              .optional(),
            call: z
              .object({
                actions: z.array(id).max(32),
                argumentsDigest: nullable,
                resultDigest: nullable,
                dispatched: z.boolean().nullable(),
                policyDigest: nullable,
                intentVersion: digest.nullable().optional(),
                targets: z
                  .array(z.object({ action: id, digest: digest.nullable() }))
                  .max(256)
                  .optional()
              })
              .optional()
          })
          .optional(),
        source: z
          .object({
            id,
            kind: id,
            locatorDigest: id,
            contentDigest: id,
            preview: z.string().max(16384).nullable(),
            previewTruncated: z.boolean(),
            ranges: z.array(z.object({ startByte: count, endByte: count })).max(128)
          })
          .nullable()
      })
    )
    .max(10000),
  edges: z
    .array(
      z.object({
        from: id,
        to: id,
        kind: z.enum([
          'recorded-after',
          'derived-from',
          'read-from',
          'model-input',
          'same-call',
          'called',
          'delegated-to',
          'message-to',
          'result-from',
          'dispatch-failed'
        ])
      })
    )
    .max(200000),
  impacts: z.object({
    schemaVersion: z.literal(1),
    coordinateSystem: z.enum(['evidence-store-sequence', 'input-order']),
    unresolvedCallReferences: count,
    unresolvedSourceReferences: count,
    unlocatedActions: count,
    limitations: z.array(text).max(256),
    objects: z
      .array(
        z.object({
          id,
          root: id,
          kind: z.enum([
            'file',
            'network',
            'git-repository',
            'git-remote',
            'git-commit',
            'credential-store',
            'child-agent',
            'memory',
            'execution-scope'
          ]),
          targetDigest: id,
          occurrences: z
            .array(
              z.object({
                id,
                callId: id,
                agentId: id,
                action: id,
                state: z.enum(['attempted', 'completed', 'blocked', 'unknown']),
                basis: text,
                lifecycle: z.enum(['closed', 'open', 'unknown']),
                eventIds: z.array(id).max(10000),
                sourceIds: z.array(id).max(10000),
                raw: z.array(ref).max(10000),
                sourceRelation: z.literal('explicit-call-association')
              })
            )
            .max(10000)
        })
      )
      .max(10000),
    sources: z
      .array(z.object({ sourceId: id, root: id, parents: z.array(id).max(128), raw: ref }))
      .max(10000),
    envelopes: z
      .array(
        z.object({
          schemaVersion: z.literal(1),
          eventId: id,
          sequence: count,
          time: z.iso.datetime(),
          kind: id,
          rootSessionId: id,
          traceId: id,
          spanId: id,
          parentSpanId: nullable,
          sessionId: nullable,
          agentId: nullable,
          parentAgentId: nullable,
          callId: nullable,
          rootCallId: nullable,
          policyVersion: nullable,
          detectorVersion: nullable,
          executionId: nullable,
          raw: ref,
          missing: z.array(id).max(128)
        })
      )
      .max(10000)
  })
})
export function validateReport(value: unknown): SecurityReport {
  const report = schema.parse(value),
    indices = new Map(report.nodes.map((n, i) => [n.id, i]))
  if (indices.size !== report.nodes.length) throw new Error('事件 ID 重复')
  for (const edge of report.edges) {
    const a = indices.get(edge.from),
      b = indices.get(edge.to)
    if (a === undefined || b === undefined || a >= b)
      throw new Error('图中存在缺失节点、逆向关系或环')
  }
  for (const n of report.nodes)
    if (n.source?.ranges.some((r) => r.startByte >= r.endByte)) throw new Error('来源区间无效')
  return report
}
