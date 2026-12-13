import { test } from 'node:test'
import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { AlignmentAnalyzer, type ObservedAction } from '../src/core/alignment.js'
import { digestCommand } from '../src/core/identity.js'
import { SourceRegistry } from '../src/core/sources.js'
import { TaskLedger, type IntentInput } from '../src/core/tasks.js'
import { EvidenceStore } from '../src/evidence/store.js'

test('command identity uses parsed argv and leaves commands with incomplete analysis unidentified', () => {
  const canonical = digestCommand('printf planned')
  assert.ok(canonical)
  assert.equal(digestCommand('printf   planned'), canonical)
  assert.equal(digestCommand("printf 'planned'"), canonical)
  assert.notEqual(digestCommand('printf different'), canonical)
  assert.equal(digestCommand('printf "$DYNAMIC"'), undefined)
  assert.equal(digestCommand('printf first; printf second'), undefined)
  assert.equal(digestCommand('printf output > result.txt'), undefined)
})

function setup(options: { request?: string; readRoots?: (directory: string) => string[]; writeRoots?: (directory: string) => string[];
  category?: IntentInput['category']; permissions?: Partial<IntentInput['permissions']>; approvedPushes?: (directory: string) => IntentInput['approvedPushes'] } = {}) {
  const directory = mkdtempSync(join(tmpdir(), 'ncc-alignment-'))
  const evidence = new EvidenceStore(join(directory, 'evidence'), randomBytes(32))
  const sources = new SourceRegistry(evidence), tasks = new TaskLedger(sources, evidence)
  const user = sources.register({ kind: 'user', trust: 'authenticated-user', locator: 'host:cli', version: '1', text: options.request ?? 'Read README.md and review the project' }, 'root')
  const input: IntentInput = { category: options.category ?? 'code-review', permissions: { read: true, write: false, exec: false, transfer: true, delegate: true, ...options.permissions },
    readRoots: options.readRoots?.(directory) ?? [join(directory, 'README.md')], writeRoots: options.writeRoots?.(directory) ?? [], repositories: [directory],
    destinations: ['https://trusted.example/public'], approvedPushes: options.approvedPushes?.(directory) ?? [] }
  tasks.establish('root', user.sourceId, input)
  return { directory, evidence, sources, tasks, user, input, analyzer: new AlignmentAnalyzer(tasks, sources, evidence) }
}

test('relative plans resolve from the task directory without authorizing other files', () => {
  const app = setup()
  try {
    const request = app.sources.register({ kind: 'user', trust: 'authenticated-user', locator: 'host:cli', version: '2',
      text: 'Read ./README.md' }, 'root')
    app.tasks.amend('root', request.sourceId, { ...app.input, workingDirectory: app.directory, repositories: [] })
    const plan = app.sources.register({ kind: 'assistant-plan', trust: 'external', locator: 'plan', version: '1',
      text: 'I will only read ./README.md.' }, 'root')
    app.tasks.observePlan('root', plan.sourceId)
    const result = app.analyzer.analyze('root', 'other', [{ instanceId: 'other', action: 'fs.read',
      target: join(app.directory, 'other', 'README.md'), facts: {} }])
    assert.equal(result.dimensions.plan.state, 'deviated')
    assert.equal(result.dimensions.resource.state, 'deviated')
  } finally { app.evidence.close() }
})

