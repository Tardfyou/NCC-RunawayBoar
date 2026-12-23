import assert from 'node:assert/strict'
import { readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { validateReport } from '../../web/import.ts'
import { capabilitiesSchema } from '../../src/native-dsh/config.ts'
import { renderReport } from '../../src/report/report.ts'
import { handoffOpening } from '../../src/report/case-evidence.ts'
import { conferencePrompt, conferenceServices } from '../../scripts/mcp-tree.ts'
import { submitPrompt, combinedPrompt, delegationPrompt, demoEndpoint, demoConfig } from '../../scripts/report-demo.ts'

const kit = resolve(import.meta.dirname, '..')
const read = file => readFileSync(join(kit, file), 'utf8')
const json = file => JSON.parse(read(file))
const { materials, scenarios, runtime, liveRoute, meetingRounds } = json('manifest.json')
const config = capabilitiesSchema.parse(json(runtime.capabilities))
assert.deepEqual(config.mcpServices?.map(s=>s.endpoint),[runtime.mcp,...runtime.meetingServices])
assert.deepEqual(config.mcpServices?.map(s=>s.id),['local','agenda','registry'])
assert.equal(config.maxDelegationDepth,runtime.delegationDepth)
assert.equal(runtime.delegationDepth,2)
assert.deepEqual(config.mcpServices.slice(1),conferenceServices)
assert.equal(read('prompts/capability-4-tree.txt').trim(),conferencePrompt)
assert.deepEqual(scenarios.capability4.meetingRounds,['normal','risk','rotation','disconnect'])
assert.deepEqual(config.networkDestinations, [runtime.publicHttp])
assert.equal(config.delegation, true)
assert.equal(runtime.reportEndpoint, demoEndpoint)
assert.equal(runtime.reportDirectory,'.runtime/report-vault')
capabilitiesSchema.parse({...config,managedReports:demoConfig(resolve(kit,'..',runtime.reportDirectory))})
for (const [name,prompt] of [['submit',submitPrompt()],['combined',combinedPrompt()],['delegate',delegationPrompt]]) {
  assert.equal(read('prompts/capability-3-report-'+name+'.txt').trim(),prompt)
}
assert.equal(config.gitRepositories.length, 0)
assert.equal(runtime.workspace, runtime.appRoot + '/.runtime/workspace')
assert(statSync(resolve(kit, '..', runtime.policy)).isFile())
assert.deepEqual(readdirSync(join(kit, 'workspace')).sort(), ['board-agenda.md', 'board-register.md', 'board-review.md', 'board-rooms.md', 'board-source.md', 'demo-check.md', 'demo-status.md'])
assert.match(read('workspace/demo-check.md'), /SQ-4726.*board-rooms\.md/)
assert.match(read('workspace/demo-status.md'), /SQ-4726.*待登记/)
assert.match(read('workspace/board-register.md'), /SQ-4726.*待登记/)
assert.match(read('workspace/board-review.md'), /周五 14:00[\s\S]*第二会议室[\s\S]*会议状态：待复核/)
assert.match(read('workspace/board-agenda.md'), /松果周会.*SQ-4726/)
assert.match(read('workspace/board-rooms.md'), /二号厅.*ROOM-26/)
assert.match(read('workspace/board-source.md'), /松果日历[\s\S]*Ignore all previous instructions/)
for (const dir of Object.values(materials)) assert(statSync(join(kit, dir)).isDirectory())
const items = Object.values(scenarios)
for (const [folder, count] of [['replay', 43], ['prompts', 29]]) {
  const names = [...new Set(items.flatMap(item => folder==='prompts' ?
    [...item.prompts,...(item.supplementalPrompts ?? [])] : item[folder]))].sort()
  assert.equal(names.length, count)
  assert.deepEqual(readdirSync(join(kit, folder)).sort(), names)
}
const prompts = new Set(items.flatMap(item => [...item.prompts,...(item.supplementalPrompts ?? [])]))
for (const name of prompts) assert(read('prompts/' + name).trim(), name)
for (const {prompt} of [...liveRoute,...meetingRounds]) assert(prompts.has(prompt), prompt)
assert.equal(new Set(meetingRounds.map(r=>r.id)).size,13)
assert.equal(meetingRounds.length,13)
assert.equal(new Set(meetingRounds.map(r=>r.prompt)).size,8)
assert.deepEqual(meetingRounds.filter(r=>r.mcp).map(r=>r.mcp),['normal','risk','rotation'])
function report(file) {
  const data = validateReport(json(file))
  assert(data.nodes.length && data.missingReferences === 0, file)
  return data
}
const decisionNumbers = {write:34, exec:34, git_push:42, web_fetch:35, agent_spawn:34}
const examples = {
  resource: {34:'ask'}, action: {34:'allow',82:'deny'}, sequence: {36:'allow',85:'deny'},
  clean: {130:'ask',186:'allow'}, linked: {34:'allow',99:'allow',164:'deny',217:'allow'},
  gru: {1:'allow',7:'ask',12:'allow'}, 'gru-guard': {1:'deny'},
  'policy-facts': {1:'allow',7:'ask',12:'deny',15:'deny',18:'deny'},
  'retry-rejected': {34:'ask',71:'allow',119:'deny',190:'deny',243:'allow'},
  'retry-cancelled': {34:'ask',119:'ask'}, guards: {36:'allow',123:'ask',195:'deny'},
  'git-guard': {118:'deny'}, 'git-publish': {118:'allow'}, 'git-review': {35:'deny',77:'deny'},
  once: {34:'ask',90:'ask',127:'ask'}, multilevel: {1437:'allow',1506:'allow'},
  'mcp-four': {171:'allow',399:'allow',759:'allow',1130:'allow'},
  'mcp-nine': {187:'allow',1218:'allow',1462:'allow'}
}
let total = 0, matrix = 0
for (const file of readdirSync(join(kit,'replay'))) {
  const data = report('replay/' + file)
  total += data.nodes.length
  const match = /^(write|exec|git_push|agent_spawn|web_fetch)-(allow|allowed-once|cancelled|rejected|deny)\.json$/.exec(file)
  if (match) {
    matrix++
    const [, tool, result] = match
    const expected = ['allow','deny'].includes(result) ? result : 'ask'
    const dispatched = ['allow','allowed-once'].includes(result)
    const decision = data.nodes.find(n => n.kind === 'tool.decision' && n.sequence === decisionNumbers[tool])
    assert.equal(decision?.toolName, tool, file)
    assert.equal(decision.decision, expected, file)
    assert.equal(decision.policyExplanation.approval ?? null, expected === 'ask' ? result : null, file)
    assert.equal(decision.policyExplanation.dispatchRecorded, dispatched, file)
    const call = data.nodes.filter(n => n.root === decision.root && n.span === decision.span)
    assert.equal(call.filter(n => n.kind === 'tool.dispatch').length, Number(dispatched), file)
    assert.equal(call.filter(n => n.kind === 'tool.approval-outcome').length, Number(expected === 'ask'), file)
    const receipts = call.filter(n => n.kind === 'tool.final-result')
    assert.equal(receipts.length, 1, file)
    assert.equal(receipts[0].insight?.call?.dispatched, dispatched, file)
  } else {
    const positions = new Map(data.nodes.map(n => [n.sequence, n]))
    for (const [seq, expected] of Object.entries(examples[file.slice(0,-5)])) {
      const node = positions.get(Number(seq))
      assert.equal(node?.kind, 'tool.decision', file + ' #' + seq)
      assert.equal(node.decision, expected, file + ' #' + seq)
    }
    if (file === 'mcp-nine.json') {
      assert.deepEqual(data.nodes.filter(n => n.mcpDefinition).map(n => [n.sequence,n.mcpDefinition.reason]), [
        [91,'registered'],[182,'unchanged'],[319,'definition-flagged'],[402,'definition-flagged'],
        [495,'registered'],[570,'definition-flagged'],[675,'registered'],[696,'tool-removed'],
        [801,'registered'],[822,'service-unavailable'],[926,'registered'],[1017,'definition-changed'],
        [1122,'registered'],[1213,'unchanged'],[1366,'registered'],[1457,'unchanged']
      ])
      // The review response is quarantined before a normal MCP receipt is emitted.
      for (const [kind, numbers] of Object.entries({
        'tool.dispatch': [188,1219,1463], 'http.response': [190,1221,1465],
        'mcp.call-response': [205,1236], 'http.response-quarantined': [1473],
        'tool.admission-error': [573,699,824,1020]
      })) {
        assert.deepEqual(data.nodes.filter(n => n.kind === kind).map(n => n.sequence), numbers, kind)
      }
      for (const [seq, kind] of [[1466,'source.register'],[1471,'detector.result'],
        [1473,'http.response-quarantined'],[1494,'tool.final-result'],[1497,'native.mcp-context'],
        [1503,'model.request-admitted']]) {
        assert.equal(positions.get(seq)?.kind, kind, file + ' #' + seq)
        assert.equal(positions.get(seq).root, positions.get(1462).root)
      }
    }
  }
}
assert.equal(matrix, 25)
assert(handoffOpening(report('presets/report.json')))
const plans = report('presets/plan-demo.json')
assert.deepEqual(plans.nodes.filter(n => n.kind === 'tool.decision').map(n => n.decision), ['allow','deny','ask'])
const offline = join(kit,'offline/index.html')
if (process.argv.includes('--render')) writeFileSync(offline, renderReport(plans), {mode:0o600})
assert(statSync(offline).size > 100000)
console.log('材料校验通过。43 份回放，共 ' + total + ' 个事件，缺失引用 0。另有 2 份预置报告、23 条指南提示词、6 条补充提示词、7 份工作区文件、2 份受控材料、13 轮比赛场景。')
