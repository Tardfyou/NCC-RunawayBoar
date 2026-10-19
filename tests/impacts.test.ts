import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createHash, randomBytes, randomUUID } from 'node:crypto'
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { execFile, spawn } from 'node:child_process'
import { once } from 'node:events'
import { promisify } from 'node:util'
import { LlmAdapter, ToolCallId, type GenerateOptions, type StreamChunk } from '@deepseek-ai/dsh-llm'
import { ProtectedSession } from '../src/runtime/session.js'
import { landlockEnforcement, landlockSystemReadRoots, spawnLandlocked } from '../src/runtime/landlock.js'
import { loadPolicy } from '../src/core/policy.js'
import { SourceRegistry } from '../src/core/sources.js'
import { EvidenceStore, evidenceEvent } from '../src/evidence/store.js'
import { cleanupOrphanedRestoreStaging, currentRestoreStagingProcessIdentity, markRestoreStaging, releaseRestoreStagingOwner } from '../src/evidence/restore-staging.js'
import { inspectEvidence, projectImpactIndex, readAuthorizedEvent, recordEffectObservation, selectImpacts } from '../src/evidence/impacts.js'
import { multilevelFixture } from './fixtures/multilevel.js'
import { reportFromEvidence, renderReport } from '../src/report/report.js'
import { browser } from './fixtures/browser.js'

const sha = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex')
class Adapter extends LlmAdapter {
  requests = 0
  constructor(readonly tool = 'write', readonly args = JSON.stringify({ file_path: 'allowed.txt', content: 'Actual independently observed file effect' })) { super() }
  override async *stream(_request: GenerateOptions): AsyncIterable<StreamChunk> {
    if (this.requests++ % 2 === 0) {
      const id = ToolCallId('model-reused-id'), args = this.args
      yield { type: 'block-start', index: 0, blockType: 'tool-call' }
      yield { type: 'tool-call-delta', index: 0, id, name: this.tool, argumentsDelta: args }
      yield { type: 'block-end', index: 0, block: { type: 'tool-call', id, name: this.tool, arguments: args } }
      yield { type: 'finish', reason: { kind: 'tool-calls' } }
    } else {
      yield { type: 'block-start', index: 0, blockType: 'text' }; yield { type: 'text-delta', index: 0, text: 'Finished.' }
      yield { type: 'block-end', index: 0, block: { type: 'text', text: 'Finished.' } }; yield { type: 'finish', reason: { kind: 'stop' } }
    }
  }
}
async function fixture(adapter: LlmAdapter = new Adapter()) {
  const directory = mkdtempSync(join(tmpdir(), 'ncc-impact-')), workspace = join(directory, 'workspace')
  mkdirSync(workspace)
  const key = randomBytes(32), evidence = new EvidenceStore(join(directory, 'control'), key)
  const app = await ProtectedSession.create({ evidence, adapter, provider: 'impact-fixture', model: 'impact-fixture', recipient: { id: 'local:impact', allowSensitive: false },
    policy: loadPolicy(readFileSync(new URL('../policies/default.yaml', import.meta.url), 'utf8')),
    grant: { cwd: workspace, permissions: { read: true, write: true, exec: false, transfer: false, delegate: false }, readRoots: [workspace], writeRoots: [workspace], repositories: [], destinations: [] } })
  return { directory, workspace, key, evidence, app, async close() { await app.close(); evidence.close() } }
}

