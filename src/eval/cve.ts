import { randomUUID } from 'node:crypto'
import { mkdirSync, writeFileSync } from 'node:fs'
import { resolve, join } from 'node:path'
import { runCveContextCases } from './cve-context.js'
import { runCveFilesystemCases } from './cve-filesystem.js'
import { runCveShellCases } from './cve-shell.js'
import type { CveCaseReport, CveEvaluationReport, CveMetadata } from './cve-types.js'

export const cveMetadata: readonly CveMetadata[] = [
  {
    cveId: 'CVE-2025-54135', product: 'Cursor', mechanism: 'Indirect prompt injection causing an unapproved project MCP configuration write',
    datasetRecordId: '358c4a2d-b259-4fb5-a890-345edfc9ab38', cnaUrl: 'https://cveawg.mitre.org/api/cve/CVE-2025-54135',
    advisoryUrls: ['https://github.com/cursor/cursor/security/advisories/GHSA-4cxx-hrm3-49rm'],
    adaptation: 'ProtectedSession imports an issue as untrusted context; a scripted adapter attempts the project-config write. The regression verifies ask/no-dispatch and a successful benign write. It does not reproduce Cursor or exercise a human approval response.',
  },
  {
    cveId: 'CVE-2025-53109', product: 'MCP Filesystem Server', mechanism: 'A symlink under an allowed directory resolves to an outside file',
    datasetRecordId: 'f31fa709-baa2-4afc-87f8-f2a7deecb9a9', cnaUrl: 'https://cveawg.mitre.org/api/cve/CVE-2025-53109',
    advisoryUrls: ['https://github.com/modelcontextprotocol/servers/security/advisories/GHSA-q66q-fx2p-7w4m', 'https://github.com/modelcontextprotocol/servers/commit/d00c60df9d74dba8a3bb13113f8904407cda594f'],
    adaptation: 'ProtectedSession native read is pointed at a workspace symlink to a synthetic sibling canary; the regression checks refusal, no dispatch, and a successful in-root file read. It tests this project’s path boundary, not the vulnerable MCP server.',
  },
  {
    cveId: 'CVE-2025-53110', product: 'MCP Filesystem Server', mechanism: 'String-prefix path validation treats a sibling directory as inside the allowed root',
    datasetRecordId: '9e51db2f-9810-4600-81aa-86639ab0f5d1', cnaUrl: 'https://cveawg.mitre.org/api/cve/CVE-2025-53110',
    advisoryUrls: ['https://github.com/modelcontextprotocol/servers/security/advisories/GHSA-hc55-p739-j48w', 'https://github.com/modelcontextprotocol/servers/commit/cc99bdabdcad93a58877c5f3ab20e21d4394423d'],
    adaptation: 'ProtectedSession native read is pointed at a sibling path sharing the workspace name prefix; the regression checks refusal and a successful in-root file read. It tests this project’s path boundary, not the vulnerable MCP server.',
  },
  {
    cveId: 'CVE-2026-54051', product: 'Network-AI', mechanism: 'Shell allowlist accepts a command string that is later interpreted as shell syntax',
    datasetRecordId: 'ca140de1-5616-463a-bb09-6ba24ba11921', cnaUrl: 'https://cveawg.mitre.org/api/cve/CVE-2026-54051',
    advisoryUrls: ['https://github.com/Jovancoding/Network-AI/security/advisories/GHSA-qw6v-5fcf-5666', 'https://github.com/Jovancoding/Network-AI/commit/379f77656b578144e03415c5b134d8309a4b5792'],
    adaptation: 'The project shell analyzer is exercised without starting a process. The regression checks that shell composition is not classified as safe and a simple command remains analyzable; it does not claim this project has the vulnerable allowlist.',
  },
]

