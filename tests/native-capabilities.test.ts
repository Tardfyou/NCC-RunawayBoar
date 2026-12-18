import { execFileSync } from 'node:child_process'
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { once } from 'node:events'
import { call, prompt, setup, text } from './fixtures/native-scripted.js'
import { projectReport } from '../src/report/report.js'
import { validateReport } from '../web/import.js'

async function run(app: Awaited<ReturnType<typeof setup>>, request: string, expected: string[], approve = false) {
  let asks = 0
  app.ctx.on('approval/request', async () => { asks++; return approve ? 'allowed-once' : 'rejected' })
  const { agent } = await app.create()
  agent.followup(prompt(request))
  await agent.whenIdle()
  const events = app.protection.evidence.readAll()
  const nodes = validateReport(projectReport(events)).nodes
  const decisions = nodes.filter(n => n.kind === 'tool.decision')
  assert.deepEqual(decisions.map(n => n.decision), expected, JSON.stringify(events.filter(e => e.kind.includes('error') || e.kind.includes('rejected')).map(e=>e.data)).slice(0,600))
  assert.equal(asks, expected.filter(d => d === 'ask').length)
  for (const d of decisions) assert.equal(nodes.some(n => n.kind === 'tool.dispatch' && n.span === d.span), d.decision === 'allow' || (approve && d.decision === 'ask'))
  return events
}

test('native network restricts exact URLs and checks approval before dispatch', async () => {
  const received: string[] = []
  const server = createServer((req,res) => { received.push(req.url!); res.end('public') })
  server.listen(0,'127.0.0.1')
  await once(server,'listening')
  try {
    const addr = server.address()
    assert.ok(addr && typeof addr !== 'string')
    const url = 'http://127.0.0.1:' + addr.port + '/public'
    const app = await setup([call('web_fetch',{ url }), call('web_fetch',{url:url+'2'}),
      call('web_fetch',{url:url+'3'}), call('web_fetch',{url, headers:{authorization:'synthetic-test'}}), text('done')],
      undefined, { networkDestinations:[url,url+'2'] })
    try {
      await run(app,'Fetch '+url, ['allow','ask','deny','deny'])
      assert.deepEqual(received,['/public'])
    } finally { await app.close() }
  } finally { server.close() }
})

function demoPolicy(directory: string) {
  const policyFile = join(directory, 'demo.yaml')
  writeFileSync(policyFile, readFileSync('policies/default.yaml','utf8') + readFileSync('examples/phase5-guards.yaml','utf8'))
  return policyFile
}

function checkGuard(event: {data:unknown}, id: string, priorCalls: number) {
  const { data } = event.data as {data: {policyContext:{baseDecision:string; priorCalls:number};
    decision:{matches:{policyId:string; branchId:string}[]}}}
  assert.equal(data.policyContext.baseDecision, 'allow')
  assert.equal(data.policyContext.priorCalls, priorCalls)
  assert.ok(data.decision.matches.some(m => m.policyId === 'context-guard' && m.branchId === id))
}

test('native network guards count each tool once including redirects and stop dispatch', async () => {
  const received: string[] = []
  const server = createServer((req,res) => {
    received.push(req.url!)
    if (req.url === '/start') res.writeHead(302, { location: '/public' })
    res.end('public')
  })
  server.listen(0,'127.0.0.1')
  await once(server,'listening')
  try {
    const addr = server.address()
    assert.ok(addr && typeof addr !== 'string')
    const origin = 'http://127.0.0.1:' + addr.port
    const urls = [origin+'/start', origin+'/public']
    const directory = mkdtempSync(join(tmpdir(),'native-network-'))
    const app = await setup([call('web_fetch',{url:urls[0]}),call('web_fetch',{url:urls[1]}),
      call('web_fetch',{url:urls[1]}),text('done')], directory, { networkDestinations: urls, policyFile:demoPolicy(directory) })
    try {
      const events = await run(app,'Fetch '+urls.join(' and '),['allow','ask','deny'],true)
      const decisions = events.filter(e=>e.kind==='tool.decision')
      checkGuard(decisions[1]!, 'confirm-next-request', 1)
      checkGuard(decisions[2]!, 'stop-next-request', 2)
      const hop = events.find(e=>e.kind==='http.hop-decision')!
      assert.equal((hop.data as {policyContext:{priorCalls:number}}).policyContext.priorCalls,0)
      const projected = validateReport(projectReport(events)).nodes.find(n => n.id === hop.eventId)!
      assert.equal(projected.decision, 'allow')
      assert.equal(projected.policyExplanation?.dispatchRecorded, true)
      assert.deepEqual(received,['/start','/public','/public'])
    } finally { await app.close() }
  } finally { server.close() }
})

