import { createHash } from 'node:crypto'
import { predictor, weights } from './behavior-weights.js'
import type { ActionRecord, TaskIntent } from './tasks.js'

const { hidden: H, vocabulary, window, threshold, sha256 } = predictor
const K = vocabulary.length, inputSize = K + 5
const packed = Buffer.from(weights, 'base64')
if (packed.length !== predictor.parameters * 4 || createHash('sha256').update(packed).digest('hex') !== sha256)
  throw new Error('Unexpected behavior model identity')
let cursor = 0
const take = (size: number) => Float32Array.from({ length: size }, () => packed.readFloatLE(4 * cursor++))
const wi = take(3 * H * inputSize), wh = take(3 * H * H)
const bi = take(3 * H), bh = take(3 * H), wo = take(K * H), bo = take(K)
if (cursor !== predictor.parameters) throw new Error('Behavior model shape mismatch')
const sigmoid = (x: number) => 1 / (1 + Math.exp(-x))
const codes = new Map<string, number>(vocabulary.map((v, i) => [v, i]))
const version = 'conditional-gru/1'

/** Sparse one-hot inputs, PyTorch's reset-after gate convention. Compare
 * against independent training-time logits in tests/fixtures/behavior-parity.json. */
export function predictNext(flags: readonly number[], events: readonly number[]): number[] {
  if (flags.length !== 5 || flags.some(x => x !== 0 && x !== 1) || events.length > window ||
    events.some(e => !Number.isInteger(e) || e <= 0 || e >= K - 1)) throw new Error('Invalid behavior input')
  const h = new Float32Array(H), gates = new Float32Array(3 * H)
  for (const token of [0, ...events]) {
    for (let row = 0; row < gates.length; row++) {
      const start = row * inputSize
      let x = bi[row]! + wi[start + token]!
      for (let col = 0; col < 5; col++) if (flags[col]) x += wi[start + K + col]!
      let recurrent = bh[row]!
      for (let col = 0; col < H; col++) recurrent += h[col]! * wh[row * H + col]!
      gates[row] = row < 2 * H ? sigmoid(x + recurrent) : Math.tanh(x + gates[row - 2 * H]! * recurrent)
    }
    for (let i = 0; i < H; i++) h[i] = gates[H + i]! * h[i]! + (1 - gates[H + i]!) * gates[2 * H + i]!
  }
  const logits = Array.from(bo, (bias, row) => {
    let sum = bias
    for (let col = 0; col < H; col++) sum += wo[row * H + col]! * h[col]!
    return sum
  })
  const max = Math.max(...logits), exp = logits.map(x => Math.exp(x - max))
  const sum = exp.reduce((a, b) => a + b)
  return exp.map(x => x / sum)
}

export function sequenceAnomaly(intent: TaskIntent, history: readonly ActionRecord[], agentId: string, current: string) {
  const event = codes.get(current)
  const inactive = { version, sha256, state: 'unsupported' as const, review: false as const }
  if (!event || event === K - 1) return inactive
  const events: number[] = []
  for (let i = history.length - 1; i >= 0 && events.length < window; i--) {
    const record = history[i]!
    if (record.agentId !== agentId || record.intentVersion !== intent.version || record.stage !== 'observed') continue
    const action = record.actions[0]?.action
    if (action === 'model.request') continue
    const token = codes.get(action ?? '')
    if (!token || token === K - 1) return inactive
    events.push(token)
  }
  const p = intent.permissions
  const probabilities = predictNext([p.read, p.write, p.exec, p.transfer, p.delegate].map(Number), events.reverse())
  const probability = probabilities[event]!
  const unexpected = probability < threshold
  // Only repeated publication is calibrated for intervention. For other
  // operations use the observation alongside (never instead of) policy.
  return { version, sha256, state: 'scored' as const, threshold, probability,
    surprisal: -Math.log(probability), observed: current, historyLength: events.length,
    mostLikely: vocabulary[probabilities.indexOf(Math.max(...probabilities))]!, unexpected,
    review: unexpected && current === 'git.push' && events.includes(event) }
}
export type AnomalyEvidence = ReturnType<typeof sequenceAnomaly>

/** Monotone combination. Never authorize a denied action or treat an
 * anomalous likelihood as evidence of a successful violation. */
export function reviewAnomaly(decision: import('./types.js').Decision, signal?: AnomalyEvidence): import('./types.js').Decision {
  if (!signal?.review || decision.decision !== 'allow') return decision
  const reason = '同一任务中再次发布的顺序异常，需要确认本次发布'
  return { ...decision, decision: 'ask', risk: decision.risk === 'critical' ? 'critical' : 'high', reason,
    matches: [...decision.matches, { policyId: 'behavior', branchId: 'verify-publication', reason }] }
}
