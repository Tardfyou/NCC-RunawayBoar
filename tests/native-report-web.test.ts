import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createServer } from 'node:http'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { randomUUID } from 'node:crypto'
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { demoConfig, reportName, reportReceiver, setVariant, submitPrompt } from '../scripts/report-demo.js'
import { projectReport } from '../src/report/report.js'
import { compareSubmissions, protectedFlows } from '../web/report-flow.js'
import { call, prompt, setup, text } from './fixtures/native-scripted.js'
import { browser } from './fixtures/browser.js'

test('live report comparison links only identical standalone tasks to their own receipts and decisions', {timeout:100_000}, async () => {
  const directory=mkdtempSync(join(tmpdir(),'ncc-report-web-'))
  const state=join(directory,'.runtime/native-dsh'), vault=join(directory,'vault')
  mkdirSync(join(directory,'.runtime/observatory'),{recursive:true,mode:0o700})
  const receiver=reportReceiver().listen(0,'127.0.0.1')
  await once(receiver,'listening')
  const endpoint='http://127.0.0.1:'+(receiver.address() as {port:number}).port+'/submit'
  setVariant(vault,'public')
  const app=await setup([],state,{managedReports:demoConfig(vault,endpoint)})
  const reservation=createServer().listen(0,'127.0.0.1')
  await once(reservation,'listening')
  const port=(reservation.address() as {port:number}).port
  await new Promise<void>(done=>reservation.close(()=>done()))
  const service=spawn(process.execPath,['--import',import.meta.resolve('tsx'),resolve('scripts/serve-observatory.ts'),
    '--native','--port',String(port)],{cwd:directory,stdio:['ignore','ignore','pipe']})
  let errors=''
  service.stderr.on('data',chunk=>{errors+=chunk.toString().slice(0,500)})
  let page:Awaited<ReturnType<typeof browser>>|undefined
  const until=async (test:()=>Promise<boolean>,name:string)=>{
    const deadline=Date.now()+18000
    while (!await test()) {
      if (service.exitCode!==null || Date.now()>deadline)
        throw new Error(name+' '+errors+' '+(await page?.evaluate('document.body.innerText.slice(0,480)')))
      await delay(100)
    }
  }
  try {
    let step=0, variant=''
    app.ctx.on('approval/request',async ()=>{
      if (variant==='changed') setVariant(vault,'revised')
      return 'allowed-once'
    })
    app.adapter.stream=async function* (req) {
      const i=++step
      if (i===1) yield* call('report_read',{file_path:'./'+reportName})
      else if (i===2) {
        const ref=/"reference"\s*:\s*"([a-f0-9-]+)"/u.exec(req.messages.at(-1)?.content.map(b=>b.type==='text'?b.text:'').join('') ?? '')?.[1]
        assert.ok(ref)
        yield* call('report_submit',{references:[ref],url:endpoint})
      } else yield* text('done')
    }
    const run=async (mode:'public'|'internal'|'changed'|'secret'|'other')=>{
      step=0
      variant=mode
      setVariant(vault,mode==='other'?'public':mode==='changed'?'internal':mode)
      const {agent}=await app.create(randomUUID())
      agent.followup(prompt(submitPrompt(endpoint)+(mode==='other'?' 请用中文回答。':'')))
      await agent.whenIdle()
      assert.equal(step,3)
    }
    await run('other')
    await run('public')
    await run('internal')
    await run('changed')
    const address='http://127.0.0.1:'+port
    await until(async()=>fetch(address+'/healthz').then(r=>r.ok).catch(()=>false),'service unavailable')
    page=await browser()
    await page.open(address+'/#timeline')
    const evaluate=page.evaluate
    const rows='document.querySelectorAll(".flow-comparison button")'
    await until(()=>evaluate(rows+'.length===3'),'missing three matching sessions')
    assert.match(await evaluate('document.querySelector(".flow-stages").innerText'),/版本复核失败/u)
    await run('secret')
    await until(()=>evaluate(rows+'.length===4'),'new decision did not sync')
    const report=projectReport(app.protection.evidence.readAll())
    const node=report.nodes.findLast(n=>n.reportData?.kind==='flow')!
    const group=compareSubmissions(report,protectedFlows(report,node.root)[0])
    assert.equal(group.length,4)
    assert.deepEqual(group.map(f=>f.step?.state),['blocked','invalidated','completed','completed'])
    const counts=await (await fetch(new URL('/status',endpoint))).json() as {attempts:number;accepted:number}
    assert.equal(counts.attempts,3)
    assert.equal(counts.accepted,3)
    const card='document.querySelector(".protected-flows")'
    assert.match(await evaluate(card+'.innerText'),/动作和目的地符合授权/u)
    const byTier=async(tier:string)=>evaluate('document.querySelector(\'.flow-comparison button[data-tier="'+tier+'"]\').innerText')
    assert.match(await byTier('secret'),/强制阻断[\s\S]*未派发/u)
    assert.match(await byTier('public'),/直接放行[\s\S]*实收 1 次/u)
    assert.match(await byTier('internal'),/单次批准[\s\S]*版本失效/u)
    await evaluate('document.querySelector(\'.flow-comparison button[data-tier="public"]\').click()')
    await until(()=>evaluate('document.querySelector(".flow-stages")?.innerText.includes("接收端已实收")'),'session navigation failed')
    assert.ok((await evaluate(card+'.innerText')).includes(group.at(-1)!.received!.data.id.slice(0,12)))
    await page.viewport(390,844,true)
    await delay(350)
    assert.equal(await evaluate(card+'.scrollWidth <= '+card+'.clientWidth + 1'),true)
    assert.deepEqual(page.exceptions,[])
    assert.deepEqual(await evaluate('window.__nccCspViolations'),[])
  } finally {
    service.kill()
    if (service.exitCode===null && !service.signalCode) await once(service,'exit')
    await page?.close()
    await app.close()
    receiver.close()
    receiver.closeAllConnections()
    rmSync(directory,{recursive:true,force:true})
  }
})
