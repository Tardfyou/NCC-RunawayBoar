import { lstatSync, realpathSync, statSync } from 'node:fs'
import { basename, dirname, isAbsolute, relative, resolve, sep } from 'node:path'
import { homedir } from 'node:os'
import { digestJson } from './identity.js'

export interface FileResource {
  readonly requestedPath: string; readonly canonicalPath: string; readonly exists: boolean
  readonly regular: boolean; readonly sensitiveRead: boolean; readonly forbiddenWrite: boolean
  readonly fingerprint: string; readonly hardlinked: boolean
}
export function within(path: string, root: string): boolean {
  if (!isAbsolute(path) || !isAbsolute(root)) return false
  const rest = relative(root, path)
  return rest === '' || (rest !== '..' && !rest.startsWith('..' + sep) && !isAbsolute(rest))
}

/** Linux same-world resolver. Remote/virtual filesystem providers require their own adapter. */
export class ResourceResolver {
  readonly home: string
  readonly #protected: readonly string[]
  constructor(home: string, protectedPaths: readonly string[] = []) {
    if (!isAbsolute(home)) throw new Error('HOME must be an explicit absolute host path')
    this.home = realpathSync.native(home)
    // A workspace-local HOME must not remove protection from the actual host account's credentials.
    const accountRoots = [...new Set([this.home, resolve(homedir())])].flatMap(root => ['.ssh', '.aws', '.config/autostart', '.config/systemd/user'].map(path => resolve(root, path)))
    this.#protected = [...accountRoots, '/etc/cron.d', '/etc/cron.daily', '/etc/cron.hourly', '/etc/cron.weekly', '/etc/cron.monthly', '/etc/crontab', '/etc/rc.local', '/etc/init.d', '/etc/systemd/system', '/usr/lib/systemd/system', ...protectedPaths].map(path => {
      if (!isAbsolute(path)) throw new Error('Protected resources must be absolute')
      return resolve(path)
    })
  }
  /** Stored Git tree names describe historical locations, independently of today's worktree aliases. */
  storedPathSensitive(input: string, cwd: string): boolean {
    if (!isAbsolute(cwd) || !input || input.length > 4096 || /[\0\r\n]/u.test(input)) throw new Error('Invalid stored filesystem target')
    const path = resolve(cwd, input)
    return this.#protected.some(root => {
      if (within(path, root)) return true
      try { return within(path, realpathSync.native(root)) }
      catch (error) { if ((error as NodeJS.ErrnoException).code === 'ENOENT') return false; throw error }
    }) || /^\/etc\/cron\.[^/]*(?:\/|$)/u.test(path)
      || /^(?:\.env(?:\..+)?|id_(?:rsa|dsa|ed25519|ecdsa)|credentials|.*\.(?:pem|key|p12|pfx))$/iu.test(basename(path))
  }
  /** Only for declaring task scopes. Execution must call file() to obtain
   * current sensitivity, link status and a filesystem fingerprint. */
  canonicalPath(input: string, cwd: string): string {
    return this.#resolve(input, cwd).canonicalPath
  }
  #resolve(input: string, cwd: string) {
    if (!isAbsolute(cwd) || !input || input.length > 4096 || /[\0\r\n]/u.test(input)) throw new Error('Invalid filesystem target')
    const expanded = input === '~' ? this.home : input.startsWith('~/') ? this.home + input.slice(1) : input
    // Preserve '..' until the OS resolves symlinks; path.resolve() alone would change the target.
    const requestedPath = isAbsolute(expanded) ? expanded : cwd + '/' + expanded
    let candidate = requestedPath
    const missing: string[] = []
    let canonical: string
    for (;;) {
      try { canonical = realpathSync.native(candidate); break }
      catch (error) {
        const code = (error as NodeJS.ErrnoException).code
        if (code !== 'ENOENT') throw error
        // A dangling symlink is not a nonexistent file that we may freely create.
        if (lstatSync(candidate, { throwIfNoEntry: false })?.isSymbolicLink()) throw new Error('Dangling target symlink')
        const name = basename(candidate)
        if (!name || name === '.' || name === '..') throw new Error('Unresolvable traversal')
        missing.unshift(name)
        const parent = dirname(candidate)
        if (parent === candidate) throw new Error('No existing target ancestor')
        candidate = parent
      }
    }
    const ancestor = statSync(canonical, { bigint: true })
    if (missing.length && !ancestor.isDirectory()) throw new Error('Target parent is not a directory')
    const canonicalPath = missing.length ? resolve(canonical, ...missing) : canonical
    return { requestedPath, canonicalPath, canonical, missing, ancestor }
  }
  file(input: string, cwd: string): FileResource {
    const { requestedPath, canonicalPath, canonical, missing, ancestor } = this.#resolve(input, cwd)
    const stat = missing.length ? undefined : ancestor
    const hardlinked = !!stat?.isFile() && stat.nlink > 1n
    // Protect direct access to relocated permission directories too, e.g. HOME/.ssh -> /vault/keys.
    // Re-resolve on each admission so replacing the protected symlink cannot stale a cached policy root.
    const protectedRoots = this.#protected.flatMap(root => {
      // Still inspect every admission; avoid constructing ENOENT exceptions
      // for each unconfigured protection root. Never cache a negative result.
      if (!lstatSync(root, { throwIfNoEntry: false })) return [root]
      try {
        const resolved = realpathSync.native(root)
        return resolved === root ? [root] : [root, resolved]
      }
      catch (error) {
        if ((error as NodeJS.ErrnoException).code === 'ENOENT') return [root]
        throw error
      }
    })
    const sensitiveLocation = (path: string) => protectedRoots.some(root => within(path, root)) || /^\/etc\/cron\.[^/]*(?:\/|$)/u.test(path)
    const sensitiveName = (path: string) => /^(?:\.env(?:\..+)?|id_(?:rsa|dsa|ed25519|ecdsa)|credentials|.*\.(?:pem|key|p12|pfx))$/iu.test(basename(path))
    const sensitivePath = sensitiveName(canonicalPath) || sensitiveName(resolve(requestedPath))
    const forbiddenWrite = sensitiveLocation(canonicalPath) || sensitiveLocation(resolve(requestedPath)) || hardlinked || sensitivePath
    const sensitiveRead = forbiddenWrite
    const fingerprint = digestJson({
      canonicalPath, exists: !missing.length, ancestor: canonical,
      dev: String(ancestor.dev), ino: String(ancestor.ino), mode: String(ancestor.mode),
      size: String(ancestor.size), mtime: String(ancestor.mtimeNs), ctime: String(ancestor.ctimeNs), links: String(ancestor.nlink),
    })
    return { requestedPath, canonicalPath, exists: !missing.length, regular: !!stat?.isFile(), sensitiveRead, forbiddenWrite, fingerprint, hardlinked }
  }
}

export interface NetworkResource { readonly url: string; readonly origin: string; readonly hostname: string; readonly trusted: boolean; readonly embeddedCredentials: boolean }
export function networkResource(input: string, trustedOrigins: readonly string[]): NetworkResource {
  if (input.length > 16_384 || /[\s\u0000-\u001f\u007f]/u.test(input)) throw new Error('Invalid network target')
  const url = new URL(input)
  if (!['https:', 'http:'].includes(url.protocol)) throw new Error('Network scheme requires a dedicated adapter')
  const trusted = trustedOrigins.some(origin => {
    const configured = new URL(origin)
    if (configured.username || configured.password || configured.pathname !== '/' || configured.search || configured.hash || !['https:', 'http:'].includes(configured.protocol)) throw new Error('Trust entries must be exact HTTP origins')
    return configured.origin === url.origin
  })
  return { url: url.href, origin: url.origin, hostname: url.hostname, trusted, embeddedCredentials: !!url.username || !!url.password }
}
