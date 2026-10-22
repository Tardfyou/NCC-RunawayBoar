import { test } from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID, generateKeyPairSync } from 'node:crypto'
import { mkdtempSync, rmSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { parseHostKeys, sshArguments, trustHost } from '../src/desktop/ssh.js'
import { sshConnection, apiCall, apiRoute } from '../src/desktop/contracts.js'

function hostKey() {
  const publicKey = generateKeyPairSync('ed25519')
    .publicKey.export({ type: 'spki', format: 'der' })
    .subarray(-32)
  const type = Buffer.from('ssh-ed25519'),
    size = Buffer.alloc(4),
    keySize = Buffer.alloc(4)
  size.writeUInt32BE(type.length)
  keySize.writeUInt32BE(publicKey.length)
  return parseHostKeys(
    'example.invalid ssh-ed25519 ' +
      Buffer.concat([size, type, keySize, publicKey]).toString('base64')
  )[0]!
}
test('SSH connections reject option/command injection and always pin host keys without agent forwarding', () => {
  const spec = sshConnection.parse({
    id: randomUUID(),
    kind: 'ssh',
    name: 'server',
    host: 'example.invalid',
    user: 'operator'
  })
  for (const host of [
    '-oProxyCommand=touch pwned',
    'host;command',
    'user@host',
    'host\ncommand',
    'host$(command)'
  ])
    assert.equal(sshConnection.safeParse({ ...spec, host }).success, false)
  assert.equal(
    sshConnection.safeParse({ ...spec, user: '-oProxyCommand=cmd' }).success,
    false
  )
  const args = sshArguments(spec, 44180, '/private/known_hosts')
  for (const option of [
    'StrictHostKeyChecking=yes',
    'ForwardAgent=no',
    'ProxyCommand=none',
    'BatchMode=yes',
    'ExitOnForwardFailure=yes'
  ])
    assert.ok(args.includes(option))
  assert.ok(args.includes('127.0.0.1:44180:127.0.0.1:4180'))
  assert.deepEqual(args.slice(-2), ['--', spec.host])
})
test('first host key is retained and a changed saved key cannot replace it', () => {
  const directory = mkdtempSync(join(tmpdir(), 'ncc-hostkeys-'))
  try {
    const spec = sshConnection.parse({
        id: randomUUID(),
        kind: 'ssh',
        name: 'server',
        host: 'example.invalid',
        user: 'operator'
      }),
      first = hostKey()
    trustHost(spec, first, directory)
    trustHost(spec, first, directory)
    assert.throws(() => trustHost(spec, hostKey(), directory), /变化/u)
    assert.equal(
      readFileSync(join(directory, spec.id + '.known_hosts'), 'utf8').trim(),
      first.line
    )
    assert.throws(
      () =>
        trustHost(
          { ...spec, id: randomUUID(), host: 'another.invalid' },
          first,
          directory
        ),
      /不属于/u
    )
  } finally {
    rmSync(directory, { recursive: true, force: true })
  }
})
test('renderer request vocabulary cannot select a destination URL or arbitrary service route', () => {
  assert.equal(
    apiCall.safeParse({ operation: 'fetch', url: 'file:///etc/passwd' })
      .success,
    false
  )
  assert.equal(
    apiCall.safeParse({ operation: 'task', taskId: '../../raw-event' }).success,
    false
  )
  const id = randomUUID()
  assert.deepEqual(apiRoute(apiCall.parse({ operation: 'task', taskId: id })), {
    path: '/tasks/' + id
  })
})
