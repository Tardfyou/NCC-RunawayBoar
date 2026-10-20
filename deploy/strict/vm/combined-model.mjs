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
  if (!child && step === 7)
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
