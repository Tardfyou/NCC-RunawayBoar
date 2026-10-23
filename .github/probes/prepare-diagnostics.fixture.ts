import assert from 'node:assert/strict'
import { spawn, type SpawnOptions } from 'node:child_process'
import { createRequire, syncBuiltinESMExports } from 'node:module'
import { mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { diagnosticText, observePrepareCommands, preparationFileShapes } from './prepare-diagnostics.js'

assert(!diagnosticText('{"token":"fixture-short"} password="fixture with spaces"').includes('fixture'))
assert(Buffer.byteLength(diagnosticText('诊断'.repeat(10000))) <= 8192)

const childProcess = createRequire(import.meta.url)('node:child_process'),
  original = childProcess.spawn,
  calls: any[][] = []
const spy = (...args: any[]) => {
  calls.push(args)
  return original(...args)
}
childProcess.spawn = spy
syncBuiltinESMExports()
const observation = observePrepareCommands()
try {
  const payload = 'X'.repeat(10000) + '\nunknown key hw.optional.arm64\nBearer fixture-private-token\n',
    args = ['-e', 'process.stdout.write(process.env.NCC_FIXTURE_VALUE);process.stderr.write(' + JSON.stringify(payload) + ');process.exitCode=7'],
    environment = { NCC_FIXTURE_VALUE: 'preserved' },
    options: SpawnOptions = { env: environment, timeout: 10000, stdio: ['ignore', 'pipe', 'ignore'] },
    child = spawn(process.execPath, args, options)
  let stdout = ''
  child.stdout!.on('data', (block) => { stdout += block })
  assert.equal(await new Promise((resolve) => child.once('close', resolve)), 7)
  assert.equal(stdout, 'preserved')
  assert.equal(calls[0]![0], process.execPath)
  assert.equal(calls[0]![1], args)
  assert.equal(calls[0]![2].env, environment)
  assert.equal(calls[0]![2].timeout, options.timeout)
  assert.deepEqual(calls[0]![2].stdio, ['ignore', 'pipe', 'pipe'])
  const result = observation.diagnostics.commands[0]!
  assert.equal(result.exitCode, 7)
  assert.equal(result.signal, null)
  assert.equal(result.completed, true)
  assert.equal(result.stderrTruncated, true)
  assert(result.stderrTail.includes('unknown key hw.optional.arm64'))
  assert(!JSON.stringify(observation.diagnostics).includes('fixture-private-token'))
  assert(Buffer.byteLength(result.stderrTail) <= 8192)
  const keyPayload = '-----BEGIN OPENSSH PRIVATE KEY-----\n' + 'A'.repeat(20000) + '\nshort\n-----END OPENSSH PRIVATE KEY-----\n',
    keyChild = spawn(process.execPath, ['-e', 'process.stderr.write(' + JSON.stringify(keyPayload) + ')'], options)
  assert.equal(await new Promise((resolve) => keyChild.once('close', resolve)), 0)
  assert.equal(observation.diagnostics.commands[1]!.stderrTail, '[key material encountered; stderr withheld]')
} finally {
  observation.restore()
  assert.equal(childProcess.spawn, spy)
  childProcess.spawn = original
  syncBuiltinESMExports()
}
const directory = realpathSync.native(mkdtempSync(join(tmpdir(), 'ncc-probe-shapes-')))
try {
  writeFileSync(join(directory, 'preparing.json'), JSON.stringify({ phase: 'importing', installationId: '11111111-1111-4111-8111-111111111111', imageSha256: 'fixed-image', buildId: 'fixed-build', secret: 'fixture-secret-content', tools: [] }))
  writeFileSync(join(directory, 'tianpeng.yaml'), JSON.stringify({ vmType: 'vz', arch: 'x86_64', images: [{ location: 'private-image-location', digest: 'sha256:fixed-image' }], mounts: [], sshPublicKeys: ['fixture-public-key-content'], portForwards: [{ ignore: true }] }))
  const shapes = preparationFileShapes(directory, 'fixed-image', 'fixed-build'),
    serialized = JSON.stringify(shapes)
  assert.equal(shapes[0]!.phase, 'importing')
  assert.equal(shapes[0]!.imageSha256MatchesFixedMaterial, true)
  assert.equal(shapes[1]!.allPortForwardsIgnored, true)
  assert(!serialized.includes('11111111-1111'))
  for (const secret of ['fixture-secret-content', 'private-image-location', 'fixture-public-key-content'])
    assert(!serialized.includes(secret))
} finally {
  rmSync(directory, { recursive: true })
}
console.log('Prepare diagnostics fixture passed: unchanged argv/env/timeout/stdout, real nonzero exit, bounded redaction and config shapes; no VM or network.')