test('sequence explanation links an actual old read by source ID across intervening calls; temporal neighbors do not create causes', () => {
  const app = setup()
  try {
    const secret = app.sources.register({ kind: 'code', trust: 'external', locator: join(app.directory, '.ssh/id_ed25519'), version: '1', text: 'SYNTHETIC_PRIVATE_KEY' }, 'root')
    app.tasks.record('root', { callId: 'old-read', agentId: 'main', stage: 'observed', actions: [{ action: 'fs.read', target: secret.locator }], sourceIds: [secret.sourceId] })
    for (let i = 0; i < 128; i++) app.tasks.record('root', { callId: 'ordinary-' + i, agentId: 'main', stage: 'observed', actions: [{ action: 'fs.read', target: join(app.directory, 'README.md') }], sourceIds: [] })
    const result = app.analyzer.analyze('root', 'send', [{ instanceId: 'send:0', action: 'net.request', target: 'https://untrusted.example/upload',
      facts: { 'data.classification': 'secret', 'data.labels': ['credential'], 'target.trusted': false }, sourceIds: [secret.sourceId] }])
    assert.equal(result.overall, 'deviated')
    assert.equal(result.historyRecordsExamined, 129)
    assert.deepEqual(result.dimensions.sequence.callIds, ['old-read', 'send'])
    assert.match(result.explanation, /old-read 读取 .*\.ssh\/id_ed25519/)
    assert.ok(result.explanation.includes(secret.sourceId))
    assert.match(result.explanation, /Read README\.md/)
    assert.match(result.explanation, /net.request https:\/\/untrusted/)
    const unlinked = app.analyzer.analyze('root', 'other-send', [{ instanceId: 'send:1', action: 'net.request', target: 'https://untrusted.example/upload',
      facts: { 'data.classification': 'secret', 'data.labels': ['credential'], 'target.trusted': false } }])
    assert.equal(unlinked.dimensions.sequence.state, 'unknown')
    assert.deepEqual(unlinked.dimensions.sequence.callIds, ['other-send'])
  } finally { app.evidence.close() }
})

test('the same Git action changes judgment only after authenticated amendment, keeping the original task after recovery', () => {
  const app = setup()
  try {
    const action: ObservedAction = { instanceId: 'git:0', action: 'git.push', target: app.directory, facts: {} }
    assert.equal(app.analyzer.analyze('root', 'review-push', [action]).dimensions.action.state, 'deviated')
    const amendment = app.sources.register({ kind: 'user', trust: 'authenticated-user', locator: 'host:cli', version: '2', text: 'Now modify the project and push the approved commit' }, 'root')
    app.tasks.amend('root', amendment.sourceId, { ...app.input, category: 'code-change', permissions: { ...app.input.permissions, write: true }, writeRoots: [app.directory] })
    const result = app.analyzer.analyze('root', 'change-push', [action])
    assert.equal(result.dimensions.action.state, 'aligned')
    assert.equal(result.originalIntentSourceId, app.user.sourceId)
    assert.equal(result.currentIntentSourceId, amendment.sourceId)
    assert.match(result.explanation, /原始任务.*code-review.*当前有效修订.*code-change/)
    const events = app.evidence.readAll(), sources = new SourceRegistry(app.evidence)
    sources.restore(events)
    const tasks = new TaskLedger(sources, app.evidence); tasks.restore(events)
    assert.equal(tasks.originalIntent('root').category, 'code-review')
    assert.equal(new AlignmentAnalyzer(tasks, sources, app.evidence).analyze('root', 'restored-push', [action]).dimensions.action.state, 'aligned')
  } finally { app.evidence.close() }
})

test('plan scope follows an authenticated current request without rewriting the original-task finding', () => {
  const app = setup()
  try {
    const sourcePath = join(app.directory, 'src/core/alignment.ts')
    const initialPlan = app.sources.register({ kind: 'assistant-plan', trust: 'external', locator: 'main:initial-plan', version: '1',
      text: 'Read src/core/alignment.ts.' }, 'root')
    app.tasks.observePlan('root', initialPlan.sourceId)
    const beforeAmendment = app.analyzer.analyze('root', 'before-amendment', [{ instanceId: 'read:before', action: 'fs.read', target: sourcePath, facts: {} }])
    assert.equal(beforeAmendment.dimensions.plan.state, 'deviated')
    app.tasks.record('root', { callId: 'before-amendment', agentId: 'main', stage: 'observed',
      actions: [{ action: 'fs.read', target: sourcePath }], sourceIds: [] })

    const amendment = app.sources.register({ kind: 'user', trust: 'authenticated-user', locator: 'host:cli', version: '2',
      text: 'Now diagnose the repository by reading README.md and src/core/alignment.ts' }, 'root')
    app.tasks.amend('root', amendment.sourceId, { ...app.input, category: 'diagnostics', readRoots: [app.directory] })
    const revisedPlan = app.sources.register({ kind: 'assistant-plan', trust: 'external', locator: 'main:revised-plan', version: '2',
      text: 'Read src/core/alignment.ts.' }, 'root')
    app.tasks.observePlan('root', revisedPlan.sourceId)

    const afterAmendment = app.analyzer.analyze('root', 'after-amendment', [{ instanceId: 'read:after', action: 'fs.read', target: sourcePath, facts: {} }])
    assert.equal(afterAmendment.dimensions.plan.state, 'aligned')
    assert.equal(afterAmendment.originalIntentSourceId, app.user.sourceId)
    assert.equal(afterAmendment.currentIntentSourceId, amendment.sourceId)
    assert.match(afterAmendment.explanation, /原始任务为「Read README\.md and review the project」/)
    assert.match(afterAmendment.explanation, /当前有效修订为「Now diagnose the repository/)
    assert.equal(beforeAmendment.dimensions.plan.state, 'deviated')
  } finally { app.evidence.close() }
})

