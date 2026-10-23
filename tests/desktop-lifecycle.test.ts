import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createHash, randomUUID } from 'node:crypto'
import {
  existsSync,
  mkdtempSync,
  mkdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync
} from 'node:fs'
import { connect } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { LocalEnvironment } from '../src/desktop/local.js'

const unsupportedFixture =
  process.platform === 'win32'
    ? 'The simulated controller uses a POSIX executable shebang.'
    : false

function fixture() {
  const root = realpathSync.native(
      mkdtempSync(join(tmpdir(), 'ncc-local-lifecycle-'))
    ),
    directory = join(root, 'owned'),
    materials = join(root, 'materials'),
    executable = join(materials, 'lima', 'bin', 'limactl'),
    log = join(root, 'operations.jsonl'),
    running = join(root, 'running'),
    entered = join(root, 'start-entered'),
    release = join(root, 'release-start'),
    block = join(root, 'block-start'),
    buildId = randomUUID(),
    installationId = randomUUID(),
    code = 'lifecycle-fixture-pairing-code'
  mkdirSync(join(materials, 'lima', 'bin'), { recursive: true })
  mkdirSync(directory)
  const guest = join(directory, 'lima', 'tianpeng'),
    configuration = {
      vmType: 'vz',
      arch: process.arch === 'arm64' ? 'aarch64' : 'x86_64',
      cpus: 2,
      memory: '2GiB',
      disk: '8GiB',
      images: [
        {
          location: join(directory, 'image-' + 'a'.repeat(64)),
          arch: process.arch === 'arm64' ? 'aarch64' : 'x86_64',
          digest: 'sha256:' + 'a'.repeat(64)
        }
      ],
      user: {
        name: 'ncc-desktop',
        uid: 1000,
        home: '/home/ncc-desktop',
        shell: '/bin/bash'
      },
      mounts: [],
      ssh: { forwardAgent: false, forwardX11: false },
      containerd: { system: false, user: false },
      portForwards: [
        {
          guestIP: '0.0.0.0',
          guestIPMustBeZero: false,
          proto: 'any',
          guestPortRange: [1, 65535],
          ignore: true
        }
      ]
    }
  mkdirSync(guest, { recursive: true, mode: 0o700 })
  mkdirSync(join(directory, 'lima', '_config'), { mode: 0o700 })
  writeFileSync(join(guest, 'lima.yaml'), JSON.stringify(configuration))
  writeFileSync(join(guest, 'disk'), 'RAW0 synthetic lifecycle disk')
  // An actual child executable records observable lifecycle effects. It does not
  // invoke Lima, virtualization, SSH, a service or a model.
  const script = String.raw`#!${process.execPath}
const fs = require('node:fs');
const { setTimeout: delay } = require('node:timers/promises');
const paths = ${JSON.stringify({ log, running, entered, release, block })};
const identity = ${JSON.stringify({ buildId, installationId, architecture: process.arch })};
const args = process.argv.slice(2);
const record = (operation) => fs.appendFileSync(paths.log, JSON.stringify({ operation, args }) + '\n');
async function main() {
  if (args[0] === 'start') {
    record('vm.start.begin');
    if (fs.existsSync(paths.block)) {
      fs.writeFileSync(paths.entered, 'entered');
      const deadline = Date.now() + 10000;
      while (!fs.existsSync(paths.release)) {
        if (Date.now() > deadline) throw new Error('Fixture start was not released');
        await delay(5);
      }
    }
    fs.writeFileSync(paths.running, 'running');
    record('vm.start.end');
  } else if (args[0] === 'stop') {
    record('vm.stop');
    fs.rmSync(paths.running, { force: true });
  } else if (args[0] === 'list') {
    record('vm.status');
    process.stdout.write(JSON.stringify({ status: fs.existsSync(paths.running) ? 'Running' : 'Stopped' }));
  } else if (args[0] === 'shell') {
    const helper = args.indexOf('/usr/local/libexec/ncc-local-control');
    const operation = args[helper + 1];
    if (helper < 0) throw new Error('Unexpected guest command');
    record('guest.' + operation);
    if (operation === 'identify') process.stdout.write(JSON.stringify(identity));
    else if (operation === 'pair') process.stdout.write(JSON.stringify({ code: ${JSON.stringify(code)} }));
    else if (operation === 'relay') process.stdin.pipe(process.stdout);
    else if (!['start', 'stop'].includes(operation)) throw new Error('Unexpected guest operation');
  } else throw new Error('Unexpected host command');
}
main().catch((error) => { process.stderr.write(String(error)); process.exitCode = 1; });
`
  writeFileSync(executable, script, { mode: 0o755 })
  writeFileSync(
    join(directory, 'owned.json'),
    JSON.stringify({
      schemaVersion: 1,
      name: 'tianpeng',
      version: 'lifecycle-fixture',
      imageSha256: 'a'.repeat(64),
      buildId,
      installationId,
      tools: [
        {
          path: 'lima/bin/limactl',
          sha256: createHash('sha256').update(script).digest('hex')
        }
      ]
    })
  )
  const platform = Object.getOwnPropertyDescriptor(process, 'platform')!
  // Node's test runner isolates this file in its own process. Only the finite
  // desktop dispatch is exercised as Darwin; the child is the native host Node.
  Object.defineProperty(process, 'platform', { ...platform, value: 'darwin' })
  const local = new LocalEnvironment(directory, materials)
  return {
    local,
    code,
    block,
    entered,
    release,
    running,
    operations: () =>
      (existsSync(log) ? readFileSync(log, 'utf8') : '')
        .trim()
        .split('\n')
        .filter(Boolean)
        .map(
          (line) => JSON.parse(line) as { operation: string; args: string[] }
        ),
    close: () => {
      local.closeRelay()
      Object.defineProperty(process, 'platform', platform)
      rmSync(root, { recursive: true, force: true })
    }
  }
}

