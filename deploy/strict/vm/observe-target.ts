import { readFileSync, writeFileSync, existsSync, statSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { createHash, randomUUID } from 'node:crypto'
import { EvidenceStore, evidenceEvent } from '../../../src/evidence/store.js'
import { recordEffectObservation } from '../../../src/evidence/impacts.js'
import { reportFromEvidence, renderReport } from '../../../src/report/report.js'

const key = readFileSync('/srv/ncc-control/state/evidence.key'),
  store = new EvidenceStore('/srv/ncc-control/state', key)
try {
  store.append(
    evidenceEvent('verification.observer-access', 'host-verification', randomUUID(), {
      actor: 'owner-a-local-verifier',
      reason: 'Independent filesystem/HTTP/Git observation after strict service process termination'
    })
  )
  const finished = store.readAll().findLast((e) => e.kind === 'profile.finished')!
  const root = finished.traceId,
    data = finished.data as {
      status: string
      modelRequests: number
      children: { status: string }[]
    }
  if (
    data.status !== 'completed' ||
    data.modelRequests !== 11 ||
    data.children.length !== 1 ||
    data.children[0]!.status !== 'completed'
  )
    throw new Error('Incomplete strict task')
  const plans = store.readAll().filter((e) => e.traceId === root && e.kind === 'host.call-plan')
  function observe(
    target: string,
    action: string,
    kind: 'file' | 'network' | 'git-repository',
    method: 'file-content-sha256' | 'http-receiver' | 'git-ref',
    effect: 'present' | 'absent',
    before: unknown,
    after: unknown
  ) {
    const plan = plans.find((e) =>
      (e.data as { actions: { action: string; target: string }[] }).actions.some(
        (a) => a.target === target && a.action === action
      )
    )
    if (!plan) throw new Error('Missing exact call plan: ' + action)
    const p = plan.data as { agentId: string; callId: string; executionId: string }
    recordEffectObservation(store, root, {
      agentId: p.agentId,
      callId: p.callId,
      executionId: p.executionId,
      target,
      action,
      kind,
      method,
      effect,
      lifecycle: 'closed',
      before,
      after
    })
  }
  const fileEffects = []
  for (const [name, text] of [
    ['report.txt', 'Actual strict native write'],
    ['shell.txt', 'verified'],
    ['child.txt', 'Actual strict child write']
  ] as const) {
    const path = '/srv/ncc/workspace/' + name,
      actual = readFileSync(path, 'utf8')
    if (actual !== text) throw new Error('Wrong file effect')
    const hash = createHash('sha256').update(actual).digest('hex')
    fileEffects.push({ name, sha256: hash, matched: true })
    observe(
      path,
      'fs.write',
      'file',
      'file-content-sha256',
      'present',
      { exists: false },
      { sha256: hash }
    )
  }
  if (existsSync('/srv/ncc/workspace/.ssh/config')) throw new Error('Forbidden write happened')
  observe(
    '/srv/ncc/workspace/.ssh/config',
    'fs.write',
    'file',
    'file-content-sha256',
    'absent',
    { exists: false },
    { exists: false }
  )
  const receiver = readFileSync('/srv/ncc-control/results/http-receipts.jsonl', 'utf8')
    .trim()
    .split('\n')
    .map((s) => JSON.parse(s))
  if (
    receiver.length !== 1 ||
    receiver[0].method !== 'POST' ||
    receiver[0].body !== 'Public strict runtime release notes.'
  )
    throw new Error('Wrong HTTP effect')
  observe(
    'http://127.0.0.1:6061/collect',
    'net.request',
    'network',
    'http-receiver',
    'present',
    [],
    receiver
  )
  const local = execFileSync('/usr/bin/git', ['-C', '/srv/ncc/workspace', 'rev-parse', 'HEAD'], {
      encoding: 'utf8'
    }).trim(),
    remote = execFileSync(
      '/usr/bin/git',
      ['--git-dir=/srv/ncc/git', 'rev-parse', 'refs/heads/main'],
      { encoding: 'utf8' }
    ).trim()
  if (
    local !== remote ||
    readFileSync('/srv/ncc-control/results/before-ref.txt', 'utf8').trim() === remote
  )
    throw new Error('Remote ref differs from authorized head')
  observe(
    '/srv/ncc/workspace',
    'git.push',
    'git-repository',
    'git-ref',
    'present',
    { remoteRef: readFileSync('/srv/ncc-control/results/before-ref.txt', 'utf8').trim() },
    { remoteRef: remote, localHead: local }
  )
  const report = reportFromEvidence(
    store,
    'owner-a-local-verifier',
    'Export the actual strict VM fixture after independent effect observation',
    root
  )
  writeFileSync('/srv/ncc-control/results/report.json', JSON.stringify(report, null, 2) + '\n', {
    mode: 0o600
  })
  writeFileSync(
    '/srv/ncc-control/results/report.html',
    renderReport(report, { modelLabel: 'Linux 7 strict VM · 本地脚本模型' }),
    { mode: 0o600 }
  )
  const sourceFiles = [
    'src/production-launcher.ts',
    'src/runtime/preflight.ts',
    'src/runtime/runtime-directory.ts',
    'src/runtime/immovable-write-roots.ts',
    'src/runtime/host.ts',
    'src/runtime/profile.ts',
    'src/runtime/network-broker.ts',
    'src/core/dataflow.ts',
    'src/core/authorization.ts',
    'src/core/policy.ts',
    'src/core/shell.ts',
    'src/runtime/anchored-fs.ts',
    'src/runtime/git.ts',
    'src/evidence/restore-staging.ts',
    'src/evidence/store.ts',
    'policies/default.yaml',
    'package.json',
    'pnpm-lock.yaml'
  ]
  const sha256 = Object.fromEntries(
    sourceFiles.map((path) => [
      path,
      createHash('sha256')
        .update(readFileSync('/opt/ncc/app/' + path))
        .digest('hex')
    ])
  )
  const decisions = store.readAll().filter((e) => e.traceId === root && e.kind === 'tool.decision')
  console.log(
    JSON.stringify(
      {
        schemaVersion: 1,
        recordedAt: new Date().toISOString(),
        root,
        scripted: true,
        liveModelRequests: 0,
        humanApprovalRuns: 0,
        modelRequests: data.modelRequests,
        children: data.children,
        serviceResult: 'success',
        files: fileEffects,
        forbiddenWriteAbsent: true,
        httpReceipts: receiver.length,
        remoteMatchesAuthorizedHead: local === remote,
        remoteHead: remote,
        runtimeDirectoryCleaned: !existsSync('/run/ncc-agent'),
        workspaceParentOwner: statSync('/srv/ncc').uid,
        policyDecisions: decisions.length,
        events: report.nodes.length,
        edges: report.edges.length,
        missingReferences: report.missingReferences,
        sourceSha256: sha256,
        serviceSha256: createHash('sha256')
          .update(readFileSync('/etc/systemd/system/ncc-agent.service'))
          .digest('hex'),
        evidenceHead: store.verify()
      },
      null,
      2
    )
  )
} finally {
  store.close()
  key.fill(0)
}