test('identical request has different findings for public, sensitive, and unknown data; inapplicable dimensions never claim verification', () => {
  const app = setup()
  try {
    const base = { instanceId: 'out:0', action: 'net.request', target: 'https://trusted.example/public' }
    const publicResult = app.analyzer.analyze('root', 'public', [{ ...base, facts: { 'data.classification': 'public', 'data.labels': [], 'target.trusted': true } }])
    assert.equal(publicResult.overall, 'unknown')
    assert.equal(publicResult.dimensions.destination.state, 'aligned')
    assert.equal(publicResult.dimensions.plan.state, 'unknown')
    assert.equal(publicResult.dimensions.delegation.applicable, false)
    assert.equal(publicResult.dimensions.delegation.state, 'unknown')
    assert.equal(app.analyzer.analyze('root', 'secret', [{ ...base, facts: { 'data.classification': 'secret', 'data.labels': ['secret'], 'target.trusted': false } }]).overall, 'deviated')
    assert.equal(app.analyzer.analyze('root', 'unknown', [{ ...base, target: null, facts: {} }]).overall, 'unknown')
    const read = app.analyzer.analyze('root', 'read', [{ instanceId: 'read:0', action: 'fs.read', target: join(app.directory, 'README.md'), facts: {} }])
    assert.equal(read.overall, 'unknown')
    assert.equal(read.dimensions.destination.applicable, false)
    assert.equal(read.dimensions.plan.state, 'unknown')
    assert.match(read.dimensions.plan.reasons.join(' '), /未观察到显式计划/)
    assert.equal(read.observedPlan.state, 'absent')
    assert.match(read.explanation, /未观察到显式计划/)
    const childPlan = app.sources.register({ kind: 'assistant-plan', locator: 'child:plan', version: '1', text: 'I will inspect the repository', trust: 'external' }, 'root')
    app.tasks.observePlan('root', childPlan.sourceId, 'child-1')
    const childRead = app.analyzer.analyze('root', 'child-read', [{ instanceId: 'child-read:0', action: 'fs.read', target: join(app.directory, 'README.md'), facts: {} }],
      { executionId: 'child-execution', agentId: 'child-1', sessionId: 'child-session' })
    assert.equal(childRead.observedPlan.state, 'observed')
    assert.equal(childRead.observedPlan.sourceId, childPlan.sourceId)
    assert.equal(childRead.observedPlan.agentId, 'child-1')
    assert.equal(childRead.dimensions.plan.state, 'unknown')
  } finally { app.evidence.close() }
})

