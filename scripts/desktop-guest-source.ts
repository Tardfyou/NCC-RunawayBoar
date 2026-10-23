import { createHash } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { lstatSync, readFileSync, readdirSync, realpathSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseAllDocuments } from 'yaml'
import { z } from 'zod'

export const guestInputRoots = [
  'package.json',
  'pnpm-lock.yaml',
  'pnpm-workspace.yaml',
  'tsconfig.build.json',
  'tsconfig.json',
  'src',
  'web',
  'deploy/service',
  'deploy/desktop/guest',
  'deploy/strict',
  'policies',
  'configs',
  'vendor',
  'scripts/build-ui.mjs',
  'scripts/build-native-rename.mjs',
  'scripts/parse-document.py',
  'scripts/production-bwrap.py',
  'scripts/n14-local-inference.py',
  'scripts/desktop-guest-source.ts',
  'scripts/build-desktop-guest-source.py'
]
const digest = z.string().regex(/^[a-f0-9]{64}$/u)
const sourceSchema = z.strictObject({
  schemaVersion: z.literal(2),
  sourceCommit: z.string().regex(/^[a-f0-9]{40}$/u),
  sourceArchiveSha256: digest,
  files: z.record(z.string(), digest),
  runtimePackage: z.record(z.string(), z.unknown()),
  runtimeLockSha256: digest
})
const compiledUi = 'dist/src/report/ui-assets.js'
const compiledPath = (path: string) =>
  /^dist\/src\/(?!desktop\/)[A-Za-z0-9_./-]+\.(?:js|js\.map|d\.ts)$/u.test(
    path
  ) && !path.split('/').includes('..')
const ordered = (value: unknown): unknown =>
  Array.isArray(value)
    ? value.map(ordered)
    : value && typeof value === 'object'
      ? Object.fromEntries(
          Object.entries(value)
            .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
            .map(([key, child]) => [key, ordered(child)])
        )
      : value
const hash = (value: string | Buffer) =>
  createHash('sha256').update(value).digest('hex')
const canonical = (value: unknown) => JSON.stringify(ordered(value))

function fileHash(root: string, path: string) {
  const absolute = join(root, path),
    stat = lstatSync(absolute)
  if (!stat.isFile() || realpathSync.native(absolute) !== absolute)
    throw new Error('Guest input is not a regular, unaliased file: ' + path)
  return hash(readFileSync(absolute))
}
function inputNames(root: string) {
  return execFileSync('git', ['ls-files', '-z', '--', ...guestInputRoots], {
    cwd: root,
    encoding: 'utf8'
  })
    .split('\0')
    .filter(
      (path) =>
        path &&
        (!path.startsWith('src/desktop/') ||
          path === 'src/desktop/contracts.ts') &&
        (!path.endsWith('.md') || path.startsWith('web/'))
    )
    .sort()
}
export function guestSourceInputs(checkout: string, includeCompiled = false) {
  const root = realpathSync.native(resolve(checkout)),
    names = inputNames(root),
    currentPackage = JSON.parse(
      readFileSync(join(root, 'package.json'), 'utf8')
    ),
    documents = parseAllDocuments(
      readFileSync(join(root, 'pnpm-lock.yaml'), 'utf8')
    )
  if (documents.some((document) => document.errors.length))
    throw new Error('Invalid lockfile YAML')
  const locks = documents.map((document) => document.toJS())
  if (
    locks.some(
      (lock) => !lock || typeof lock !== 'object' || Array.isArray(lock)
    )
  )
    throw new Error('Invalid lockfile YAML document')
  // Only root development references may differ. All resolved snapshots remain bound.
  for (const lock of locks) delete lock.importers?.['.']?.devDependencies
  if (includeCompiled) {
    const visit = (directory: string) => {
      for (const entry of readdirSync(join(root, directory), {
        withFileTypes: true
      })) {
        const path = directory + '/' + entry.name
        if (path === 'dist/src/desktop') continue
        if (entry.isDirectory()) visit(path)
        else if (!entry.isFile() || !compiledPath(path))
          throw new Error('Unexpected production build output: ' + path)
        else names.push(path)
      }
    }
    visit('dist/src')
    if (!names.includes(compiledUi))
      throw new Error('Production build did not generate the guest UI')
  }
  return {
    files: Object.fromEntries(
      names.sort().map((path) => [path, fileHash(root, path)])
    ),
    runtimePackage: Object.fromEntries(
      // Node's module mode and self-resolution also affect the compiled guest:
      // parser lookup uses name; atomic publication resolves the root export.
      [
        'name',
        'type',
        'exports',
        'version',
        'engines',
        'packageManager',
        'dependencies'
      ].map((key) => [key, currentPackage[key]])
    ),
    runtimeLockSha256: hash(canonical(locks))
  }
}

export function verifyGuestSource(checkout: string, value: unknown) {
  const parsed = sourceSchema.safeParse(value)
  if (!parsed.success)
    throw new Error(
      'Guest source must bind frontend and compiled outputs; rebuild and reverify the guest materials'
    )
  const manifest = parsed.data,
    current = guestSourceInputs(checkout),
    sourceNames = Object.keys(manifest.files).filter(
      (path) => !compiledPath(path)
    )
  if (
    sourceNames.sort().join('\0') !==
      Object.keys(current.files).sort().join('\0') ||
    !manifest.files[compiledUi] ||
    !manifest.files['src/report/ui-assets.ts'] ||
    !manifest.files['web/main.tsx'] ||
    !manifest.files['scripts/build-ui.mjs']
  )
    throw new Error('The sealed guest input or compiled output list differs')
  for (const [path, expected] of Object.entries(current.files)) {
    // These two complete archive files are bound above and in its digest, while
    // compatibility below permits only the existing root development differences.
    if (path === 'package.json' || path === 'pnpm-lock.yaml') continue
    if (manifest.files[path] !== expected)
      throw new Error('The sealed guest source differs: ' + path)
  }
  if (canonical(manifest.runtimePackage) !== canonical(current.runtimePackage))
    throw new Error(
      'The sealed guest runtime dependencies or toolchain metadata changed'
    )
  if (manifest.runtimeLockSha256 !== current.runtimeLockSha256)
    throw new Error('The sealed guest resolved dependency graph changed')
  return manifest
}

if (
  process.argv[1] &&
  fileURLToPath(import.meta.url) === resolve(process.argv[1])
) {
  const [root, compiled, ...extra] = process.argv.slice(2)
  if (!root || extra.length || (compiled && compiled !== '--compiled'))
    throw new Error('Expected checkout directory and optional --compiled')
  process.stdout.write(
    JSON.stringify(guestSourceInputs(root, Boolean(compiled))) + '\n'
  )
}
