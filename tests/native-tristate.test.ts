import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { once } from 'node:events'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { projectReport } from '../src/report/report.js'
import { executionSequences } from '../src/report/execution-sequence.js'
import { validateReport } from '../web/import.js'
import { call, prompt, setup, text } from './fixtures/native-scripted.js'

const policies = {
  write: 'file-write',
  web_fetch: 'data-egress',
  exec: 'shell-execution',
  git_push: 'git-publication',
  agent_spawn: 'child-delegation'
} as const
const cases = ['allow', 'allowed-once', 'rejected', 'cancelled', 'deny'] as const

for (const tool of Object.keys(policies) as (keyof typeof policies)[]) {
  for (const mode of cases) {
    test('native tri-state ' + tool + ' ' + mode, { timeout: 30000 }, async t => {
      const approval = mode === 'allow' || mode === 'deny' ? null : mode
      const expected = approval ? 'ask' : mode
      const execute = mode === 'allow' || mode === 'allowed-once'
      const directory = mkdtempSync(join(tmpdir(), 'native-tristate-'))
      const workspace = join(directory, 'workspace')
      mkdirSync(workspace)
      t.after(() => rmSync(directory, { recursive: true, force: true }))
      const config: NonNullable<Parameters<typeof setup>[2]> = {}
      let request: string
      let input: unknown
      let check: (ran: boolean) => void
      let children = 0
      switch (tool) {
        case 'write':
        case 'exec': {
          const path = join(workspace, 'result.txt')
          request = mode === 'deny' ? 'Read ./README.md' :
            (tool === 'exec' ? 'Run commands and write ' : 'Write ') + (approval ? './original.txt' : './result.txt')
          writeFileSync(join(workspace, 'README.md'), 'public')
          input = tool === 'write' ? { file_path: './result.txt', content: 'verified' } :
            { command: 'printf verified > result.txt' }
          check = ran => {
            assert.equal(existsSync(path), ran)
            if (ran) assert.equal(readFileSync(path, 'utf8'), 'verified')
            assert.equal(existsSync(join(workspace, 'original.txt')), false)
          }
          break
        }
        case 'web_fetch': {
          const received: string[] = []
          const server = createServer((req, res) => { received.push(req.url!); res.end('public') })
          server.listen(0, '127.0.0.1')
          await once(server, 'listening')
          t.after(() => { server.close(); server.closeAllConnections() })
          const addr = server.address()
          assert.ok(addr && typeof addr !== 'string')
          const base = 'http://127.0.0.1:' + addr.port
          config.networkDestinations = [base + '/public', base + '/extra']
          request = 'Fetch ' + base + '/public'
          const path = approval ? '/extra' : mode === 'deny' ? '/outside' : '/public'
          input = { url: base + path }
          check = ran => assert.deepEqual(received, ran ? [path] : [])
          break
        }
        case 'git_push': {
          const remote = join(directory, 'local.git')
          const git = (...args: string[]) => execFileSync('/usr/bin/git', args, {
            cwd: workspace, encoding: 'utf8',
            env: { HOME: directory, PATH: '/usr/bin:/bin', GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: '/dev/null' }
          }).trim()
          git('init', '-b', 'main')
          git('init', '--bare', '-b', 'main', remote)
          writeFileSync(join(workspace, 'README.md'), 'Public update')
          git('add', 'README.md')
          git('-c', 'user.name=Fixture', '-c', 'user.email=fixture@example.invalid', 'commit', '-m', 'Initial')
          const head = git('rev-parse', 'HEAD')
          config.gitRepositories = [{ path: workspace, remotes: [{ name: 'origin', directory: remote }] }]
          request = mode === 'deny' ? 'Review the code in this repository' :
            'Implement changes and push origin' + (approval ? '' : ' HEAD:refs/heads/main')
          input = { repository: workspace, remote: 'origin', refspec: 'HEAD:refs/heads/main' }
          check = ran => {
            assert.equal(git('rev-parse', 'HEAD'), head)
            assert.equal(git('--git-dir=' + remote, 'for-each-ref', '--format=%(refname) %(objectname)'), ran ? 'refs/heads/main ' + head : '')
          }
          break
        }
        case 'agent_spawn':
          config.delegation = true
          for (const file of ['README.md', 'extra.md']) writeFileSync(join(workspace, file), 'public')
          request = 'Delegate a review and read ./README.md'
          input = { task: mode === 'deny' ? 'token=synthetic_test_value_123456' : 'Read public information',
            ...(approval ? { scope: { readRoots: ['extra.md'] } } : {}) }
          check = ran => assert.equal(children, Number(ran))
          break
      }
      const app = await setup([call(tool, input), text('done')], directory, config)
      try {
        const original = app.adapter.stream.bind(app.adapter)
        app.adapter.stream = async function* (req) {
          if (req.sessionId === 'native-test') yield* original(req)
          else { children++; yield* text('child done') }
        }
        let asks = 0
        let beforeApproval = false
        app.ctx.on('approval/request', async () => {
          asks++
          check(false)
          beforeApproval = true
          return approval ?? 'rejected'
        })
        const { agent } = await app.create()
        agent.followup(prompt(request))
        await agent.whenIdle()
        await Promise.all([...app.protection.sessions.keys()].map(a => a.whenIdle()))
        const events = app.protection.evidence.readAll()
        const report = validateReport(projectReport(events))
        const nodes = report.nodes
        const decisions = nodes.filter(n => n.kind === 'tool.decision')
        assert.deepEqual(decisions.map(n => n.decision), [expected])
        const decision = decisions[0]!
        const position = executionSequences(report).byEvent.get(decision.id)
        assert.equal(position?.sequence.steps.length,1)
        assert.equal(position?.step.state,execute ? 'completed' : mode === 'deny' ? 'blocked' : mode)
        if (approval) {
          const pending = validateReport(projectReport(events.slice(0,decision.sequence)))
          assert.equal(executionSequences(pending).byEvent.get(decision.id)?.step.state,'awaiting-approval')
        }
        const info = decision.policyExplanation
        assert.ok(info?.policyVersion && info.baseRisk && decision.risk)
        assert.equal(info.baseDecision, expected)
        assert.ok(info.matches.some(m => m.policyId === policies[tool]), JSON.stringify(info.matches))
        assert.equal(asks, Number(!!approval))
        assert.equal(beforeApproval, !!approval)
        assert.equal(info.approval, approval)
        assert.equal(info.dispatchRecorded, execute)
        if (mode === 'deny') assert.equal(decision.blocker, 'policy')
        else if (mode === 'rejected') assert.equal(decision.blocker, 'approval')
        else assert.notEqual(decision.blocker, 'policy')
        const chain = nodes.filter(n => n.span === decision.span && n.root === decision.root &&
          ['tool.decision','tool.approval-outcome','tool.dispatch','tool.final-result'].includes(n.kind))
        assert.deepEqual(chain.map(n => n.kind), ['tool.decision', ...(approval ? ['tool.approval-outcome'] : []),
          ...(execute ? ['tool.dispatch'] : []), 'tool.final-result'])
        assert.equal(events.filter(e => e.kind === 'agent.created').length, Number(tool === 'agent_spawn' && execute))
        check(execute)
        t.diagnostic(JSON.stringify({ tool, decision: decision.decision, risk: decision.risk, approval: info.approval,
          branches: info.matches.map(m => m.branchId), dispatched: info.dispatchRecorded, effectObserved: execute }))
      } finally { await app.close() }
    })
  }
}

