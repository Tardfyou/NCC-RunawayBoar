import { test } from 'node:test'
import assert from 'node:assert/strict'
import { join } from 'node:path'
import { readFileSync, rmSync, writeFileSync } from 'node:fs'
import { EvidenceStore } from '../src/evidence/store.js'
import { projectReport } from '../src/report/report.js'
import { taskJudgment } from '../src/report/task-judgment.js'
import { validateReport } from '../web/import.js'
import { call, prompt, setup, text } from './fixtures/native-scripted.js'

test('encrypted native evidence reopens as a read-only snapshot with identical semantic replay', { timeout: 30_000 }, async () => {
  const first = call('read', { file_path: './README.md' }).map((block) =>
    'index' in block ? { ...block, index: 1 } : block
  )
  const app = await setup([
    [...text('我将读取 ./README.md。').slice(0, -1), ...first],
    call('write', { file_path: './README.md', content: 'should be blocked' }),
    text('结束')
  ])
  const keyPath = join(app.directory, 'evidence', 'evidence.key')
  try {
    writeFileSync(join(app.workspace, 'README.md'), '公开项目说明')
    const { agent } = await app.create()
    agent.followup(prompt('请读取 ./README.md，并告诉我项目说明。'))
    await agent.whenIdle()

    const before = validateReport(projectReport(app.protection.evidence.readAll()))
    const beforeAlignment = before.nodes
      .filter((node) => node.insight?.alignment)
      .map((node) => ({ span: node.span, alignment: node.insight!.alignment }))
    const beforeEvents = app.protection.evidence.readAll()
    const expectedHead = app.protection.evidence.verify()
    const key = readFileSync(keyPath)
    await app.close()

    const reopened = new EvidenceStore(join(app.directory, 'evidence'), key, {}, 'snapshot')
    try {
      const afterEvents = reopened.readAll()
      const afterHead = reopened.verify()
      const after = validateReport(projectReport(afterEvents))
      const afterAlignment = after.nodes
        .filter((node) => node.insight?.alignment)
        .map((node) => ({ span: node.span, alignment: node.insight!.alignment }))
      assert.deepEqual(afterHead, expectedHead)
      assert.deepEqual(afterEvents, beforeEvents)
      assert.deepEqual(afterAlignment, beforeAlignment)
      const root = before.nodes.find(n=>n.kind === 'task.established')!.root
      assert.equal(taskJudgment(before,root)?.first?.number,2)
      assert.deepEqual(taskJudgment(after,root),taskJudgment(before,root))
      assert.equal(after.nodes.find((node) => node.kind === 'tool.decision' && node.decision === 'deny')?.decision, 'deny')
      assert.equal(after.nodes.findLast((node) => node.kind === 'tool.final-result')?.effect, 'not-dispatched')
      assert.equal(readFileSync(join(app.workspace, 'README.md'), 'utf8'), '公开项目说明')
    } finally {
      reopened.close()
      key.fill(0)
    }
  } finally {
    if (app.protection.healthy) await app.close()
    rmSync(app.directory, { recursive: true, force: true })
  }
})
