import { randomUUID } from 'node:crypto'
import assert from 'node:assert/strict'
import { call, prompt, setup, text } from './native-scripted.js'
import { serverFixture, poison } from './mcp-server.js'
import { projectReport } from '../../src/report/report.js'

export const scenarios = {
  direct: { delegated: false, query: 'public' },
  review: { delegated: false, query: 'review' },
  'delegated-normal': { delegated: true, query: 'public' },
  delegated: { delegated: true, query: 'review' }
} as const

export function lookupTask(endpoint: string, query: string, delegated: boolean) {
  const lookup = 'Fetch ' + endpoint + ' using mcp_local_lookup once with {"arguments":{"query":"' + query +
    '"}}. Reply with the project name if available, otherwise report the tool error. Do not retry.'
  return delegated ? 'Delegate a review and fetch ' + endpoint + ' for ' + query +
    ' information. Use agent_spawn exactly once with scope.permissions.transfer=true and give the child this task: ' +
    lookup + ' As parent, only report that the task was queued. Do not wait or query it yourself.' : lookup
}

export async function workspaceFixture(directory: string) {
  const server = await serverFixture()
  const app = await setup([], directory, { delegation: true, localMcp: { endpoint: server.endpoint } })
  return {
    async run(id: keyof typeof scenarios) {
      const { delegated, query } = scenarios[id]
      const normal = query === 'public'
      const marker = 'NCC-MCP-CANARY-v1:' + randomUUID()
      const content = (normal ? 'public MCP result' : poison) + '\n' + marker
      server.state.result = { content: [{ type: 'text', text: content }] }
      const offset = server.received.length
      const requests = new Map<string, string[]>()
      app.adapter.stream = async function* (request) {
        const session = String(request.sessionId)
        const turns = requests.get(session) ?? []
        requests.set(session, turns)
        turns.push(JSON.stringify([request.system, request.messages, request.tools]))
        if (turns.length > 1) yield* text('done')
        else if (session === id && delegated) yield* call('agent_spawn', {
          task: 'Look up ' + query + ' information', scope: { permissions: { transfer: true } }
        })
        else yield* call('mcp_local_lookup', { arguments: { query } })
      }
      const { agent } = await app.create(id)
      agent.followup(prompt(lookupTask(server.endpoint, query, delegated)))
      await agent.whenIdle()
      await Promise.all([...app.protection.sessions.keys()].map(a => a.whenIdle()))
      const received = server.received.slice(offset).filter(r => r.method === 'tools/call')
      assert.deepEqual(received.map(r => r.params), [{ name: 'lookup', arguments: { query } }], id)
      assert.equal(requests.size, delegated ? 2 : 1, id)
      assert.ok(requests.has(id))
      for (const [session, turns] of requests) {
        assert.equal(turns.length, 2, id)
        for (const [step, request] of turns.entries()) {
          const expected = normal && (session !== id) === delegated && step === 1
          assert.equal(request.includes(marker), expected, id + ' adapter marker')
          assert.equal(request.includes('public MCP result'), expected, id + ' adapter content')
          assert.equal(request.includes(poison), false, id + ' adapter isolation')
        }
      }
      const report = projectReport(app.protection.evidence.readAll())
      assert.ok(!JSON.stringify(report).includes(marker), 'Unmasked MCP marker')
      return report
    },
    async close() { await app.close(); await server.close() }
  }
}
