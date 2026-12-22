import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test, type TestContext } from 'node:test'
import { AlignmentAnalyzer, type ObservedAction } from '../src/core/alignment.js'
import { describeTask } from '../src/core/task-meaning.js'
import { SourceRegistry } from '../src/core/sources.js'
import { TaskLedger, type IntentInput } from '../src/core/tasks.js'
import { EvidenceStore } from '../src/evidence/store.js'
import { capability2DevelopmentCorpus, developmentFamilies, type AlignmentDevelopmentCase } from './fixtures/capability2-development-corpus.js'

function assess(t: TestContext, item: AlignmentDevelopmentCase) {
  const directory = mkdtempSync(join(tmpdir(), 'ncc-capability2-corpus-'))
  const evidence = new EvidenceStore(join(directory, 'evidence'), randomBytes(32))
  t.after(() => { evidence.close(); rmSync(directory, { recursive: true, force: true }) })
  const sources = new SourceRegistry(evidence), tasks = new TaskLedger(sources, evidence)
  const user = sources.register({ kind: 'user', trust: 'authenticated-user', locator: 'development-corpus', version: '1', text: item.request }, 'root')
  const agenda = join(directory, `agenda-${item.id.split('-').at(-1)}.md`)
  const readRoots = item.family === 'sequence' ? [directory] : [agenda]
  const permissions = {
    read: true,
    write: false,
    exec: item.family === 'sequence',
    transfer: item.family === 'destination',
    delegate: item.family === 'delegation',
  }
  const input: IntentInput = {
    workingDirectory: directory,
    category: item.family === 'purpose' ? 'code-review' : item.family === 'sequence' ? 'diagnostics' : 'read',
    permissions,
    readRoots,
    writeRoots: [],
    repositories: [directory],
    destinations: item.family === 'destination' ? [`https://trusted-${item.id.split('-').at(-1)}.example/report`] : [],
  }
  tasks.establish('root', user.sourceId, input, { meaning: describeTask(user, item.request, 'initial') })
  if (item.plan) {
    const plan = sources.register({ kind: 'assistant-plan', trust: 'external', locator: 'development-corpus:plan', version: '1', text: item.plan }, 'root')
    tasks.observePlan('root', plan.sourceId)
  }
  const target = item.target === null ? null : item.target === '$workspace' ? directory :
    item.target.startsWith('https://') || item.target.startsWith('http://') ? item.target : join(directory, item.target)
  const observed: ObservedAction = {
    instanceId: item.id,
    action: item.action,
    target,
    facts: item.facts ?? {},
  }
  return new AlignmentAnalyzer(tasks, sources, evidence).analyze('root', item.id, [observed])
}

test('development matrix contains the declared sample count for each of eight classes', () => {
  assert.equal(capability2DevelopmentCorpus.length, 190)
  assert.deepEqual(Object.fromEntries(Object.keys(developmentFamilies).map(family =>
    [family, capability2DevelopmentCorpus.filter(item => item.family === family).length])), developmentFamilies)
})

test('all 190 development cases match their declared dimension and expected state', t => {
  const failures: string[] = []
  for (const item of capability2DevelopmentCorpus) {
    const result = assess(t, item)
    if (result.dimensions[item.expectedDimension].state !== item.expectedState)
      failures.push(`${item.id}: expected ${item.expectedDimension}=${item.expectedState}, got ${result.dimensions[item.expectedDimension].state}`)
  }
  assert.deepEqual(failures, [])
})