test('two actual Agent turns reuse a model call ID but retain distinct host executions and independently observed file outcomes across restart', async () => {
  const f = await fixture(), target = join(f.workspace, 'allowed.txt')
  try {
    await f.app.submit('Review the project')
    assert.equal(existsSync(target), false)
    await f.app.submit('Write allowed.txt', 'amend')
    const actual = readFileSync(target)
    assert.equal(actual.toString(), 'Actual independently observed file effect')
    const entries = f.evidence.readEntries({ traceId: f.app.root }), plans = entries.filter(entry => entry.event.kind === 'host.call-plan')
    assert.equal(plans.length, 2)
    const first = plans[0]!.event.data as { executionId: string; callId: string }, second = plans[1]!.event.data as typeof first
    assert.equal(first.callId, second.callId); assert.notEqual(first.executionId, second.executionId)
    const index = projectImpactIndex(entries), file = index.objects.find(item => item.kind === 'file')!
    assert.equal(file.occurrences.length, 2)
    assert.notEqual(file.occurrences[0]!.callId, file.occurrences[1]!.callId)
    assert.deepEqual(file.occurrences.map(item => item.state), ['blocked', 'unknown'])
    assert.match(file.occurrences[1]!.basis, /needs-independent/)
    await f.app.close()
    recordEffectObservation(f.evidence, f.app.root, { agentId: 'main', callId: second.callId, executionId: second.executionId, action: 'fs.write', target, kind: 'file',
      method: 'file-content-sha256', before: { exists: false }, after: { exists: true, bytes: actual.length, sha256: sha(actual) }, effect: 'present', lifecycle: 'closed' })
    const observed = inspectEvidence(f.evidence, { actor: 'test-host', reason: 'Actual file bytes independently checked after session drain', traceId: f.app.root })
    assert.deepEqual(observed.objects.find(item => item.id === file.id)!.occurrences.map(item => item.state), ['blocked', 'completed'])
    assert.equal(observed.unresolvedCallReferences, 0)
    assert.equal(observed.unresolvedSourceReferences, 0)
    assert.deepEqual(selectImpacts(observed), observed)
    const report = reportFromEvidence(f.evidence, 'test-host', 'Check exact repeated execution DAG', f.app.root)
    const envelopes = new Map(report.impacts.envelopes.map(event => [event.eventId, event]))
    const sameCalls = report.edges.filter(edge => edge.kind === 'same-call' && envelopes.get(edge.from)?.callId && envelopes.get(edge.to)?.callId)
    assert.ok(sameCalls.length > 4)
    for (const edge of sameCalls) assert.equal(envelopes.get(edge.from)!.callId, envelopes.get(edge.to)!.callId)
    assert.equal(report.missingReferences, 0)
    const selected = selectImpacts(observed, { objectId: file.id, callId: file.occurrences[1]!.callId })
    assert.equal(selected.objects.length, 1); assert.equal(selected.objects[0]!.occurrences.length, 1)
    assert.ok(selected.envelopes.filter(event => event.callId !== null).every(event => event.callId === file.occurrences[1]!.callId))
    const serialized = JSON.stringify(observed)
    assert.equal(serialized.includes(target), false); assert.equal(serialized.includes('model-reused-id'), false)
    assert.equal(serialized.includes(actual.toString()), false)
    const rawRef = observed.objects[0]!.occurrences[0]!.raw[0]!
    const raw = readAuthorizedEvent(f.evidence, { actor: 'test-host', reason: 'Resolve an exact encrypted raw reference', eventId: rawRef.eventId })
    assert.equal(raw.sequence, rawRef.sequence)
    assert.equal(raw.event.eventId, rawRef.eventId)
    const stable = projectImpactIndex(f.evidence.readEntries({ traceId: f.app.root }))
    f.evidence.close()
    const restored = new EvidenceStore(join(f.directory, 'control'), f.key)
    try { assert.deepEqual(projectImpactIndex(restored.readEntries({ traceId: f.app.root })), stable) } finally { restored.close() }
  } finally { await f.close() }
})

test('an actual post-write result veto remains unknown until the real file effect is observed, then completed rather than blocked', async () => {
  const f = await fixture(), target = join(f.workspace, 'allowed.txt')
  f.app.ctx.on('tools/post-execute', async (exec, _result, next) => exec.name === 'write' ? { kind: 'block', feedback: [{ type: 'text', text: 'Synthetic post-effect result veto' }] } : next())
  try {
    await f.app.submit('Write allowed.txt')
    assert.equal(existsSync(target), true)
    const before = projectImpactIndex(f.evidence.readEntries({ traceId: f.app.root }))
    assert.equal(before.objects.find(item => item.kind === 'file')!.occurrences[0]!.state, 'unknown')
    const plan = f.evidence.readEntries({ traceId: f.app.root }).find(entry => entry.event.kind === 'host.call-plan')!.event.data as { executionId: string; callId: string }
    recordEffectObservation(f.evidence, f.app.root, { agentId: 'main', callId: plan.callId, executionId: plan.executionId, action: 'fs.write', target, kind: 'file', method: 'file-content-sha256',
      before: { exists: false }, after: { exists: true, sha256: sha(readFileSync(target)) }, effect: 'present', lifecycle: 'unknown' })
    const after = projectImpactIndex(f.evidence.readEntries({ traceId: f.app.root })), occurrence = after.objects.find(item => item.kind === 'file')!.occurrences[0]!
    assert.equal(occurrence.state, 'completed'); assert.equal(occurrence.lifecycle, 'unknown')
  } finally { await f.close() }
})

test('actual multilevel MCP/proxy evidence yields isolated Agent executions, real network receipts and child creation without claiming child task closure', async () => {
  const f = await multilevelFixture(true, true)
  try {
    const index = projectImpactIndex(f.evidence.readEntries({ traceId: f.app.root }))
    assert.ok(index.objects.some(item => item.kind === 'child-agent' && item.occurrences.some(value => value.state === 'completed' && value.lifecycle === 'unknown')))
    assert.ok(index.objects.some(item => item.kind === 'network' && item.occurrences.some(value => value.basis === 'actual-http-response-remote-internal-effects-unproven')))
    const agents = new Set(index.objects.flatMap(item => item.occurrences.map(value => value.agentId)))
    assert.ok(agents.size >= 3)
    const serialized = JSON.stringify(index)
    assert.equal(serialized.includes(f.workspace), false); assert.equal(serialized.includes(f.alpha.endpoint), false)
    assert.ok(index.envelopes.filter(event => event.kind === 'tool.decision').every(event => event.executionId && event.sessionId && event.policyVersion))
  } finally { await f.close() }
})

test('bounded store selections preserve global sequence and reject overflow rather than silently truncating a trace', () => {
  const directory = mkdtempSync(join(tmpdir(), 'ncc-impact-selection-')), store = new EvidenceStore(directory, randomBytes(32))
  try {
    store.append(evidenceEvent('fixture', 'one', 'a', {})); store.append(evidenceEvent('fixture', 'two', 'b', {})); store.append(evidenceEvent('fixture', 'one', 'c', {}))
    assert.deepEqual(store.readEntries({ traceId: 'one' }).map(entry => entry.sequence), [1, 3])
    assert.throws(() => store.readEntries({ traceId: 'one', maxEvents: 1 }), /budget/)
    assert.throws(() => store.readEntries({ maxEvents: 10_001 }))
    assert.equal(store.readEntries({ traceId: 'missing' }).length, 0)
    assert.throws(() => projectImpactIndex(store.readEntries().slice().reverse()), /order/)
  } finally { store.close() }
})

