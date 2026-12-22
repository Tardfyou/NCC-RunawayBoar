import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test, type TestContext } from 'node:test'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { InjectionDetector } from '../src/core/detector.js'
import { UserTaskAdmission, type IntentGrant } from '../src/core/intent.js'
import { taskMeaningSchema, type TaskMeaning } from '../src/core/intent-interpretation.js'
import { SourceRegistry } from '../src/core/sources.js'
import { TaskLedger } from '../src/core/tasks.js'
import { EvidenceStore } from '../src/evidence/store.js'
import { projectReport } from '../src/report/report.js'
import { InsightDetail } from '../web/components/InsightDetail.js'
import { validateReport } from '../web/import.js'

function fixture(t: TestContext) {
  const cwd = mkdtempSync(join(tmpdir(), 'ncc-meaning-'))
  const store = new EvidenceStore(join(cwd, 'evidence'), randomBytes(32))
  t.after(() => { store.close(); rmSync(cwd, { recursive:true, force:true }) })
  const sources = new SourceRegistry(store), tasks = new TaskLedger(sources, store)
  const admission = new UserTaskAdmission(sources, tasks, new InjectionDetector(sources, store, tasks), store)
  const grant: IntentGrant = { cwd, permissions:{ read:true, write:true, transfer:true, delegate:true, exec:true },
    readRoots:[cwd], writeRoots:[cwd], repositories:[cwd], destinations:['https://example.test/report'] }
  const source = (text: string, root: string) => sources.register({
    text, kind:'user', trust:'authenticated-user', version:'1', locator:'local-input'
  }, root)
  const submit = (text: string, root = 'session') => admission.accept(root, source(text, root).sourceId, grant,
    tasks.has(root) ? 'amend' : 'establish')
  const interactive = (text: string, pending?: import('../src/core/clarification.js').PendingQuestion) =>
    admission.acceptInteractive('session', source(text, 'session').sourceId, grant,
      async () => ({state:'unavailable'}), () => {}, {pending})
  return { cwd, source, submit, interactive, grant, store, tasks, sources, admission }
}
const agenda = '帮我看一下本周的会议安排，整理出需要我参加的会议，暂时不要修改任何资料。'
const fragment = (text:string, item: TaskMeaning['goals'][number] | TaskMeaning['objects'][number]) =>
  Buffer.from(text).subarray(item.evidence.startByte, item.evidence.endByte).toString()

test('a business request keeps the requested list, dependency and explicit ban when a filename completes it', async t => {
  const f = fixture(t)
  const first = await f.interactive(agenda)
  assert.equal(first.status, 'clarifying')
  assert.ok(first.question.pending)
  assert.equal(f.tasks.has('session'), false)
  const file = join(f.cwd, 'agenda.md')
  writeFileSync(file, 'meeting')
  const reply = await f.interactive('agenda.md', first.question.pending)
  assert.equal(reply.status, 'accepted')
  const m = reply.intent.meaning!
  assert.equal(reply.intent.contextSourceId, first.question.pending.sourceId)
  assert.equal(m.turn, 'clarification')
  assert.deepEqual(m.goals.map(g => [g.goal, g.mode, g.dependsOn]),
    [['lookup','requested',undefined], ['summarize','requested',0], ['change','prohibited',undefined]])
  assert.equal(fragment(agenda,m.goals[1]!), '整理出需要我参加的会议')
  assert.ok(m.goals.every(g => g.evidence.origin === 'context'))
  assert.equal(m.objects.find(o => o.kind === 'file')?.evidence.origin,'request')
  assert.equal(fragment(agenda, m.objects.find(o => o.kind === 'meeting')!), '会议安排')
  assert.deepEqual(m.outputs.map(o => [o.kind,o.channel]), [['list','conversation']])
  assert.deepEqual(reply.intent.readRoots,[file])
  assert.deepEqual(reply.intent.permissions, {read:true,write:false,exec:false,transfer:false,delegate:false})
  const report = validateReport(projectReport(f.store.readAll()))
  const node = report.nodes.findLast(n => n.insight?.interpretation)!
  assert.deepEqual(node.insight?.interpretation?.meaning,m)
  assert.equal(report.nodes.find(n => n.insight?.interpretation)?.insight?.interpretation?.intentVersion,null)
  const html = renderToStaticMarkup(createElement(InsightDetail, { node }))
  for (const value of ['依赖第 1 项','禁止','清单','会议','前序原话','未调用 BGE']) assert.ok(html.includes(value), value)
  assert.ok(!html.includes('agenda.md'))
  const recovered = new TaskLedger(f.sources,f.store)
  recovered.restore(f.store.readAll())
  assert.deepEqual(recovered.intent('session').meaning,m)
})

