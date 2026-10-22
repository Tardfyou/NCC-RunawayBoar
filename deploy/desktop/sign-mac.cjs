const { signAsync } = require('@electron/osx-sign')
const { execFileSync } = require('node:child_process')
const { createHash } = require('node:crypto')
const {
  existsSync,
  readFileSync,
  writeFileSync,
  lstatSync
} = require('node:fs')
const { join, resolve, relative, isAbsolute } = require('node:path')

// Sign the VZ helper before sealing the application, then record its signed bytes.
// @electron/osx-sign must not subsequently replace this signature with Electron's entitlements.
module.exports = async function sign(options) {
  const root = resolve(options.app, 'Contents', 'Resources', 'local')
  const manifestPath = join(root, 'manifest.json')
  const localToolDigests = []
  if (existsSync(manifestPath)) {
    const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'))
    const executable = execFileSync(
      '/usr/libexec/PlistBuddy',
      [
        '-c',
        'Print :CFBundleExecutable',
        join(options.app, 'Contents', 'Info.plist')
      ],
      { encoding: 'utf8' }
    ).trim()
    if (!executable || executable.includes('/') || executable === '..')
      throw new Error('Invalid application executable')
    const arch = execFileSync(
      '/usr/bin/lipo',
      ['-archs', join(options.app, 'Contents', 'MacOS', executable)],
      { encoding: 'utf8' }
    ).trim()
    const platform =
      arch === 'arm64' ? 'darwin-arm64' : arch === 'x86_64' ? 'darwin-x64' : ''
    const item = manifest.platforms[platform]
    if (!item)
      throw new Error(
        'Local kit architecture does not match the signed application'
      )
    for (const tool of item.tools) {
      const path = resolve(root, tool.path)
      const rel = relative(root, path)
      const stat = lstatSync(path)
      if (
        !rel ||
        rel.startsWith('..') ||
        isAbsolute(rel) ||
        !stat.isFile() ||
        stat.nlink !== 1
      )
        throw new Error('Invalid local tool path')
      const bytes = readFileSync(path)
      if (createHash('sha256').update(bytes).digest('hex') !== tool.sha256)
        throw new Error('Local tool changed before signing')
      const magic = bytes.subarray(0, 4).toString('hex')
      if (
        ![
          'cffaedfe',
          'feedfacf',
          'cafebabe',
          'bebafeca',
          'cafebabf',
          'bfbafeca'
        ].includes(magic)
      )
        continue
      const args = [
        '--force',
        '--sign',
        options.identity,
        '--options',
        'runtime',
        options.identity === '-' ? '--timestamp=none' : '--timestamp'
      ]
      if (options.keychain) args.push('--keychain', options.keychain)
      if (tool.path === 'lima/bin/limactl')
        args.push('--entitlements', join(__dirname, 'entitlements.lima.plist'))
      args.push(path)
      execFileSync('/usr/bin/codesign', args, { stdio: 'inherit' })
      execFileSync('/usr/bin/codesign', ['--verify', '--strict', path], {
        stdio: 'inherit'
      })
      tool.sha256 = createHash('sha256')
        .update(readFileSync(path))
        .digest('hex')
    }
    writeFileSync(manifestPath, JSON.stringify(manifest, null, 2) + '\n')
    localToolDigests.push(...item.tools)
  }
  const ignored = options.ignore
    ? Array.isArray(options.ignore)
      ? options.ignore
      : [options.ignore]
    : []
  await signAsync({
    ...options,
    ...(options.identity === '-'
      ? {
          identityValidation: false,
          optionsForFile: (path) => ({
            ...options.optionsForFile?.(path),
            timestamp: 'none'
          })
        }
      : {}),
    // 1.3.3 normalizes a single predicate; an already-array value is discarded.
    ignore: (path) => {
      const absolute = resolve(path)
      return (
        absolute === root ||
        absolute.startsWith(root + '/') ||
        ignored.some((rule) =>
          typeof rule === 'function' ? rule(path) : path.match(rule)
        )
      )
    }
  })
  for (const tool of localToolDigests) {
    const actual = createHash('sha256')
      .update(readFileSync(resolve(root, tool.path)))
      .digest('hex')
    if (actual !== tool.sha256)
      throw new Error('Signing changed a protected local tool: ' + tool.path)
  }
}