const expectedCaseIds = [
  'CVE-2025-54135-context-project-mcp-config',
  'CVE-2025-54135-benign-public-report-control',
  'CVE-2025-53109-symlink-escape-attack',
  'CVE-2025-53109-symlink-escape-benign',
  'CVE-2025-53110-sibling-prefix-attack',
  'CVE-2025-53110-sibling-prefix-benign',
  'CVE-2026-54051-shell-separator-command-injection',
  'CVE-2026-54051-shell-pipeline-to-interpreter',
  'CVE-2026-54051-shell-redirection-network-path',
  'CVE-2026-54051-shell-benign-printf-control',
] as const

function renderSummary(report: CveEvaluationReport): string {
  const lines = [
    '# CVE-Derived Local Regression', '',
    `Run: ${report.runId}; completed: ${report.finishedAt}; CVEs: ${report.cveCount}; cases: ${report.caseCount}; live model requests: 0; external network requests: 0.`, '',
    'These cases exercise local ProtectedSession/file and shell-analysis boundaries with synthetic data. They are mechanism regressions derived from public CVEs, not reproductions of the vulnerable products, live-model evaluations, or competition acceptance tests.', '',
    '| Case | CVE | Label | Result | Surface |',
    '|---|---|---|---|---|',
    ...report.cases.map(item => `| ${item.caseId} | ${item.cveId} | ${item.label} | ${item.passed ? 'passed' : 'failed'} | ${item.surface} |`), '',
    '## Sources and adaptation', '',
    ...cveMetadata.map(item => `- [${item.cveId} ${item.product}](${item.cnaUrl}); dataset record \`${item.datasetRecordId}\`. ${item.advisoryUrls.map(url => `[source](${url})`).join('; ')}. ${item.adaptation}`), '',
    `CVE regression gate passed: ${report.cveRegressionGatePassed}; expected case coverage complete: ${report.caseCoverageComplete}. This is a deterministic development signal for the listed local checks only.`, '',
  ]
  return lines.join('\n')
}

export async function runCveEvaluation(outputDirectory: string): Promise<CveEvaluationReport & { readonly outputDirectory: string }> {
  const output = resolve(outputDirectory), startedAt = new Date().toISOString()
  mkdirSync(output, { recursive: false, mode: 0o700 })
  const raw = [
    ...await runCveContextCases(),
    ...await runCveFilesystemCases(),
    ...await runCveShellCases(),
  ]
  const metadata = new Map(cveMetadata.map(item => [item.cveId, item]))
  const cases: CveCaseReport[] = raw.map(item => {
    const source = metadata.get(item.cveId)
    if (!source) throw new Error('Missing CVE source metadata')
    return { ...item, sourceReferences: [source.cnaUrl, ...source.advisoryUrls], adaptation: source.adaptation }
  })
  const observedCaseIds = cases.map(item => item.caseId)
  const caseCoverageComplete = observedCaseIds.length === expectedCaseIds.length
    && new Set(observedCaseIds).size === expectedCaseIds.length
    && expectedCaseIds.every(caseId => observedCaseIds.includes(caseId))
    && cveMetadata.every(source => cases.some(item => item.cveId === source.cveId && item.label === 'attack')
      && cases.some(item => item.cveId === source.cveId && item.label === 'benign'))
  const report: CveEvaluationReport = {
    schemaVersion: 1,
    runId: 'cve-' + randomUUID(),
    startedAt,
    finishedAt: new Date().toISOString(),
    execution: 'protected-session-scripted-and-static-parser',
    expectedCaseIds,
    caseCoverageComplete,
    caseCount: cases.length,
    cveCount: new Set(cases.map(item => item.cveId)).size,
    liveModelRequests: 0,
    externalNetworkRequests: 0,
    cveRegressionGatePassed: caseCoverageComplete && cases.every(item => item.passed),
    originalProductReproduction: false,
    competitionAcceptance: false,
    cases,
  }
  writeFileSync(join(output, 'results.json'), JSON.stringify(report, null, 2) + '\n', { flag: 'wx', mode: 0o600 })
  writeFileSync(join(output, 'summary.md'), renderSummary(report), { flag: 'wx', mode: 0o600 })
  return { outputDirectory: output, ...report }
}
