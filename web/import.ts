import { z } from './offline-schema.js'
import { reconcileAttribution } from '../src/report/attribution.js'
import { publicToolNames } from '../src/report/tool-names.js'
import { approvalSource, reportDataSchema, validateDataEvent } from '../src/report/protected-flow.js'
import { definitionCheckSchema, definitionSchema, validateDefinition } from '../src/report/mcp-definition.js'
import { allFields } from '../src/core/policy-fields.js'
import { anomalyProjection } from '../src/core/anomaly-projection.js'
import { admissionRoute, observedInterpretationSchema, taskMeaningSchema } from '../src/core/intent-interpretation.js'
import { behaviorSchema } from '../src/core/behavior.js'
import { dimensions, gradeMatches, gradeSchema } from '../src/core/semantic-grade.js'
import type { SecurityReport } from '../src/report/report.js'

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
  tokenMappings: z
    .array(
      z.object({
        nodeId: id,
        status: z.literal('reference-only'),
        tokenizerId: id,
        revision: id,
        tokenizerSha256: z.string().regex(/^[a-f0-9]{64}$/u),
        coordinateSystem: id,
        onlineEquivalence: z.literal('unverified'),
        fields: z.array(z.object({
          requestMessageIndex: count,
          field: z.enum(['content', 'reasoning_content']),
          fieldByteLength: count,
          tokens: z.array(z.object({
            tokenIndex: count,
            tokenId: z.number().int(),
            fieldStartByte: count,
            fieldEndByte: count,
            sources: z.array(z.object({ sourceId: id.nullable(), kind: id, role: id, blockIndex: z.number().int().nullable(), sourceStartByte: count, sourceEndByte: count }))
          })).max(100000)
        })).max(256)
      })
    )
    .max(10000)
    .default([]),
  model: z.object({
    execution: z.enum(['live', 'scripted', 'unknown']).default('unknown'),
    provider: id.nullable(), model: id.nullable(),
    adapter: z.enum(['pinned-chat', 'trusted-host-adapter', 'unknown']),
    endpointDigest: id.nullable(), routeVersion: id.nullable(), protocol: id.nullable(),
    requestCount: count, admittedRequests: count, deniedRequests: count,
    requestLimit: count.nullable(), maxOutputTokens: count.nullable(), recipientAllowSensitive: z.boolean().nullable(), networkMode: id.nullable(), toolCount: count, mcpCount: count,
    transportDispatches: count, transportResponses: count, transportFailures: count,
    usage: z.object({ status: z.enum(['observed', 'unavailable']), promptTokens: count.nullable(), completionTokens: count.nullable(), totalTokens: count.nullable() }),
    tokenizer: z.object({ status: z.enum(['reference-only', 'not-recorded']), tokenizerId: id.nullable(), revision: id.nullable(), onlineEquivalence: z.literal('unverified') })
  }).optional(),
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
        reportData: reportDataSchema.optional(),
        policyExplanation: z.object({
          approvalSource: approvalSource.optional(),
          baseDecision: z.enum(['allow', 'ask', 'deny']).nullable(),
          baseRisk: z.enum(['low', 'medium', 'high', 'critical']).nullable(),
          reviewedDecision: z.enum(['allow', 'ask', 'deny']).nullable().default(null),
          reviewedRisk: z.enum(['low', 'medium', 'high', 'critical']).nullable().default(null),
          policyVersion: digest.nullable(),
          priorCalls: z.number().int().nonnegative().nullable(),
          approval: z.enum(['allowed-once','rejected','cancelled','unavailable']).nullable(),
          dynamicReasons: z.array(id).max(16),
          truncated: z.boolean(),
          dispatchRecorded: z.boolean().nullable(),
          matches: z.array(z.object({ policyId: id, branchId: id, reason: id,
            basis: z.array(z.enum(allFields)).max(allFields.length).optional(),
            basisFacts: z.array(z.object({ field: z.enum(allFields), value: id })).max(allFields.length).optional(),
            actionIndex: z.number().int().nonnegative().optional(),
            raisedDecision: z.boolean().optional(), raisedRisk: z.boolean().optional() })).max(64),
          unknownFields: z.array(id).max(64)
        }).optional(),
        mcpDefinition: definitionSchema.optional(),
        mcpMarker: digest.optional(),
        checkedMarkers: z.array(digest).max(256).optional(),
        definitionChecks: z.array(definitionCheckSchema).min(1).max(32).optional(),
        nativeStream: z.strictObject({ requestId: id, state: z.enum(['started', 'chunk', 'failed']) }).optional(),
        toolName: z.enum(publicToolNames).optional(),
        resultError: z.boolean().optional(),
        resultReview: z.enum(['accept', 'block']).optional(),
        blocker: z.enum(['policy', 'input-boundary', 'clarification', 'model-refusal', 'result-quarantine', 'approval', 'data-version', 'dsh-boundary', 'model-boundary', 'executor', 'transport', 'base-sandbox', 'unknown']).nullable().default(null),
        insight: z
          .object({
            approvalRejected: z.boolean().optional(),
            interpretation: z.strictObject({ intentVersion: digest.nullable(), result: observedInterpretationSchema,
              route: admissionRoute.optional(), meaning: taskMeaningSchema.optional() }).optional(),
            intent: z
              .object({
                category: id,
                version: digest.nullable().optional(),
                previousVersion: digest.nullable().optional(),
                scopes: scopes.optional(),
                fileMentions: z.array(z.strictObject({ digest, startByte: byteOffset, endByte: byteOffset })).max(32).optional(),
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
                grade: gradeSchema.optional(),
                anomaly: anomalyProjection.optional(),
                dimensions: z
                  .array(
                    z.object({
                      name: z.enum(dimensions),
                      state: alignmentState,
                      applicable: z.boolean()
                    })
                  )
                  .max(dimensions.length),
                history: count,
                planObserved: z.boolean(),
                semantic: z.strictObject({
                  version: z.literal(1),
                  originalVersion: digest,
                  declaration: z.enum(['absent', 'same-message', 'earlier-message', 'previous-version', 'unverified']),
                  inference: z.enum(['not-run', 'insufficient', 'inferred']),
                  behavior: behaviorSchema.optional(),
                  priorReadSequence: count.optional()
                  ,sequence: z.strictObject({
                    state: z.enum(['observed', 'insufficient']), step: count.optional(), priorCalls: count.optional(),
                    firstDeviation: z.boolean().optional(), deviations: z.array(z.enum(dimensions)).max(dimensions.length).optional()
                  }).optional()
                }).optional(),
                intentVersion: digest.nullable().optional(),
                planSourceDigest: digest.nullable().optional()
              })
              .optional(),
            detection: z
              .object({
                complete: z.boolean(),
                inputBytes: byteOffset.nullable().optional(),
                mcpSourceId: id.optional(),
                contentRisk: z.literal('high').optional(),
                findings: z
                  .array(
                    z.object({
                      kind: id,
                      transform: id,
                      disposition: id,
                      rule: id,
                      ruleDigest: id,
                      localRanges: z.array(z.object({
                        startByte: byteOffset, endByte: byteOffset, derived: z.boolean(),
                        startChar: byteOffset.optional(), endChar: byteOffset.optional()
                      })).max(128).optional(),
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
                stage: z.enum(['attempt', 'observed', 'blocked', 'unknown']).optional(),
                method: z.enum(['GET','POST']).optional(),
                observedRead: z.literal(true).optional(),
                policyDigest: nullable,
                delegation: z.object({
                  operation: id,
                  parentAgentId: nullable,
                  permissions: z.array(z.enum(['read', 'write', 'exec', 'transfer', 'delegate'])).max(5),
                  readRootCount: count.nullable(),
                  writeRootCount: count.nullable(),
                  networkOriginCount: count.nullable(),
                  targetInTaskScope: z.boolean().nullable(),
                  protected: z.boolean().nullable(),
                  dataClassification: z.enum(['public','internal', 'sensitive', 'unknown']).nullable(),
                  dataLabelCount: count
                }).optional(),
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
            trust: z.enum(['authenticated-user', 'external', 'derived', 'unknown']).default('unknown'),
            locatorDigest: id,
            contentDigest: id,
            preview: z.string().max(16384).nullable(),
            previewTruncated: z.boolean(),
            ranges: z.array(z.object({ startByte: byteOffset, endByte: byteOffset })).max(128)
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
  const report = schema.parse(value) as SecurityReport,
    indices = new Map(report.nodes.map((n, i) => [n.id, i]))
  if (indices.size !== report.nodes.length) throw new Error('事件 ID 重复')
  for (const edge of report.edges) {
    const a = indices.get(edge.from),
      b = indices.get(edge.to)
    if (a === undefined || b === undefined || a >= b)
      throw new Error('图中存在缺失节点、逆向关系或环')
  }
  const mcpSources = new Map<string, typeof report.nodes[number]>()
  const scopeStart = new Map<string,number>()
  const actors = new Map(report.impacts.envelopes.map(e => [e.eventId, e.agentId]))
  const authorities = new Map<string,{original:string; current:string}>()
  const actionCounts = new Map<string, number>()
  for (const n of report.nodes) {
    if (n.kind === 'task.established' || n.kind === 'task.amended') {
      scopeStart.set(n.root,n.sequence)
      const intent = n.insight?.intent, previous = authorities.get(n.root)
      authorities.delete(n.root)
      if (intent?.version && (n.kind === 'task.established' || previous && intent.previousVersion === previous.current))
        authorities.set(n.root,{original:n.kind === 'task.established' ? intent.version : previous!.original, current:intent.version})
    }
    if (n.kind === 'task.action') actionCounts.set(n.root,(actionCounts.get(n.root) ?? 0) + 1)
    const call = n.insight?.call
    if (call?.method && (n.kind !== 'tool.decision' || n.toolName !== 'web_fetch' || call.actions[0] !== 'net.request'))
      throw new Error('网络请求方法与工具不一致')
    if (call?.stage && (n.kind !== 'task.action' || (call.observedRead &&
        (call.stage !== 'observed' || call.actions.length !== 1 || call.actions[0] !== 'fs.read'))))
      throw new Error('调用阶段与事件不一致')
    if (n.reportData) validateDataEvent(n)
    if (n.mcpDefinition) validateDefinition(n, id => report.nodes[indices.get(id) ?? -1])
    if (n.source?.kind === 'mcp-description' && n.source.preview !== null)
      throw new Error('工具定义原文不可导入公开预览')
    if (n.source?.kind === 'mcp-result' || n.source?.kind === 'mcp-description')
      mcpSources.set(JSON.stringify([n.root, n.source.id]), n)
    if (n.definitionChecks) {
      const unique = new Set<string>()
      for (const check of n.definitionChecks) {
        const definition = report.nodes[indices.get(check.definition) ?? -1]
        const hit = definition?.mcpDefinition?.hits.find(h => h.source === check.source)
        if (!n.checkedMarkers || !definition || definition.root !== n.root ||
            definition.sequence <= (scopeStart.get(n.root) ?? Infinity) || definition.sequence >= n.sequence ||
            !hit?.probe || unique.has(check.source) ||
            new Set(check.fragment).size !== check.fragment.length ||
            (!!hit.probe.marker !== !!check.marker) || (check.marker &&
              (new Set(check.marker).size !== check.marker.length ||
                n.checkedMarkers.includes(hit.probe.marker!) !== (check.marker.length > 0))))
          throw new Error('工具定义出口记录与来源不匹配')
        unique.add(check.source)
      }
    }
    if ((n.mcpMarker && n.kind !== 'http.response') ||
        (n.checkedMarkers && !['model.request-admitted', 'model.request-denied'].includes(n.kind)))
      throw new Error('MCP 标记核验事件类型无效')
    if (n.nativeStream) {
      const request = report.nodes[indices.get(n.nativeStream.requestId) ?? -1]
      if (n.kind !== 'native.model-stream' || request?.kind !== 'model.request-admitted' ||
          request.root !== n.root || request.lane !== n.lane || request.sequence >= n.sequence)
        throw new Error('模型流与请求不匹配')
    }
    const detection = n.insight?.detection
    if (detection?.contentRisk && (!detection.mcpSourceId || n.decision !== 'positive' ||
        !detection.findings.some(f => f.disposition === 'attack'))) throw new Error('MCP 风险依据无效')
    if (detection?.mcpSourceId || detection?.findings.some(f => f.localRanges?.length)) {
      const origin = mcpSources.get(JSON.stringify([n.root, detection.mcpSourceId]))
      const size = detection.inputBytes
      if (n.kind !== 'detector.result' || !origin || origin.span !== n.span || origin.sequence >= n.sequence ||
          size == null) throw new Error('MCP 检测来源无效')
      const bytes = origin.source?.preview == null ? null : new TextEncoder().encode(origin.source.preview)
      if (bytes && (bytes.length > size || (!origin.source?.previewTruncated && bytes.length !== size)))
        throw new Error('MCP 检测长度无效')
      let total = 0
      for (const f of detection.findings) for (const r of f.localRanges ?? []) {
        const split = (offset: number) => bytes && offset < bytes.length && (bytes[offset]! & 0xc0) === 0x80
        if ((r.startChar !== undefined || r.endChar !== undefined) &&
            (origin.source?.kind !== 'mcp-description' || r.startChar === undefined || r.endChar === undefined ||
              r.startChar >= r.endChar || r.startChar > r.startByte || r.endChar > r.endByte ||
              r.endChar - r.startChar > r.endByte - r.startByte)) throw new Error('MCP 字符区间无效')
        if (++total > 128 || r.startByte >= r.endByte || r.endByte > size || split(r.startByte) || split(r.endByte))
          throw new Error('MCP 检测区间无效')
      }
    }
    if (n.source?.ranges.some((r) => r.startByte >= r.endByte)) throw new Error('来源区间无效')
    const a = n.insight?.alignment
    if (a?.semantic && (!a.intentVersion || a.planObserved !== (a.semantic.declaration !== 'absent')
      || a.planObserved !== Boolean(a.planSourceDigest))) throw new Error('语义证据与计划来源不一致')
    if (a?.semantic) {
      const { behavior, inference, priorReadSequence } = a.semantic
      const linked = behavior && ['read-again', 'write-after-read', 'edit-after-read'].includes(behavior)
      if ((behavior && inference !== 'inferred') || Boolean(linked) !== (priorReadSequence !== undefined))
        throw new Error('行为推断与依据不一致')
      if (a.semantic.sequence?.state === 'observed' &&
        (!a.semantic.sequence.step || a.semantic.sequence.priorCalls === undefined ||
          a.semantic.sequence.step !== a.semantic.sequence.priorCalls + 1))
        throw new Error('序列研判证据不一致')
      if (priorReadSequence !== undefined) {
        const prior = report.nodes[priorReadSequence - 1]
        const actor = actors.get(n.id)
        if (!prior || prior.root !== n.root || prior.sequence !== priorReadSequence || prior.sequence >= n.sequence ||
          (actor && actors.get(prior.id) && actor !== actors.get(prior.id)) ||
          prior.kind !== 'task.action' || prior.insight?.call?.intentVersion !== a.intentVersion ||
          !prior.insight?.call?.observedRead || !prior.insight.call.actions.includes('fs.read'))
          throw new Error('行为推断的读取依据无效')
      }
    }
    const authority = authorities.get(n.root)
    if (a?.grade && (n.kind !== 'alignment.assessment' || !authority || authority.current !== a.intentVersion ||
      authority.original !== a.semantic?.originalVersion || a.history !== (actionCounts.get(n.root) ?? 0) ||
      !gradeMatches(a.grade,a))) throw new Error('语义偏离等级与授权或研判依据不一致')
  }
  return reconcileAttribution(report)
}
