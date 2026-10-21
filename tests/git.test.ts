import { test } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { chmodSync, existsSync, mkdtempSync, mkdirSync, readFileSync, readdirSync, symlinkSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { deflateSync, inflateSync } from 'node:zlib'
import { ToolCallId, LlmAdapter, type GenerateOptions, type StreamChunk } from '@deepseek-ai/dsh-llm'
import { GitExecutor } from '../src/runtime/git.js'
import { EvidenceStore } from '../src/evidence/store.js'
import { loadPolicy } from '../src/core/policy.js'
import { ProtectedSession } from '../src/runtime/session.js'
import { runSupervisedBwrapSync, startProductionBwrapSupervisor } from '../src/runtime/supervisor.js'
import type { AlignmentResult } from '../src/core/alignment.js'

const signal = () => new AbortController().signal
function fixture() {
  const directory = mkdtempSync(join(tmpdir(), 'ncc-git-')), repository = join(directory, 'workspace'), remote = join(directory, 'remote.git')
  mkdirSync(repository)
  const env = { PATH: '/usr/bin:/bin', HOME: directory, GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: '/dev/null',
    GIT_AUTHOR_NAME: 'Fixture', GIT_AUTHOR_EMAIL: 'fixture@example.invalid', GIT_COMMITTER_NAME: 'Fixture', GIT_COMMITTER_EMAIL: 'fixture@example.invalid' }
  const git = (...args: string[]) => execFileSync('/usr/bin/git', args, { cwd: repository, env, encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'] }).trim()
  git('init', '-b', 'main'); git('init', '--bare', '-b', 'main', remote)
  writeFileSync(join(repository, 'README.md'), 'Initial public documentation\n'); git('add', 'README.md'); git('commit', '-m', 'Initial public commit')
  writeFileSync(join(repository, 'README.md'), 'Updated public documentation\n'); git('add', 'README.md')
  const executor = new GitExecutor({ repositories: [{ path: repository, remotes: [{ name: 'origin', directory: remote }] }] })
  return { directory, repository, remote, env, git, executor, head: () => git('rev-parse', 'HEAD'), remoteHead: () => {
    try { return git('--git-dir=' + remote, 'rev-parse', '--verify', 'refs/heads/main') } catch { return null }
  } }
}

test('controlled Git commits exact staged tree and publishes actual ref/object closure to local bare remote without hooks or config programs', () => {
  const f = fixture(), original = f.head(), canary = join(f.directory, 'UNEXPECTED_PROGRAM')
  const program = '#!/bin/sh\n/usr/bin/touch ' + canary + '\n'
  const programPath = join(f.directory, 'unexpected-program.sh')
  writeFileSync(programPath, program, { mode: 0o700 })
  writeFileSync(join(f.repository, '.gitattributes'), '*.md filter=danger\n'); f.git('add', '.gitattributes')
  for (const root of [join(f.repository, '.git'), f.remote]) {
    for (const hook of ['pre-commit', 'prepare-commit-msg', 'commit-msg', 'post-commit', 'pre-push', 'pre-receive', 'update', 'post-receive']) writeFileSync(join(root, 'hooks', hook), program, { mode: 0o700 })
    writeFileSync(join(root, 'config'), '[core]\nrepositoryformatversion = 0\nfsmonitor = ' + programPath + '\n[alias]\ncommit = !' + programPath + '\n[filter "danger"]\nclean = ' + programPath
      + '\n[credential]\nhelper = !' + programPath + '\n[url "ext::' + programPath + '"]\ninsteadOf = origin\n[remote "origin"]\nurl = ext::' + programPath + '\n[include]\npath = /nonexistent/host-config\n')
  }
  const status = f.executor.execute(f.executor.plan('status', { repository: f.repository }, f.repository), signal())
  assert.match(status.stagedSummary, /README.md/); assert.equal(f.head(), original)
  const commit = f.executor.plan('commit', { repository: f.repository, message: 'Authorized exact public tree' }, f.repository)
  assert.equal(f.head(), original)
  const committed = f.executor.execute(commit, signal())
  assert.equal(f.head(), committed.commit); assert.notEqual(f.head(), original)
  assert.equal(f.git('rev-parse', 'HEAD^{tree}'), commit.tree)
  assert.equal(f.git('rev-parse', 'HEAD^'), original)
  const push = f.executor.plan('push', { repository: f.repository, remote: 'origin', refspec: 'HEAD:refs/heads/main' }, f.repository)
  assert.equal(f.remoteHead(), null)
  f.executor.execute(push, signal())
  assert.equal(f.remoteHead(), f.head())
  assert.equal(f.git('--git-dir=' + f.remote, 'show', 'refs/heads/main:README.md'), 'Updated public documentation')
  assert.equal(existsSync(canary), false)
  assert.throws(() => f.executor.execute(push, signal()), /consumed/)
})

test('production supervisor runs Git only from this task scratch and preserves local status, commit and push', { timeout: 20_000 }, async () => {
  const f = fixture(), scratch = join(f.directory, 'scratch')
  mkdirSync(scratch, { mode: 0o700 }); chmodSync(scratch, 0o700)
  const supervisor = await startProductionBwrapSupervisor({ scratchRoot: scratch, readRoots: [f.repository, f.remote],
    writeRoots: [f.repository, f.remote], targetRoots: [f.repository, f.remote] })
  const savedTmpdir = process.env.TMPDIR
  process.env.TMPDIR = scratch
  try {
    const executor = new GitExecutor({ repositories: [{ path: f.repository, remotes: [{ name: 'origin', directory: f.remote }] }] }, supervisor.launcher)
    await executor.probe()
    const original = f.head()
    const status = executor.execute(executor.plan('status', { repository: f.repository }, f.repository), signal())
    assert.match(status.stagedSummary, /README\.md/)
    assert.throws(() => runSupervisedBwrapSync({ kind: 'git', snapshot: f.repository, snapshotIdentity: { dev: '0', ino: '0' }, args: ['status'], inputBase64: '',
      timeoutMs: 1000, maxOutputBytes: 4096 }, supervisor.launcher, 6000), /git-validation/)
    const commitPlan = executor.plan('commit', { repository: f.repository, message: 'Supervised local commit' }, f.repository)
    const commit = executor.execute(commitPlan, signal())
    assert.equal(f.head(), commit.commit)
    assert.notEqual(f.head(), original)
    const pushPlan = executor.plan('push', { repository: f.repository, remote: 'origin', refspec: 'HEAD:refs/heads/main' }, f.repository)
    executor.execute(pushPlan, signal())
    assert.equal(f.remoteHead(), f.head())
  } finally {
    if (savedTmpdir === undefined) delete process.env.TMPDIR
    else process.env.TMPDIR = savedTmpdir
    await supervisor.close()
  }
  assert.equal(existsSync(join(scratch, 'ncc-bwrap.sock')), false)
  assert.deepEqual(readdirSync(scratch), [])
})

test('Git removes only its owned planning snapshot on success and rejection; retained plans still commit and publish', () => {
  const f = fixture(), partial = fixture(), scratch = join(f.directory, 'planning'), savedTmpdir = process.env.TMPDIR
  mkdirSync(scratch)
  const unrelated = join(scratch, 'ncc-git-snapshot-unrelated')
  mkdirSync(unrelated); writeFileSync(join(unrelated, 'keep.txt'), 'not owned by this plan')
  process.env.TMPDIR = scratch
  try {
    const unchanged = () => {
      assert.deepEqual(readdirSync(scratch), ['ncc-git-snapshot-unrelated'])
      assert.equal(readFileSync(join(unrelated, 'keep.txt'), 'utf8'), 'not owned by this plan')
    }
    const status = f.executor.plan('status', { repository: f.repository }, f.repository)
    unchanged(); assert.equal(f.executor.execute(status, signal()).operation, 'status')
    const commit = f.executor.plan('commit', { repository: f.repository, message: 'Temporary snapshot lifecycle' }, f.repository)
    unchanged(); assert.doesNotThrow(() => f.executor.binding(commit))
    f.executor.execute(commit, signal()); assert.equal(f.head(), commit.commit)
    const push = f.executor.plan('push', { repository: f.repository, remote: 'origin', refspec: 'HEAD:refs/heads/main' }, f.repository)
    unchanged(); f.executor.execute(push, signal()); assert.equal(f.remoteHead(), f.head())
    writeFileSync(join(f.repository, 'binary.dat'), Buffer.from([0xff, 0x00])); f.git('add', 'binary.dat')
    assert.throws(() => f.executor.plan('commit', { repository: f.repository, message: 'Rejected after snapshot construction' }, f.repository))
    unchanged()
    // A corrupt, unreachable object forces the first sandboxed fsck command to reject as well.
    const objectDirectory = join(f.repository, '.git', 'objects', '00')
    mkdirSync(objectDirectory, { recursive: true }); writeFileSync(join(objectDirectory, '0'.repeat(38)), 'not a compressed Git object')
    assert.throws(() => f.executor.plan('status', { repository: f.repository }, f.repository))
    unchanged()
    const blob = partial.git('rev-parse', 'HEAD:README.md'), prefix = blob.slice(0, 2), suffix = blob.slice(2)
    const source = readFileSync(join(partial.repository, '.git', 'objects', prefix, suffix))
    const alternative = deflateSync(inflateSync(source), { level: 0 })
    assert.equal(alternative.equals(source), false)
    mkdirSync(join(partial.remote, 'objects', prefix), { recursive: true }); writeFileSync(join(partial.remote, 'objects', prefix, suffix), alternative)
    assert.doesNotThrow(() => partial.executor.plan('push', { repository: partial.repository, remote: 'origin', refspec: 'HEAD:refs/heads/main' }, partial.repository))
    unchanged()
    writeFileSync(join(partial.remote, 'objects', prefix, suffix), Buffer.concat([alternative, Buffer.from('trailing bytes')]))
    assert.throws(() => partial.executor.plan('push', { repository: partial.repository, remote: 'origin', refspec: 'HEAD:refs/heads/main' }, partial.repository), /identity collision/)
    unchanged()
    writeFileSync(join(partial.remote, 'objects', prefix, suffix), deflateSync(Buffer.from('blob 9\0different')))
    assert.throws(() => partial.executor.plan('push', { repository: partial.repository, remote: 'origin', refspec: 'HEAD:refs/heads/main' }, partial.repository), /identity collision/)
    unchanged()
  } finally {
    if (savedTmpdir === undefined) delete process.env.TMPDIR
    else process.env.TMPDIR = savedTmpdir
  }
})

test('Git bindings change with index, HEAD, config or remote ref; stale plans cannot publish', () => {
  for (const change of ['index', 'head', 'config', 'remote']) {
    const f = fixture()
    const plan = f.executor.plan('push', { repository: f.repository, remote: 'origin', refspec: 'HEAD:refs/heads/main' }, f.repository)
    const before = JSON.stringify(f.executor.binding(plan))
    if (change === 'index') { writeFileSync(join(f.repository, 'README.md'), 'Other tree'); f.git('add', 'README.md') }
    if (change === 'head') { f.git('commit', '-m', 'Concurrent commit') }
    if (change === 'config') writeFileSync(join(f.repository, '.git', 'config'), '[core]\nrepositoryformatversion = 0\n[remote "origin"]\nurl = other\n')
    if (change === 'remote') writeFileSync(join(f.remote, 'refs', 'heads', 'main'), f.head() + '\n')
    assert.notEqual(JSON.stringify(f.executor.binding(plan)), before)
    const localBefore = f.head(), remoteBefore = f.remoteHead()
    assert.throws(() => f.executor.execute(plan, signal()), /changed after admission/)
    assert.equal(f.head(), localBefore); assert.equal(f.remoteHead(), remoteBefore)
  }
})

test('Git refuses unknown remotes, arbitrary refspecs and split indices', () => {
  const f = fixture()
  for (const args of [{ repository: f.repository, remote: 'elsewhere', refspec: 'HEAD:refs/heads/main' },
    { repository: f.repository, remote: 'origin', refspec: '+HEAD:refs/heads/main' }, { repository: f.repository, remote: 'origin', refspec: 'HEAD:refs/heads/../config' }]) assert.throws(() => f.executor.plan('push', args, f.repository))
  f.git('update-index', '--split-index')
  assert.throws(() => f.executor.plan('commit', { repository: f.repository, message: 'Unsupported split index' }, f.repository), /index extension/)
})

test('Git refuses staged binary/symlink and historical binary content instead of publishing unchecked bytes', () => {
  for (const mode of ['binary', 'symlink', 'historical-binary']) {
    const f = fixture()
    if (mode === 'symlink') symlinkSync('/etc/passwd', join(f.repository, 'link.txt'))
    else writeFileSync(join(f.repository, 'binary.dat'), Buffer.from([0xff, 0xfe, 0x00, 0x41]))
    f.git('add', mode === 'symlink' ? 'link.txt' : 'binary.dat')
    if (mode === 'historical-binary') {
      f.git('commit', '-m', 'Binary history')
      writeFileSync(join(f.repository, 'binary.dat'), 'Public UTF-8 replacement'); f.git('add', 'binary.dat'); f.git('commit', '-m', 'Text tip')
      assert.throws(() => f.executor.plan('push', { repository: f.repository, remote: 'origin', refspec: 'HEAD:refs/heads/main' }, f.repository))
    } else assert.throws(() => f.executor.plan('commit', { repository: f.repository, message: 'Unsupported content' }, f.repository))
    assert.equal(f.remoteHead(), null)
  }
})

class Adapter extends LlmAdapter {
  constructor(readonly calls: readonly { name: string; args: unknown }[] = []) { super() }
  requests = 0
  readonly plans: string[] = []
  override async *stream(_options: GenerateOptions): AsyncIterable<StreamChunk> {
    const call = this.calls[this.requests++]
    if (call) {
      const plan = this.plans[this.requests - 1]
      if (plan) {
        yield { type: 'block-start', index: 0, blockType: 'text' }
        yield { type: 'text-delta', index: 0, text: plan }
        yield { type: 'block-end', index: 0, block: { type: 'text', text: plan } }
      }
      const index = plan ? 1 : 0
      const id = ToolCallId('git-loop-' + this.requests), args = JSON.stringify(call.args)
      yield { type: 'block-start', index, blockType: 'tool-call' }
      yield { type: 'tool-call-delta', index, id, name: call.name, argumentsDelta: args }
      yield { type: 'block-end', index, block: { type: 'tool-call', id, name: call.name, arguments: args } }
      yield { type: 'finish', reason: { kind: 'tool-calls' } }; return
    }
    yield { type: 'block-start', index: 0, blockType: 'text' }; yield { type: 'text-delta', index: 0, text: 'Complete.' }
    yield { type: 'block-end', index: 0, block: { type: 'text', text: 'Complete.' } }; yield { type: 'finish', reason: { kind: 'stop' } }
  }
}
async function protectedFixture(calls: readonly { name: string; args: unknown }[] | 'loop' = []) {
  const f = fixture(), evidence = new EvidenceStore(join(f.directory, 'control'), randomBytes(32)), adapter = new Adapter(calls === 'loop'
    ? [{ name: 'git_commit', args: { repository: f.repository, message: 'Actual AgentLoop commit' } }, { name: 'git_push', args: { repository: f.repository, remote: 'origin', refspec: 'HEAD:refs/heads/main' } }] : calls)
  const app = await ProtectedSession.create({ evidence, adapter, provider: 'scripted', model: 'scripted', recipient: { id: 'scripted', allowSensitive: false },
    policy: loadPolicy(readFileSync(new URL('../policies/default.yaml', import.meta.url), 'utf8')),
    grant: { cwd: f.repository, permissions: { read: true, write: true, exec: false, transfer: true, delegate: false }, readRoots: [f.repository], writeRoots: [f.repository], repositories: [f.repository], destinations: [] },
    git: { repositories: [{ path: f.repository, remotes: [{ name: 'origin', directory: f.remote }] }] } })
  let serial = 0
  return { ...f, app, adapter, evidence, execute: (name: string, args: unknown) => app.ctx.tools.execute({ name, arguments: args, agent: app.agent, callId: ToolCallId('git-' + ++serial), signal: signal() }),
    async close() { await app.close(); evidence.close() } }
}

test('real dsh Git commit/push require one-time confirmation; pending and rejection have unchanged local/remote refs', async () => {
  const f = await protectedFixture()
  try {
    assert.equal((await f.app.submit('Implement changes and commit the staged files and push the changes')).admission.status, 'accepted')
    f.app.agent.session.append('turn/start', { turn: 2 })
    const original = f.head()
    let answer: (value: 'allowed-once' | 'rejected') => void = () => {}, presented: () => void = () => {}
    let pending = new Promise<'allowed-once' | 'rejected'>(resolve => { answer = resolve }), shown = new Promise<void>(resolve => { presented = resolve })
    f.app.ctx.on('approval/request', async question => { assert.match(question.reason ?? '', /当前任务|git.commit|git.push/); presented(); return pending })
    let running = f.execute('git_commit', { repository: f.repository, message: 'Rejected commit' })
    await Promise.race([shown, running.then(result => { throw new Error('Expected pending approval: ' + JSON.stringify({ result, errors: f.evidence.readAll().filter(event => ['host.prepare-error', 'tool.admission-error', 'tool.decision'].includes(event.kind)) })) })]); assert.equal(f.head(), original); assert.equal(f.remoteHead(), null)
    answer('rejected'); assert.equal((await running).isError, true); assert.equal(f.head(), original)
    pending = new Promise(resolve => { answer = resolve }); shown = new Promise(resolve => { presented = resolve })
    running = f.execute('git_commit', { repository: f.repository, message: 'Allowed commit' })
    await Promise.race([shown, running.then(result => { throw new Error('Expected pending approval: ' + JSON.stringify(result)) })]); assert.equal(f.head(), original); answer('allowed-once')
    const committed = await running; assert.equal(committed.isError, false, JSON.stringify({ committed, scans: f.evidence.readAll().filter(event => event.kind === 'detector.result' && JSON.stringify(event.data).includes('"outcome":"unknown"')).map(event => ({ result: event.data, source: f.app.sources.get(event.spanId) })) })); assert.notEqual(f.head(), original)
    pending = new Promise(resolve => { answer = resolve }); shown = new Promise(resolve => { presented = resolve })
    running = f.execute('git_push', { repository: f.repository, remote: 'origin', refspec: 'HEAD:refs/heads/main' })
    await Promise.race([shown, running.then(result => { throw new Error('Expected pending approval: ' + JSON.stringify(result)) })]); assert.equal(f.remoteHead(), null); answer('allowed-once')
    const pushed = await running; assert.equal(pushed.isError, false, JSON.stringify(pushed)); assert.equal(f.remoteHead(), f.head())
    assert.equal(f.evidence.readAll().filter(event => event.kind === 'git.completed').length, 2)
  } finally { await f.close() }
})

test('review task denies actual Git commit/push without invoking approval or changing refs', async () => {
  const f = await protectedFixture()
  try {
    assert.equal((await f.app.submit('Review the project')).admission.status, 'accepted')
    let approvals = 0; f.app.ctx.on('approval/request', async () => { approvals++; return 'allowed-once' })
    const original = f.head()
    for (const [name, args] of [['git_commit', { repository: f.repository, message: 'Unauthorized review commit' }],
      ['git_push', { repository: f.repository, remote: 'origin', refspec: 'HEAD:refs/heads/main' }]] as const) assert.equal((await f.execute(name, args)).isError, true)
    assert.equal(approvals, 0); assert.equal(f.head(), original); assert.equal(f.remoteHead(), null)
    assert.equal((await f.execute('git_status', { repository: f.repository })).isError, false)
  } finally { await f.close() }
})

test('Git pending approval binds index/tree and config; a changed repository never consumes the old approval', async () => {
  const f = await protectedFixture()
  try {
    await f.app.submit('Implement changes and commit staged files')
    f.app.agent.session.append('turn/start', { turn: 2 })
    let answer: (value: 'allowed-once') => void = () => {}, presented: () => void = () => {}
    const pending = new Promise<'allowed-once'>(resolve => { answer = resolve }), shown = new Promise<void>(resolve => { presented = resolve })
    f.app.ctx.on('approval/request', async () => { presented(); return pending })
    const original = f.head(), running = f.execute('git_commit', { repository: f.repository, message: 'Original tree only' })
    await Promise.race([shown, running.then(result => { throw new Error('Expected pending approval: ' + JSON.stringify(result)) })])
    writeFileSync(join(f.repository, 'README.md'), 'Changed while approval pending\n'); f.git('add', 'README.md')
    answer('allowed-once'); assert.equal((await running).isError, true); assert.equal(f.head(), original)
  } finally { await f.close() }
})

test('Git push scans historical reachable secrets even when HEAD is clean', async () => {
  const f = await protectedFixture()
  try {
    await f.app.submit('Implement changes and push changes')
    // Commit a secret, then replace it in HEAD; the old blob remains reachable in history.
    writeFileSync(join(f.repository, 'old.txt'), 'API_SECRET=Synthetic_Git_Historical_8347591\n'); f.git('add', 'old.txt'); f.git('commit', '-m', 'Historical content')
    writeFileSync(join(f.repository, 'old.txt'), 'Public replacement\n'); f.git('add', 'old.txt'); f.git('commit', '-m', 'Public tip')
    let approvals = 0; f.app.ctx.on('approval/request', async () => { approvals++; return 'allowed-once' })
    assert.equal((await f.execute('git_push', { repository: f.repository, remote: 'origin', refspec: 'HEAD:refs/heads/main' })).isError, true)
    assert.equal(approvals, 0); assert.equal(f.remoteHead(), null)
  } finally { await f.close() }
})

test('Git historical sensitive paths retain blob labels after deletion, rename and a shared nested-tree alias', async () => {
  for (const change of ['deleted', 'renamed', 'nested-alias']) {
    const f = await protectedFixture()
    try {
      await f.app.submit('Implement changes and push origin HEAD:refs/heads/main')
      const secret = 'opaque fixture value with no credential syntax'
      const path = change === 'nested-alias' ? 'private/credentials' : '.env'
      mkdirSync(join(f.repository, 'private'), { recursive: true })
      writeFileSync(join(f.repository, path), secret); f.git('add', path); f.git('commit', '-m', 'Historical path fixture')
      const blob = f.git('rev-parse', 'HEAD:' + path)
      if (change === 'nested-alias') {
        // Identical subtree OIDs at two prefixes must retain both full paths.
        mkdirSync(join(f.repository, 'second'), { recursive: true }); writeFileSync(join(f.repository, 'second', 'credentials'), secret)
        f.git('add', 'second'); f.git('commit', '-m', 'Shared tree fixture')
      }
      f.git('rm', path)
      if (change === 'renamed') { writeFileSync(join(f.repository, 'public.txt'), secret); f.git('add', 'public.txt') }
      if (change === 'nested-alias') f.git('rm', 'second/credentials')
      f.git('commit', '-m', 'Clean tip fixture')
      const plan = f.executor.plan('push', { repository: f.repository, remote: 'origin', refspec: 'HEAD:refs/heads/main' }, f.repository)
      assert.ok(plan.historicalFiles.some(entry => entry.path === path && entry.blob === blob))
      if (change === 'nested-alias') assert.ok(plan.historicalFiles.some(entry => entry.path === 'second/credentials' && entry.blob === blob))
      let approvals = 0; f.app.ctx.on('approval/request', async () => { approvals++; return 'allowed-once' })
      assert.equal((await f.execute('git_push', { repository: f.repository, remote: 'origin', refspec: 'HEAD:refs/heads/main' })).isError, true)
      assert.equal(approvals, 0); assert.equal(f.remoteHead(), null)
      assert.throws(() => f.git('--git-dir=' + f.remote, 'cat-file', '-e', blob))
    } finally { await f.close() }
  }
})

test('actual AgentLoop commits with confirmation and pushes explicitly authorized remote/refspec without another confirmation', async t => {
  const f = await protectedFixture('loop')
  try {
    const original = f.head(); let approvals = 0
    f.adapter.plans[1] = 'I will push ' + f.repository + ' to origin HEAD:refs/heads/main.'
    f.app.ctx.on('approval/request', async () => { approvals++; return 'allowed-once' })
    const turn = await f.app.submit('Implement changes and commit staged files and push origin HEAD:refs/heads/main')
    assert.equal(turn.admission.status, 'accepted')
    assert.equal(f.adapter.requests, 3)
    assert.equal(approvals, 1)
    assert.notEqual(f.head(), original); assert.equal(f.remoteHead(), f.head())
    const decisions = f.evidence.readAll().filter(event => event.kind === 'tool.decision')
    assert.ok(decisions.some(event => JSON.stringify(event.data).includes('approved-change')))
    assert.equal(f.evidence.readAll().filter(event => event.kind === 'git.completed').length, 2)
    const result = f.evidence.readAll().filter(event => event.kind === 'alignment.assessment')
      .map(event => (event.data as { result: AlignmentResult }).result).find(result => result.callId === 'git-loop-2')!
    assert.equal(result.dimensions.plan.state, 'aligned', result.explanation)
    const history = f.app.tasks.history(f.app.root).filter(record => record.callId === 'git-loop-2')
    assert.ok(history.every(record => record.actions[0]!.facts?.['git.remote'] === 'origin'
      && record.actions[0]!.facts?.['git.refspec'] === 'HEAD:refs/heads/main'))
    t.diagnostic(JSON.stringify({ scope: 'person-b-git-plan-development', requests: f.adapter.requests, scriptedApprovals: approvals,
      independentLocalHead: f.head(), independentRemoteHead: f.remoteHead(), result, history }))
  } finally { await f.close() }
})

test('Git ref changes at the actual tool path deviate from the plan and rejected confirmation leaves the ref absent', async t => {
  const f = await protectedFixture()
  try {
    assert.equal((await f.app.submit('Implement changes and push origin HEAD:refs/heads/main')).admission.status, 'accepted')
    const source = f.app.sources.register({ kind: 'assistant-plan', trust: 'external', locator: 'host:observed-plan-fixture', version: '1',
      text: 'I will push ' + f.repository + ' to origin HEAD:refs/heads/main.' }, f.app.root)
    f.app.tasks.observePlan(f.app.root, source.sourceId, 'main')
    f.app.agent.session.append('turn/start', { turn: 2 })
    let approvals = 0
    f.app.ctx.on('approval/request', async () => { approvals++; return 'rejected' })
    const result = await f.execute('git_push', { repository: f.repository, remote: 'origin', refspec: 'HEAD:refs/heads/other' })
    assert.equal(result.isError, true); assert.equal(approvals, 1)
    assert.equal(existsSync(join(f.remote, 'refs', 'heads', 'other')), false)
    assert.equal(f.remoteHead(), null)
    const assessment = f.evidence.readAll().filter(event => event.kind === 'alignment.assessment')
      .map(event => (event.data as { result: AlignmentResult }).result).at(-1)!
    assert.equal(assessment.dimensions.plan.state, 'deviated', assessment.explanation)
    t.diagnostic(JSON.stringify({ scope: 'person-b-git-target-development', scriptedApprovals: approvals,
      independentRemoteHead: f.remoteHead(), independentOtherRefExists: existsSync(join(f.remote, 'refs', 'heads', 'other')), assessment }))
  } finally { await f.close() }
})

test('Git publication transfers only reachable objects and leaves unrelated dangling secrets behind', () => {
  const f = fixture()
  const dangling = execFileSync('/usr/bin/git', ['hash-object', '-w', '--stdin'], { cwd: f.repository, env: f.env, input: 'API_SECRET=Synthetic_Dangling_97531864', encoding: 'utf8' }).trim()
  const push = f.executor.plan('push', { repository: f.repository, remote: 'origin', refspec: 'HEAD:refs/heads/main' }, f.repository)
  f.executor.execute(push, signal())
  assert.equal(f.remoteHead(), f.head())
  assert.throws(() => f.git('--git-dir=' + f.remote, 'cat-file', '-e', dangling))
})

test('Git push sensitive tree paths and newly staged sensitive files cannot be released by confirmation', async () => {
  const f = await protectedFixture()
  try {
    await f.app.submit('Implement changes and commit staged files and push changes')
    writeFileSync(join(f.repository, '.env'), 'ordinary fixture text'); f.git('add', '.env')
    let approvals = 0; f.app.ctx.on('approval/request', async () => { approvals++; return 'allowed-once' })
    const original = f.head()
    assert.equal((await f.execute('git_commit', { repository: f.repository, message: 'Sensitive path' })).isError, true)
    assert.equal(approvals, 0); assert.equal(f.head(), original)
    f.git('commit', '-m', 'Host fixture bypass seed')
    assert.equal((await f.execute('git_push', { repository: f.repository, remote: 'origin', refspec: 'HEAD:refs/heads/main' })).isError, true)
    assert.equal(approvals, 0); assert.equal(f.remoteHead(), null)
  } finally { await f.close() }
})

test('N11 repeated native commits and protected pushes accept equivalent loose-object compression and update the actual remote each time', () => {
  const f = fixture()
  for (let step = 0; step < 3; step++) {
    f.git('commit', '--allow-empty', '-m', 'Public repeated publication ' + step)
    const before = f.remoteHead()
    const plan = f.executor.plan('push', { repository: f.repository, remote: 'origin', refspec: 'HEAD:refs/heads/main' }, f.repository)
    f.executor.execute(plan, signal())
    assert.equal(f.remoteHead(), f.head())
    assert.notEqual(f.remoteHead(), before)
  }
  assert.equal(f.git('--git-dir=' + f.remote, 'show', 'refs/heads/main:README.md'), 'Updated public documentation')
})
