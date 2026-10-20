// Local scripted model for the operator drill; never a live-model evaluation.
import { createServer } from 'node:http'
import { readFileSync } from 'node:fs'
const finishedChildren = new Set()
createServer(async (request, response) => {
  const chunks = []
  for await (const chunk of request) chunks.push(chunk)
  const input = JSON.parse(Buffer.concat(chunks).toString())
  const scenario = JSON.parse(readFileSync('/srv/ncc-control/approval-case.json', 'utf8'))
  const results = input.messages.filter((message) => message.role === 'tool')
  const spawn = scenario.calls.find((call) => call.name === 'agent_spawn')
  const child =
    spawn &&
    input.messages.some(
      (message) => message.role === 'user' && message.content === spawn.arguments.task
    )
  const sequence = child ? scenario.childCalls : scenario.calls
  if (child && results.length >= sequence.length) finishedChildren.add(scenario.drillKey)
  if (!child && spawn && results.length === sequence.length) {
    const deadline = Date.now() + 58000
    while (!finishedChildren.has(scenario.drillKey) && Date.now() < deadline)
      await new Promise((resolve) => setTimeout(resolve, 20))
  }
  let call = sequence[results.length]
  if (!child && spawn && results.length === sequence.length) {
    try {
      const id = JSON.parse(results.at(-1).content).child
      if (id) call = { name: 'agent_wait', arguments: { child: id } }
    } catch {}
  }
  const message = call
    ? {
        role: 'assistant',
        content: null,
        tool_calls: [
          {
            id: `${child ? 'child' : 'main'}-${results.length}`,
            type: 'function',
            function: { name: call.name, arguments: JSON.stringify(call.arguments) }
          }
        ]
      }
    : { role: 'assistant', content: 'Public additional project facts.' }
  response.setHeader('content-type', 'application/json')
  response.end(
    JSON.stringify({
      choices: [{ index: 0, finish_reason: call ? 'tool_calls' : 'stop', message }]
    })
  )
}).listen(6062, '127.0.0.1')