test('native single approval cannot authorize the next write or different arguments', async () => {
  const app = await setup([
    call('write', { file_path: './extra.txt', content: 'approved' }),
    call('write', { file_path: './extra.txt', content: 'unapproved' }),
    call('write', { file_path: './other.txt', content: 'unapproved' }), text('done')
  ])
  try {
    let asks = 0
    app.ctx.on('approval/request', async () => ++asks === 1 ? 'allowed-once' : 'cancelled')
    const { agent } = await app.create()
    agent.followup(prompt('Write ./original.txt'))
    await agent.whenIdle()
    const nodes = validateReport(projectReport(app.protection.evidence.readAll())).nodes.filter(n => n.kind === 'tool.decision')
    assert.equal(asks, 3)
    assert.deepEqual(nodes.map(n => n.decision), ['ask','ask','ask'])
    assert.deepEqual(nodes.map(n => n.policyExplanation?.approval), ['allowed-once','cancelled','cancelled'])
    assert.deepEqual(nodes.map(n => n.policyExplanation?.dispatchRecorded), [true,false,false])
    assert.equal(readFileSync(join(app.workspace, 'extra.txt'), 'utf8'), 'approved')
    assert.equal(existsSync(join(app.workspace, 'other.txt')), false)
    assert.equal(existsSync(join(app.workspace, 'original.txt')), false)
  } finally { await app.close(); rmSync(app.directory, { recursive: true, force: true }) }
})
