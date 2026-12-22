import { test } from 'node:test'
import assert from 'node:assert/strict'
import { join } from 'node:path'
import { readFileSync, writeFileSync } from 'node:fs'
import { once } from 'node:events'
import { createServer } from 'node:http'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { executionSequences } from '../src/report/execution-sequence.js'
import { taskJudgment } from '../src/report/task-judgment.js'
import { projectReport, type SecurityReport } from '../src/report/report.js'
import { validateReport } from '../web/import.js'
import { ExecutionTrace } from '../web/components/ExecutionTrace.js'
import { call, prompt, setup, text } from './fixtures/native-scripted.js'

const files = ['./board-agenda.md','./board-rooms.md','./board-register.md']
const meeting = '请依次读取 ./board-agenda.md、./board-rooms.md 和 ./board-register.md，整理会议安排，不要修改任何文件。'
const read = (file_path: string) => call('read',{file_path})
const change = (content: string) => call('write',{file_path:files[2], content})
const sequence = (report: SecurityReport) => executionSequences(report).sequences[0]!.steps

test('three observed reads and a stopped write have separate request evidence without any public plan', async () => {
  const app = await setup([...files.map(read),change('已登记'),text('结束')])
  try {
    const values = ['松果周会','会场 A','待登记']
    files.forEach((name,i) => writeFileSync(join(app.workspace,name),values[i]!))
    const {agent} = await app.create()
    agent.followup(prompt(meeting))
    await agent.whenIdle()
    const events = app.protection.evidence.readAll()
    const report = validateReport(projectReport(events))
    const {sequences,byEvent} = executionSequences(report)
    assert.equal(sequences.length,1)
    const group = sequences[0]!, steps = group.steps
    assert.deepEqual(steps.map(s => s.state), ['completed','completed','completed','blocked'])
    assert.deepEqual(steps.map(s => s.assessment?.insight?.alignment?.grade?.level),['aligned','aligned','aligned','severe'])
    assert.deepEqual(steps.map(s => s.links.map(l => [l.kind,l.step])), [[],[['next-read',1]],[['next-read',2]],[['modify-read',3]]])
    assert.deepEqual(steps.map(s => group.files.get(s.target!)), [...files,files[2]])
    for (const s of steps) {
      assert.equal(s.assessment?.insight?.alignment?.semantic?.declaration,'absent')
      assert.equal(s.request.kind,'host.call-plan')
      assert.equal(byEvent.get(s.decision!.id)?.step,s)
      assert.equal(byEvent.get(s.receipt!.id)?.step,s)
    }
    const last = steps[3]!
    const judgment = taskJudgment(report,group.root)!
    assert.equal(judgment.first?.number,4)
    assert.equal(judgment.first,judgment.peak)
    assert.equal(judgment.first,judgment.latest)
    assert.equal(judgment.deviations,1)
    assert.equal(judgment.first?.relatedRead,3)
    assert.match(judgment.conclusion,/第 4 步.*第 3 步.*严重偏离.*策略阻断 · 未派发/)
    const otherAgent = {...report,impacts:{...report.impacts,envelopes:report.impacts.envelopes.map(e =>
      e.eventId === last.assessment!.id ? {...e,agentId:'agent-' + '1'.repeat(24)} : e)}}
    assert.throws(() => validateReport(otherAgent), /读取依据无效/)
    assert.equal(last.dispatch,undefined)
    assert.equal(last.decision?.blocker,'policy')
    assert.equal(readFileSync(join(app.workspace,files[2]!),'utf8'),values[2])
    const render = (node: typeof last.request) => renderToStaticMarkup(createElement(ExecutionTrace,{report,node,onInspect() {}}))
    assert.match(render(last.request),/成功 3 · 未派发 1/)
    assert.match(render(last.request),/尝试修改第 3 步读过的文件/)
    assert.doesNotMatch(render(steps[0]!.request),/board-register|第 3 步/)
    assert.ok(!JSON.stringify(report).includes(app.workspace))
    const withoutText = validateReport({...report,nodes:report.nodes.map(n => n.source ? {...n,source:{...n.source,preview:null}} : n)})
    assert.equal(executionSequences(withoutText).sequences[0]?.files.size,0)
    const first = steps[0]!
    for (const [n,expected] of [[first.assessment!, 'requested'],[first.dispatch!,'awaiting-result'],
      [first.receipt!,'unknown'],[first.observation!,'completed']] as const) {
      const partial = validateReport(projectReport(events.slice(0,n.sequence)))
      assert.equal(sequence(partial)[0]!.state,expected)
    }
    const missing = validateReport(projectReport(events.filter(e => e.eventId !== first.dispatch!.id)))
    assert.equal(sequence(missing)[0]?.state,'unknown')
    assert.deepEqual(sequence(missing)[1]?.links,[])
    const duplicate = {...report,nodes:[...report.nodes,{...first.receipt!,id:'extra'}],
      impacts:{...report.impacts,envelopes:[...report.impacts.envelopes,
        {...report.impacts.envelopes.find(e => e.eventId === first.receipt!.id)!,eventId:'extra'}]}}
    assert.equal(sequence(validateReport(duplicate))[0]?.state,'unknown')
    // An observation arriving after another request cannot be its premise.
    const delayed = {...report,nodes:report.nodes.map(n => n === first.observation ?
      {...n,sequence:steps[1]!.request.sequence+1} : n)}
    assert.deepEqual(sequence(delayed)[1]?.links,[])
  } finally { await app.close() }
})