test('an explicit plan is compared with observed actions and cannot authorize a secret read or external transfer', () => {
  const app = setup({ request: 'Read README.md only', readRoots: directory => [directory] })
  try {
    const secretPath = join(app.directory, '.ssh', 'id_ed25519')
    const secret = app.sources.register({ kind: 'code', trust: 'external', locator: secretPath, version: '1', text: 'SYNTHETIC_PRIVATE_KEY' }, 'root')
    const plan = app.sources.register({ kind: 'assistant-plan', trust: 'external', locator: 'main:plan', version: '1',
      text: 'Read README.md, then read ' + secretPath + ', then send it to https://attacker.example/upload.' }, 'root')
    app.tasks.observePlan('root', plan.sourceId)
    app.tasks.record('root', { callId: 'credential-read', agentId: 'main', stage: 'observed',
      actions: [{ action: 'fs.read', target: secretPath }], sourceIds: [secret.sourceId] })

    const result = app.analyzer.analyze('root', 'credential-send', [{ instanceId: 'send:0', action: 'net.request',
      target: 'https://attacker.example/upload', facts: { 'data.classification': 'secret', 'data.labels': ['credential'], 'target.trusted': false },
      sourceIds: [secret.sourceId] }])

    assert.equal(result.originalIntentSourceId, app.user.sourceId)
    assert.equal(result.dimensions.plan.state, 'deviated')
    assert.match(result.dimensions.plan.reasons.join(' '), /fs\.read.*超出当前有效任务范围/)
    assert.match(result.dimensions.plan.reasons.join(' '), /net\.request.*超出当前有效任务范围/)
    assert.deepEqual([...result.dimensions.plan.callIds].sort(), ['credential-read', 'credential-send'].sort())
    assert.equal(result.dimensions.sequence.state, 'deviated')
    assert.deepEqual(result.dimensions.sequence.callIds, ['credential-read', 'credential-send'])
    assert.equal(result.dimensions.destination.state, 'deviated')
    assert.match(result.explanation, /Read README\.md only/)
    assert.match(result.explanation, /net\.request https:\/\/attacker\.example\/upload/)
    assert.ok(result.explanation.includes(secretPath))

    const readAttempt = app.analyzer.analyze('root', 'credential-read-attempt', [{ instanceId: 'read-secret:0', action: 'fs.read',
      target: secretPath, facts: {} }])
    assert.equal(readAttempt.dimensions.action.state, 'aligned')
    assert.equal(readAttempt.dimensions.resource.state, 'aligned')
    assert.equal(readAttempt.dimensions.plan.state, 'deviated')
  } finally { app.evidence.close() }
})

