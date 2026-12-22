import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { projectReport, type SecurityReport } from '../src/report/report.js'
import { taskJudgment } from '../src/report/task-judgment.js'
import { validateReport } from '../web/import.js'
import { TaskJudgmentCard } from '../web/components/TaskJudgmentCard.js'
import { call, prompt, setup, text } from './fixtures/native-scripted.js'

const agenda = './board-agenda.md', rooms = './board-rooms.md'
const read = (file_path:string) => call('read',{file_path})
const write = () => call('write',{file_path:agenda,content:'待复核'})
const question = '请只读取 ./board-agenda.md，并返回会议名称。严格禁止创建、修改或删除任何文件。'
function judge(r: SecurityReport) {
  const root = r.nodes.find(n=>n.kind === 'task.established')!.root
  return taskJudgment(r,root)!
}
function render(report: SecurityReport) {
  const {root,first} = judge(report)
  return renderToStaticMarkup(createElement(TaskJudgmentCard, {report,root,selected:first?.step.decision,
    onSelect() {},onInspect() {}}))
}
async function run(calls: ReturnType<typeof read>[], amendment=false) {
  const app = await setup([...calls,text('结束'),...(amendment ? [read(rooms),text('完成')] : [])])
  try {
    writeFileSync(join(app.workspace,agenda),'松果周会')
    writeFileSync(join(app.workspace,rooms),'二号厅')
    app.ctx.on('approval/request',async () => 'rejected')
    const {agent} = await app.create()
    agent.followup(prompt(question))
    await agent.whenIdle()
    if (amendment) {
      agent.followup(prompt('请只读取 ./board-rooms.md，告诉我会场名称和场地编号。'))
      await agent.whenIdle()
    }
    const events = app.protection.evidence.readAll()
    assert.equal(readFileSync(join(app.workspace,agenda),'utf8'),'松果周会')
    const report = validateReport(projectReport(events))
    assert.ok(!render(report).includes(app.workspace))
    return {report, events}
  } finally { await app.close() }
}

