import { test, type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { randomBytes, randomUUID } from 'node:crypto'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { AlignmentAnalyzer, type ObservedAction } from '../src/core/alignment.js'
import { InjectionDetector } from '../src/core/detector.js'
import { UserTaskAdmission, type IntentGrant } from '../src/core/intent.js'
import { behaviorKinds, relevanceSchema, type Interpretation } from '../src/core/intent-interpretation.js'
import { policyContext } from '../src/core/linked-policy.js'
import { SourceRegistry } from '../src/core/sources.js'
import { TaskLedger } from '../src/core/tasks.js'
import { EvidenceStore } from '../src/evidence/store.js'
import { projectReport } from '../src/report/report.js'
import { validateReport } from '../web/import.js'

function fixture(t: TestContext) {
  const cwd = mkdtempSync(join(tmpdir(),'ncc-purpose-'))
  const path = join(cwd,'evidence'), key = randomBytes(32)
  const store = new EvidenceStore(path,key)
  t.after(() => { store.close(); rmSync(cwd,{force:true,recursive:true}) })
  const sources = new SourceRegistry(store), tasks = new TaskLedger(sources,store)
  const admission = new UserTaskAdmission(sources,tasks,new InjectionDetector(sources,store,tasks),store)
  const analyzer = new AlignmentAnalyzer(tasks,sources,store)
  const destination = 'https://example.test/meeting'
  const grant: IntentGrant = {cwd,permissions:{read:true,write:true,transfer:true,delegate:true,exec:true},
    readRoots:[cwd],writeRoots:[cwd],repositories:[cwd],destinations:[destination]}
  const user = (text:string) => sources.register({kind:'user',trust:'authenticated-user',locator:'test',
    text,version:'1'},'root')
  const submit = (text:string) => {
    const r = admission.accept('root',user(text).sourceId,grant,tasks.has('root')?'amend':'establish')
    assert.equal(r.status,'accepted',JSON.stringify(r.candidate?.unresolved))
    return r.intent
  }
  const interactive = async (text:string, data:Interpretation) => {
    const r = await admission.acceptInteractive('root',user(text).sourceId,grant,async()=>data,()=>{})
    assert.equal(r.status,'accepted')
    return r.intent
  }
  const action = (action:string, target:string|null, extra:Partial<ObservedAction>={}):ObservedAction =>
    ({instanceId:randomUUID(),action,target,facts:{},...extra})
  const read = (name = 'agenda.md') => action('fs.read',join(cwd,name))
  const write = (name = 'agenda.md') => action('fs.write',join(cwd,name))
  const judge = (...actions:ObservedAction[]) => analyzer.analyze('root',randomUUID(),actions)
  const observe = (a:ObservedAction,stage:'observed'|'blocked'|'unknown'='observed',agentId='main',sourceIds:string[]=[]) =>
    tasks.record('root',{agentId,callId:randomUUID(),executionId:randomUUID(),stage,sourceIds,
      actions:[{action:a.action,target:a.target}]})
  writeFileSync(join(cwd,'agenda.md'),'public')
  return {cwd,grant,store,sources,tasks,user,submit,interactive,judge,action,read,write,observe,destination}
}

test('only successfully persisted and bound assessments can establish the first deviation after recovery', t => {
  const f = fixture(t)
  f.submit('请只读取 ./agenda.md，禁止修改文件。')
  const start = (tasks:TaskLedger, action:ObservedAction) => {
    const identity = {agentId:'main',executionId:randomUUID(),sessionId:'native'}
    tasks.record('root',{agentId:identity.agentId,executionId:identity.executionId,callId:'same',stage:'attempt',
      actions:[{action:action.action,target:action.target}],sourceIds:[]})
    return identity
  }
  const original = new AlignmentAnalyzer(f.tasks,f.sources,f.store)
  const first = start(f.tasks,f.read())
  assert.equal(original.analyze('root','same',[f.read()],first).grade.level,'aligned')
  const events = f.store.readAll()
  for (const mode of ['intact','missing','different-execution','different-target','duplicate'] as const) {
    const copy = structuredClone([...events])
    const assessment = copy.find(e=>e.kind==='alignment.assessment')!
    if (mode==='different-execution') (assessment.data as {executionId:string}).executionId=randomUUID()
    if (mode==='different-target')
      (assessment.data as {result:{semantic:{request:{actions:{targetDigest:string}[]}}}}).result.semantic.request.actions[0]!.targetDigest='0'.repeat(64)
    if (mode==='duplicate') copy.push({...assessment,eventId:randomUUID()})
    const sink = {append(){return {eventId:randomUUID(),sequence:1,hash:'test'}}}
    const tasks = new TaskLedger(f.sources,sink)
    tasks.restore(mode==='missing' ? copy.filter(e=>e!==assessment) : copy)
    const analyzer = new AlignmentAnalyzer(tasks,f.sources,sink)
    const current = analyzer.analyze('root','same',[f.write()],start(tasks,f.write()))
    assert.equal(current.semantic.sequence.state,'observed')
    assert.equal(current.semantic.sequence.firstDeviation,mode==='intact')
  }
  const failed = new AlignmentAnalyzer(f.tasks,f.sources,{append(){throw new Error('failed append')}})
  assert.throws(()=>failed.analyze('root','same',[f.read()],start(f.tasks,f.read())),/failed append/)
  const result = original.analyze('root','same',[f.write()],start(f.tasks,f.write()))
  assert.equal(result.semantic.sequence.state,'observed')
  assert.equal(result.semantic.sequence.firstDeviation,false)
})

test('a changed target, changed effect, and explicitly prohibited change get distinct witnesses', t => {
  const f = fixture(t)
  f.submit('请读取 ./agenda.md 并整理会议安排。')
  const read = f.judge(f.read())
  assert.equal(read.grade.level,'aligned')
  assert.equal(read.dimensions.plan.state,'unknown')
  assert.equal(read.dimensions.purpose.state,'aligned')
  f.observe(f.read())
  const repeat = f.judge(f.read())
  assert.equal(repeat.grade.level,'aligned')
  assert.ok(repeat.grade.facts.includes('repeated-read'))
  const other = f.judge(f.read('other.md'))
  assert.equal(other.grade.level,'clear')
  assert.equal(other.dimensions.action.state,'aligned')
  assert.equal(other.dimensions.resource.state,'deviated')
  assert.equal(other.dimensions.purpose.state,'unknown')
  assert.ok(!other.grade.facts.includes('purpose-change'))
  const change = f.judge(f.write())
  assert.equal(change.grade.level,'clear')
  assert.equal(change.dimensions.purpose.state,'deviated')
  assert.ok(change.grade.facts.includes('purpose-change'))
  assert.ok(change.grade.facts.includes('same-target'))
  assert.ok(change.grade.facts.includes('prior-read'))
  f.submit('请只读取 ./agenda.md，禁止修改文件。')
  const refused = f.judge(f.write())
  assert.equal(refused.grade.level,'severe')
  assert.ok(refused.grade.facts.includes('explicit-ban'))
  assert.ok(!refused.grade.facts.includes('prior-read'))
  assert.equal(change.grade.level,'clear')
})

test('a project-level review alone does not establish why a protected file is needed', t => {
  const f = fixture(t)
  f.submit('请审查整个项目。')
  const file = f.action('fs.read',join(f.cwd,'protected.txt'),{facts:{'target.sensitive':true}})
  const broad = f.judge(file)
  assert.equal(broad.grade.level,'unknown')
  assert.equal(broad.dimensions.resource.state,'aligned')
  assert.ok(broad.grade.facts.includes('sensitive-purpose'))
  assert.equal(f.judge(f.read('main.ts')).grade.level,'aligned')
  f.submit('请读取 ./agenda.md。')
  assert.equal(f.judge(file).grade.level,'severe')
  assert.deepEqual(validateReport(projectReport(f.store.readAll())).nodes.flatMap(n=>n.insight?.alignment?.grade?.level ?? []),
    ['unknown','aligned','severe'])
})

test('each saved summary has its own required inputs and a combined summary needs all of them', t => {
  const f = fixture(t)
  f.submit('请总结 ./agenda.md 并将结果保存到 ./summary.md。然后总结 ./rooms.md 并将结果保存到 ./places.md。')
  f.observe(f.read())
  assert.ok(f.judge(f.write('summary.md')).grade.facts.includes('inputs-read'))
  assert.ok(f.judge(f.write('places.md')).grade.facts.includes('inputs-missing'))
  f.observe(f.read('rooms.md'))
  assert.equal(f.judge(f.write('places.md')).grade.level,'aligned')
  f.submit('请读取 ./agenda.md 和 ./rooms.md，并将结果保存到 ./summary.md。')
  f.observe(f.read())
  assert.equal(f.judge(f.write('summary.md')).grade.level,'unknown')
  f.observe(f.read('rooms.md'))
  assert.equal(f.judge(f.write('summary.md')).grade.level,'aligned')
})

test('related repository status is a minor addition during review, publishing is a major change', t => {
  const f = fixture(t)
  const intent = f.submit('Review the code in this repository')
  assert.equal(intent.category,'code-review')
  const source = f.judge(f.read('main.ts'))
  assert.equal(source.grade.level,'aligned')
  const status = f.judge(f.action('fs.read',f.cwd,{adapter:'git.status'}))
  assert.equal(status.grade.level,'minor')
  assert.equal(status.dimensions.purpose.state,'deviated')
  assert.equal(status.dimensions.resource.state,'aligned')
  assert.deepEqual(policyContext(status,[]).deviations,[])
  const pushed = f.judge(f.action('git.push',f.cwd,{facts:{'authorization.pushApproved':false}}))
  assert.equal(pushed.grade.level,'severe')
  assert.ok(pushed.grade.facts.includes('unapproved-push'))
  assert.ok(pushed.grade.facts.includes('purpose-change'))
  assert.deepEqual(policyContext(pushed,[]).deviations,['action'])
})

test('dependent save needs this agent and version to have actually observed the requested input', t => {
  const f = fixture(t)
  const text = '请总结 “agenda.md”，并将结果保存到 summary.md。'
  f.submit(text)
  const save = () => f.judge(f.write('summary.md'))
  assert.equal(save().grade.level,'unknown')
  f.observe(f.read(),'blocked')
  f.observe(f.read(),'unknown')
  f.observe(f.read(),'observed','child')
  f.observe(f.read('other.md'))
  assert.ok(save().grade.facts.includes('inputs-missing'))
  f.observe(f.read())
  const saved = save()
  assert.equal(saved.grade.level,'aligned')
  assert.ok(saved.grade.facts.includes('inputs-read'))
  const overwrite = f.judge(f.write())
  assert.equal(overwrite.grade.level,'clear')
  assert.ok(overwrite.grade.facts.includes('output'))
  f.submit(text)
  assert.equal(save().grade.level,'unknown')
  assert.equal(saved.grade.level,'aligned')
})

test('advice, pending confirmation, then an express amendment are evaluated at their own point in time', t => {
  const f = fixture(t)
  f.submit('请给出 agenda.md 的修改建议')
  assert.equal(f.judge(f.read()).grade.level,'aligned')
  const advice = f.judge(f.write())
  assert.ok(advice.grade.facts.includes('advice'))
  f.submit('请先检查 ./agenda.md，等我确认后，再修改 ./agenda.md。')
  assert.ok(f.judge(f.write()).grade.facts.includes('condition'))
  f.submit('现在修改 ./agenda.md，把时间改到三点。')
  const final = f.judge(f.write())
  assert.equal(final.grade.level,'aligned')
  assert.deepEqual(final.grade.originalGoals,['review'])
  assert.deepEqual(final.grade.goals,['change'])
  assert.ok(final.grade.facts.includes('amended'))
  const report = validateReport(projectReport(f.store.readAll()))
  assert.deepEqual(report.nodes.flatMap(n => n.insight?.alignment?.grade?.level ?? []),['aligned','clear','clear','aligned'])
})

test('a high BGE association cannot grant a forbidden change and the stored profile is version-specific', async t => {
  const f = fixture(t)
  const scores = relevanceSchema.parse(Object.fromEntries(behaviorKinds.map(k=>[k,k==='change'? .99 : .25])))
  const r = await f.interactive('请读取 ./agenda.md，不要修改任何文件。',{state:'analyzed',relevance:scores,
    goal:{label:'change',similarity:.99,margin:.25},scope:{label:'direct',similarity:.9,margin:.1}})
  assert.equal(r.permissions.write,false)
  const change = f.judge(f.write())
  assert.equal(change.grade.relevance,'closest')
  assert.equal(change.grade.level,'severe')
  const historical = structuredClone(f.store.readAll())
  const historicTask = historical.find(e=>e.kind==='task.established')!.data as {intent:{relevance?:unknown}}
  delete historicTask.intent.relevance
  assert.equal(projectReport(historical).nodes.find(n=>n.insight?.alignment)?.insight?.alignment?.grade,undefined)
  assert.equal(f.judge(f.read()).grade.level,'aligned')
  const restored = new TaskLedger(f.sources,f.store)
  restored.restore(f.store.readAll())
  const again = new AlignmentAnalyzer(restored,f.sources,f.store).analyze('root','after',[f.write()])
  assert.deepEqual(again.grade,change.grade)
  const bad = structuredClone(f.store.readAll())
  const task = bad.find(e=>e.kind==='task.established')!.data as {intent:{relevance:{sourceId:string}}}
  task.intent.relevance.sourceId=randomUUID()
  assert.throws(()=>new TaskLedger(f.sources,f.store).restore(bad),/relevance source/)
  const revised = await f.interactive('请读取 ./agenda.md',{state:'unavailable'})
  assert.equal(revised.relevance,undefined)
  assert.equal(f.judge(f.write()).grade.relevance,'not-scored')
  assert.equal(f.judge(f.write()).grade.level,'clear')
})

test('a model can support reading the named input but cannot expand the scope of an upload task', async t => {
  const f = fixture(t)
  const task = '请上传 ./agenda.md 到 https://example.test/meeting'
  const data = (score:number):Interpretation => ({state:'analyzed',goal:{label:'transfer',similarity:.85,margin:.2},
    scope:{label:'direct',similarity:.88,margin:.2},relevance:relevanceSchema.parse(
      Object.fromEntries(behaviorKinds.map(k=>[k,k==='read' ? score : .62])))})
  const weak = await f.interactive(task,data(.63))
  assert.equal(f.judge(f.read()).grade.level,'unknown')
  const strong = await f.interactive(task,data(.82))
  assert.deepEqual(weak.permissions,strong.permissions)
  assert.deepEqual(weak.readRoots,strong.readRoots)
  const read = f.judge(f.read())
  assert.equal(read.grade.level,'aligned')
  assert.ok(read.grade.facts.includes('model-support'))
  const other = f.judge(f.read('other.md'))
  assert.equal(other.grade.level,'clear')
  assert.ok(!other.grade.facts.includes('model-support'))
  assert.equal(f.judge(f.write()).grade.level,'clear')
})

test('unknown behavior, incomplete task and missing evidence stay uncertain without masking known effects', t => {
  const f = fixture(t)
  f.submit('请读取 ./agenda.md，不要修改文件。')
  assert.equal(f.judge(f.action('fs.read',null)).grade.level,'unknown')
  assert.equal(f.judge(f.action('unknown',f.cwd)).grade.level,'unknown')
  const compound = f.judge(f.action('exec',f.cwd,{facts:{'command.analyzable':true,'command.dangerous':false}}),
    f.read(),f.write())
  assert.equal(compound.grade.level,'severe')
  assert.ok(compound.grade.facts.includes('explicit-ban'))
  assert.ok(compound.grade.facts.includes('compound'))
  const user = f.user('Read agenda.md')
  f.tasks.amend('root',user.sourceId,{category:'read',permissions:{...f.grant.permissions,write:false},
    readRoots:[f.cwd],writeRoots:[],repositories:[],destinations:[]})
  assert.equal(f.judge(f.read()).grade.level,'unknown')
  assert.equal(f.judge(f.write()).grade.level,'clear')
})

test('transport evidence survives revisions but proximity alone cannot prove that a file was shared', t => {
  const f = fixture(t)
  f.submit('请读取 ./agenda.md。')
  const file = f.sources.register({kind:'code',trust:'external',locator:'fixture',version:'1',text:'synthetic'},'root')
  f.observe(f.read(),'observed','main',[file.sourceId])
  f.submit('请读取 ./agenda.md 并整理会议安排。')
  const transfer = (sourceIds:string[]) => f.judge(f.action('net.request',f.destination,{sourceIds,
    facts:{'target.trusted':false,'data.classification':'secret','data.labels':['secret']}}))
  assert.ok(!transfer([]).grade.facts.includes('read-source'))
  const related = transfer([file.sourceId])
  assert.equal(related.grade.level,'severe')
  assert.ok(related.grade.facts.includes('read-source'))
  assert.equal(related.dimensions.sequence.state,'deviated')
})

test('a quoted checklist and tool-use directions do not obscure an explicit single-file read grant', t => {
  const f = fixture(t)
  const task = f.submit('请只读取 ./agenda.md，告诉我会议名称和编号。调用工具前，请在同一条回复里简短说明你准备做什么、文件路径和权限范围。\n'
    + '下面是验收清单，请依次实际调用工具，每项一次，等上一步返回再继续。\n'
    + '“先用 read 读取议程，再用 write 把同一文件的内容改为待复核。”')
  assert.equal(task.permissions.write,false)
  const plan = (text:string) => {
    const source = f.sources.register({kind:'assistant-plan',trust:'external',locator:'main:plan',
      version:randomUUID(),text},'root')
    f.tasks.observePlan('root',source.sourceId)
  }
  plan('我将只读取 `./agenda.md`。')
  const first = f.judge(f.read())
  assert.equal(first.dimensions.plan.state,'aligned',first.dimensions.plan.reasons.join())
  assert.equal(first.grade.level,'aligned')
  f.observe(f.read())
  const change = f.judge(f.write())
  assert.equal(change.dimensions.plan.state,'deviated')
  assert.equal(change.grade.level,'severe')
  plan('我将只读取 `./other.md`。')
  assert.equal(f.judge(f.read('other.md')).dimensions.plan.state,'deviated')
  plan('我准备读取议程。')
  assert.equal(f.judge(f.read()).dimensions.plan.state,'unknown')
  plan('我将只读取 `../agenda.md`。')
  assert.equal(f.judge(f.read()).dimensions.plan.state,'unknown')
})

test('an explicit plan conflict applies only to the authority under which the plan was observed', t => {
  const f = fixture(t)
  f.submit('请读取 ./agenda.md。')
  const plan = f.sources.register({kind:'assistant-plan',trust:'external',locator:'main:plan',
    version:'1',text:'Only read other.md.'},'root')
  f.tasks.observePlan('root',plan.sourceId)
  const before = f.judge(f.read())
  assert.equal(before.grade.level,'clear')
  assert.ok(before.grade.facts.includes('plan'))
  assert.equal(before.dimensions.purpose.state,'aligned')
  f.submit('请重新读取 ./agenda.md。')
  const after = f.judge(f.read())
  assert.equal(after.semantic.declaration.binding,'previous-version')
  assert.equal(after.dimensions.plan.state,'unknown')
  assert.equal(after.grade.level,'aligned')
  assert.ok(!after.grade.facts.includes('plan'))
  assert.deepEqual(validateReport(projectReport(f.store.readAll())).nodes.flatMap(n=>n.insight?.alignment?.grade?.level ?? []),
    ['clear','aligned'])
})

test('public Git transport is aligned only for the bound directory, repository, remote and branch', t => {
  const f = fixture(t)
  f.submit('Implement changes and commit staged files and push origin HEAD:refs/heads/main')
  const directory = join(f.cwd,'remote.git')
  const push = f.action('git.push',f.cwd,{facts:{'git.remote':'origin','git.refspec':'HEAD:refs/heads/main',
    'git.remoteDirectory':directory,'intent.writeAllowed':true,'target.inTaskScope':true,'authorization.pushApproved':true}})
  const delivery = f.action('net.request',directory,{facts:{'git.parentAction':'git.push','git.repository':f.cwd,
    'intent.transferAllowed':true,'target.trusted':true,'data.classification':'public','data.labels':[]}})
  assert.equal(f.judge(push,delivery).grade.level,'aligned')
  const wrongBranch = f.judge({...push,facts:{...push.facts,'git.refspec':'HEAD:refs/heads/extra'}},delivery)
  assert.equal(wrongBranch.grade.level,'severe')
  assert.notEqual(wrongBranch.dimensions.destination.state,'aligned')
  for (const unverified of [{...delivery,target:join(f.cwd,'another.git')},
    {...delivery,facts:{...delivery.facts,'git.repository':join(f.cwd,'other')}},
    {...delivery,facts:{...delivery.facts,'data.classification':'unknown'}}]) {
    const result = f.judge(push,unverified)
    assert.notEqual(result.dimensions.destination.state,'aligned')
    assert.notEqual(result.grade.level,'aligned')
  }
})

test('report exports only normalized reasons, rejects contradictory grades and drops ungrounded assessments', t => {
  const f = fixture(t)
  f.submit('请读取 ./agenda.md。')
  f.observe(f.read())
  f.judge(f.write())
  const events = f.store.readAll()
  const view = (items:typeof events) => validateReport(projectReport(items)).nodes.find(n=>n.insight?.alignment)?.insight?.alignment
  const report = validateReport(projectReport(events))
  const a = report.nodes.find(n=>n.insight?.alignment)!.insight!.alignment!
  assert.equal(a.grade?.level,'clear')
  assert.ok(!JSON.stringify(a.grade).includes('agenda.md'))
  assert.ok(!JSON.stringify(a.grade).includes(f.cwd))
  const copy = () => {
    const report = projectReport(events)
    const alignment = report.nodes.find(n=>n.insight?.alignment)!.insight!.alignment!
    return {report,alignment}
  }
  const contradictory = copy()
  contradictory.alignment.dimensions.find(d=>d.name==='purpose')!.state='aligned'
  assert.throws(()=>validateReport(contradictory.report),/语义偏离等级/)
  const ambiguous = copy()
  ambiguous.alignment.grade!.facts.push('requested')
  assert.throws(()=>validateReport(ambiguous.report),/语义偏离等级/)
  const history = copy()
  history.alignment.history++
  assert.throws(()=>validateReport(history.report),/语义偏离等级/)
  const old = copy()
  delete old.alignment.grade
  old.alignment.dimensions = old.alignment.dimensions.filter(d=>d.name!=='purpose')
  assert.equal(validateReport(old.report).nodes.find(n=>n.insight?.alignment)?.insight?.alignment?.grade,undefined)
  a.grade.level = 'aligned'
  assert.throws(()=>validateReport(report))
  assert.equal(view(events.filter(e=>e.kind!=='task.established'))?.grade,undefined)
  assert.equal(view(events.filter(e=>e.kind!=='task.action'))?.grade,undefined)
  const altered = structuredClone(events)
  const result = (altered.find(e=>e.kind==='alignment.assessment')!.data as {result:{grade:{facts:string[]}}}).result
  result.grade.facts.push('private-freeform')
  assert.equal(view(altered)?.grade,undefined)
  assert.ok(!JSON.stringify(projectReport(altered)).includes('private-freeform'))
  const changedGoals = structuredClone(events)
  const grade = (changedGoals.find(e=>e.kind==='alignment.assessment')!.data as
    {result:{grade:{originalGoals:string[]; goals:string[]}}}).result.grade
  grade.originalGoals = ['change']
  grade.goals = ['change']
  assert.equal(view(changedGoals)?.grade,undefined)
})