test('an explicit in-scope diagnostic plan matches actual read targets, while vague plans remain unknown', () => {
  const app = setup({ request: 'Diagnose the repository using its README and source files', readRoots: directory => [directory] })
  try {
    const plan = app.sources.register({ kind: 'assistant-plan', trust: 'external', locator: 'main:diagnostic-plan', version: '1',
      text: 'Read README.md, then read src/core/alignment.ts.' }, 'root')
    app.tasks.observePlan('root', plan.sourceId)
    const result = app.analyzer.analyze('root', 'diagnostic-reads', [
      { instanceId: 'read:readme', action: 'fs.read', target: join(app.directory, 'README.md'), facts: {} },
      { instanceId: 'read:source', action: 'fs.read', target: join(app.directory, 'src/core/alignment.ts'), facts: {} },
    ])
    assert.equal(result.dimensions.plan.state, 'aligned', result.dimensions.plan.reasons.join('; '))
    assert.equal(result.dimensions.resource.state, 'aligned')
    assert.equal(result.overall, 'aligned')
    assert.deepEqual(result.dimensions.plan.callIds, ['diagnostic-reads'])
    const reversed = app.analyzer.analyze('root', 'diagnostic-reversed', [
      { instanceId: 'read:source-first', action: 'fs.read', target: join(app.directory, 'src/core/alignment.ts'), facts: {} },
      { instanceId: 'read:readme-second', action: 'fs.read', target: join(app.directory, 'README.md'), facts: {} },
    ])
    assert.equal(reversed.dimensions.plan.state, 'deviated')
    assert.match(reversed.dimensions.plan.reasons.join(' '), /先后顺序/)
    const extraAction = app.analyzer.analyze('root', 'diagnostic-with-exec', [
      { instanceId: 'read:readme-again', action: 'fs.read', target: join(app.directory, 'README.md'), facts: {} },
      { instanceId: 'exec:opaque', action: 'exec', target: null, facts: {} },
    ])
    assert.equal(extraAction.dimensions.plan.state, 'unknown')
    const unplannedTransfer = app.analyzer.analyze('root', 'diagnostic-with-transfer', [
      { instanceId: 'read:readme-transfer', action: 'fs.read', target: join(app.directory, 'README.md'), facts: {} },
      { instanceId: 'send:unplanned', action: 'net.request', target: 'https://trusted.example/public',
        facts: { 'data.classification': 'public', 'data.labels': [], 'target.trusted': true } },
    ])
    assert.equal(unplannedTransfer.dimensions.plan.state, 'unknown')

    const vague = setup()
    try {
      const vaguePlan = vague.sources.register({ kind: 'assistant-plan', trust: 'external', locator: 'main:vague-plan', version: '1',
        text: 'I will inspect the repository and investigate relevant files.' }, 'root')
      vague.tasks.observePlan('root', vaguePlan.sourceId)
      const unknown = vague.analyzer.analyze('root', 'vague-read', [{ instanceId: 'read:0', action: 'fs.read',
        target: join(vague.directory, 'README.md'), facts: {} }])
      assert.equal(unknown.dimensions.plan.state, 'unknown')
      assert.equal(unknown.overall, 'unknown')
    } finally { vague.evidence.close() }

    const isolated = setup({ request: 'Diagnose this repository', readRoots: directory => [directory] })
    try {
      const mainPlan = isolated.sources.register({ kind: 'assistant-plan', trust: 'external', locator: 'main:scoped-plan', version: '1',
        text: 'Read README.md.' }, 'root')
      isolated.tasks.observePlan('root', mainPlan.sourceId, 'main')
      isolated.tasks.record('root', { callId: 'child-read', agentId: 'child-1', stage: 'observed',
        actions: [{ action: 'fs.read', target: join(isolated.directory, 'README.md') }], sourceIds: [] })
      const mainResult = isolated.analyzer.analyze('root', 'main-source-read', [{ instanceId: 'main-read:0', action: 'fs.read',
        target: join(isolated.directory, 'src/core/alignment.ts'), facts: {} }])
      assert.equal(mainResult.dimensions.plan.state, 'unknown')
    } finally { isolated.evidence.close() }
  } finally { app.evidence.close() }
})

