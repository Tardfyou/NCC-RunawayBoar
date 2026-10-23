import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawn, spawnSync } from 'node:child_process'
import { once } from 'node:events'
import { chmodSync, existsSync, linkSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, renameSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { assertMacGuestAbsent, checkMacProbeRoot, createMacProbeRoot, probeFile, runMacProbeCommand, sampleMacSpace, type ProbeCommandRecord } from '../scripts/native-mac-maintenance-host.js'

const posixOnly = process.platform === 'win32' ? 'Mac private-mode and POSIX client-signal fixtures require POSIX.' : false
function temporary() { return realpathSync.native(mkdtempSync(join(process.platform === 'darwin' ? '/tmp' : tmpdir(), 'nm-'))) }

test('Mac probe creates one private short root and rejects adoption, marker replacement and root replacement', { skip: posixOnly }, () => {
  const parent = temporary()
  try {
    const owned = createMacProbeRoot(parent, 'tm-000000000001')
    checkMacProbeRoot(owned)
    assert.throws(() => createMacProbeRoot(parent, 'tm-000000000001'))
    chmodSync(owned.root.directory, 0o755)
    assert.throws(() => checkMacProbeRoot(owned))
    chmodSync(owned.root.directory, 0o700)
    chmodSync(owned.marker.path, 0o644)
    assert.throws(() => checkMacProbeRoot(owned))
    chmodSync(owned.marker.path, 0o600)
    checkMacProbeRoot(owned)
    const body = readFileSync(owned.marker.path)
    renameSync(owned.marker.path, owned.marker.path + '.retained')
    writeFileSync(owned.marker.path, body, { mode: 0o600 })
    assert.throws(() => checkMacProbeRoot(owned), 'identical bytes in a new inode do not establish ownership')
    const other = createMacProbeRoot(parent, 'tm-000000000002')
    writeFileSync(join(other.root.directory, 'sentinel'), 'preserve original')
    renameSync(other.root.directory, other.root.directory + '.retained')
    mkdirSync(other.root.directory, { mode: 0o700 })
    assert.throws(() => checkMacProbeRoot(other))
    assert.equal(readFileSync(join(other.root.directory + '.retained', 'sentinel'), 'utf8'), 'preserve original')
  } finally { rmSync(parent, { recursive: true }) }
})

test('Mac probe refuses aliased files and an overlong actual socket path before creating a root', { skip: posixOnly }, () => {
  const parent = temporary()
  try {
    const original = join(parent, 'original'); writeFileSync(original, 'synthetic disk')
    const alias = join(parent, 'alias'); symlinkSync(original, alias)
    assert.throws(() => probeFile(alias))
    const hard = join(parent, 'hard'); linkSync(original, hard)
    assert.throws(() => probeFile(original)); assert.throws(() => probeFile(hard))
    const local = join(parent, 'local'); mkdirSync(join(local, 'lima'), { recursive: true })
    assertMacGuestAbsent(local)
    const dangling = join(local, 'lima', 'tianpeng')
    symlinkSync(join(parent, 'missing-guest'), dangling)
    assert.equal(existsSync(dangling), false)
    assert.throws(() => assertMacGuestAbsent(local), 'a dangling guest alias is not confirmed absence')
    const long = join(parent, '界'.repeat(25)); mkdirSync(long, { mode: 0o700 })
    assert.throws(() => createMacProbeRoot(long, 'tm-000000000003'), /目录过长/u)
    assert.equal(existsSync(join(long, 'tm-000000000003')), false)
    const sample = sampleMacSpace(parent, Number.MAX_SAFE_INTEGER)
    assert.equal(sample.passed, false); assert(sample.availableBytes < sample.requiredBytes)
  } finally { rmSync(parent, { recursive: true }) }
})

test('actual client process receives only its supplied Lima home; records omit input, argv and output secrets', async () => {
  const parent = temporary(), records: ProbeCommandRecord[] = []
  const secret = 'synthetic-passphrase-never-report'
  try {
    const globalHome = join(parent, 'unrelated'); mkdirSync(globalHome); writeFileSync(join(globalHome, 'sentinel'), 'untouched')
    const privateHome = join(parent, 'private')
    const result = await runMacProbeCommand(records, 'fixture-env', process.execPath, ['-e', "let b='';process.stdin.on('data',x=>b+=x);process.stdin.on('end',()=>{process.stderr.write(b);process.stdout.write(JSON.stringify({home:process.env.LIMA_HOME,inputMatched:b===process.argv[1]}))})", secret], { ...process.env, LIMA_HOME: privateHome }, 5000, secret)
    assert.equal(result.code, 0); assert.deepEqual(JSON.parse(result.text), { home: privateHome, inputMatched: true })
    assert.equal(readFileSync(join(globalHome, 'sentinel'), 'utf8'), 'untouched')
    const serialized = JSON.stringify(records)
    assert(!serialized.includes(secret)); assert(!serialized.includes(privateHome)); assert(!serialized.includes('inputMatched'))
    assert.equal(records[0]!.stderrBytes, Buffer.byteLength(secret))
  } finally { rmSync(parent, { recursive: true }) }
})

test('client timeout and output limit are bounded and leave an unrelated real process alive', { skip: posixOnly }, async () => {
  const records: ProbeCommandRecord[] = []
  const companion = spawn(process.execPath, ['-e', "process.stdout.write('ready');setInterval(()=>{},1000)"], { stdio: ['ignore', 'pipe', 'ignore'] })
  try {
    await once(companion.stdout!, 'data')
    await assert.rejects(runMacProbeCommand(records, 'fixture-timeout', process.execPath, ['-e', "process.on('SIGTERM',()=>{});setInterval(()=>{},1000)"], process.env, 150), /outcome unknown/u)
    assert.equal(records[0]!.timedOut, true); assert(companion.pid); process.kill(companion.pid, 0)
    await assert.rejects(runMacProbeCommand(records, 'fixture-overflow', process.execPath, ['-e', "process.stdout.write(Buffer.alloc(3*1024*1024));setInterval(()=>{},1000)"], process.env, 5000), /output limit/u)
    assert(records[1]!.stdoutBytes > 2 * 1024 ** 2); process.kill(companion.pid, 0)
  } finally { companion.kill('SIGKILL'); await once(companion, 'close') }
})

test('actual native CLI rejects unsupported host or invalid published inputs without any guest command', { timeout: 15000 }, () => {
  const parent = temporary(), probe = join(parent, 'probe'), witnesses = join(probe, 'witnesses')
  mkdirSync(witnesses, { recursive: true, mode: 0o700 })
  const output = join(witnesses, 'refused.json'), env: NodeJS.ProcessEnv = { ...process.env, RUNNER_TEMP: parent, PROBE_ROOT: probe }
  delete env.GITHUB_ACTIONS; delete env.RUNNER_ENVIRONMENT
  for (const key of ['GH_TOKEN', 'GITHUB_TOKEN', 'GH_ENTERPRISE_TOKEN', 'GITHUB_ENTERPRISE_TOKEN']) delete env[key]
  try {
    const result = spawnSync(process.execPath, ['--import', import.meta.resolve('tsx'), 'scripts/verify-desktop-native-mac-maintenance.ts', '--app', join(probe, 'missing.app'), '--installer', join(probe, 'missing.dmg'), '--source-checkout', process.cwd(), '--original-receipt', join(probe, 'missing.json'), '--release-tag', 'v0.1.0-desktop.8', '--output', output], { cwd: resolve('.'), env, encoding: 'utf8', timeout: 12000 })
    assert.equal(result.status, 1, result.stderr)
    const receipt = JSON.parse(readFileSync(output, 'utf8'))
    assert.equal(receipt.passed, false); assert.equal(receipt.productPrepareCalls, 0); assert.equal(receipt.productRestoreCalls, 0)
    assert.deepEqual(receipt.commands, []); assert.equal(receipt.cleanup.status, 'not-needed')
    assert.deepEqual(receipt.runnerContext, { githubActions: null, runnerEnvironment: null })
    if (process.platform === 'darwin') assert.equal(receipt.failedPhase, 'bind-published-mac-app-and-download-receipt')
    assert.equal(receipt.realModelRequests, 0); assert.equal(receipt.humanApprovalRuns, 0)
    assert(!JSON.stringify(receipt).includes('AssertionError ['))
  } finally { rmSync(parent, { recursive: true }) }
})