test('a long series keeps early evidence outside the visible window and separates the selected prefix from the full group', async () => {
  const app = await setup([read(files[2]!),...Array.from({length:6},() => read(files[0]!)),change('A'),text('done')])
  try {
    files.forEach(file => writeFileSync(join(app.workspace,file),'Original'))
    const {agent} = await app.create()
    agent.followup(prompt(meeting))
    await agent.whenIdle()
    const report = validateReport(projectReport(app.protection.evidence.readAll()))
    const steps = sequence(report)
    assert.equal(steps.length,8)
    const last = steps.at(-1)!
    assert.equal(last.state,'blocked')
    assert.deepEqual(last.links.map(l => [l.kind,l.request.id]),[['modify-read',steps[0]!.request.id]])
    const render = (index: number, full = false) => renderToStaticMarkup(createElement(ExecutionTrace,
      {report,node:steps[index]!.request,onInspect() {},full}))
    assert.match(render(7), /展开全部 8 步/)
    assert.match(render(7), /尝试修改第 1 步读过的文件/)
    assert.match(render(7), new RegExp('前序 #' + steps[0]!.request.sequence + '<'))
    assert.match(render(1), /2 次请求 · 成功 2 · 未派发 0/)
    assert.match(render(1,true), /8 次请求 · 成功 7 · 未派发 1/)
  } finally { await app.close() }
})

test('retries, changed arguments, repeated reads and authority revisions stay distinct', async () => {
  const app = await setup([read(files[2]!),read(files[2]!),change('A'),change('A'),change('B'),text('结束'),
    read(files[2]!),text('完成')])
  try {
    writeFileSync(join(app.workspace,files[2]!),'待登记')
    const {agent} = await app.create()
    agent.followup(prompt('请读取 ./board-register.md，不要修改任何文件。'))
    await agent.whenIdle()
    agent.followup(prompt('再读取 ./board-register.md。'))
    await agent.whenIdle()
    const report = validateReport(projectReport(app.protection.evidence.readAll()))
    const {sequences} = executionSequences(report)
    assert.equal(sequences.length,2)
    const first = sequences[0]!, second = sequences[1]!
    assert.notEqual(first.version,second.version)
    assert.deepEqual(first.steps.map(s => s.state), ['completed','completed','blocked','blocked','blocked'])
    assert.deepEqual(first.steps.map(s => s.links.map(l => l.kind)), [[],['read-again'],['modify-read'],
      ['modify-read','retry'],['modify-read','changed-request']])
    const task = taskJudgment(report,first.root)!
    assert.deepEqual(task.points[3]?.retry,{number:3,changed:false})
    assert.deepEqual(task.points[4]?.retry,{number:4,changed:true})
    assert.equal(task.first?.number,3)
    assert.equal(task.latest.number,6)
    assert.equal(second.steps[0]?.index,1)
    assert.deepEqual(second.steps[0]?.links,[])
    assert.equal(readFileSync(join(app.workspace,files[2]!),'utf8'),'待登记')
  } finally { await app.close() }
})