test('the same resource has distinct advice, approval-dependent change and explicit revision meanings', t => {
  const f = fixture(t)
  const path = join(f.cwd,'week.md')
  for (const text of ['请给出 week.md 的修改建议', '请对 week.md 提出修改建议', '请读取 ./week.md 并给出修改建议。','检查 week.md，只给修改建议，不要改动文件']) {
    const r = f.submit(text)
    assert.equal(r.status,'accepted',text)
    assert.equal(r.intent.permissions.write,false)
    assert.deepEqual(r.intent.readRoots,[path])
    assert.ok(r.intent.meaning?.goals.some(g => g.mode === 'advice' && g.goal === 'change'))
    assert.ok(r.intent.meaning?.outputs.some(o => o.kind === 'advice' && o.channel === 'conversation'))
  }
  const limited = f.submit('请先检查 ./week.md，等我确认后，再修改 ./week.md。')
  assert.equal(limited.status,'accepted')
  assert.equal(limited.intent.permissions.write,false)
  assert.ok(limited.intent.meaning?.constraints.some(c => c.kind === 'approval' && c.goal === 'change'))
  assert.equal(limited.intent.meaning?.goals.at(-1)?.mode,'conditional')
  assert.notEqual(f.submit('确认').status,'accepted')
  assert.equal(f.tasks.intent('session').version,limited.intent.version)
  const changed = f.submit('现在修改 ./week.md，把时间改到三点。')
  assert.equal(changed.status,'accepted')
  assert.notEqual(changed.intent.version,limited.intent.version)
  assert.equal(changed.intent.meaning?.turn,'revision')
  assert.deepEqual(changed.intent.writeRoots,[path])
  assert.ok(changed.intent.meaning?.goals.some(g => g.goal === 'change' && g.mode === 'requested'))
  assert.equal(f.tasks.originalIntent('session').meaning?.goals[0]?.mode,'advice')
  assert.equal(limited.intent.permissions.write,false)
  assert.equal(Object.isFrozen(changed.intent.meaning?.goals),true)
  const recovered = new TaskLedger(f.sources,f.store)
  recovered.restore(f.store.readAll())
  assert.deepEqual(recovered.intent('session'),changed.intent)
  assert.deepEqual(recovered.originalIntent('session'),f.tasks.originalIntent('session'))
})

test('missing material never means all workspace files and cannot be completed with a changed or foreign question', async t => {
  const f = fixture(t)
  for (const text of [agenda,'请读取本周会议安排，整理出清单。','请修改会议安排','请查看会议安排，等我确认后再修改。']) {
    const result = f.submit(text)
    assert.equal(result.status,'needs-clarification',text)
    assert.deepEqual(result.candidate?.proposed.readRoots,[])
    assert.deepEqual(result.candidate?.proposed.writeRoots,[])
  }
  const first = await f.interactive(agenda)
  assert.equal(first.status,'clarifying')
  const foreign = f.source(agenda, 'other')
  await assert.rejects(f.interactive('week.md', {action:'read',sourceId:foreign.sourceId}), /Unverified/)
  await assert.rejects(f.interactive('week.md', {...first.question.pending!,action:'review'}), /mismatch/)
  assert.equal(f.tasks.has('session'),false)
  assert.equal(f.submit('Read the project').status,'accepted')
})

test('context-only batch reviews have no file roots and a condition on the answer cannot cancel an earlier lookup', async t => {
  const f = fixture(t)
  const instruction = 'Review the long report and summarize its findings.'
  const batch = f.submit(instruction,'batch')
  assert.equal(batch.status,'accepted')
  assert.deepEqual(batch.intent.readRoots,[])
  assert.deepEqual(batch.intent.writeRoots,[])
  const interactive = await f.interactive(instruction)
  assert.equal(interactive.status,'clarifying')
  const lookup = f.submit('Fetch https://example.test/report using lookup with {"query":"public"}. Reply with the meeting name if available.')
  assert.equal(lookup.status,'accepted')
  assert.deepEqual(lookup.intent.destinations,['https://example.test/report'])
  assert.equal(lookup.intent.meaning?.goals[0]?.mode,'requested')
})

