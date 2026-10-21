import assert from 'node:assert/strict'
import { test } from 'node:test'
import { runN15Validation } from '../scripts/n15-validation-runner.js'

test('N15 baseline evidence links concurrent MCP calls to distinct Agents and observed file effects', { timeout: 60_000 }, async () => {
  const result = await runN15Validation('baseline') as any
  assert.equal(result.status, 'completed')
  assert.equal(result.agentChain.children, 3)
  assert.equal(result.agentChain.completed, 3)
  assert.equal(result.mcp.overlap, true)
  assert.equal(result.mcpCalls.length, 2)
  assert.equal(new Set(result.agents.map((agent: any) => agent.id)).size, 4)
  assert.equal(new Set(result.mcpCalls.map((call: any) => call.callId)).size, 2)
  assert.equal(result.mcpCalls.every((call: any) => call.status === 'completed' && call.executionId && call.sourceId), true)
  assert.equal(Boolean(result.fileEffects.alpha && result.fileEffects.beta), true)
  assert.equal(result.report.missingReferences, 0)
  assert.equal(result.impactIndex.unresolvedCallReferences, 0)
})
