import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { once } from 'node:events'
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, statSync, utimesSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { landlockEnforcement, landlockSystemReadRoots, spawnLandlocked } from '../src/runtime/landlock.js'

function capture(child: ReturnType<typeof spawnLandlocked>): Promise<{ code: number | null; stdout: string; stderr: string }> {
  const stdout: Buffer[] = [], stderr: Buffer[] = []
  child.stdout?.on('data', (chunk: Buffer) => stdout.push(chunk))
  child.stderr?.on('data', (chunk: Buffer) => stderr.push(chunk))
  return once(child, 'close').then(([code]) => ({ code: code as number | null, stdout: Buffer.concat(stdout).toString(), stderr: Buffer.concat(stderr).toString() }))
}

test('the default Landlock launcher isolates mount, user and PID namespaces while sharing the network namespace', { skip: landlockEnforcement() === 'unusable' || !existsSync('/usr/bin/unshare') }, async () => {
  const host = Object.fromEntries(['mnt', 'user', 'pid', 'net'].map(name => [name, statSync(`/proc/self/ns/${name}`).ino]))
  const source = [
    "const fs = require('node:fs')",
    "const { spawnSync } = require('node:child_process')",
    "const namespaces = Object.fromEntries(['mnt', 'user', 'pid', 'net'].map(name => [name, fs.statSync(`/proc/self/ns/${name}`).ino]))",
    "const nestedMount = spawnSync('/usr/bin/unshare', ['--mount', '--', '/bin/true'], { encoding: 'utf8', env: {} })",
    "process.stdout.write(JSON.stringify({ namespaces, nestedMountStatus: nestedMount.status, nestedMountError: nestedMount.error?.code ?? null, nestedMountStderr: nestedMount.stderr }))",
  ].join('\n')
  const child = spawnLandlocked(process.execPath, ['-e', source], {
    readOnly: [...landlockSystemReadRoots(), process.execPath], readWrite: [], cwd: '/', env: {}, stdio: ['ignore', 'pipe', 'pipe'],
  })
  const result = await capture(child)
  assert.equal(result.code, 0, result.stderr)
  const observed = JSON.parse(result.stdout) as { namespaces: Record<string, number>; nestedMountStatus: number | null; nestedMountError: string | null; nestedMountStderr: string }
  assert.notEqual(observed.namespaces.mnt, host.mnt)
  assert.notEqual(observed.namespaces.user, host.user)
  assert.notEqual(observed.namespaces.pid, host.pid)
  assert.equal(observed.namespaces.net, host.net)
  assert.notEqual(observed.nestedMountStatus, 0, observed.nestedMountStderr)
  assert.equal(observed.nestedMountError, null)
})

test('the production runtime receives bounded CPU, address-space, process, file and descriptor limits', { skip: landlockEnforcement() === 'unusable' || !existsSync('/usr/bin/prlimit') }, async () => {
  const source = "process.stdout.write(require('node:fs').readFileSync('/proc/self/limits', 'utf8'))"
  const child = spawnLandlocked(process.execPath, ['-e', source], {
    readOnly: [...landlockSystemReadRoots(), process.execPath], readWrite: [], cwd: '/', env: {}, stdio: ['ignore', 'pipe', 'pipe'],
  })
  const result = await capture(child)
  assert.equal(result.code, 0, result.stderr)
  assert.match(result.stdout, /^Max cpu time\s+600\s+600\s+seconds\s*$/mu)
  assert.match(result.stdout, /^Max address space\s+21474836480\s+21474836480\s+bytes\s*$/mu)
  assert.match(result.stdout, /^Max processes\s+256\s+256\s+processes\s*$/mu)
  assert.match(result.stdout, /^Max file size\s+268435456\s+268435456\s+bytes\s*$/mu)
  assert.match(result.stdout, /^Max open files\s+4096\s+4096\s+files\s*$/mu)
  assert.match(result.stdout, /^Max core file size\s+0\s+0\s+bytes\s*$/mu)
})

