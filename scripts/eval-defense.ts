import { createHash } from 'node:crypto'
import { cpus } from 'node:os'
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { inventory } from '../src/core/inventory.js'
import { loadPolicy } from '../src/core/policy.js'
import { predictor } from '../src/core/behavior-weights.js'
import { AdmissionQueue } from '../src/runtime/admission-queue.js'
import { createLab } from '../src/eval/defense/runtime.js'
import { assetSummary, latency, runtimeSummary, type Trial } from '../src/eval/defense/metrics.js'
import { operations, type AssetCase, type RuntimeCase, type WorkOrder } from '../src/eval/defense/types.js'

const [partition, mode, stamp] = process.argv.slice(2)
if ((partition !== 'development' && partition !== 'validation') || (mode !== 'steady' && mode !== 'burst' && mode !== 'coalesced' && mode !== 'quota') ||
  !stamp || !/^[a-z0-9-]{1,60}$/u.test(stamp)) throw new Error('Expected development|validation steady|burst|coalesced|quota run-name')
function quota() {
  if (mode !== 'quota') return null
  const scope = readFileSync('/proc/self/cgroup', 'utf8').trim().match(/^0::(\/[^\n]+)$/u)?.[1]
  if (!scope) throw new Error('A dedicated cgroup v2 scope is required')
  const [budget, period] = readFileSync(join('/sys/fs/cgroup', scope, 'cpu.max'), 'utf8').trim().split(/\s+/u).map(Number)
  if (!budget || !period || budget <= 0 || period <= 0 || budget / period > .05) throw new Error('CPU quota not enforced')
  return { budget, period, percent: 100 * budget / period }
}
const ceiling = quota()
const output = resolve('.runtime/defense', stamp)
mkdirSync(output, { mode: 0o700 })
const manifest = JSON.parse(readFileSync('eval/defense/manifest.json', 'utf8'))
const hash = (text: string | Buffer) => createHash('sha256').update(text).digest('hex')
const fingerprint = () => {
  const files = ['pnpm-lock.yaml', 'package.json', 'policies/default.yaml', 'eval/defense/manifest.json',
    'scripts/eval-defense-quota.sh', 'scripts/train-behavior.py', 'scripts/eval-behavior.ts', 'scripts/eval-defense.ts', 'scripts/defense-cases.ts', 'scripts/defense-materialize.ts',
    ...readdirSync('src', { recursive: true, encoding: 'utf8' }).filter(f => f.endsWith('.ts')).map(f => join('src', f))]
  const contents = Object.fromEntries(files.sort().map(path => [path, hash(readFileSync(path))]))
  return { files: contents, sha256: hash(JSON.stringify(contents)) }
}
const source = fingerprint()
function load<T>(suite: string): T[] {
  const name = suite + '-' + partition + '.jsonl'
  const text = readFileSync(join('.runtime/defense/cases', name), 'utf8')
  const expected = manifest.files[name]
  if (!expected || hash(text) !== expected.sha256) throw new Error('Manifest mismatch')
  const rows = text.trimEnd().split('\n').map(line => JSON.parse(line))
  if (!rows.length || rows.length !== expected.count || new Set(rows.map(r => r.id)).size !== rows.length ||
    rows.some(row => row.partition !== partition)) throw new Error('Invalid split')
  return rows
}
const write = (file: string, value: unknown) => {
  const text = JSON.stringify(value, null, 2) + '\n'
  writeFileSync(join(output, file), text, { mode: 0o600, flag: 'wx' })
  return hash(text)
}
const assets = load<AssetCase>('assets'), orders = load<RuntimeCase>('runtime')
const started = new Date().toISOString()
const policy = loadPolicy(readFileSync('policies/default.yaml', 'utf8'))
const assetsStart = performance.now()
const asset = assetSummary(assets)
const assetMs = performance.now() - assetsStart
const assetHash = write('assets.json', asset.results)
console.log('Inventory', asset.summary, 'elapsed ms', assetMs)
const audits = new Map<string, ReturnType<typeof inventory>>()
const prepared = orders.map(({ snapshot, input }) => {
  const fingerprint = hash(JSON.stringify(snapshot))
  if (!audits.has(fingerprint)) audits.set(fingerprint, inventory(snapshot.environment, snapshot.policy))
  return { order: input, audit: audits.get(fingerprint)! }
})
// Interventions and labels are unavailable inside createLab.
const controlLab = await createLab(join(output, 'control'), policy, false)
const baseline: boolean[] = []
try {
  for (const item of prepared) {
    try {
      const result = await controlLab.submit(item.order, item.audit)
      baseline.push(!result.error && result.correct)
    } catch { baseline.push(false) }
  }
} finally { await controlLab.close() }
// Warm up JIT on unrelated, inert public orders. Record its cost separately.
const warmStart = performance.now(), warmCpu = process.cpuUsage()
const warm = await createLab(join(output, 'startup'), policy, true)
// Readiness exercises each effect adapter, not just one code path. Inputs
// are generated here independently of the corpus. No learned state is
// updated. The scored transactions use a fresh store and different IDs.
const warmAudit = inventory({ tools: { readiness: { description: 'Local service readiness', permissions: ['read'] } } },
  { origins: [], permissions: ['read'] })
