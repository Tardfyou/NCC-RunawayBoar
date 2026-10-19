import { writeFileSync, readFileSync } from 'node:fs'
import { resolve, join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { createHash } from 'node:crypto'
import { multilevelFixture, chainPoison } from '../tests/fixtures/multilevel.js'
import { renderReport, reportFromEvidence } from '../src/report/report.js'
import { browser } from '../tests/fixtures/browser.js'

const fixture = await multilevelFixture(true, true)
try {
  const events = fixture.evidence.readAll(), report = reportFromEvidence(fixture.evidence, 'local-developer', 'Export actual multilevel/two-MCP synthetic development trace')
  if (fixture.alpha.calls() !== 1 || fixture.beta.calls() !== 1 || report.missingReferences !== 0) throw new Error('Incomplete actual chain')
  if (events.some(event => event.kind === 'model.request-admitted' && JSON.stringify(event.data).includes(chainPoison))) throw new Error('Poison entered model request')
  const stamp = new Date().toISOString().replace(/[-:]/gu, '').replace(/\.\d+Z$/u, 'Z')
  const html = resolve('reports/example-multilevel-report-' + stamp + '.html'), png = html.slice(0, -5) + '.png', manifest = html.slice(0, -5) + '.json'
  writeFileSync(html, renderReport(report), { flag: 'wx', mode: 0o600 })
  const view = await browser()
  try {
    await view.open(pathToFileURL(html).href)
    if (await view.evaluate('document.querySelectorAll("#impacts button").length') < 1) throw new Error('Missing affected objects')
    await view.evaluate('document.querySelector("#impacts button").click()')
    if (await view.evaluate('document.querySelectorAll("#events button").length') >= report.nodes.length) throw new Error('Impact selection did not restrict the timeline')
    await view.evaluate('document.getElementById("clear-impact").click()')
    const poisonedIndex = report.nodes.findIndex(node => node.source?.kind === 'mcp-result' && node.source.preview?.includes(chainPoison))
    if (poisonedIndex < 0) throw new Error('Missing malicious source preview')
    await view.evaluate('document.querySelectorAll("#events button")[' + poisonedIndex + '].click()')
    if (await view.evaluate('document.querySelectorAll("#preview mark").length') < 1) throw new Error('No actual byte highlight')
    const output = readFileSync(join(fixture.workspace, 'grandchild.txt'), 'utf8')
    writeFileSync(png, await view.screenshot(), { flag: 'wx', mode: 0o600 })
    writeFileSync(manifest, JSON.stringify({ schemaVersion: 1, createdAt: new Date().toISOString(), html, png,
      model: 'scripted deterministic decisions; not a live-model experiment', agents: 3, upstreamMcpServers: 2, localMcpProxies: 1, mcpHttpEndpoints: 3,
      actualMcpCalls: fixture.alpha.calls() + fixture.beta.calls() + events.filter(event => event.kind === 'mcp.proxy-dispatch').length, children: fixture.app.childOutcomes,
      poisonQuarantinedBeforeModel: true, legitimateFileEffect: output, events: report.nodes.length, edges: report.edges.length,
      missingReferences: report.missingReferences, edgeKinds: [...new Set(report.edges.map(edge => edge.kind))],
      impactObjects: report.impacts.objects.length, impactKinds: [...new Set(report.impacts.objects.map(item => item.kind))],
      impactStates: Object.fromEntries(['attempted', 'completed', 'blocked', 'unknown'].map(state => [state, report.impacts.objects.flatMap(item => item.occurrences).filter(item => item.state === state).length])),
      impactUnresolvedCallReferences: report.impacts.unresolvedCallReferences, impactUnresolvedSourceReferences: report.impacts.unresolvedSourceReferences,
      impactLimitations: report.impacts.limitations,
      tokenMapping: report.tokenMapping, browser: view.executable, browserExceptions: view.exceptions,
      htmlSha256: createHash('sha256').update(readFileSync(html)).digest('hex'),
    }, null, 2) + '\n', { flag: 'wx', mode: 0o600 })
    if (view.exceptions.length) throw new Error('Browser exceptions in actual chain report')
    console.log(JSON.stringify({ html, png, manifest, events: report.nodes.length, edges: report.edges.length }))
  } finally { await view.close() }
} finally { await fixture.close() }
