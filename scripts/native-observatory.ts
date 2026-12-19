import { createHash, randomBytes } from 'node:crypto'
import { appendFileSync, closeSync, constants, lstatSync, openSync, realpathSync, renameSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { EvidenceStore, type EvidenceEvent } from '../src/evidence/store.js'
import { readHostFile } from '../src/runtime/profile.js'
import { projectReport } from '../src/report/report.js'
import { validateReport } from '../web/import.js'

// Keep whole recent tasks when the store exceeds the report's 10,000-event budget.
function recent(events: readonly EvidenceEvent[]) {
  if (events.length <= 10_000) return events
  const counts = new Map<string, number>()
  for (const { traceId } of events) counts.set(traceId, (counts.get(traceId) ?? 0) + 1)
  const included = new Set<string>()
  let size = 0
  for (let i = events.length - 1; i >= 0; i--) {
    const id = events[i]!.traceId
    if (included.has(id)) continue
    size += counts.get(id)!
    if (size > 10_000) break
    included.add(id)
  }
  if (!included.size) throw new Error('Latest task exceeds report limit')
  return events.filter(event => included.has(event.traceId))
}

export class NativeObservatory {
  readonly token = randomBytes(32).toString('hex')
  private readonly browsers = new Map<string, number>()

  remember(authorization: string | undefined) {
    if (authorization !== 'Bearer ' + this.token) return null
    const now = Date.now()
    for (const [id, expiry] of this.browsers) if (expiry <= now) this.browsers.delete(id)
    if (this.browsers.size >= 64) return null
    const ticket = randomBytes(32).toString('hex')
    this.browsers.set('Bearer ' + ticket, now + 8 * 3600_000)
    return ticket
  }

  forget(authorization: string | undefined) {
    if (authorization) this.browsers.delete(authorization)
  }

  authorized(authorization: string | undefined) {
    return authorization === 'Bearer ' + this.token ||
      (authorization !== undefined && (this.browsers.get(authorization) ?? 0) > Date.now())
  }
  private cached?: { signature: string; etag: string; json: string }
  constructor(private readonly directory: string, private readonly output: string) {
    const info = lstatSync(output)
    if (!info.isDirectory() || info.uid !== process.getuid?.() || (info.mode & 0o077) || realpathSync(output) !== output)
      throw new Error('Expected private observatory directory')
  }

  publishLink(port: number) {
    const file = resolve(this.output, 'native-url.txt')
    const tmp = file + '.' + process.pid
    writeFileSync(tmp, 'http://127.0.0.1:' + port + '/#native=' + this.token + '\n', { flag: 'wx', mode: 0o600 })
    renameSync(tmp, file)
    console.log('原生 dsh 观测链接已保存到 ' + file)
  }

  snapshot() {
    const signature = ['evidence.key', 'evidence.sqlite', 'evidence.sqlite-wal'].map(name => {
      const info = lstatSync(resolve(this.directory, name), { bigint: true, throwIfNoEntry: false })
      return info ? [info.dev, info.ino, info.size, info.mtimeNs, info.ctimeNs].join(':') : '-'
    }).join('/')
    if (this.cached?.signature === signature) return this.cached

    const key = readHostFile(resolve(this.directory, 'evidence.key'), 32, true)
    let events: readonly EvidenceEvent[]
    try {
      const reader = new EvidenceStore(this.directory, key, {}, 'snapshot')
      try { events = reader.readAll() } finally { reader.close() }
    } finally { key.fill(0) }

    const selected = recent(events)
    const report = projectReport(selected)
    validateReport(report)
    // Whole tasks can re-enter the live window. Report sequence numbers then
    // change, so retain the append positions without exporting omitted events.
    const omitted = events.length - selected.length
    const included = omitted ? new Set(selected) : null
    const positions = included ? events.flatMap((event, i) => included.has(event) ? [i + 1] : []) : undefined
    const stream = events[0] ? createHash('sha256').update(events[0].eventId).digest('hex') : null
    const json = JSON.stringify({ report, omitted, positions, stream })
    const etag = '"' + createHash('sha256').update(json).digest('hex') + '"'
    // Separate host audit avoids appending to the native writer or triggering a refresh loop.
    const audit = openSync(resolve(this.output, 'native-access.jsonl'),
      constants.O_APPEND | constants.O_CREAT | constants.O_WRONLY | constants.O_NOFOLLOW, 0o600)
    try {
      appendFileSync(audit, JSON.stringify({
        at: new Date().toISOString(), actor: process.getuid?.(), reason: 'native observatory projection',
        events: selected.length, etag
      }) + '\n', { flush: true })
    } finally { closeSync(audit) }
    return this.cached = { signature, etag, json }
  }
}
