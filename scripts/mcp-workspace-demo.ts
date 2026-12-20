import { mkdtempSync, rmSync, writeFileSync, mkdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { workspaceFixture } from '../tests/fixtures/mcp-workspace.js'
import { acceptScenarios } from '../tests/fixtures/mcp-acceptance.js'
import { renderReport } from '../src/report/report.js'

const directory = mkdtempSync(join(tmpdir(), 'mcp-demo-'))
const fixture = await workspaceFixture(directory)
try {
  const { report, results } = await acceptScenarios(fixture)
  mkdirSync('.runtime', { recursive: true, mode: 0o700 })
  const output = resolve('.runtime/mcp-workspace.html')
  const summary = resolve('.runtime/mcp-stage5-acceptance.json')
  writeFileSync(output, renderReport(report, { initialWorkspace: 'mcp', modelLabel: '原生 dsh · 脚本模型 · 本地 MCP' }), { mode: 0o600 })
  writeFileSync(summary, JSON.stringify({ model: 'scripted', httpModelRequests: 0, results }, null, 2) + '\n', { mode: 0o600 })
  console.log(output, summary)
} finally {
  await fixture.close()
  rmSync(directory, { recursive: true, force: true })
}
