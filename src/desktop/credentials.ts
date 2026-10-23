import { randomUUID } from 'node:crypto'
import {
  closeSync, fsyncSync, lstatSync, openSync, readFileSync,
  renameSync, unlinkSync, writeFileSync
} from 'node:fs'
import { join } from 'node:path'
import { z } from 'zod'

export type Credential = { token: string; instanceId: string }
export interface SecureCredentialStorage {
  available(): Promise<boolean>
  encrypt(plaintext: string): Promise<Buffer>
  decrypt(ciphertext: Buffer): Promise<{ result: string; shouldReEncrypt: boolean }>
}
const credentialEntries = z.array(z.tuple([
  z.uuid(),
  z.strictObject({ token: z.string().regex(/^[A-Za-z0-9_-]{43}$/u), instanceId: z.uuid() })
])).max(33)

/** Keeps an unreadable store intact and commits only the current connection.
 * A storage failure latches session-only mode until restart; it neither discards
 * the old ciphertext nor repeatedly prompts the OS while connections remain usable.
 */
export class DesktopCredentialStore {
  #writes: Promise<unknown> = Promise.resolve()
  #loadStarted = false
  #sessionOnly = false
  readonly path: string
  constructor(
    directory: string,
    readonly secure: SecureCredentialStorage,
    readonly entries: Map<string, Credential>,
    readonly onChanged: () => void = () => {}
  ) { this.path = join(directory, 'credentials.enc') }
  get sessionOnly() { return this.#sessionOnly }
  useSessionOnly() {
    if (!this.#sessionOnly) { this.#sessionOnly = true; this.onChanged() }
  }
  load(accept: (id: string) => boolean = () => true) {
    if (this.#loadStarted) return Promise.reject(new Error('访问凭据已初始化。'))
    this.#loadStarted = true
    const pending = this.#writes.then(async () => {
      let encrypted: Buffer
      try {
        const stat = lstatSync(this.path)
        if (!stat.isFile() || stat.isSymbolicLink() || stat.nlink !== 1 || stat.size > 65536)
          throw new Error('Unreadable credential file')
        encrypted = readFileSync(this.path)
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'ENOENT') this.useSessionOnly()
        return
      }
      let decoded: { result: string; shouldReEncrypt: boolean }
      let validated: Array<[string, Credential]>
      try {
        if (!(await this.secure.available())) throw new Error('Secure storage unavailable')
        decoded = await this.secure.decrypt(encrypted)
        // Validate the whole document before publishing any of its credentials.
        validated = credentialEntries.parse(JSON.parse(decoded.result)).filter(([id]) => accept(id))
      } catch {
        this.useSessionOnly()
        return
      }
      for (const [id, secret] of validated) this.entries.set(id, secret)
      if (decoded.shouldReEncrypt) await this.#persist(new Map(this.entries), () => {})
    })
    this.#writes = pending.catch(() => {})
    return pending
  }
  save(id: string, credential: Credential, checkCurrent: () => void): Promise<boolean> {
    if (!this.#loadStarted) return Promise.reject(new Error('请先初始化访问凭据。'))
    const pending = this.#writes.then(async () => {
      checkCurrent()
      const candidate = new Map(this.entries)
      candidate.set(id, credential)
      return await this.#persist(candidate, checkCurrent, () => {
        // A canceled candidate cannot enter another connection's later snapshot.
        this.entries.set(id, credential)
      })
    })
    this.#writes = pending.catch(() => {})
    return pending
  }
  async #persist(candidate: Map<string, Credential>, checkCurrent: () => void, commit: () => void = () => {}) {
    if (this.#sessionOnly) { checkCurrent(); commit(); return false }
    let available = false
    try { available = await this.secure.available() } catch { /* Session only. */ }
    checkCurrent()
    if (!available) { this.useSessionOnly(); commit(); return false }
    let encrypted: Buffer
    try {
      encrypted = await this.secure.encrypt(JSON.stringify([...candidate]))
      if (!Buffer.isBuffer(encrypted) || !encrypted.length) throw new Error('Invalid encrypted result')
    } catch {
      checkCurrent()
      this.useSessionOnly()
      commit()
      return false
    }
    checkCurrent()
    // No await between the final generation check, atomic replacement and the
    // caller's map commit. Only our exclusively created temporary file is cleaned.
    const temporary = this.path + '.' + randomUUID() + '.new'
    let fd: number | undefined, created = false
    try {
      fd = openSync(temporary, 'wx', 0o600); created = true
      writeFileSync(fd, encrypted); fsyncSync(fd)
      closeSync(fd); fd = undefined
      renameSync(temporary, this.path)
      commit()
      return true
    } catch {
      this.useSessionOnly()
      commit()
      return false
    } finally {
      if (fd !== undefined) { try { closeSync(fd) } catch { /* Keep ciphertext. */ } }
      if (created) { try { unlinkSync(temporary) } catch { /* Already renamed or retained encrypted partial file. */ } }
    }
  }
}