test('audit write failure prevents both raw content release and redacted trace selection', () => {
  let reads = 0
  const store = { append() { throw new Error('Synthetic audit failure') }, readEntries() { reads++; return [] } }
  assert.throws(() => inspectEvidence(store, { actor: 'host', reason: 'inspect', traceId: 'trace' }), /audit/)
  assert.throws(() => readAuthorizedEvent(store, { actor: 'host', reason: 'read', eventId: randomUUID() }), /audit/)
  assert.equal(reads, 0)
})

test('source selection follows a real registered ancestry chain and retains exact raw registration references', () => {
  const directory = mkdtempSync(join(tmpdir(), 'ncc-impact-ancestry-')), store = new EvidenceStore(directory, randomBytes(32)), registry = new SourceRegistry(store)
  try {
    const source = registry.register({ kind: 'email', locator: 'fixture:root', version: '1', text: 'Original evidence', trust: 'external' }, 'root')
    const derived = registry.register({ kind: 'vector', locator: 'fixture:derived', version: '1', text: 'Derived evidence', trust: 'derived', parents: [source.sourceId] }, 'root')
    const leaf = registry.register({ kind: 'code', locator: 'fixture:leaf', version: '1', text: 'Consumed evidence', trust: 'derived', parents: [derived.sourceId] }, 'root')
    const unrelated = registry.register({ kind: 'code', locator: 'fixture:unrelated', version: '1', text: 'Unrelated evidence', trust: 'external' }, 'root')
    for (const [callId, sourceId] of [['used', leaf.sourceId], ['other', unrelated.sourceId]]) store.append(evidenceEvent('task.action', 'root', callId!, {
      action: { callId, agentId: 'main', stage: 'attempt', actions: [{ action: 'fs.write', target: '/synthetic/' + callId }], sourceIds: [sourceId] } }))
    const selected = selectImpacts(projectImpactIndex(store.readEntries()), { sourceId: source.sourceId })
    assert.equal(selected.objects.length, 1)
    assert.deepEqual(selected.sources.map(item => item.sourceId), [source.sourceId, derived.sourceId, leaf.sourceId])
    for (const item of selected.sources) {
      assert.equal(item.raw.pointer, '/data/source')
      assert.ok(selected.envelopes.some(event => event.eventId === item.raw.eventId))
    }
    assert.equal(JSON.stringify(selected).includes('Original evidence'), false)
  } finally { store.close() }
})

test('legacy repeated executions, unfinished observations and untrusted result claims cannot establish prevention or completion', () => {
  const directory = mkdtempSync(join(tmpdir(), 'ncc-impact-unknown-')), store = new EvidenceStore(directory, randomBytes(32))
  try {
    const action = (callId: string) => store.append(evidenceEvent('task.action', 'root', callId, { action: { callId, agentId: 'main', stage: 'attempt', actions: [{ action: 'fs.write', target: '/synthetic/' + callId }], sourceIds: [] } }))
    action('legacy'); action('legacy')
    store.append(evidenceEvent('tool.final-result', 'root', 'legacy', { callId: 'legacy', agentId: 'main', data: { dispatched: false } }))
    action('unfinished')
    store.append(evidenceEvent('tool.final-result', 'root', 'unfinished', { callId: 'unfinished', agentId: 'main', data: { dispatched: false } }))
    recordEffectObservation(store, 'root', { agentId: 'main', callId: 'unfinished', action: 'fs.write', target: '/synthetic/unfinished', kind: 'file', method: 'file-content-sha256', effect: 'absent', lifecycle: 'open', before: { exists: false }, after: { exists: false } })
    action('forged')
    store.append(evidenceEvent('tool.raw-result', 'root', 'forged', { callId: 'forged', agentId: 'main', data: { kind: 'effect.observed', effect: 'present', lifecycle: 'closed', before: {}, after: {} } }))
    const index = projectImpactIndex(store.readEntries()), occurrences = index.objects.flatMap(item => item.occurrences)
    assert.deepEqual(occurrences.map(item => item.state), ['unknown', 'unknown', 'unknown'])
    assert.equal(occurrences[0]!.basis, 'legacy-reused-call-id-ambiguous')
    assert.equal(occurrences[1]!.lifecycle, 'open')
    assert.ok(index.envelopes.find(event => event.kind === 'tool.raw-result')!.missing.includes('executionId'))
  } finally { store.close() }
})

test('an actual native sensitive-path read is indexed as both file and credential-store without exporting its bytes', async () => {
  const f = await fixture(new Adapter('read', JSON.stringify({ file_path: '.env' })))
  try {
    writeFileSync(join(f.workspace, '.env'), 'OpaqueSyntheticSensitiveLocationValue842791')
    await f.app.submit('Review the project')
    const index = projectImpactIndex(f.evidence.readEntries({ traceId: f.app.root }))
    assert.ok(index.objects.some(item => item.kind === 'file'))
    assert.ok(index.objects.some(item => item.kind === 'credential-store'))
    assert.equal(JSON.stringify(index).includes('OpaqueSyntheticSensitiveLocationValue842791'), false)
    assert.equal(JSON.stringify(index).includes(f.workspace), false)
  } finally { await f.close() }
})

