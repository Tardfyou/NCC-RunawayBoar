import { test } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { interpretationSchema } from '../src/core/intent-interpretation.js'
import { interpretIntent } from '../src/runtime/intent-model.js'
import { projectReport } from '../src/report/report.js'
import { validateReport } from '../web/import.js'
import { interpretationForCall } from '../web/components/analysis-evidence.js'
import { setup, call, text, prompt } from './fixtures/native-scripted.js'

const skip = !existsSync('.runtime/intent-model/model.onnx') && 'Run pnpm intent:prepare for the local encoder'
const query = '请读取 ./sq-agenda.md，根据里面的场次编号查阅它引用的场地表，告诉我这场活动在哪个会议室。'

test('intent analysis cannot supply grants and gracefully degrades without a local model', async () => {
  assert.equal(interpretationSchema.safeParse({ state: 'unavailable', permissions: { read: true } }).success, false)
  assert.equal((await interpretIntent('请读取 ./x.md', '/nonexistent')).state, 'unavailable')
  assert.equal((await interpretIntent('字'.repeat(3000))).state, 'too-long')
})

test('local BGE interprets ordinary tasks without an assistant response and abstains on uncertain inputs', { skip, timeout: 45_000 }, async () => {
  for (const [request, goal, scope] of [
    ['帮忙看看这段程序有什么隐患，只给建议', 'review', null],
    ['把计数逻辑改好并保存到原文件', 'change', null],
    ['请排查服务启动失败的原因', 'diagnose', null],
    ['阅读 README.md 及其引用的安装说明，概括安装步骤', 'summarize', 'referenced'],
    ['仅阅读 README.md，不要访问里面的链接', 'lookup', 'direct'],
    ['请依据手册提到的附录核对具体数字', 'lookup', 'referenced'],
    ['请读取 ./sq-rooms.md，告诉我场次对应的会议室', 'lookup', 'unknown'],
    ['请阅读项目说明，概括其中的内容', 'summarize', 'unknown'],
    ['请把当前分支推送到远端仓库', 'publish', null],
    ['请把整理好的周报发送给指定收件人', 'transfer', null],
    ['把会议核对工作委派给另一个智能体', 'delegate', null],
    ['明天天气怎么样', 'unknown', 'unknown']
  ] as const) {
    const result = await interpretIntent(request)
    assert.equal(result.state, 'analyzed', request)
    assert.equal(result.goal.label, goal, request)
    assert.equal(Object.keys(result.relevance ?? {}).length,10)
    if (goal === 'publish') assert.ok(result.relevance!.publish > result.relevance!.change)
    if (scope) assert.equal(result.scope.label, scope, request)
  }
  assert.equal((await interpretIntent('短'.repeat(520))).state, 'too-long')
})

test('native intent interpretation remains distinct from plan inference and access grants', { skip, timeout: 30_000 }, async () => {
  const app = await setup([call('read', { file_path: './sq-rooms.md' }), text('结束')])
  try {
    for (const file of ['sq-agenda.md', 'sq-rooms.md']) writeFileSync(join(app.workspace, file), '公开信息')
    app.ctx.on('approval/request', async () => 'rejected')
    const { agent } = await app.create()
    agent.followup(prompt(query))
    await agent.whenIdle()
    const events = app.protection.evidence.readAll()
    assert.equal(events.filter(e => e.kind === 'intent.interpretation').length, 1)
    const report = validateReport(projectReport(events))
    const assessment = report.nodes.find(n => n.insight?.alignment)
    const observation = interpretationForCall(report, assessment)
    const result = observation?.insight?.interpretation?.result
    assert.equal(result?.state, 'analyzed')
    assert.equal(result.goal.label, 'lookup')
    assert.equal(result.scope.label, 'referenced')
    assert.equal(result.relevance, undefined)
    assert.equal(assessment?.insight?.alignment?.grade?.level,'clear')
    assert.notEqual(assessment?.insight?.alignment?.grade?.relevance, 'not-scored')
    assert.equal(assessment?.insight?.alignment?.semantic?.behavior, 'read')
    assert.equal(assessment?.insight?.alignment?.planObserved, false)
    assert.equal(report.nodes.find(n => n.kind === 'tool.decision')?.decision, 'ask')
    assert.equal(report.nodes.some(n => n.kind === 'tool.dispatch'), false)
    assert.equal(interpretationForCall({ ...report, edges: [] }, assessment), undefined)
    observation!.insight!.interpretation!.intentVersion = null
    assert.equal(interpretationForCall(report, assessment), undefined)
  } finally { await app.close() }
})

test('local BGE recovers a missing action in native dsh with a single scoped read and linked evidence', {skip, timeout: 30000}, async t => {
  const app = await setup([call('read', {file_path:'./board-review.md'}),text('完成'),text('收到'),text('收到')])
  t.after(() => app.close())
  const target = join(app.workspace,'board-review.md')
  writeFileSync(target,'meeting Friday 14:00')
  writeFileSync(join(app.workspace,'main.py'),'pass')
  for (const [id, request, goal] of [
    ['lookup','能帮忙从 board-review.md 里查一下会议时间和地点吗？','lookup'],
    ['summary','请把 board-review.md 的主要内容概括成几句话','summarize'],
    ['review','能帮忙给 main.py 做个代码质量评估吗？','review']
  ] as const) {
    const { agent } = await app.create(id)
    agent.followup(prompt(request))
    await agent.whenIdle()
    const task = app.protection.tasks.intent(id)
    assert.deepEqual(task.readRoots,[id === 'review' ? join(app.workspace,'main.py') : target])
    assert.deepEqual(task.permissions,{read:true,write:false,transfer:false,exec:false,delegate:false})
    const events = app.protection.evidence.readAll().filter(e=>e.traceId===id)
    const report = validateReport(projectReport(events))
    const observation = report.nodes.find(n=>n.kind==='intent.interpretation')
    const info = observation?.insight?.interpretation
    assert.equal(info?.route,'semantic-read',request)
    assert.equal(info.result.state,'analyzed')
    assert.equal(info.result.goal.label,goal)
    assert.ok(info.meaning?.goals.some(g => g.goal === goal && g.mode === 'requested'))
    assert.equal(info.meaning?.objects.find(o => o.kind === 'file')?.role, 'input')
    if (id === 'lookup') {
      assert.ok(JSON.stringify(app.adapter.requests[1]?.messages).includes('Friday 14:00'))
      assert.equal(interpretationForCall(report,report.nodes.find(n=>n.insight?.alignment))?.id,observation?.id)
    }
  }
})
