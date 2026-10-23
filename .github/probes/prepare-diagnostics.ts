import { createRequire, syncBuiltinESMExports } from 'node:module'
import { existsSync, lstatSync, readFileSync, realpathSync } from 'node:fs'
import { join } from 'node:path'
import { parse as parseYaml } from 'yaml'

const maximumStderrBytes = 8192
export function diagnosticText(text: string) {
  const redacted = text
    .replace(/-----BEGIN[^\n]*KEY-----[\s\S]*?(?:-----END[^\n]*KEY-----|$)/gu, '[key-block-redacted]')
    .replace(/(?:ssh-ed25519|ssh-rsa|ecdsa-sha2-nistp\d+)\s+\S+/gu, '[public-key-redacted]')
    .replace(/\bBearer\s+\S+/giu, 'Bearer [redacted]')
    .replace(/(["']?\b(?:token|secret|password|credential|api[_ -]?key)["']?\s*[=:]\s*)(?:"[^"\r\n]*"|'[^'\r\n]*'|[^\s,}\]]+)/giu, '$1[redacted]')
    .replace(/SHA256:[A-Za-z0-9+/]+/gu, '[fingerprint-redacted]')
    .replace(/\b[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}\b/giu, '[identity-redacted]')
    .replace(/\b[a-f0-9]{32}\b/giu, '[identity-redacted]')
    .replace(/[A-Za-z0-9+/_=-]{48,}/gu, '[opaque-value-redacted]')
    .split('\n').map((line) => /^[A-Za-z0-9+/=]+$/u.test(line.trim()) ? '[opaque-line-redacted]' : line).join('\n')
  const bytes = Buffer.from(redacted)
  let start = Math.max(0, bytes.length - maximumStderrBytes)
  while (start < bytes.length && (bytes[start]! & 0xc0) === 0x80) start++
  return bytes.subarray(start).toString('utf8')
}

/** Only during prepare: drain ignored stderr; executable/argv/env/timers stay unchanged. */
export function observePrepareCommands() {
  const childProcess = createRequire(import.meta.url)('node:child_process'),
    original = childProcess.spawn,
    diagnostics = {
      scope: 'probe-only-prepare-ignored-stderr-observer',
      maximumCommands: 16,
      maximumStderrBytes,
      maximumStateSnapshots: 64,
      maximumConfigFileBytes: 262144,
      observerImpact: 'Ignored stderr becomes a drained pipe, with bounded read-only state/config snapshots. Original stdout, executable, argument and environment objects, and product timers are preserved.',
      truncatedCommands: false,
      commands: [] as Record<string, any>[]
    }
  const observer = (executable: string, args: string[], options: any) => {
    if (!Array.isArray(options?.stdio) || options.stdio[2] !== 'ignore')
      return original(executable, args, options)
    if (diagnostics.commands.length >= diagnostics.maximumCommands) {
      diagnostics.truncatedCommands = true
      return original(executable, args, options)
    }
    const started = Date.now(),
      record: Record<string, any> = {
        executable: executable.slice(0, 1024),
        argumentCount: args.length,
        argumentShape: args.slice(0, 32).map((arg, index) =>
          /^--?[a-z][a-z0-9-]*(?:=.*)?$/iu.test(arg) ? arg.split('=')[0]!.slice(0, 128)
            : index === 0 && /^[a-z][a-z0-9-]*$/u.test(arg) ? arg
              : arg.startsWith('/') ? '[absolute-path]' : '[value]'),
        environmentObjectPreserved: true,
        stdoutUnchanged: true,
        stderrBytes: 0,
        stderrTruncated: false,
        stderrTail: '',
        completed: false
      }
    diagnostics.commands.push(record)
    const stdio = [...options.stdio]
    stdio[2] = 'pipe'
    const child = original(executable, args, { ...options, stdio })
    let tail = Buffer.alloc(0), keyMaterialEncountered = false
    child.stderr?.on('data', (block: Buffer) => {
      record.stderrBytes += block.length
      const combined = Buffer.concat([tail, block])
      keyMaterialEncountered ||= /-----BEGIN[^\n]*KEY-----/u.test(combined.toString('utf8'))
      tail = Buffer.from(combined.subarray(-maximumStderrBytes))
      record.stderrTruncated = record.stderrBytes > maximumStderrBytes
      record.stderrTail = keyMaterialEncountered ? '[key material encountered; stderr withheld]' : diagnosticText(tail.toString('utf8'))
    })
    child.once('error', (error: NodeJS.ErrnoException) => {
      record.spawnErrorCode = error.code
    })
    child.once('close', (code: number | null, signal: string | null) => {
      Object.assign(record, { completed: true, exitCode: code, signal, elapsedMs: Date.now() - started })
    })
    return child
  }
  childProcess.spawn = observer
  syncBuiltinESMExports()
  return {
    diagnostics,
    restore() {
      if (childProcess.spawn === observer) {
        childProcess.spawn = original
        syncBuiltinESMExports()
      }
    }
  }
}

/** Never serialize raw preparing/config content, IDs, SSH keys, mounts or image URLs. */
export function preparationFileShapes(directory: string, imageSha256: string, buildId: string) {
  return ['preparing.json', 'tianpeng.yaml', 'lima/tianpeng/lima.yaml'].map((name) => {
    const path = join(directory, name), result: Record<string, any> = { path: name, present: existsSync(path) }
    if (!result.present) return result
    try {
      const status = lstatSync(path)
      result.bytes = status.size
      if (!status.isFile() || status.isSymbolicLink() || status.nlink !== 1 || status.size > 262144 || realpathSync.native(path) !== path) {
        result.readRefused = true
        return result
      }
      const value = name.endsWith('.json') ? JSON.parse(readFileSync(path, 'utf8')) : parseYaml(readFileSync(path, 'utf8'))
      if (name === 'preparing.json') {
        Object.assign(result, {
          phase: value.phase === 'importing' ? 'importing' : '[other]',
          installationIdFormatValid: /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/iu.test(value.installationId ?? ''),
          imageSha256MatchesFixedMaterial: value.imageSha256 === imageSha256,
          buildIdMatchesFixedMaterial: value.buildId === buildId,
          toolsCount: Array.isArray(value.tools) ? value.tools.length : null
        })
      } else {
        Object.assign(result, {
          vmType: ['vz', 'qemu'].includes(value.vmType) ? value.vmType : '[other]',
          architecture: ['x86_64', 'aarch64'].includes(value.arch) ? value.arch : '[other]',
          imageCount: Array.isArray(value.images) ? value.images.length : null,
          imageDigestMatchesFixedMaterial: value.images?.[0]?.digest === 'sha256:' + imageSha256,
          mountCount: Array.isArray(value.mounts) ? value.mounts.length : null,
          portForwardCount: Array.isArray(value.portForwards) ? value.portForwards.length : null,
          allPortForwardsIgnored: Array.isArray(value.portForwards) && value.portForwards.length > 0 && value.portForwards.every((entry: any) => entry.ignore === true)
        })
      }
    } catch {
      result.readOrParseFailed = true
    }
    return result
  })
}
