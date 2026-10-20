import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, chmodSync, symlinkSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { privateRuntimeDirectory } from '../src/runtime/runtime-directory.js'

test('N02/N22 a service-managed private tmpfs works without a login directory; aliases, weak modes and non-directories fail closed', () => {
  const root = mkdtempSync('/dev/shm/ncc-runtime-dir-'), runtime = join(root, 'runtime')
  try {
    // The actual allocated tmpfs root stands in for systemd RuntimeDirectory.
    assert.equal(privateRuntimeDirectory({ XDG_RUNTIME_DIR: root }), root)
    chmodSync(root, 0o755)
    assert.throws(() => privateRuntimeDirectory({ XDG_RUNTIME_DIR: root }))
    chmodSync(root, 0o700)
    symlinkSync(root, runtime)
    assert.throws(() => privateRuntimeDirectory({ XDG_RUNTIME_DIR: runtime }))
    const file = join(root, 'ordinary-file'); writeFileSync(file, 'not a directory')
    assert.throws(() => privateRuntimeDirectory({ XDG_RUNTIME_DIR: file }))
    for (const value of ['', './relative', '/tmp/../dev/shm', '/dev/shm', '\0']) {
      assert.throws(() => privateRuntimeDirectory({ XDG_RUNTIME_DIR: value }))
    }
  } finally { rmSync(root, { recursive: true, force: true }) }
})
