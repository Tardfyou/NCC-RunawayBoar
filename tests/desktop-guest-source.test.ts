import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { parseAllDocuments } from 'yaml'
import { verifyGuestSource } from '../scripts/desktop-guest-source.js'

const root = process.cwd(),
  script = resolve('scripts/build-desktop-guest-source.py')
function run(argv: string[], cwd = root) {
  return spawnSync(argv[0]!, argv.slice(1), {
    cwd,
    encoding: 'utf8',
    timeout: 120_000,
    env: { ...process.env, CI: 'true' },
    maxBuffer: 4 * 1024 * 1024
  })
}
const hash = (value: string | Buffer) =>
  createHash('sha256').update(value).digest('hex')

test('legacy guest records cannot claim matching frontend and compiled outputs', () => {
  assert.throws(
    () =>
      verifyGuestSource(root, {
        ...JSON.parse(readFileSync('deploy/desktop/guest-source.json', 'utf8')),
        schemaVersion: 1
      }),
    /must bind frontend and compiled outputs/u
  )
})

test(
  'a fresh production source bundle ignores stale dist and rejects UI, lock graph and archive changes',
  {
    timeout: 120_000,
    skip:
      process.platform !== 'linux'
        ? 'Production guest source builds require Linux.'
        : false
  },
  () => {
    const temporary = mkdtempSync(join(tmpdir(), 'ncc-guest-source-test-')),
      checkout = join(temporary, 'source'),
      output = join(temporary, 'bundle')
    try {
      const cloned = run([
        'git',
        'clone',
        '--quiet',
        '--shared',
        root,
        checkout
      ])
      assert.equal(cloned.status, 0, cloned.stderr)
      // A real ignored stale output must never be accepted as the compiler result.
      mkdirSync(join(checkout, 'dist/src/report'), { recursive: true })
      const stale = 'throw new Error("stale production fixture");\n'
      writeFileSync(join(checkout, 'dist/src/report/ui-assets.js'), stale)
      mkdirSync(join(checkout, '.runtime'))
      writeFileSync(
        join(checkout, '.runtime/private-fixture'),
        'private state fixture'
      )
      const built = run([
        'python3',
        script,
        '--checkout',
        checkout,
        '--output-directory',
        output
      ])
      assert.equal(built.status, 0, built.stdout + built.stderr)
      const manifest = JSON.parse(
        readFileSync(join(output, 'guest-source.json'), 'utf8')
      )
      assert.equal(manifest.schemaVersion, 2)
      assert.notEqual(
        manifest.files['dist/src/report/ui-assets.js'],
        hash(stale)
      )
      assert.ok(manifest.files['web/runtime-client.ts'])
      assert.ok(manifest.files['src/report/ui-assets.ts'])
      assert.ok(manifest.files['scripts/build-ui.mjs'])
      assert.equal(
        Object.keys(manifest.files).some((name) =>
          name.startsWith('.runtime/')
        ),
        false
      )
      verifyGuestSource(checkout, manifest)
      const verified = run(['python3', script, '--verify', output])
      assert.equal(verified.status, 0, verified.stderr)

      for (const name of ['web/runtime-client.ts', 'src/report/ui-assets.ts']) {
        const path = join(checkout, name),
          original = readFileSync(path)
        writeFileSync(
          path,
          Buffer.concat([original, Buffer.from('\n// changed UI fixture\n')])
        )
        assert.throws(
          () => verifyGuestSource(checkout, manifest),
          /sealed guest source differs/u
        )
        const dirty = run([
          'python3',
          script,
          '--checkout',
          checkout,
          '--output-directory',
          join(temporary, 'dirty')
        ])
        assert.notEqual(dirty.status, 0)
        assert.match(dirty.stderr, /committed in a clean checkout/u)
        assert.equal(existsSync(join(temporary, 'dirty')), false)
        writeFileSync(path, original)
      }

      const lock = join(checkout, 'pnpm-lock.yaml'),
        originalLock = readFileSync(lock, 'utf8'),
        documents = parseAllDocuments(originalLock),
        first = documents[0]!
      first.setIn(['importers', '.', 'devDependencies', '__guest_fixture'], {
        specifier: '*',
        version: '0.0.0'
      })
      writeFileSync(
        lock,
        documents.map((document) => document.toString()).join('')
      )
      verifyGuestSource(checkout, manifest)
      first.setIn(['snapshots', '__guest_snapshot_fixture@1.0.0'], {})
      writeFileSync(
        lock,
        documents.map((document) => document.toString()).join('')
      )
      assert.throws(
        () => verifyGuestSource(checkout, manifest),
        /resolved dependency graph changed/u
      )
      writeFileSync(
        lock,
        originalLock + '\n---\npackages: { extra: { integrity: changed } }\n'
      )
      assert.throws(
        () => verifyGuestSource(checkout, manifest),
        /resolved dependency graph changed/u
      )
      writeFileSync(lock, originalLock)

      const packageFile = join(checkout, 'package.json'),
        originalPackage = readFileSync(packageFile, 'utf8'),
        changedPackage = JSON.parse(originalPackage)
      changedPackage.dependencies.react = '0.0.0-fixture'
      writeFileSync(packageFile, JSON.stringify(changedPackage))
      assert.throws(
        () => verifyGuestSource(checkout, manifest),
        /runtime dependencies or toolchain metadata changed/u
      )
      writeFileSync(packageFile, originalPackage)
      for (const change of [
        { type: 'commonjs' },
        { name: '@ncc/guest-fixture' },
        { exports: { '.': './dist/src/service/main.js' } }
      ]) {
        writeFileSync(
          packageFile,
          JSON.stringify({ ...JSON.parse(originalPackage), ...change })
        )
        assert.throws(
          () => verifyGuestSource(checkout, manifest),
          /runtime dependencies or toolchain metadata changed/u,
          'Changed guest package runtime field: ' + Object.keys(change)[0]
        )
        writeFileSync(packageFile, originalPackage)
      }

      const existing = run([
        'python3',
        script,
        '--checkout',
        checkout,
        '--output-directory',
        output
      ])
      assert.notEqual(existing.status, 0)
      const link = join(temporary, 'linked-output')
      symlinkSync(output, link, 'dir')
      const linked = run([
        'python3',
        script,
        '--checkout',
        checkout,
        '--output-directory',
        link
      ])
      assert.notEqual(linked.status, 0)
      const parentAlias = join(temporary, 'parent-alias')
      symlinkSync(temporary, parentAlias, 'dir')
      const aliased = run([
        'python3',
        script,
        '--checkout',
        checkout,
        '--output-directory',
        join(parentAlias, 'escaped')
      ])
      assert.notEqual(aliased.status, 0)
      assert.equal(existsSync(join(temporary, 'escaped')), false)

      // Recomputing only the outer archive checksum cannot conceal a substituted
      // compiled UI. Verification also reads its actual member against the map.
      const tampered = run([
        'python3',
        '-c',
        `
import tarfile,io,hashlib,json,pathlib
p=pathlib.Path(__import__('sys').argv[1]);old=p/'source.tar.gz';new=p/'changed.tar.gz'
with tarfile.open(old,'r:gz') as source,tarfile.open(new,'w:gz') as target:
 for member in source:
  data=source.extractfile(member).read()
  if member.name=='dist/src/report/ui-assets.js':data+=b'\\n// substituted compiled UI\\n';member.size=len(data)
  target.addfile(member,io.BytesIO(data))
new.replace(old);m=json.loads((p/'guest-source.json').read_text());m['sourceArchiveSha256']=hashlib.file_digest(old.open('rb'),'sha256').hexdigest();(p/'guest-source.json').write_text(json.dumps(m))
`,
        output
      ])
      assert.equal(tampered.status, 0, tampered.stderr)
      const rejected = run(['python3', script, '--verify', output])
      assert.notEqual(rejected.status, 0)
      assert.match(
        rejected.stderr,
        /Guest archive file differs: dist\/src\/report\/ui-assets\.js/u
      )
    } finally {
      rmSync(temporary, { recursive: true, force: true })
    }
  }
)