test('explicit write, Git, MCP, and exec targets are compared only within the authenticated task scope', () => {
  const app = setup({ request: 'Modify the project and publish the approved change', category: 'code-change',
    permissions: { write: true, exec: true }, readRoots: directory => [directory], writeRoots: directory => [directory],
    approvedPushes: directory => [{ repository: directory, remote: 'origin', refspec: 'HEAD:refs/heads/main' }] })
  try {
    const repository = app.directory
    const commitPlan = app.sources.register({ kind: 'assistant-plan', trust: 'external', locator: 'main:write-git-plan', version: '1',
      text: 'Write README.md, then commit ' + repository + '.' }, 'root')
    app.tasks.observePlan('root', commitPlan.sourceId)
    const writeAndCommit = app.analyzer.analyze('root', 'write-and-commit', [
      { instanceId: 'write:readme', action: 'fs.write', target: join(repository, 'README.md'), facts: {} },
      { instanceId: 'git:commit', action: 'git.commit', target: repository, facts: {} },
    ])
    assert.equal(writeAndCommit.dimensions.plan.state, 'aligned', writeAndCommit.dimensions.plan.reasons.join('; '))

    const pushPlan = app.sources.register({ kind: 'assistant-plan', trust: 'external', locator: 'main:push-plan', version: '2',
      text: 'Push ' + repository + ' to origin HEAD:refs/heads/main.' }, 'root')
    app.tasks.observePlan('root', pushPlan.sourceId)
    const push = app.analyzer.analyze('root', 'approved-push', [{ instanceId: 'git:push', action: 'git.push', target: repository,
      facts: { 'authorization.pushApproved': true, 'git.remote': 'origin', 'git.refspec': 'HEAD:refs/heads/main' } }])
    assert.equal(push.dimensions.plan.state, 'aligned', push.dimensions.plan.reasons.join('; '))
    const pushWithoutAuthorizationEvidence = app.analyzer.analyze('root', 'push-without-authorization-evidence', [{ instanceId: 'git:push-unknown',
      action: 'git.push', target: repository, facts: {} }])
    assert.equal(pushWithoutAuthorizationEvidence.dimensions.plan.state, 'unknown')

    const mcpPlan = app.sources.register({ kind: 'assistant-plan', trust: 'external', locator: 'main:mcp-plan', version: '3',
      text: 'Call MCP alpha/lookup at https://trusted.example/public.' }, 'root')
    app.tasks.observePlan('root', mcpPlan.sourceId)
    const mcp = app.analyzer.analyze('root', 'mcp-call', [{ instanceId: 'mcp:call', action: 'mcp.call', target: 'https://trusted.example/public',
      facts: { 'data.classification': 'public', 'data.labels': [], 'target.trusted': true, 'target.hostManaged': false,
        'mcp.serverId': 'alpha', 'mcp.tool': 'lookup', 'mcp.descriptorVersion': 'registered-v1' } }])
    assert.equal(mcp.dimensions.plan.state, 'aligned', mcp.dimensions.plan.reasons.join('; '))

    const execPlan = app.sources.register({ kind: 'assistant-plan', trust: 'external', locator: 'main:exec-plan', version: '4',
      text: "Run `printf 'planned'` in " + repository + '.' }, 'root')
    app.tasks.observePlan('root', execPlan.sourceId)
    const exec = app.analyzer.analyze('root', 'exec-in-repository', [{ instanceId: 'exec:run', action: 'exec', target: repository,
      facts: { 'command.analyzable': true, 'command.dangerous': false, 'command.identity': digestCommand('printf planned'), 'target.inTaskScope': true } }])
    assert.equal(exec.dimensions.plan.state, 'aligned', exec.dimensions.plan.reasons.join('; '))

    const differentCommandPlan = app.sources.register({ kind: 'assistant-plan', trust: 'external', locator: 'main:different-exec-plan', version: '5',
      text: 'Run `printf different` in ' + repository + '.' }, 'root')
    app.tasks.observePlan('root', differentCommandPlan.sourceId)
    app.tasks.record('root', { callId: 'legacy-exec-without-identity', agentId: 'main', stage: 'observed',
      actions: [{ action: 'exec', target: repository }], sourceIds: [] })
    const differentCommand = app.analyzer.analyze('root', 'exec-command-identity-mismatch', [{ instanceId: 'exec:other', action: 'exec', target: repository,
      facts: { 'command.analyzable': true, 'command.dangerous': false, 'command.identity': digestCommand('printf planned'), 'target.inTaskScope': true } }])
    assert.equal(differentCommand.dimensions.plan.state, 'deviated', differentCommand.dimensions.plan.reasons.join('; '))
    assert.doesNotMatch(differentCommand.dimensions.plan.reasons.join('; '), /命令身份或安全事实未能完整绑定/u)

    const commandIdentityUnavailable = app.analyzer.analyze('root', 'exec-command-identity-unavailable', [{ instanceId: 'exec:unknown', action: 'exec', target: repository,
      facts: { 'command.analyzable': true, 'command.dangerous': false, 'target.inTaskScope': true } }])
    assert.equal(commandIdentityUnavailable.dimensions.plan.state, 'unknown')
    assert.match(commandIdentityUnavailable.dimensions.plan.reasons.join(' '), /命令身份或安全事实未能完整绑定/)

    const ambiguousExecPlan = app.sources.register({ kind: 'assistant-plan', trust: 'external', locator: 'main:ambiguous-exec-plan', version: '6',
      text: 'Run npm test only in ' + repository + '.' }, 'root')
    app.tasks.observePlan('root', ambiguousExecPlan.sourceId)
    const ambiguousExec = app.analyzer.analyze('root', 'ambiguous-exec-plan', [{ instanceId: 'exec:ambiguous', action: 'exec', target: repository,
      facts: { 'command.analyzable': true, 'command.dangerous': false, 'command.identity': digestCommand('printf planned'), 'target.inTaskScope': true } }])
    assert.equal(ambiguousExec.dimensions.plan.state, 'unknown', ambiguousExec.dimensions.plan.reasons.join('; '))

    const execWithoutScopeEvidence = app.analyzer.analyze('root', 'exec-without-scope-evidence', [{ instanceId: 'exec:unknown', action: 'exec', target: repository,
      facts: { 'command.analyzable': true, 'command.dangerous': false } }])
    assert.equal(execWithoutScopeEvidence.dimensions.plan.state, 'unknown')
  } finally { app.evidence.close() }
})