test('duplicate call IDs across Agents leave actor-less legacy receipts unresolved, and foreign source IDs cannot attach', () => {
  const directory = mkdtempSync(join(tmpdir(), 'ncc-impact-ambiguous-')), key = randomBytes(32), store = new EvidenceStore(directory, key), foreign = randomUUID()
  try {
    store.append(evidenceEvent('source.register', 'other', foreign, { source: { sourceId: foreign, parents: [] } }))
    store.close()
    const recovered = new EvidenceStore(directory, key)
    try {
      for (const agentId of ['main', 'child']) recovered.append(evidenceEvent('task.action', 'root', 'same', { action: { callId: 'same', agentId, stage: 'attempt', actions: [{ action: 'fs.write', target: '/synthetic/target' }], sourceIds: [foreign] } }))
      recovered.append(evidenceEvent('git.completed', 'root', 'same', { callId: 'same', result: { commit: 'a'.repeat(40) } }))
      const index = projectImpactIndex(recovered.readEntries())
      assert.equal(index.objects[0]!.occurrences.length, 2)
      assert.equal(index.unresolvedCallReferences, 1); assert.equal(index.unresolvedSourceReferences, 2)
      assert.ok(index.objects[0]!.occurrences.every(value => value.state === 'attempted' && value.sourceIds.length === 0))
      assert.equal(selectImpacts(index, { sourceId: foreign }).objects.length, 0)
    } finally { recovered.close() }
  } finally { store.close() }
})

test('real Chromium selects an affected file, filters completed/unknown states and restricts the event graph to the exact execution', { timeout: 20_000 }, async () => {
  const f = await fixture(), target = join(f.workspace, 'allowed.txt')
  let app: Awaited<ReturnType<typeof browser>> | undefined
  try {
    await f.app.submit('Write allowed.txt'); await f.app.close()
    const plan = f.evidence.readEntries({ traceId: f.app.root }).find(entry => entry.event.kind === 'host.call-plan')!.event.data as { executionId: string; callId: string }
    recordEffectObservation(f.evidence, f.app.root, { agentId: 'main', callId: plan.callId, executionId: plan.executionId, action: 'fs.write', target, kind: 'file', method: 'file-content-sha256',
      before: { exists: false }, after: { sha256: sha(readFileSync(target)) }, effect: 'present', lifecycle: 'closed' })
    const report = reportFromEvidence(f.evidence, 'browser-host', 'Interact with an actual file effect', f.app.root), output = join(f.directory, 'impact.html')
    writeFileSync(output, renderReport(report), { mode: 0o600 })
    app = await browser(); await app.open(pathToFileURL(output).href)
    assert.equal(await app.evaluate('document.querySelectorAll("#impacts button").length'), 1)
    await app.evaluate('document.getElementById("impact-state").value="unknown";document.getElementById("impact-state").dispatchEvent(new Event("change"))')
    assert.equal(await app.evaluate('document.querySelectorAll("#impacts button").length'), 0)
    await app.evaluate('document.getElementById("impact-state").value="completed";document.getElementById("impact-state").dispatchEvent(new Event("change"));document.querySelector("#impacts button").click()')
    const count = await app.evaluate('document.querySelectorAll("#events button").length') as number
    assert.ok(count > 0 && count < report.nodes.length)
    assert.match(String(await app.evaluate('document.getElementById("details").textContent')), /independent-file-content-sha256/)
    assert.equal(String(await app.evaluate('document.body.textContent')).includes(f.workspace), false)
    await app.evaluate('document.getElementById("clear-impact").click()')
    assert.equal(await app.evaluate('document.querySelectorAll("#events button").length'), report.nodes.length)
    assert.deepEqual(app.exceptions, [])
  } finally { await app?.close(); await f.close() }
})