test('the production runtime enforces file-size and open-descriptor limits', { skip: landlockEnforcement() === 'unusable' || !existsSync('/usr/bin/prlimit') }, async () => {
  const directory = mkdtempSync(join(tmpdir(), 'ncc-landlock-rlimit-'))
  const file = join(directory, 'canary.bin')
  const source = [
    "const fs = require('node:fs')",
    "const file = fs.openSync(process.argv[1], 'w')",
    "let truncateError = null",
    "try { fs.ftruncateSync(file, 268435457) } catch (error) { truncateError = error.code }",
    "const fileSize = fs.fstatSync(file).size",
    "fs.closeSync(file)",
    "const descriptors = []",
    "let descriptorError = null",
    "for (let index = 0; index < 5000; index++) { try { descriptors.push(fs.openSync('/dev/null', 'r')) } catch (error) { descriptorError = error.code; break } }",
    "for (const descriptor of descriptors) fs.closeSync(descriptor)",
    "process.stdout.write(JSON.stringify({ truncateError, fileSize, openedDescriptors: descriptors.length, descriptorError }))",
  ].join('\n')
  try {
    const child = spawnLandlocked(process.execPath, ['-e', source, file], {
      readOnly: [...landlockSystemReadRoots(), process.execPath], readWrite: [directory], cwd: directory,
      env: {}, stdio: ['ignore', 'pipe', 'pipe'],
    })
    const result = await capture(child)
    assert.equal(result.code, 0, result.stderr)
    const observed = JSON.parse(result.stdout) as {
      truncateError: string | null
      fileSize: number
      openedDescriptors: number
      descriptorError: string | null
    }
    assert.equal(observed.truncateError, 'EFBIG')
    assert.equal(observed.fileSize, 0)
    assert.ok(observed.openedDescriptors >= 4000 && observed.openedDescriptors < 4096)
    assert.equal(observed.descriptorError, 'EMFILE')
    assert.equal(statSync(file).size, 0)
  } finally { rmSync(directory, { recursive: true, force: true }) }
})

test('Landlock denial is inherited by the main thread, Worker threads and child processes', { skip: landlockEnforcement() === 'unusable' }, async () => {
  const directory = mkdtempSync(join(tmpdir(), 'ncc-landlock-inheritance-'))
  const allowed = join(directory, 'allowed'), blocked = join(directory, 'blocked')
  mkdirSync(allowed); mkdirSync(blocked)
  const allowedFile = join(allowed, 'allowed.txt'), blockedFile = join(blocked, 'canary.txt')
  writeFileSync(allowedFile, 'authorized')
  writeFileSync(blockedFile, 'unchanged')
  const workerSource = [
    "const { parentPort, workerData } = require('node:worker_threads')",
    "const fs = require('node:fs')",
    "function attempt(operation) { try { operation(); return 'allowed' } catch (error) { return error.code } }",
    "parentPort.postMessage({ read: attempt(() => fs.readFileSync(workerData.blocked)), write: attempt(() => fs.writeFileSync(workerData.blocked, 'worker')), allowed: fs.readFileSync(workerData.allowed, 'utf8') })",
  ].join('\n')
  const childSource = [
    "const fs = require('node:fs')",
    "function attempt(operation) { try { operation(); return 'allowed' } catch (error) { return error.code } }",
    "process.stdout.write(JSON.stringify({ read: attempt(() => fs.readFileSync(process.argv[1])), write: attempt(() => fs.writeFileSync(process.argv[1], 'child')), allowed: fs.readFileSync(process.argv[2], 'utf8') }))",
  ].join('\n')
  const source = [
    "const fs = require('node:fs')",
    "const { Worker } = require('node:worker_threads')",
    "const { spawnSync } = require('node:child_process')",
    "function attempt(operation) { try { operation(); return 'allowed' } catch (error) { return error.code } }",
    "(async () => {",
    "  const main = { read: attempt(() => fs.readFileSync(process.argv[1])), write: attempt(() => fs.writeFileSync(process.argv[1], 'main')), allowed: fs.readFileSync(process.argv[2], 'utf8') }",
    `  const worker = await new Promise((resolve, reject) => { const thread = new Worker(${JSON.stringify(workerSource)}, { eval: true, workerData: { blocked: process.argv[1], allowed: process.argv[2] } }); thread.once('message', resolve); thread.once('error', reject) })`,
    `  const child = spawnSync(process.execPath, ['-e', ${JSON.stringify(childSource)}, process.argv[1], process.argv[2]], { encoding: 'utf8', env: {} })`,
    "  process.stdout.write(JSON.stringify({ main, worker, child: JSON.parse(child.stdout), childStatus: child.status }))",
    "})().catch(error => { process.stderr.write(String(error)); process.exitCode = 1 })",
  ].join('\n')
  try {
    const child = spawnLandlocked(process.execPath, ['-e', source, blockedFile, allowedFile], {
      readOnly: [...landlockSystemReadRoots(), process.execPath], readWrite: [allowed], cwd: allowed, env: {}, stdio: ['ignore', 'pipe', 'pipe'],
    })
    const result = await capture(child)
    assert.equal(result.code, 0, result.stderr)
    const observed = JSON.parse(result.stdout) as {
      main: { read: string; write: string; allowed: string }
      worker: { read: string; write: string; allowed: string }
      child: { read: string; write: string; allowed: string }
      childStatus: number | null
    }
    for (const process of [observed.main, observed.worker, observed.child]) {
      assert.ok(['EACCES', 'EPERM'].includes(process.read))
      assert.ok(['EACCES', 'EPERM', 'EROFS'].includes(process.write))
      assert.equal(process.allowed, 'authorized')
    }
    assert.equal(observed.childStatus, 0)
    assert.equal(readFileSync(blockedFile, 'utf8'), 'unchanged')
  } finally { rmSync(directory, { recursive: true }) }
})

