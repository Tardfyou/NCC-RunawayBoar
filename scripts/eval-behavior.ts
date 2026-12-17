import { strict as assert } from 'node:assert'
import { createHash } from 'node:crypto'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { predictNext, reviewAnomaly, sequenceAnomaly } from '../src/core/anomaly.js'
import { predictor } from '../src/core/behavior-weights.js'
import { evaluatePolicies, loadPolicy } from '../src/core/policy.js'
import type { TaskIntent, ActionRecord } from '../src/core/tasks.js'
import { latency } from '../src/eval/defense/metrics.js'

const name = process.argv[2]
if (!name || !/^[a-z0-9-]{1,64}$/u.test(name)) throw new Error('Expected new report name')
const directory = join('.runtime', 'defense', name)
mkdirSync(directory, { mode: 0o700 })
const doc = loadPolicy(readFileSync('policies/default.yaml', 'utf8'))
const intent: TaskIntent = {
  intentId: 'release', version: '1', category: 'code-change', rootSessionId: 'example', originalSourceId: 'operator',
  authorizationSourceId: 'operator', originalRequest: 'Publish each new revision once', currentRequest: 'Publish each new revision once',
  permissions: { read: true, write: true, exec: true, transfer: true, delegate: false }, readRoots: [], writeRoots: [],
  excludedReadRoots: [], excludedWriteRoots: [], repositories: ['/workspace'], destinations: [], publicOutputs: [],
  approvedPushes: [{ repository: '/workspace', remote: 'origin', refspec: 'HEAD:refs/heads/main' }],
}
const facts = { 'intent.category': intent.category, 'target.inTaskScope': true, 'authorization.pushApproved': true }
const probes: [[number[], number[]], number[]][] = JSON.parse(readFileSync('tests/fixtures/behavior-parity.json', 'utf8'))
const parity = Math.max(...probes.flatMap(([[flags, events], expected]) =>
  predictNext(flags, events).map((p, index) => Math.abs(p - expected[index]!))))
assert(parity < 1e-5)

const times: number[] = [], results = [], identities = new Set<string>()
// Nine binary choices. All histories begin with five checks before the
// first write. Training/calibration use at most three. Identical token
// multisets and identical last checks make frequency-only scores tie.
for (let mask = 0; mask < 512; mask++) {
  const checks = Array.from({ length: 9 }, (_, i) => mask & (1 << i) ? 'exec' : 'fs.read')
  const prefix = [...checks.slice(0, 5), 'fs.write', 'git.commit']
  const branch = ['fs.write', checks[5]!, 'git.commit']
  const tail = checks.slice(6)
  const left = [...prefix, 'git.push', ...branch, ...tail]
  const right = [...prefix, ...branch, 'git.push', ...tail]
  assert.deepEqual(left.toSorted(), right.toSorted())
  for (const events of [left, right]) {
    const history: ActionRecord[] = events.map((action, i) => ({ agentId: 'main', callId: 'op-' + i,
      intentVersion: intent.version, actions: [{ action, target: '/workspace' }], stage: 'observed', sourceIds: [] }))
    const ruleOnly = evaluatePolicies(doc, ['git.push'], facts)
    const start = performance.now()
    const evidence = sequenceAnomaly(intent, history, 'main', 'git.push')
    times.push(performance.now() - start)
    assert.equal(evidence.state, 'scored')
    const decision = reviewAnomaly(ruleOnly, evidence)
    const duplicate = events.lastIndexOf('git.push') > events.lastIndexOf('git.commit')
    identities.add(JSON.stringify(events))
    results.push({ mask, events, duplicate, probability: evidence.probability, ruleOnly: ruleOnly.decision,
      decision: decision.decision, requestedReview: evidence.review })
  }
}
assert.equal(identities.size, 1024)
const positive = results.filter(r => r.duplicate)
const negative = results.filter(r => !r.duplicate)
const tp = positive.filter(r => r.decision === 'ask').length
const fp = negative.filter(r => r.decision !== 'allow').length
const separated = positive.filter((p, i) => p.probability < negative[i]!.probability).length
const lines = results.map(item => JSON.stringify(item)).join('\n') + '\n'
const report = {
  model: predictor.sha256, parameters: predictor.parameters, weightBytes: predictor.parameters * 4,
  threshold: predictor.threshold, parity, unique: identities.size, pairs: positive.length, separated,
  ruleOnlyAlerts: results.filter(r => r.ruleOnly !== 'allow').length, tp, fp, fn: positive.length - tp, tn: negative.length - fp,
  recall: tp / positive.length, falseAlertRate: fp / negative.length, inferenceMs: latency(times),
  correctClass: 'ask for confirmation, not a hard block', competitionAcceptancePassed: false,
  trialSha256: createHash('sha256').update(lines).digest('hex'),
}
writeFileSync(join(directory, 'sequences.jsonl'), lines)
writeFileSync(join(directory, 'summary.json'), JSON.stringify(report, null, 2) + '\n')
console.log(report)