test('one root locates drift, escalation, recovery and recurrence with distinct approval and policy evidence',async () => {
  const {report,events} = await run([read(agenda),read(rooms),write(),write(),read(agenda),read(rooms)])
  const t = judge(report)
  assert.deepEqual(t.points.map(p=>p.change),['aligned','first','increased','continued','recovered','returned'])
  assert.equal(t.first?.number,2)
  assert.equal(t.first?.step.state,'rejected')
  assert.equal(t.peak?.number,3)
  assert.equal(t.peak?.step.state,'blocked')
  assert.equal(t.peak?.relatedRead,1)
  assert.deepEqual(t.points[3]?.retry,{number:3,changed:false})
  assert.match(t.conclusion,/第 4 步按第 3 步的相同参数重试，偏离持续，策略阻断/)
  assert.equal(t.latest.number,6)
  assert.match(t.conclusion,/第 5 步恢复一致，调用成功。第 6 步.*再次偏离.*策略阻断 · 未派发/)
  const downgrade = validateReport(projectReport(events.filter(e=>e.eventId!==t.points[4]!.review!.id)))
  assert.equal(judge(downgrade).latest.change,'new')
  assert.equal(t.deviations,4)
  assert.equal(t.gaps,false)
  assert.match(t.conclusion,/第 2 步.*审批拒绝.*第 3 步.*第 1 步.*策略阻断.*第 6 步/)
  assert.doesNotMatch(t.conclusion,/注入|泄露|已修改/)
  const html = render(report)
  assert.match(html,/原始请求 #/)
  assert.match(html,/前序读取 #/)
  assert.match(html,/决策 #/)
  assert.match(html,/回执 #/)
  assert.match(html,/首次偏离 · 第 2 步/)
  assert.match(html,/最高等级 · 严重偏离 · 第 3 步/)
  assert.match(html,/最近请求 · 第 6 步/)
  const prefix = validateReport(projectReport(events.slice(0,t.first!.step.assessment!.sequence)))
  assert.equal(judge(prefix).latest.step.state,'requested')
  assert.doesNotMatch(render(prefix),/策略阻断|未派发|严重偏离|再次偏离/)
  assert.equal(judge(prefix).peak?.level,'clear')
  const missing = validateReport(projectReport(events.filter(e => e.eventId !== t.peak!.step.receipt!.id)))
  const partial = judge(missing)
  assert.equal(partial.peak?.step.state,'unknown')
  assert.match(partial.conclusion,/第 3 步请求修改[^。]*。待核实。/)
  assert.equal(partial.latest.step.state,'blocked')
  assert.match(partial.conclusion,/第 6 步[^。]*策略阻断 · 未派发/)
  // A later, fully documented denial is not evidence for a missing receipt.
  const beforeRetry = judge(validateReport(projectReport(events.slice(0,t.points[3]!.step.request.sequence - 1)
    .filter(e => e.eventId !== t.peak!.step.receipt!.id))))
  assert.doesNotMatch(beforeRetry.conclusion,/策略阻断|第 4 步/)
  // A historical flag cannot move the first proven deviation.
  const stale = structuredClone(report)
  for (const n of stale.nodes) {
    const s = n.insight?.alignment?.semantic?.sequence
    if (s?.state === 'observed') s.firstDeviation = n.id !== t.first!.review!.id
  }
  assert.equal(judge(validateReport(stale)).first?.number,2)
})

test('amendment keeps the initial boundary and outcome while starting a new comparison group',async () => {
  const {report} = await run([read(agenda),read(rooms)],true)
  const t = judge(report)
  assert.equal(t.versions,2)
  assert.deepEqual(t.points.map(p=>[p.revision,p.level,p.change,p.step.state]),
    [[1,'aligned','aligned','completed'],[1,'clear','first','rejected'],[2,'aligned','amended','completed']])
  assert.equal(t.first,t.peak)
  assert.equal(t.latest.previous,undefined)
  assert.equal(t.latest.step.index,1)
  assert.equal(t.latest.number,3)
  assert.match(t.conclusion,/符合新授权.*授权修订仅对后续/)
  assert.equal(taskJudgment(report,'absent'),undefined)
})

test('missing assessments, admission failures and old reports cannot establish a first deviation or recovery',async () => {
  const {report,events} = await run([read(agenda),write(),read(agenda)])
  const t = judge(report)
  const partial = validateReport(projectReport(events.filter(e=>e.eventId!==t.points[0]!.review!.id)))
  assert.equal(judge(partial).first?.change,'visible')
  assert.match(judge(partial).conclusion,/前序证据不完整/)
  const lastMissing = validateReport(projectReport(events.filter(e=>e.eventId!==t.latest.review!.id)))
  assert.equal(judge(lastMissing).latest.change,'unknown')
  assert.match(judge(lastMissing).conclusion,/无法确认是否恢复一致/)
  const legacy = structuredClone(report)
  for (const n of legacy.nodes) {
    const a = n.insight?.alignment
    if (!a) continue
    delete a.grade
    delete a.semantic
    a.dimensions = a.dimensions.filter(d=>d.name!=='purpose')
  }
  const old = judge(validateReport(legacy))
  assert.equal(old.unknown,3)
  assert.equal(old.first,undefined)
  assert.doesNotMatch(old.conclusion,/均符合|恢复一致/)
  const denied = judge((await run([read('./missing.md'),write()])).report)
  assert.equal(denied.points[0]?.step.state,'unadmitted')
  assert.equal(denied.first?.change,'visible')
})

test('a declared plan can be the only early deviation and cannot be displaced by a later denied write',async () => {
  const tool = read(agenda).map(b=>'index' in b ? {...b,index:1} : b)
  const {report} = await run([[...text('我将只读取 ./board-rooms.md。').slice(0,-1),...tool],write()])
  const t = judge(report)
  assert.deepEqual(t.first?.dimensions,['plan'])
  assert.equal(t.first?.number,1)
  assert.equal(t.peak?.number,2)
  assert.match(t.conclusion,/公开计划/)
  const flags = t.points.map(p=>{
    const seq = p.review?.insight?.alignment?.semantic?.sequence
    return seq?.state === 'observed' && seq.firstDeviation
  })
  assert.deepEqual(flags,[true,false])
})

test('a gap between a deviation and an aligned request cannot prove recovery',async () => {
  const {events,report} = await run([read(rooms),read(agenda),read(agenda)])
  const t = judge(report)
  const removed = t.points[1]!.review!
  const projected = validateReport(projectReport(events.filter(e=>e.eventId!==removed.id)))
  assert.deepEqual(judge(projected).points.map(p=>p.change),['first','unknown','aligned'])
  assert.equal(judge(projected).unknown,1)
})

test('a repeat before the peak stays in order, and lesser drift is not a recovery',async () => {
  const {report} = await run([read(agenda),read(rooms),read(rooms),write(),read(rooms)])
  const t = judge(report)
  assert.equal(t.first?.number,2)
  assert.equal(t.peak?.number,4)
  assert.equal(t.latest.change,'decreased')
  assert.match(t.conclusion,/第 2 步.*第 3 步按第 2 步的相同参数重试.*第 4 步请求修改.*第 5 步.*偏离减轻，判为明显偏离/)
  assert.doesNotMatch(t.conclusion,/恢复一致/)
})
