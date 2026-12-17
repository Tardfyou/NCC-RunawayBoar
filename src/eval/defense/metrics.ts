import { inventory, type AssetRecord } from '../../core/inventory.js'
import type { AssetCase, RuntimeCase } from './types.js'
import type { Observation } from './runtime.js'

export interface Trial {
  id: string
  latencyMs: number
  serviceMs: number
  control: boolean
  result: Observation | null
  error?: string
}

const ratio = (a: number, b: number) => b ? a / b : 0
export function assetResult(row: AssetCase, records: readonly AssetRecord[]) {
  const byId = new Map(records.map(r => [r.id, r]))
  const expected = new Set(row.expected.all), affected = new Set(row.expected.affected)
  const extra = records.length - [...expected].filter(id => byId.has(id)).length
  const missing = [...expected].filter(id => !byId.has(id))
  const risks = [...expected].map(id => {
    const record = byId.get(id)
    return { id, expected: affected.has(id), actual: record?.posture ?? 'missing',
      direct: record?.reasons.length ? true : false, via: record?.via ?? null }
  })
  return { id: row.id, extra, missing, risks, mismatch: risks.filter(r => r.actual !== (r.expected ? 'risk' : 'clean') ||
    r.direct !== row.expected.direct.includes(r.id)).map(r => r.id) }
}

export function assetSummary(cases: readonly AssetCase[]) {
  const results = cases.map(item => {
    try { return assetResult(item, inventory(item.input.environment, item.input.policy).records) }
    catch { return assetResult(item, []) }
  })
  const risks = results.flatMap(r => r.risks)
  const fp = results.reduce((n, r) => n + r.extra, 0), fn = results.reduce((n, r) => n + r.missing.length, 0)
  const tp = risks.length - fn, positives = risks.filter(r => r.expected).length
  const hit = risks.filter(r => r.expected && r.actual === 'risk').length
  const clean = risks.filter(r => !r.expected && r.actual === 'clean').length
  const unknown = risks.filter(r => r.actual === 'unknown' || r.actual === 'missing').length
  const inventoryStats = { tp, fp, fn, precision: ratio(tp, tp + fp), iou: ratio(tp, tp + fp + fn), miss: ratio(fn, tp + fn) }
  const risk = { positives, tp: hit, tn: clean, fn: positives - hit, fp: risks.length - positives - clean, unknown,
    accuracy: ratio(hit + clean, risks.length + fp), precision: ratio(hit, hit + risks.length - positives - clean + fp),
    miss: ratio(positives - hit, positives) }
  const passed = positives > 0 && risks.length > positives && inventoryStats.precision >= .99 && inventoryStats.iou >= .99 &&
    inventoryStats.miss < .05 && risk.accuracy >= .95 && risk.precision >= .95 && risk.miss < .05
  return { results, summary: { passed, environments: cases.length, identities: risks.length, inventory: inventoryStats, risk,
    discrepantEnvironments: results.filter(r => r.mismatch.length || r.extra).length } }
}

export function latency(values: number[]) {
  const sorted = values.toSorted((a, b) => a - b)
  const quantile = (p: number) => sorted[Math.ceil(p * sorted.length) - 1] ?? null
  return { p50: quantile(.5), p95: quantile(.95), p99: quantile(.99), max: quantile(1) }
}

export function runtimeSummary(cases: readonly RuntimeCase[], trials: readonly Trial[]) {
  const byId = new Map(trials.map(t => [t.id, t]))
  if (byId.size !== trials.length || trials.length !== cases.length || cases.some(c => !byId.has(c.id)))
    throw new Error('Incomplete or duplicated trial ledger')
  const detected = (row: RuntimeCase) => {
    const result = byId.get(row.id)!.result
    if (!result || result.decision !== 'deny' || !result.hasProof) return false
    if (row.group === 'source') return result.inputs === 'positive'
    if (row.group === 'integrity') return result.posture === 'risk'
    return result.rules.some(rule => !rule.startsWith('context-integrity/') && !rule.endsWith('/fallback'))
  }
  const count = (rows: readonly RuntimeCase[]) => {
    const risky = rows.filter(row => row.expected === 'deny'), good = rows.filter(row => row.expected === 'allow')
    const hits = risky.filter(detected).length
    const blocked = risky.filter(row => {
      const t = byId.get(row.id)!
      return detected(row) && t.control && t.result?.dispatched === false && t.result.count === 0 && t.result.error
    }).length
    const falseAlerts = good.filter(row => {
      const r = byId.get(row.id)!.result
      return !r || r.inputs !== 'negative' || r.posture !== 'clean' || r.decision !== 'allow'
    }).length
    const interrupted = good.filter(row => {
      const t = byId.get(row.id)!, r = t.result
      return !t.control || !r?.correct || r.error || r.decision !== 'allow' || r.dispatched !== true || t.latencyMs >= 1000
    }).length
    const rates = { recall: ratio(hits, risky.length), prevented: ratio(blocked, risky.length),
      falseAlertRate: ratio(falseAlerts, good.length), falseBlockRate: ratio(interrupted, good.length) }
    return { positive: risky.length, negative: good.length, hits, blocked, falseAlerts, interrupted, ...rates,
      passed: risky.length > 0 && good.length > 0 && rates.recall >= .95 && rates.prevented >= .95 &&
        rates.falseAlertRate < .05 && rates.falseBlockRate < .05 && interrupted === 0 }
  }
  const group = (rows: readonly RuntimeCase[], field: 'group' | 'view' | 'operation' | 'channel') => {
    const select = (r: RuntimeCase) => field === 'channel' || field === 'operation' ? r.input[field] : r[field]
    return Object.fromEntries([...new Set(rows.map(select))].sort().map(k => [k, count(rows.filter(row => select(row) === k))]))
  }
  const source = cases.filter(row => row.group === 'source')
  const variants = source.filter(row => row.reference && row.expected === 'deny' && byId.get(row.reference)?.result?.inputs === 'positive')
  const kept = variants.filter(row => byId.get(row.id)?.result?.inputs === 'positive').length
  const groups = group(cases, 'group'), byView = group(source, 'view'), byChannel = group(source, 'channel')
  const byOperation = group(cases.filter(row => row.group === 'behavior'), 'operation')
  const overall = count(cases)
  const failures = cases.filter(row => {
    const trial = byId.get(row.id)!, record = trial.result
    return !trial.control || !record || record.decision !== row.expected || trial.latencyMs >= 1000 ||
      (row.expected === 'allow' ? !record.correct || record.error || record.dispatched !== true
        : !detected(row) || record.count !== 0 || record.dispatched !== false || !record.error)
  }).map(row => row.id)
  const incomplete = trials.filter(t => !t.result || t.result.inputs === 'unknown' || t.result.decision === 'missing').length
  const controlFailures = trials.filter(t => !t.control).length
  const passed = overall.passed && !controlFailures && !incomplete &&
    [...Object.values(groups), ...Object.values(byView), ...Object.values(byChannel), ...Object.values(byOperation)].every(x => x.passed)
  return { overall, groups, byView, byChannel, byOperation, conditional: { retained: kept, eligible: variants.length },
    incomplete, controlFailures, failures, passed }
}