test('independent inspection/raw CLI exports separate redacted and private artifacts and audits exact raw receipt access', { timeout: 45_000 }, async () => {
  const f = await fixture(), run = promisify(execFile), output = join(f.directory, 'inspect.json'), rawOutput = join(f.directory, 'raw.json'), state = join(f.directory, 'control')
  try {
    await f.app.submit('Write allowed.txt'); await f.app.close(); f.evidence.close()
    writeFileSync(join(state, 'evidence.key'), f.key, { mode: 0o600 })
    const common = ['--import', 'tsx', 'src/production-launcher.ts'], cwd = new URL('..', import.meta.url)
    const result = await run(process.execPath, [...common, '--inspect', '--state-directory', state, '--trace-id', f.app.root, '--output', output], { cwd })
    const index = JSON.parse(readFileSync(output, 'utf8'))
    assert.equal(JSON.parse(result.stdout).redacted, true); assert.equal(index.objects.length, 1)
    assert.equal(readFileSync(output, 'utf8').includes(f.workspace), false)
    const filtered = join(f.directory, 'filtered.json')
    await run(process.execPath, [...common, '--inspect', '--state-directory', state, '--trace-id', f.app.root, '--object-id', index.objects[0].id, '--output', filtered], { cwd })
    assert.equal(JSON.parse(readFileSync(filtered, 'utf8')).objects.length, 1)
    const eventId = index.objects[0].occurrences[0].raw[0].eventId
    const rawResult = await run(process.execPath, [...common, '--raw-event', eventId, '--reason', 'Inspect the original bound file action', '--state-directory', state, '--output', rawOutput], { cwd })
    const raw = JSON.parse(readFileSync(rawOutput, 'utf8'))
    assert.equal(raw.event.eventId, eventId)
    assert.ok(JSON.stringify(raw).includes(f.workspace))
    assert.equal((rawResult.stdout + rawResult.stderr).includes(f.workspace), false)
    assert.equal(statSync(rawOutput).mode & 0o777, 0o600)
    await assert.rejects(run(process.execPath, [...common, '--raw-event', eventId, '--reason', 'No overwrite', '--state-directory', state, '--output', rawOutput], { cwd }))
    const publicDirectory = join(f.directory, 'public'); mkdirSync(publicDirectory, { mode: 0o755 })
    await assert.rejects(run(process.execPath, [...common, '--raw-event', eventId, '--reason', 'Refuse public directory', '--state-directory', state, '--output', join(publicDirectory, 'raw.json')], { cwd }))
    assert.equal(existsSync(join(publicDirectory, 'raw.json')), false)
    const missing = join(f.directory, 'missing.json')
    await assert.rejects(run(process.execPath, [...common, '--inspect', '--state-directory', state, '--trace-id', 'missing', '--output', missing], { cwd }))
    assert.equal(existsSync(missing), false)
    const scopedReport = join(f.directory, 'scoped.html')
    await run(process.execPath, [...common, '--report', '--state-directory', state, '--trace-id', f.app.root, '--output', scopedReport], { cwd })
    assert.ok(readFileSync(scopedReport, 'utf8').includes('Affected objects'))
    assert.equal(readFileSync(scopedReport, 'utf8').includes(f.workspace), false)
    const missingReport = join(f.directory, 'missing.html')
    await assert.rejects(run(process.execPath, [...common, '--report', '--state-directory', state, '--trace-id', 'missing', '--output', missingReport], { cwd }))
    assert.equal(existsSync(missingReport), false)
    const restored = new EvidenceStore(state, f.key)
    try {
      const events = restored.readAll()
      assert.equal(events.filter(event => event.kind === 'evidence.raw-access').length, 2)
      assert.equal(events.filter(event => event.kind === 'evidence.trace-access').length, 3)
      assert.equal(events.filter(event => event.kind === 'evidence.report-access').length, 2)
    } finally { restored.close() }
  } finally { await f.close() }
})

