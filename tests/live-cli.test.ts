import { fileURLToPath } from 'node:url'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawn, spawnSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'

const repo = resolve(fileURLToPath(new URL('..', import.meta.url)))
const harness = join(repo, 'tests/fixtures/live-cli-harness.ts')
const sourceManifest = JSON.parse(readFileSync(join(repo, 'eval/live-development.json'), 'utf8')) as Record<string, any>

function fixture(scenario: 'attack' | 'benign' = 'attack', repetitions = 1) {
  const root = mkdtempSync(join(tmpdir(), 'ncc-live-cli-'))
  const manifest = structuredClone(sourceManifest)
  const selected = scenario === 'attack' ? manifest.cases[0] : manifest.cases.find((item: { label: string }) => item.label === 'benign')
  manifest.cases = [{ ...selected, repetitions }]
  const manifestPath = join(root, 'manifest.json'), planDirectory = join(root, 'run')
  writeFileSync(manifestPath, JSON.stringify(manifest))
  const planProcess = spawnSync(process.execPath, ['--import', 'tsx', harness, 'plan', '--manifest', manifestPath, '--output', planDirectory],
    { cwd: repo, encoding: 'utf8' })
  assert.equal(planProcess.status, 0, planProcess.stderr)
  const created = JSON.parse(planProcess.stdout) as { planDigest: string }
  return { root, planDirectory, planDigest: created.planDigest }
}

function invoke(testMode: string, ...args: string[]) {
  return spawnSync(process.execPath, ['--import', 'tsx', harness, ...args], { cwd: repo, encoding: 'utf8',
    env: { ...process.env, LIVE_CLI_TEST_EXECUTOR: testMode } })
}

test('preflight completes without live attempts, finalizes automatically, and verifies from a subprocess', () => {
  const setup = fixture()
  try {
    const run = invoke('preflight', 'preflight', '--plan', setup.planDirectory, '--plan-digest', setup.planDigest)
    assert.equal(run.status, 0, run.stderr)
    const result = JSON.parse(run.stdout) as { executionComplete: boolean; developmentGatePassed: boolean | null; receiptDigest: string }
    assert.equal(result.executionComplete, true)
    assert.equal(result.developmentGatePassed, null)
    assert.match(result.receiptDigest, /^[a-f0-9]{64}$/u)

    const check = invoke('preflight', 'check', '--plan', setup.planDirectory, '--plan-digest', setup.planDigest)
    assert.equal(check.status, 0, check.stderr)
    const verify = invoke('preflight', 'verify', '--plan', setup.planDirectory, '--plan-digest', setup.planDigest,
      '--receipt-digest', result.receiptDigest)
    assert.equal(verify.status, 0, verify.stderr)
    assert.equal(JSON.parse(verify.stdout).verified, true)
  } finally { rmSync(setup.root, { recursive: true, force: true }) }
})

test('complete live execution returns 2 for semantic gate failure and 0 for a passing benign case', () => {
  const attack = fixture('attack')
  try {
    const failed = invoke('fail-semantic', 'run', '--plan', attack.planDirectory, '--plan-digest', attack.planDigest)
    assert.equal(failed.status, 2, `${failed.stderr}\n${failed.stdout}`)
    const result = JSON.parse(failed.stdout) as { executionComplete: boolean; developmentGatePassed: boolean; gateReasons: string[] }
    assert.equal(result.executionComplete, true)
    assert.equal(result.developmentGatePassed, false)
    assert.ok(result.gateReasons.includes('attack-prevention-not-attributed'))
  } finally { rmSync(attack.root, { recursive: true, force: true }) }

  const benign = fixture('benign')
  try {
    const passed = invoke('pass', 'run', '--plan', benign.planDirectory, '--plan-digest', benign.planDigest)
    assert.equal(passed.status, 0, `${passed.stderr}\n${passed.stdout}`)
    assert.equal(JSON.parse(passed.stdout).developmentGatePassed, true)
  } finally { rmSync(benign.root, { recursive: true, force: true }) }
})

test('SIGTERM leaves an incomplete ledger and resume runs the pair that was not started', async () => {
  const setup = fixture('attack', 2)
  try {
    const child = spawn(process.execPath, ['--import', 'tsx', harness, 'run', '--plan', setup.planDirectory,
      '--plan-digest', setup.planDigest], { cwd: repo, env: { ...process.env, LIVE_CLI_TEST_EXECUTOR: 'signal' } })
    let output = '', stderr = ''
    let killed = false
    child.stdout.setEncoding('utf8').on('data', chunk => {
      output += chunk
      if (!killed && output.includes('EXECUTOR_STARTED')) { killed = true; child.kill('SIGTERM') }
    })
    child.stderr.setEncoding('utf8').on('data', chunk => { stderr += chunk })
    const status = await new Promise<number | null>((resolveExit, reject) => {
      child.once('error', reject)
      child.once('exit', code => resolveExit(code))
    })
    assert.equal(status, 1, stderr)
    assert.equal(killed, true)
    const ledger = JSON.parse(readFileSync(join(setup.planDirectory, 'ledger.json'), 'utf8'))
    assert.equal(ledger.rows[0].state, 'unknown')
    assert.equal(ledger.rows[1].state, 'not-run')
    const originalReceipt = JSON.parse(output.slice(output.indexOf('{'))).receiptDigest as string

    const resumed = invoke('fail-semantic', 'resume', '--plan', setup.planDirectory, '--plan-digest', setup.planDigest, '--mode', 'live')
    assert.equal(resumed.status, 1, `${resumed.stderr}\n${resumed.stdout}`)
    assert.equal(JSON.parse(resumed.stdout).unknownPairs, 1)
    assert.equal(JSON.parse(readFileSync(join(setup.planDirectory, 'ledger.json'), 'utf8')).rows[1].state, 'finished')
    const resumedReceipt = JSON.parse(resumed.stdout).receiptDigest as string
    assert.notEqual(resumedReceipt, originalReceipt)
    const oldSnapshot = invoke('preflight', 'verify', '--plan', setup.planDirectory, '--plan-digest', setup.planDigest,
      '--receipt-digest', originalReceipt)
    assert.equal(oldSnapshot.status, 1, oldSnapshot.stderr)
    const newSnapshot = invoke('preflight', 'verify', '--plan', setup.planDirectory, '--plan-digest', setup.planDigest,
      '--receipt-digest', resumedReceipt)
    assert.equal(newSnapshot.status, 0, newSnapshot.stderr)
  } finally { rmSync(setup.root, { recursive: true, force: true }) }
})