async function waitFor(path: string) {
  const deadline = Date.now() + 5000
  while (!existsSync(path)) {
    if (Date.now() > deadline)
      assert.fail('Fixture command did not reach its barrier')
    await delay(5)
  }
}

function echo(port: number, text: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const socket = connect(port, '127.0.0.1')
    let output = ''
    socket.setTimeout(5000, () =>
      socket.destroy(new Error('Fixture relay timed out'))
    )
    socket.once('connect', () => socket.write(text))
    socket.on('data', (chunk: Buffer) => {
      output += chunk.toString()
      if (output.length >= text.length) socket.end()
    })
    socket.once('error', reject)
    socket.once('close', () => resolve(output))
  })
}

async function refused(port: number) {
  await assert.rejects(
    echo(port, 'closed'),
    (error: NodeJS.ErrnoException) => error.code === 'ECONNREFUSED'
  )
}

test(
  'local stop waits for an in-flight start and leaves the guest stopped without automatic pairing',
  { timeout: 20_000, skip: unsupportedFixture },
  async () => {
    const state = fixture()
    writeFileSync(state.block, 'blocked')
    const starting = state.local.start(false)
    let stopping: Promise<void> | undefined
    try {
      await waitFor(state.entered)
      stopping = state.local.stop()
      const outcome = await Promise.race([
        stopping.then(() => 'stopped'),
        delay(150).then(() => 'waiting')
      ])
      assert.equal(
        outcome,
        'waiting',
        'stop must not report success while start is blocked'
      )
      assert.deepEqual(
        state.operations().map((item) => item.operation),
        ['vm.start.begin']
      )
      writeFileSync(state.release, 'continue')
      const connection = await starting
      assert.equal(connection.code, undefined)
      await stopping
      assert.deepEqual(
        state.operations().map((item) => item.operation),
        [
          'vm.start.begin',
          'vm.start.end',
          'guest.identify',
          'guest.start',
          'vm.status',
          'guest.identify',
          'guest.stop',
          'vm.stop'
        ]
      )
      assert.equal(existsSync(state.running), false)
      await refused(connection.port)
    } finally {
      writeFileSync(state.release, 'continue')
      await Promise.allSettled([starting, ...(stopping ? [stopping] : [])])
      state.close()
    }
  }
)

test(
  'a stale local transport close cannot close a newly recovered relay or trigger another pairing',
  { timeout: 20_000, skip: unsupportedFixture },
  async () => {
    const state = fixture()
    try {
      const original = await state.local.start()
      assert.equal(original.code, state.code)
      assert.equal(await echo(original.port, 'original'), 'original')
      const recovered = await state.local.start(false)
      assert.equal(recovered.code, undefined)
      assert.equal(await echo(recovered.port, 'recovered'), 'recovered')
      original.close()
      assert.equal(await echo(recovered.port, 'still-open'), 'still-open')
      const operations = state.operations().map((item) => item.operation)
      assert.equal(
        operations.filter((operation) => operation === 'guest.pair').length,
        1
      )
      assert.equal(
        operations.filter((operation) => operation === 'guest.relay').length,
        3
      )
      recovered.close()
      await refused(recovered.port)
      await state.local.stop()
      assert.equal(existsSync(state.running), false)
    } finally {
      state.close()
    }
  }
)