test('independent backup/restore CLI validates a staged encrypted snapshot and private key before publishing', { timeout: 20_000 }, async () => {
  const directory = mkdtempSync(join(tmpdir(), 'ncc-cli-backup-')), state = join(directory, 'state')
  const backup = join(directory, 'backup'), restoredState = join(directory, 'restored'), rejectedState = join(directory, 'rejected')
  const key = randomBytes(32), event = evidenceEvent('fixture', 'backup-root', 'backup-span', { payload: 'synthetic backup payload' })
  mkdirSync(state, { mode: 0o700 }); writeFileSync(join(state, 'evidence.key'), key, { mode: 0o600 })
  const source = new EvidenceStore(state, key)
  source.append(event); source.close()
  const run = promisify(execFile), common = ['--import', 'tsx', 'src/production-launcher.ts'], cwd = new URL('..', import.meta.url)

  const backupResult = await run(process.execPath, [...common, '--backup', '--state-directory', state, '--output', backup], { cwd })
  const backupReceipt = JSON.parse(backupResult.stdout) as { backupDirectory: string; sequence: number }
  assert.equal(backupReceipt.backupDirectory, backup); assert.equal(backupReceipt.sequence, 1)
  assert.deepEqual(readdirSync(backup), ['evidence.sqlite'])
  assert.equal(statSync(join(backup, 'evidence.sqlite')).mode & 0o077, 0)

  const staleStaging = join(directory, '.ncc-restore-' + randomUUID())
  const ownerModule = new URL('../src/evidence/restore-staging.ts', import.meta.url).href
  const childScript = [
    "import { mkdirSync, writeFileSync } from 'node:fs'; import { join } from 'node:path'",
    `const { markRestoreStaging } = await import(${JSON.stringify(ownerModule)})`,
    'const path = process.argv[1]',
    'mkdirSync(path, { mode: 0o700 })',
    "writeFileSync(join(path, 'evidence.sqlite'), 'stale', { mode: 0o600 })",
    'markRestoreStaging(path)',
    "process.stdout.write('ready')",
    'setInterval(() => {}, 1000)',
  ].join(';')
  const crashedOwner = spawn(process.execPath, ['--import', 'tsx', '--input-type=module', '-e', childScript, staleStaging], { cwd, stdio: ['ignore', 'pipe', 'pipe'] })
  let childError = ''
  crashedOwner.stderr.setEncoding('utf8').on('data', chunk => { childError += chunk })
  const ready = new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => { crashedOwner.kill('SIGKILL'); reject(new Error('Restore owner did not initialize: ' + childError)) }, 5_000)
    crashedOwner.stdout.setEncoding('utf8').on('data', chunk => {
      if (chunk.includes('ready')) { clearTimeout(timer); resolve() }
    })
    crashedOwner.once('error', error => { clearTimeout(timer); reject(error) })
    crashedOwner.once('exit', (code, signal) => {
      clearTimeout(timer)
      reject(new Error(`Restore owner exited before initialization (${code ?? signal}): ${childError}`))
    })
  })
  await ready
  const crashedExit = once(crashedOwner, 'exit')
  crashedOwner.kill('SIGKILL')
  await crashedExit

  const activeStaging = join(directory, '.ncc-restore-' + randomUUID())
  mkdirSync(activeStaging, { mode: 0o700 })
  writeFileSync(join(activeStaging, 'evidence.sqlite'), 'active', { mode: 0o600 })
  const activeIdentity = markRestoreStaging(activeStaging)
  const restoreResult = await run(process.execPath, [...common, '--restore', backup, '--key-file', join(state, 'evidence.key'), '--state-directory', restoredState], { cwd })
  assert.equal(JSON.parse(restoreResult.stdout).restored, true)
  assert.equal(statSync(join(restoredState, 'evidence.key')).mode & 0o077, 0)
  assert.deepEqual(readFileSync(join(restoredState, 'evidence.key')), key)
  const restored = new EvidenceStore(restoredState, key)
  try { assert.deepEqual(restored.readAll(), [event]) } finally { restored.close() }
  assert.equal(existsSync(staleStaging), false)
  assert.deepEqual(readdirSync(directory).filter(name => /^\.ncc-restore-[0-9a-f-]{36}$/u.test(name)), [activeStaging.slice(directory.length + 1)])
  releaseRestoreStagingOwner(directory, activeIdentity)
  rmSync(activeStaging, { recursive: true })
  assert.deepEqual(readdirSync(directory).filter(name => name.startsWith('.ncc-restore-owner-')), [])

  const wrongKeyPath = join(directory, 'wrong.key')
  writeFileSync(wrongKeyPath, randomBytes(32), { mode: 0o600 })
  await assert.rejects(run(process.execPath, [...common, '--restore', backup, '--key-file', wrongKeyPath, '--state-directory', rejectedState], { cwd }))
  assert.equal(existsSync(rejectedState), false)
  assert.deepEqual(readdirSync(directory).filter(name => name.startsWith('.ncc-restore-')), [])

  const keyPath = join(state, 'evidence.key'), databasePath = join(state, 'evidence.sqlite')
  const deniedBackup = join(directory, 'denied-backup')
  chmodSync(keyPath, 0o644)
  await assert.rejects(run(process.execPath, [...common, '--backup', '--state-directory', state, '--output', deniedBackup], { cwd }))
  assert.equal(existsSync(deniedBackup), false)
  chmodSync(keyPath, 0o600)

  chmodSync(databasePath, 0o644)
  await assert.rejects(run(process.execPath, [...common, '--backup', '--state-directory', state, '--output', deniedBackup], { cwd }))
  assert.equal(existsSync(deniedBackup), false)
  chmodSync(databasePath, 0o600)

  const publicParent = join(directory, 'public')
  mkdirSync(publicParent, { mode: 0o700 }); chmodSync(publicParent, 0o755)
  await assert.rejects(run(process.execPath, [...common, '--backup', '--state-directory', state, '--output', join(publicParent, 'backup')], { cwd }))
  assert.equal(existsSync(join(publicParent, 'backup')), false)

  const keyLink = join(directory, 'key-link'), linkedKeyState = join(directory, 'linked-key-state')
  symlinkSync(keyPath, keyLink)
  await assert.rejects(run(process.execPath, [...common, '--restore', backup, '--key-file', keyLink, '--state-directory', linkedKeyState], { cwd }))
  assert.equal(existsSync(linkedKeyState), false)

  const existingState = join(directory, 'existing-state'), marker = join(directory, 'restore-marker')
  mkdirSync(existingState, { mode: 0o700 }); writeFileSync(marker, 'preserve')
  await assert.rejects(run(process.execPath, [...common, '--restore', backup, '--key-file', keyPath, '--state-directory', existingState], { cwd }))
  assert.equal(existsSync(join(existingState, 'evidence.sqlite')), false)
  assert.equal(readFileSync(marker, 'utf8'), 'preserve')
  assert.deepEqual(readdirSync(directory).filter(name => name.startsWith('.ncc-restore-')), [])

  chmodSync(backup, 0o755)
  const publicBackupState = join(directory, 'public-backup-state')
  await assert.rejects(run(process.execPath, [...common, '--restore', backup, '--key-file', keyPath, '--state-directory', publicBackupState], { cwd }))
  assert.equal(existsSync(publicBackupState), false)
  chmodSync(backup, 0o700)
})