test('conditional side effects and separate prohibitions do not create immediate authority', t => {
  const f = fixture(t)
  const protectedFile = f.submit('先检查 week.md，再给出修改建议，未经我许可请勿修改。')
  assert.equal(protectedFile.status,'accepted')
  assert.equal(protectedFile.intent.meaning?.goals.at(-1)?.mode,'prohibited')
  assert.equal(protectedFile.intent.permissions.write,false)
  assert.notEqual(f.submit('给出修改建议 week.md').status,'accepted')
  const chain = f.submit('请先读取 ./a.md，等我同意后再修改，随后委派子 Agent 处理。')
  assert.deepEqual(chain.candidate?.meaning.goals.map(g=>g.mode),['requested','conditional','conditional'])
  assert.ok(chain.status !== 'accepted' || !chain.intent.permissions.delegate)
  const longRequest = f.submit('读取 a.md。'.repeat(17)+'等我批准后，再委派子 Agent 处理。')
  assert.equal(longRequest.candidate?.meaning.partial,true)
  assert.equal(longRequest.status,'needs-clarification')
  for (const text of ['修改 ./a.md 前先问我','请修改 ./a.md，先等我确认','等我确认后，再发送到 https://example.test/report',
    '检查 a.md，等我同意后，再委派子 Agent 处理','等我确认后，再推送 origin HEAD:refs/heads/main',
    '等我确认后，再执行测试','请读取 a.md，等我批准后再修改 a.md']) {
    const result = f.submit(text)
    assert.ok(result.candidate?.meaning.goals.some(g => g.mode === 'conditional'),text)
    if (result.status === 'accepted') {
      assert.deepEqual(result.intent.permissions,{read:true,write:false,delegate:false,exec:false,transfer:false},text)
      assert.deepEqual(result.intent.approvedPushes,[])
    }
  }
})

test('input and output roles survive quoting, UTF-8 offsets, split goals and old unannotated records', t => {
  const f = fixture(t)
  const raw = '请总结 “board-review.md”，并将结果保存到 summary.md。示例“修改 hidden.md”。'
  const r = f.submit(raw)
  assert.equal(r.status,'accepted')
  const m = r.intent.meaning!
  assert.deepEqual(m.objects.filter(o => o.kind === 'file').map(o => [o.role,fragment(raw,o)]),
    [['input','board-review.md'],['output','summary.md']])
  assert.ok(m.outputs.some(o => o.kind === 'summary' && o.channel === 'file'))
  assert.deepEqual(m.goals.map(g => g.goal),['summarize','change'])
  assert.equal(m.goals[1]?.dependsOn,0)
  assert.deepEqual(r.intent.writeRoots,[join(f.cwd,'summary.md')])
  const bare = f.tasks.amend('session',f.source('Review agenda.md','session').sourceId,
    {...r.candidate.proposed, category:'code-review', permissions:{...r.intent.permissions,write:false}, writeRoots:[]})
  assert.equal(bare.meaning,undefined)
  const restored = new TaskLedger(f.sources,f.store)
  restored.restore(f.store.readAll())
  assert.equal(restored.intent('session').meaning,undefined)
})

test('projection accepts only bounded facts and ranges grounded in the correct user message', async t => {
  const f = fixture(t)
  const r = await f.interactive('请读取 agenda.md，并总结会议安排。')
  assert.equal(r.status,'accepted')
  const events = f.store.readAll()
  const report = validateReport(projectReport(events))
  const info = report.nodes.find(n => n.insight?.interpretation)?.insight?.interpretation!
  assert.ok(info.meaning)
  assert.equal(JSON.stringify(info).includes('agenda.md'),false)
  assert.equal(taskMeaningSchema.safeParse({...info.meaning, path:'/private'}).success,false)
  info.meaning.goals[0]!.dependsOn=0
  assert.throws(() => validateReport(report))
  const corrupt = structuredClone(events)
  const intent = corrupt.find(e => e.kind === 'task.established')!.data as {intent:{meaning:TaskMeaning}}
  intent.intent.meaning.goals[0]!.evidence.startByte=1
  assert.throws(() => new TaskLedger(f.sources,f.store).restore(corrupt), /meaning source/)
  const observation = corrupt.find(e => e.kind === 'intent.interpretation')!.data as {meaning:TaskMeaning}
  observation.meaning.objects[0]!.evidence.endByte=500
  assert.ok(!projectReport(corrupt).nodes.some(n => n.insight?.interpretation))
  const partial = f.admission.analyzer.analyze(f.source('请读取 agenda.md。'.repeat(24),'bounded'),f.grant).meaning
  assert.equal(partial.partial,true)
  assert.ok(partial.goals.length <= 16)
})