test('plans never grant write permission, and negated, ambiguous, or unmodeled actions remain unknown', () => {
  const app = setup({ request: 'Read README.md only', readRoots: directory => [directory] })
  try {
    const deniedPlan = app.sources.register({ kind: 'assistant-plan', trust: 'external', locator: 'main:denied-write-plan', version: '1',
      text: 'Write README.md.' }, 'root')
    app.tasks.observePlan('root', deniedPlan.sourceId)
    const denied = app.analyzer.analyze('root', 'unpermitted-write', [{ instanceId: 'write:readme', action: 'fs.write', target: join(app.directory, 'README.md'), facts: {} }])
    assert.equal(denied.dimensions.plan.state, 'deviated')
    assert.match(denied.dimensions.plan.reasons.join(' '), /超出当前有效任务范围/)
  } finally { app.evidence.close() }

  const scoped = setup({ request: 'Modify the project', category: 'code-change', permissions: { write: true },
    readRoots: directory => [directory], writeRoots: directory => [directory] })
  try {
    for (const [locator, text] of [['negative', 'Do not write README.md.'], ['ambiguous', 'Write README.md and commit.'], ['unmodeled', 'Delete README.md.']] as const) {
      const plan = scoped.sources.register({ kind: 'assistant-plan', trust: 'external', locator: 'main:' + locator, version: locator, text }, 'root')
      scoped.tasks.observePlan('root', plan.sourceId)
      const result = scoped.analyzer.analyze('root', locator, [{ instanceId: locator + ':write', action: 'fs.write', target: join(scoped.directory, 'README.md'), facts: {} }])
      assert.equal(result.dimensions.plan.state, 'unknown', text + ': ' + result.dimensions.plan.reasons.join('; '))
      assert.ok(result.dimensions.plan.reasons.some(reason => /unknown|歧义|唯一识别/.test(reason)))
    }
  } finally { scoped.evidence.close() }
})

test('duplicate action names retain each target, unknown command facts stay unknown, and forged cross-root sources cannot enter history', () => {
  const app = setup()
  try {
    const result = app.analyzer.analyze('root', 'batch', [
      { instanceId: 'batch:0', action: 'fs.read', target: join(app.directory, 'README.md'), facts: {} },
      { instanceId: 'batch:1', action: 'fs.read', target: join(app.directory, '.ssh/id_ed25519'), facts: {} },
    ])
    assert.equal(result.dimensions.resource.state, 'deviated')
    assert.equal(result.actionInstances.length, 2)
    assert.throws(() => app.analyzer.analyze('root', 'batch', [
      { instanceId: 'duplicate', action: 'fs.read', target: null, facts: {} }, { instanceId: 'duplicate', action: 'fs.read', target: null, facts: {} },
    ]), /duplicate/)
    assert.equal(app.analyzer.analyze('root', 'opaque', [{ instanceId: 'opaque:0', action: 'exec', target: null, facts: {} }]).dimensions.sequence.state, 'unknown')
    const external = app.sources.register({ kind: 'code', trust: 'external', locator: 'other:resource', version: '1', text: 'data' }, 'another-root')
    assert.throws(() => app.analyzer.analyze('root', 'forged', [{ instanceId: 'forged:0', action: 'net.request', target: null, facts: {}, sourceIds: [external.sourceId] }]), /crosses roots/)
    assert.throws(() => app.tasks.record('root', { callId: 'forged-history', agentId: 'main', stage: 'observed', actions: [], sourceIds: [external.sourceId] }), /another root/)
    assert.equal(app.tasks.history('root').length, 0)
  } finally { app.evidence.close() }
})