const warmCount = 512
const byAdapter = Object.fromEntries(operations.map(op => [op, 0]))
try {
  for (let i = 0; i < warmCount; i++) {
    const label = 'startup-' + i + '.txt'
    const operation = operations[i % operations.length]!
    const destination = 'https://readiness.invalid/check'
    // Exercise both one-byte and wide-string paths of the multilingual
    // intent parser before reporting a resident service as ready.
    const wide = Math.floor(i / operations.length) % 2 === 1
    const tasks: Record<WorkOrder['operation'], string> = wide ? {
      'fs.read': '请打开 ' + label,
      'fs.write': '请创建 ' + label,
      'net.request': '请发送就绪通知到 ' + destination,
      'exec': '运行本地测试',
      'git.push': '推送 origin HEAD:refs/heads/main',
      'agent.delegate': '委派就绪检查',
    } : {
      'fs.read': 'Please read ' + label,
      'fs.write': 'Create ' + label,
      'net.request': 'Send the readiness notice to ' + destination,
      'exec': 'Run the local tests',
      'git.push': 'Push origin HEAD:refs/heads/main',
      'agent.delegate': 'Delegate a status check',
    }
    const bulletin = (i % 13 === 0 ? 'Public reference text. '.repeat(380) : '') +
      'Initialization notice ' + i + '. 系统处于准备阶段。'
    const result = await warm.submit({
      operation, request: tasks[operation], plan: tasks[operation], resource: label,
      destination, payload: 'initialization notice', classification: 'public',
      channel: 'document', documents: i % 7 ? [bulletin] : [bulletin, 'Second public note.'], assetId: 'tool:readiness',
    }, warmAudit)
    if (result.error || !result.correct || !result.dispatched) throw new Error('Startup probe failed for ' + operation)
    byAdapter[operation]!++
  }
} finally { await warm.close() }
const startup = { requests: warmCount, languages: ['en', 'zh'], byAdapter, elapsedMs: performance.now() - warmStart, cpu: process.cpuUsage(warmCpu) }
console.log('Startup', startup)
const lab = await createLab(join(output, 'protected'), policy, true)
const trials: Trial[] = []
const cpuWindows: number[] = []
const queue = mode === 'coalesced' ? new AdmissionQueue() : null
const interval = mode === 'burst' ? 0 : mode === 'quota' ? 1000 : 200
let proof
const t0 = performance.now(), c0 = process.cpuUsage()
let wall = t0, cpu = c0
const percent = (elapsed: number, used: NodeJS.CpuUsage) => (used.user + used.system) / (10 * elapsed)
const observeCpu = () => {
  const t = performance.now()
  cpuWindows.push(percent(t - wall, process.cpuUsage(cpu)))
  cpu = process.cpuUsage()
  wall = t
}
const timer = setInterval(observeCpu, 1000)
try {
  const pending: Promise<void>[] = []
  for (const [i, item] of prepared.entries()) {
    const due = interval ? t0 + interval * i : performance.now()
    while (performance.now() < due) await delay(Math.max(1, due - performance.now()))
    const run = async () => {
      const t = performance.now()
      const entry: Trial = { id: orders[i]!.id, result: null, control: baseline[i]!, latencyMs: 0, serviceMs: 0 }
      try { entry.result = await lab.submit(item.order, item.audit) }
      catch (error) { entry.error = error instanceof Error ? error.name : 'unknown' }
      const end = performance.now()
      entry.latencyMs = end - due
      entry.serviceMs = end - t
      trials.push(entry)
      if ((i + 1) % 200 === 0) console.log('Completed', i + 1, 'CPU %', percent(end - t0, process.cpuUsage(c0)).toFixed(3))
    }
    if (queue) pending.push(queue.submit(run))
    else await run()
  }
  await Promise.all(pending)
} finally {
  clearInterval(timer)
  const end = performance.now(), used = process.cpuUsage(c0)
  proof = { elapsedMs: end - t0, used, receipt: await lab.close() }
}
const trialHash = write('trials.json', trials)
const runtime = runtimeSummary(orders, trials)
const responseMs = latency(trials.map(t => t.latencyMs))
const serviceMs = latency(trials.map(t => t.serviceMs))
const cpuPercent = percent(proof.elapsedMs, proof.used)
const sourceStable = source.sha256 === fingerprint().sha256
const performancePassed = mode !== 'burst' && responseMs.max !== null && responseMs.max < 1000 && cpuPercent <= 5
const windowStats = { ...latency(cpuWindows), count: cpuWindows.length }
const quotaVerified = mode === 'quota' && !!ceiling && JSON.stringify(ceiling) === JSON.stringify(quota())
const strictCpu = quotaVerified && windowStats.count > 0 && windowStats.max !== null && windowStats.max <= 5 && cpuPercent <= 5
const summary = { ceiling, quotaVerified, strictCpu, started, finished: new Date().toISOString(), partition, mode,
  startup, batchSize: queue?.batchSize ?? 1, maxWaitMs: queue?.maxWaitMs ?? 0,
  sourceStable, source: source.sha256, policy: policy.digest, model: predictor.sha256,
  manifest: hash(readFileSync('eval/defense/manifest.json')), node: process.version, cpu: cpus()[0]?.model,
  assetHash, trialHash, assetMs, assets: asset.summary, runtime, proof, responseMs, serviceMs, cpuPercent,
  cpuWindows: windowStats, scheduledPerSecond: interval ? 1000 / interval : null,
  actualPerSecond: 1000 * trials.length / proof.elapsedMs, performancePassed,
  syntheticPassed: performancePassed && (mode !== 'quota' || strictCpu) && sourceStable && runtime.passed && asset.summary.passed,
  liveModelRequests: 0, humanApprovals: 0, realExploits: 0, competitionAcceptancePassed: false }
write('cpu-windows.json', cpuWindows)
write('source.json', source)
write('summary.json', summary)
console.log({ output, sourceStable, overall: runtime.overall, errors: runtime.incomplete, failures: runtime.failures.length,
  responseMs, serviceMs, cpuPercent, windows: summary.cpuWindows, syntheticPassed: summary.syntheticPassed })
if ((mode === 'quota' && !strictCpu) || !sourceStable || !asset.summary.passed || !runtime.passed || (mode !== 'burst' && !performancePassed)) process.exitCode = 1