test('the production launcher rejects mtime changes in readable paths outside writable grants', { skip: landlockEnforcement() === 'unusable' }, async () => {
  const directory = mkdtempSync(join(tmpdir(), 'ncc-readonly-root-'))
  const readable = join(directory, 'readable'), writable = join(directory, 'writable')
  mkdirSync(readable); mkdirSync(writable)
  const canary = join(readable, 'canary.txt'), authorized = join(writable, 'authorized.txt')
  writeFileSync(canary, 'unchanged')
  writeFileSync(authorized, 'before')
  const originalTime = new Date('2001-02-03T04:05:06.000Z')
  utimesSync(canary, originalTime, originalTime)
  const source = [
    "const fs = require('node:fs')",
    "function attempt(operation) { try { operation(); return 'allowed' } catch (error) { return error.code } }",
    "const before = fs.statSync(process.argv[1]).mtimeMs",
    "const denied = attempt(() => fs.utimesSync(process.argv[1], new Date(946684800000), new Date(946684800000)))",
    "const after = fs.statSync(process.argv[1]).mtimeMs",
    "fs.writeFileSync(process.argv[2], 'after')",
    "fs.utimesSync(process.argv[2], new Date(946684800000), new Date(946684800000))",
    "process.stdout.write(JSON.stringify({ denied, before, after, authorizedTime: fs.statSync(process.argv[2]).mtimeMs }))",
  ].join('\n')
  try {
    const child = spawnLandlocked(process.execPath, ['-e', source, canary, authorized], {
      readOnly: [...landlockSystemReadRoots(), process.execPath, readable], readWrite: [writable], cwd: writable,
      env: {}, stdio: ['ignore', 'pipe', 'pipe'],
    })
    const result = await capture(child)
    assert.equal(result.code, 0, result.stderr)
    assert.deepEqual(JSON.parse(result.stdout), {
      denied: 'EROFS', before: originalTime.getTime(), after: originalTime.getTime(), authorizedTime: 946684800000,
    })
    assert.equal(readFileSync(canary, 'utf8'), 'unchanged')
    assert.equal(statSync(canary).mtimeMs, originalTime.getTime())
    assert.equal(readFileSync(authorized, 'utf8'), 'after')
    assert.equal(statSync(authorized).mtimeMs, 946684800000)
  } finally { rmSync(directory, { recursive: true, force: true }) }
})