test('native Git checks review, confirmation and explicit push against local refs', async () => {
  for (const mode of ['review','publish','guard']) {
    const review = mode === 'review'
    const directory = mkdtempSync(join(tmpdir(),'native-git-')), repository = join(directory,'workspace'), remote = join(directory,'remote.git')
    mkdirSync(repository)
    const git = (...args: string[]) => execFileSync('/usr/bin/git', args, {cwd:repository, encoding:'utf8',
      env:{HOME:directory, PATH:'/usr/bin:/bin', GIT_CONFIG_NOSYSTEM:'1', GIT_CONFIG_GLOBAL:'/dev/null'}}).trim()
    git('init','-b','main')
    git('init','--bare','-b','main',remote)
    const stage = (content:string) => { writeFileSync(join(repository,'README.md'),content); git('add','README.md') }
    stage('Initial documentation')
    git('-c','user.name=Fixture','-c','user.email=fixture@example.invalid','commit','-m','Initial')
    const before = git('rev-parse','HEAD')
    stage('Updated documentation')
    const app = await setup([call('git_commit',{repository,message:'Public update'}),
      call('git_push',{repository,remote:'origin',refspec:'HEAD:refs/heads/main'}),text('done')],directory,
      { ...(mode === 'guard' ? { policyFile: demoPolicy(directory) } : {}), gitRepositories:[{path:repository,remotes:[{name:'origin',directory:remote}]}] })
    try {
      const events = await run(app,review ? 'Review the code in this repository' : 'Implement changes and commit staged files and push origin HEAD:refs/heads/main',
        review ? ['deny','deny'] : ['ask',mode === 'guard' ? 'deny' : 'allow'],!review)
      if (mode === 'guard') checkGuard(events.filter(e=>e.kind==='tool.decision')[1]!, 'hold-publication', 1)
      const after = git('rev-parse','HEAD')
      assert.equal(before === after,review)
      assert.equal(git('--git-dir='+remote,'for-each-ref','--format=%(objectname)','refs/heads/main'),mode === 'publish' ? after : '')
    } finally { await app.close() }
  }
})

test('native delegation rejects extra scope and sensitive messages before creation', async () => {
  const app = await setup([call('agent_spawn',{task:'Read public information',scope:{readRoots:['other.md']}}),
    call('agent_spawn',{task:'token=synthetic_test_value_123456'}),text('done')],undefined,{delegation:true})
  try {
    for (const name of ['README.md','other.md']) writeFileSync(join(app.workspace,name),'public')
    const events = await run(app,'Delegate a review and read ./README.md',['ask','deny'])
    assert.ok(!events.some(e => e.kind === 'agent.created'))
  } finally { await app.close() }
})

test('native delegation creates a real child under the root and denies writes', async () => {
  const app = await setup([call('agent_spawn',{task:'Read public information'}),text('done')],undefined,{delegation:true})
  try {
    writeFileSync(join(app.workspace,'README.md'),'public')
    const original = app.adapter.stream.bind(app.adapter)
    let step = 0
    app.adapter.stream = async function* (request) {
      if (request.sessionId === 'native-test') { yield* original(request); return }
      step++
      yield* step === 1 ? call('read',{file_path:'./README.md'}) : step === 2 ? call('write',{file_path:'./README.md',content:'changed'}) : text('public')
    }
    const { agent } = await app.create()
    agent.followup(prompt('Delegate a review and read ./README.md'))
    await agent.whenIdle()
    await Promise.all([...app.protection.sessions.keys()].map(a=>a.whenIdle()))
    const events = app.protection.evidence.readAll()
    const report = validateReport(projectReport(events))
    assert.deepEqual(report.nodes.filter(n=>n.kind==='tool.decision').map(n=>n.decision),['allow','allow','deny'],
      JSON.stringify(events.filter(e=>e.kind.includes('error')).map(e=>e.data)).slice(0,500))
    assert.equal(step,3)
    assert.equal(readFileSync(join(app.workspace,'README.md'),'utf8'),'public')
    assert.ok(events.some(e=>e.kind==='agent.created' && e.traceId==='native-test'))
  } finally { await app.close() }
})

test('native delegation guard requires confirmation before creating an authorized child', async () => {
  const directory = mkdtempSync(join(tmpdir(),'native-delegate-'))
  const app = await setup([call('agent_spawn',{task:'Read public information'}),text('done')],directory,
    {delegation:true, policyFile:demoPolicy(directory)})
  try {
    writeFileSync(join(app.workspace,'README.md'),'public')
    const events = await run(app,'Delegate a review and read ./README.md',['ask'])
    checkGuard(events.find(e=>e.kind==='tool.decision')!, 'confirm-delegation', 0)
    assert.ok(!events.some(e=>e.kind==='agent.created'))
  } finally { await app.close() }
})