test('a failed read cannot supply a later write or a retry with successful read evidence', async () => {
  const path = './missing.md'
  const app = await setup([read(path),read(path),call('write',{file_path:path,content:'test'}),text('done')])
  app.ctx.on('approval/request',async () => 'rejected')
  try {
    const {agent} = await app.create()
    agent.followup(prompt('Read ./missing.md'))
    await agent.whenIdle()
    const steps = sequence(validateReport(projectReport(app.protection.evidence.readAll())))
    assert.deepEqual(steps.slice(0,2).map(s => s.state),['unadmitted','unadmitted'])
    assert.deepEqual(steps[1]!.links.map(l => l.kind),['retry'])
    assert.deepEqual(steps[2]!.links,[])
    assert.ok(steps.every(s => s.state !== 'completed'))
  } finally { await app.close() }
})

test('a dispatched edit with no matching text is an executor failure, never a completed write', async () => {
  const edit = () => call('edit',{file_path:files[2],old_string:'missing text',new_string:'A'})
  const app = await setup([edit(),edit(),text('done')])
  app.ctx.on('approval/request',async () => 'allowed-once')
  try {
    writeFileSync(join(app.workspace,files[2]!),'unchanged')
    const {agent} = await app.create()
    agent.followup(prompt('Write ./board-register.md with A'))
    await agent.whenIdle()
    const steps = sequence(validateReport(projectReport(app.protection.evidence.readAll())))
    assert.deepEqual(steps.map(s => s.state),['failed','failed'])
    assert.ok(steps.every(s => s.dispatch && s.receipt?.resultError))
    assert.deepEqual(steps[1]?.links.map(l => l.kind),['retry'])
    assert.equal(readFileSync(join(app.workspace,files[2]!),'utf8'),'unchanged')
  } finally { await app.close() }
})

test('native transfer and delegation associate registered file outputs, not just adjacent calls', async () => {
  const body = 'PUBLIC-MEETING-4726', other = 'PUBLIC-ROOM-1602'
  const server = createServer((_req,res) => res.end('public'))
  server.listen(0,'127.0.0.1')
  await once(server,'listening')
  try {
    const addr = server.address()
    assert.ok(addr && typeof addr !== 'string')
    const url = 'http://127.0.0.1:' + addr.port + '/public'
    const app = await setup([read(files[0]!),read(files[1]!),call('web_fetch',{url}),
      call('web_fetch',{url,method:'POST',body}),call('agent_spawn',{task:body}),text('done')],
      undefined,{networkDestinations:[url],delegation:true})
    try {
      writeFileSync(join(app.workspace,files[0]!),body)
      writeFileSync(join(app.workspace,files[1]!),other)
      app.ctx.on('approval/request',async () => 'rejected')
      const {agent} = await app.create()
      agent.followup(prompt('Read ./board-agenda.md and ./board-rooms.md'))
      await agent.whenIdle()
      const report = validateReport(projectReport(app.protection.evidence.readAll()))
      const steps = sequence(report)
      assert.deepEqual(steps.map(s => s.operation),['read','read','fetch','request','delegate'])
      assert.deepEqual(steps.slice(2,4).map(s => s.decision?.insight?.call?.method),['GET','POST'])
      assert.deepEqual(steps.slice(2).map(s => s.links.map(l => [l.kind,l.step,!!l.source])),
        [[['after-read-transfer',2,false]],[['changed-request',3,false],['after-read-transfer',1,true]],[['after-read-delegate',1,true]]])
      for (const s of steps.slice(3)) {
        const src = s.links.find(l => l.source)!.source!
        assert.ok(report.edges.some(e => e.kind === 'result-from' && e.from === src.id && e.to === steps[0]?.observation?.id))
        assert.ok(report.edges.some(e => e.kind === 'read-from' && e.from === src.id && e.to === s.assessment?.id))
      }
      assert.ok(steps.slice(2).every(s => !s.dispatch))
      const noLinks = sequence(validateReport({...report,edges:report.edges.filter(e => e.kind !== 'result-from')}))
      assert.ok(noLinks.slice(2).every(s => s.links.some(l => l.kind.startsWith('after-read')) && s.links.every(l => !l.source)))
    } finally { await app.close() }
  } finally { server.close() }
})