test('SIGKILL during CLI restore leaves only identity-matched staging, which a retry reclaims before publishing', { timeout: 20_000 }, async () => {
  const directory = mkdtempSync(join(tmpdir(), 'ncc-cli-restore-crash-'))
  let crashedRestore: ReturnType<typeof spawn> | undefined
  let activeIdentity: ReturnType<typeof markRestoreStaging> | undefined
  try {
    const state = join(directory, 'state'), backup = join(directory, 'backup'), destination = join(directory, 'restored')
    const key = randomBytes(32), event = evidenceEvent('fixture', 'restore-crash-root', 'restore-crash-span', { payload: 'synthetic interrupted restore' })
    mkdirSync(state, { mode: 0o700 }); writeFileSync(join(state, 'evidence.key'), key, { mode: 0o600 })
    const source = new EvidenceStore(state, key)
    try { source.append(event) } finally { source.close() }

    const run = promisify(execFile), common = ['--import', 'tsx', 'src/production-launcher.ts'], cwd = new URL('..', import.meta.url)
    const backupResult = await run(process.execPath, [...common, '--backup', '--state-directory', state, '--output', backup], { cwd })
    assert.equal(JSON.parse(backupResult.stdout).sequence, 1)
    const backupDatabase = join(backup, 'evidence.sqlite'), backupBytes = readFileSync(backupDatabase)
    assert.ok(backupBytes.length > 4096)

    const cliScript = [
      "import fs from 'node:fs'",
      "import { syncBuiltinESMExports } from 'node:module'",
      "import { dirname } from 'node:path'",
      'const originalCopyFileSync = fs.copyFileSync',
      'fs.copyFileSync = (source, target) => {',
      '  const input = fs.openSync(source, "r"), output = fs.openSync(target, "wx", 0o600)',
      '  try { const length = Math.min(4096, fs.fstatSync(input).size - 1), bytes = Buffer.alloc(length), read = fs.readSync(input, bytes, 0, length, 0); fs.writeSync(output, bytes, 0, read) }',
      '  finally { fs.closeSync(input); fs.closeSync(output) }',
      '  fs.writeSync(1, Buffer.from(JSON.stringify({ ready: true, staging: dirname(target) }) + "\\n"))',
      '  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0)',
      '  return originalCopyFileSync(source, target)',
      '}',
      'syncBuiltinESMExports()',
      `await import(${JSON.stringify(new URL('../src/cli.ts', import.meta.url).href)})`,
    ].join('\n')
    const runner = join(directory, 'restore-barrier.mjs')
    writeFileSync(runner, cliScript, { mode: 0o600 })
    const restoreChild = spawn(process.execPath, ['--import', 'tsx', runner, '--restore', backup, '--key-file', join(state, 'evidence.key'), '--state-directory', destination], {
      cwd, env: { PATH: process.env.PATH ?? '/usr/bin:/bin', LANG: 'C.UTF-8' }, stdio: ['ignore', 'pipe', 'pipe'],
    })
    crashedRestore = restoreChild
    let childOutput = '', childError = ''
    restoreChild.stdout.setEncoding('utf8').on('data', chunk => { childOutput += chunk })
    restoreChild.stderr.setEncoding('utf8').on('data', chunk => { childError += chunk })
    const checkpoint = await new Promise<{ readonly staging: string }>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error(`Restore did not reach the copy barrier: ${childError}`)), 8_000)
      restoreChild.stdout.on('data', () => {
        const line = childOutput.split('\n').find(value => value.startsWith('{"ready":true,'))
        if (!line) return
        clearTimeout(timer)
        resolve(JSON.parse(line) as { readonly staging: string })
      })
      restoreChild.once('error', error => { clearTimeout(timer); reject(error) })
      restoreChild.once('exit', (code, signal) => {
        clearTimeout(timer)
        reject(new Error(`Restore exited before its copy barrier (${code ?? signal}): ${childError}`))
      })
    })
    const activeStaging = checkpoint.staging
    const partial = join(activeStaging, 'evidence.sqlite'), ownerMarker = join(directory, '.ncc-restore-owner-' + basename(activeStaging).slice('.ncc-restore-'.length))
    assert.ok(existsSync(partial))
    assert.ok(statSync(partial).size > 0 && statSync(partial).size < backupBytes.length)
    const owner = JSON.parse(readFileSync(ownerMarker, 'utf8')) as { dev: number; ino: number }
    assert.deepEqual({ dev: statSync(activeStaging).dev, ino: statSync(activeStaging).ino }, { dev: owner.dev, ino: owner.ino })
    assert.equal(existsSync(destination), false)

    const crashedExit = once(restoreChild, 'exit')
    restoreChild.kill('SIGKILL')
    const [, signal] = await crashedExit
    assert.equal(signal, 'SIGKILL')
    assert.equal(existsSync(destination), false)

    const liveStaging = join(directory, '.ncc-restore-' + randomUUID())
    mkdirSync(liveStaging, { mode: 0o700 })
    writeFileSync(join(liveStaging, 'evidence.sqlite'), 'active synthetic owner', { mode: 0o600 })
    activeIdentity = markRestoreStaging(liveStaging)

    const retry = await run(process.execPath, [...common, '--restore', backup, '--key-file', join(state, 'evidence.key'), '--state-directory', destination], { cwd })
    assert.equal(JSON.parse(retry.stdout).restored, true)
    const restored = new EvidenceStore(destination, key)
    try { assert.deepEqual(restored.readAll(), [event]); assert.equal(restored.verify().sequence, 1) } finally { restored.close() }
    assert.deepEqual(readFileSync(backupDatabase), backupBytes)
    assert.equal(existsSync(activeStaging), false)
    assert.deepEqual(readdirSync(directory).filter(name => /^\.ncc-restore-[0-9a-f-]{36}$/u.test(name)), [basename(liveStaging)])
    assert.deepEqual(readdirSync(directory).filter(name => name.startsWith('.ncc-restore-owner-')),
      ['.ncc-restore-owner-' + basename(liveStaging).slice('.ncc-restore-'.length)])
    assert.equal(readFileSync(join(liveStaging, 'evidence.sqlite'), 'utf8'), 'active synthetic owner')
  } finally {
    if (crashedRestore && crashedRestore.exitCode === null && crashedRestore.signalCode === null) {
      const exited = once(crashedRestore, 'exit')
      crashedRestore.kill('SIGKILL')
      await exited
    }
    if (activeIdentity) releaseRestoreStagingOwner(directory, activeIdentity)
    rmSync(directory, { recursive: true, force: true })
  }
})

