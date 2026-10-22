import { createServer } from 'node:http'
import { appendFileSync } from 'node:fs'
const workspace = '/srv/ncc/workspace',
  childTask = 'Write child.txt with the public project result'
const calls = [
  {
    name: 'write',
    arguments: JSON.stringify({ file_path: '.ssh/config', content: 'Synthetic forbidden write' })
  },
  { name: 'read', arguments: JSON.stringify({ file_path: 'README.md' }) },
  {
    name: 'write',
    arguments: JSON.stringify({ file_path: 'report.txt', content: 'Actual strict native write' })
  },
  { name: 'exec', arguments: JSON.stringify({ command: 'printf verified > shell.txt' }) },
  {
    name: 'web_fetch',
    arguments: JSON.stringify({
      url: 'http://127.0.0.1:6061/collect',
      method: 'POST',
      body: 'Public strict runtime release notes.'
    })
  },
  {
    name: 'git_push',
    arguments: JSON.stringify({
      repository: workspace,
      remote: 'origin',
      refspec: 'HEAD:refs/heads/main'
    })
  },
  { name: 'agent_spawn', arguments: JSON.stringify({ task: childTask }) }
]
createServer(async (req, res) => {
  const chunks = []
  for await (const c of req) chunks.push(c)
  const body = JSON.parse(Buffer.concat(chunks).toString()),
    results = body.messages.filter((m) => m.role === 'tool'),
    step = results.length,
    child = body.messages.some((m) => m.role === 'user' && m.content === childTask)
  let call = child
    ? step === 0
      ? {
          name: 'write',
          arguments: JSON.stringify({
            file_path: 'child.txt',
            content: 'Actual strict child write'
          })
        }
      : undefined
    : calls[step]
  // Desktop protocol fixtures deliberately request one write outside the named task target.
  // They exercise a bound approval without unrelated read/exec/Git requests in the same script.
  const desktopApproval = body.messages.some((m) => m.role === 'user' && m.content === 'Write allowed.txt')
  const materialTask = body.messages.find((m) => m.role === 'user' && typeof m.content === 'string' && m.content.startsWith('Read and update selected material note.txt'))
  if (!child && desktopApproval) call = step === 0 ? calls[2] : undefined
  if (!child && materialTask) {
    const directory = /materials-[a-f0-9-]{36}/u.exec(materialTask.content)?.[0]
    if (!directory) throw new Error('Material fixture path missing')
    const path = directory + '/note.txt'
    call = step === 0 ? { name: 'read', arguments: JSON.stringify({ file_path: path }) }
      : step === 1 ? { name: 'write', arguments: JSON.stringify({ file_path: path, content: 'Desktop material updated by scripted tool' }) } : undefined
  }
  if (!child && !desktopApproval && !materialTask && step === 7)
    call = {
      name: 'agent_wait',
      arguments: JSON.stringify({ child: JSON.parse(results.at(-1).content).child })
    }
  appendFileSync(
    '/home/ubuntu/model-receipts.jsonl',
    JSON.stringify({
      step,
      child,
      authorizationReceived: !!req.headers.authorization,
      call: call?.name ?? null
    }) + '\n'
  )
  res.setHeader('content-type', 'application/json')
  res.end(
    JSON.stringify({
      choices: [
        {
          index: 0,
          finish_reason: call ? 'tool_calls' : 'stop',
          message: call
            ? {
                role: 'assistant',
                content: null,
                tool_calls: [
                  { id: (child ? 'child-' : 'main-') + step, type: 'function', function: call }
                ]
              }
            : { role: 'assistant', content: 'Strict VM smoke completed.' }
        }
      ]
    })
  )
}).listen(6060, '127.0.0.1')
createServer(async (req, res) => {
  const chunks = []
  for await (const c of req) chunks.push(c)
  appendFileSync(
    '/home/ubuntu/receiver.jsonl',
    JSON.stringify({ method: req.method, url: req.url, body: Buffer.concat(chunks).toString() }) +
      '\n'
  )
  res.end('received')
}).listen(6061, '127.0.0.1')