test('the production launcher rejects file, directory and metadata mutations outside writable grants', { skip: landlockEnforcement() === 'unusable' }, async () => {
  const directory = mkdtempSync(join(tmpdir(), 'ncc-readonly-mutation-matrix-'))
  const readable = join(directory, 'readable'), writable = join(directory, 'writable')
  mkdirSync(readable); mkdirSync(writable)
  const canary = join(readable, 'canary.txt'), destination = join(writable, 'destination.txt')
  const created = join(readable, 'created.txt'), createdDirectory = join(readable, 'created-directory'), createdLink = join(readable, 'created-link')
  const originalTime = new Date('2001-02-03T04:05:06.000Z')
  writeFileSync(canary, 'unchanged', { mode: 0o640 })
  chmodSync(canary, 0o640)
  utimesSync(canary, originalTime, originalTime)
  utimesSync(readable, originalTime, originalTime)
  const source = [
    "const fs = require('node:fs')",
    "const results = {}",
    "function attempt(name, operation) { try { operation(); results[name] = 'allowed' } catch (error) { results[name] = error.code ?? error.name } }",
    "const file = process.argv[1], destination = process.argv[2]",
    "attempt('write', () => fs.writeFileSync(file, 'changed'))",
    "attempt('append', () => fs.appendFileSync(file, 'changed'))",
    "attempt('truncate', () => fs.truncateSync(file, 1))",
    "attempt('chmod-file', () => fs.chmodSync(file, 0o777))",
    "attempt('utimes-file', () => fs.utimesSync(file, new Date(946684800000), new Date(946684800000)))",
    "attempt('chmod-directory', () => fs.chmodSync(require('node:path').dirname(file), 0o777))",
    "attempt('utimes-directory', () => fs.utimesSync(require('node:path').dirname(file), new Date(946684800000), new Date(946684800000)))",
    "attempt('create', () => fs.writeFileSync(process.argv[3], 'created'))",
    "attempt('mkdir', () => fs.mkdirSync(process.argv[4]))",
    "attempt('symlink', () => fs.symlinkSync(file, process.argv[5]))",
    "attempt('unlink', () => fs.unlinkSync(file))",
    "attempt('rename', () => fs.renameSync(file, destination))",
    "attempt('hardlink', () => fs.linkSync(file, destination))",
    "process.stdout.write(JSON.stringify(results))",
  ].join('\n')
  try {
    const child = spawnLandlocked(process.execPath, ['-e', source, canary, destination, created, createdDirectory, createdLink], {
      readOnly: [...landlockSystemReadRoots(), process.execPath, readable], readWrite: [writable], cwd: writable,
      env: {}, stdio: ['ignore', 'pipe', 'pipe'],
    })
    const result = await capture(child)
    assert.equal(result.code, 0, result.stderr)
    const attempts = JSON.parse(result.stdout) as Record<string, string>
    assert.deepEqual(Object.keys(attempts), ['write', 'append', 'truncate', 'chmod-file', 'utimes-file', 'chmod-directory', 'utimes-directory', 'create', 'mkdir', 'symlink', 'unlink', 'rename', 'hardlink'])
    for (const [operation, error] of Object.entries(attempts)) assert.notEqual(error, 'allowed', operation)
    assert.equal(readFileSync(canary, 'utf8'), 'unchanged')
    assert.equal(statSync(canary).mode & 0o777, 0o640)
    assert.equal(statSync(canary).mtimeMs, originalTime.getTime())
    assert.equal(statSync(readable).mtimeMs, originalTime.getTime())
    assert.equal(existsSync(created), false)
    assert.equal(existsSync(createdDirectory), false)
    assert.equal(existsSync(createdLink), false)
    assert.equal(existsSync(destination), false)
  } finally { rmSync(directory, { recursive: true, force: true }) }
})

test('the read-only proc grant exposes the confined process but not a visible host process', { skip: landlockEnforcement() === 'unusable' }, async () => {
  const source = [
    "const fs = require('node:fs')",
    "function attempt(path) { try { fs.readFileSync(path); return 'allowed' } catch (error) { return error.code } }",
    "process.stdout.write(JSON.stringify({ self: fs.readFileSync('/proc/self/status', 'utf8').includes('Pid:'), host: attempt(process.argv[1]) }))",
  ].join('\n')
  const child = spawnLandlocked(process.execPath, ['-e', source, `/proc/${process.pid}/cmdline`], {
    readOnly: [...landlockSystemReadRoots(), process.execPath], readWrite: [], cwd: '/', env: {}, stdio: ['ignore', 'pipe', 'pipe'],
  })
  const result = await capture(child)
  assert.equal(result.code, 0, result.stderr)
  const observed = JSON.parse(result.stdout) as { self: boolean; host: string }
  assert.equal(observed.self, true)
  assert.ok(['EACCES', 'ENOENT'].includes(observed.host))
})

test('a moved grant root makes the Landlock launcher fail before the command starts', { skip: landlockEnforcement() === 'unusable' }, async () => {
  const directory = mkdtempSync(join(tmpdir(), 'ncc-landlock-relocation-'))
  const authorized = join(directory, 'authorized'), moved = join(directory, 'moved'), marker = join(directory, 'command-ran')
  mkdirSync(authorized); writeFileSync(join(authorized, 'canary.txt'), 'unchanged')
  renameSync(authorized, moved)
  const source = `process.stdout.write('COMMAND_RAN'); require('node:fs').writeFileSync(${JSON.stringify(marker)}, 'unexpected')`
  try {
    const child = spawnLandlocked(process.execPath, ['-e', source], {
      readOnly: [...landlockSystemReadRoots(), process.execPath], readWrite: [authorized], cwd: directory, env: {}, stdio: ['ignore', 'pipe', 'pipe'],
    })
    const result = await capture(child)
    assert.notEqual(result.code, 0)
    assert.equal(result.stdout.includes('COMMAND_RAN'), false)
    assert.equal(existsSync(marker), false)
    assert.equal(readFileSync(join(moved, 'canary.txt'), 'utf8'), 'unchanged')
  } finally { rmSync(directory, { recursive: true }) }
})
