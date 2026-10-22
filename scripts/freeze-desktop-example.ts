import { createHash } from 'node:crypto'
import { readFileSync, writeFileSync } from 'node:fs'
import { gzipSync } from 'node:zlib'
import type { SecurityReport } from '../src/report/report.js'

// Explicit maintenance command, following a fresh Linux `pnpm ui:demo` run.
// Native desktop builders consume the frozen, digest-checked example only.
const json = readFileSync('.runtime/observatory/report.json')
if (json.length > 32 * 1024 ** 2)
  throw new Error('Example exceeds desktop archive limit')
const report = JSON.parse(json.toString('utf8')) as SecurityReport
const provenance = JSON.parse(
  readFileSync('.runtime/observatory/manifest.json', 'utf8')
)
if (
  provenance.execution !== 'deterministic-real-dsh' ||
  provenance.model !== 'scripted; not a live-model evaluation' ||
  provenance.humanApprovals !== 0 ||
  provenance.events !== report.nodes.length ||
  provenance.edges !== report.edges.length
)
  throw new Error('Example provenance is missing or inconsistent')
const gzip = gzipSync(json, { level: 9 })
const sha = (bytes: Buffer) => createHash('sha256').update(bytes).digest('hex')
const paths = [
  'scripts/demo-observatory.ts',
  'src/runtime/session.ts',
  'src/report/report.ts',
  'policies/default.yaml',
  'pnpm-lock.yaml'
]
writeFileSync('deploy/desktop/example-report.json.gz', gzip)
writeFileSync(
  'deploy/desktop/example-report.manifest.json',
  JSON.stringify(
    {
      schemaVersion: 1,
      kind: 'frozen-scripted-example',
      recordedAt: new Date().toISOString(),
      gzipSha256: sha(gzip),
      jsonSha256: sha(json),
      jsonBytes: json.length,
      nodes: report.nodes.length,
      edges: report.edges.length,
      sourceSha256: Object.fromEntries(
        paths.map((path) => [path, sha(readFileSync(path))])
      ),
      humanApprovalRuns: 0,
      liveModelRequests: 0,
      acceptance: false
    },
    null,
    2
  ) + '\n'
)
console.log(
  'Frozen scripted example updated; it is not platform or model acceptance evidence.'
)