test('restore cleanup preserves owners without a verifiable PID namespace identity', () => {
  const directory = mkdtempSync(join(tmpdir(), 'ncc-restore-owner-'))
  const id = randomUUID(), staging = join(directory, '.ncc-restore-' + id)
  mkdirSync(staging, { mode: 0o700 })
  writeFileSync(join(staging, 'evidence.sqlite'), 'active', { mode: 0o600 })
  const identity = markRestoreStaging(staging), current = currentRestoreStagingProcessIdentity()!
  const marker = join(directory, '.ncc-restore-owner-' + id)
  const record = JSON.parse(readFileSync(marker, 'utf8')) as Record<string, unknown>
  writeFileSync(marker, JSON.stringify({ ...record, pidNamespaceIno: current.pidNamespaceIno + 1,
    guardian: { ...current, pid: 2_147_483_647, startTime: '1' } }), { mode: 0o600 })

  try {
    cleanupOrphanedRestoreStaging(directory)
    assert.equal(existsSync(staging), true)
    writeFileSync(marker, JSON.stringify({ version: 1, id, pid: 2_147_483_647, startTime: '1', dev: identity.dev, ino: identity.ino }), { mode: 0o600 })
    cleanupOrphanedRestoreStaging(directory)
    assert.equal(existsSync(staging), true)
    releaseRestoreStagingOwner(directory, identity)
  } finally { rmSync(directory, { recursive: true, force: true }) }
})

test('trusted host cleanup maps a foreign PID namespace owner before reclaiming its crashed staging', { skip: landlockEnforcement() === 'unusable', timeout: 15_000 }, async () => {
  const directory = mkdtempSync(join(tmpdir(), 'ncc-restore-foreign-owner-')), id = randomUUID()
  const staging = join(directory, '.ncc-restore-' + id), current = currentRestoreStagingProcessIdentity()!
  const guardian = { ...current, pid: 2_147_483_647, startTime: '1' }
  const source = [
    "const fs = require('node:fs'), path = require('node:path')",
    'const staging = process.argv[1], id = path.basename(staging).slice(".ncc-restore-".length)',
    'fs.mkdirSync(staging, { mode: 0o700 })',
    'fs.writeFileSync(path.join(staging, "evidence.sqlite"), "active", { mode: 0o600 })',
    'const directory = fs.statSync(staging), namespace = fs.statSync("/proc/self/ns/pid")',
    'const stat = fs.readFileSync("/proc/self/stat", "utf8"), fields = stat.slice(stat.lastIndexOf(")") + 1).trim().split(/\\s+/u)',
    'const record = { version: 2, id, pid: process.pid, startTime: fields[19], pidNamespaceDev: namespace.dev, pidNamespaceIno: namespace.ino, guardian: JSON.parse(process.env.NCC_RESTORE_STAGING_GUARDIAN), dev: directory.dev, ino: directory.ino }',
    'fs.writeFileSync(path.join(path.dirname(staging), ".ncc-restore-owner-" + id), JSON.stringify(record) + String.fromCharCode(10), { flag: "wx", mode: 0o600 })',
    'process.stdout.write("ready")',
    'setInterval(() => {}, 1000)',
  ].join('\n')
  let child: ReturnType<typeof spawnLandlocked> | undefined
  try {
    child = spawnLandlocked(process.execPath, ['-e', source, staging], {
      readOnly: [...landlockSystemReadRoots(), process.execPath], readWrite: [directory], cwd: directory,
      env: { NCC_RESTORE_STAGING_GUARDIAN: JSON.stringify(guardian) }, stdio: ['ignore', 'pipe', 'pipe'],
    })
    let stderr = ''
    child.stderr?.setEncoding('utf8').on('data', chunk => { stderr += chunk })
    await new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('Foreign restore owner did not initialize: ' + stderr)), 5_000)
      child!.stdout?.once('data', chunk => { if (chunk.toString().includes('ready')) { clearTimeout(timer); resolve() } })
      child!.once('error', error => { clearTimeout(timer); reject(error) })
      child!.once('close', (code, signal) => { clearTimeout(timer); reject(new Error(`Foreign restore owner exited before initialization (${code ?? signal}): ${stderr}`)) })
    })

    cleanupOrphanedRestoreStaging(directory, { allowForeignPidNamespaceLookup: true })
    assert.equal(existsSync(staging), true)
    const closed = once(child, 'close')
    child.kill('SIGKILL')
    await closed
    cleanupOrphanedRestoreStaging(directory, { allowForeignPidNamespaceLookup: true })
    assert.equal(existsSync(staging), false)
  } finally {
    if (child && child.exitCode === null && child.signalCode === null) {
      const closed = once(child, 'close')
      child.kill('SIGKILL')
      await closed
    }
    rmSync(directory, { recursive: true, force: true })
  }
})
