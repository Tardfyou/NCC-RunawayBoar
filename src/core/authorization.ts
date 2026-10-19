import { performance } from 'node:perf_hooks'
import { z } from 'zod'
import { digestJson } from './identity.js'
import type { DecisionKind } from './types.js'

const id = z.string().min(1).max(512)
const version = z.string().min(1).max(256)
const bindingSchema = z.strictObject({
  sessionId: id, rootSessionId: id, agentId: id, callId: id,
  toolId: id, toolGeneration: version,
  argumentsDigest: z.string().regex(/^[a-f0-9]{64}$/),
  targetDigest: z.string().regex(/^[a-f0-9]{64}$/),
  intentVersion: version, policyVersion: version, dataVersion: version,
})
export type ExecutionBinding = Readonly<z.infer<typeof bindingSchema>>
export type PermitState = 'pending' | 'granted' | 'denied' | 'rejected' | 'expired' | 'cancelled' | 'consumed' | 'invalidated'
export type ApprovalOutcome = 'allowed-once' | 'rejected' | 'cancelled' | 'unavailable'
interface Entry { binding: ExecutionBinding; digest: string; state: PermitState; expiresAt: number }

/** Host-only authority: never expose resolve() as a model tool or parse approval from text. */
export class PermitLedger {
  readonly #entries = new Map<symbol, Entry>()
  constructor(readonly now: () => number = () => performance.now(), readonly capacity = 4096) {
    if (!Number.isInteger(capacity) || capacity < 1) throw new Error('Invalid permit capacity')
  }

  begin(token: symbol, binding: ExecutionBinding, decision: DecisionKind, ttlMs = 60_000): void {
    if (typeof token !== 'symbol' || this.#entries.has(token)) throw new Error('Execution token reused')
    if (this.#entries.size >= this.capacity) throw new Error('Permit ledger capacity exceeded')
    if (!Number.isFinite(ttlMs) || ttlMs <= 0 || ttlMs > 300_000) throw new Error('Invalid permit lifetime')
    if (!['allow', 'ask', 'deny'].includes(decision)) throw new Error('Invalid permit decision')
    const parsed = Object.freeze(bindingSchema.parse(binding))
    this.#entries.set(token, {
      binding: parsed, digest: digestJson(parsed), expiresAt: this.now() + ttlMs,
      state: decision === 'ask' ? 'pending' : decision === 'allow' ? 'granted' : 'denied',
    })
  }

  /** Called only with the genuine approval-service outcome by the trusted adapter. */
  resolve(token: symbol, current: ExecutionBinding, outcome: ApprovalOutcome): PermitState {
    const entry = this.#get(token, current)
    if (entry.state !== 'pending') throw new Error('Approval is no longer pending')
    switch (outcome) {
      case 'allowed-once': entry.state = 'granted'; break
      case 'rejected': case 'unavailable': entry.state = 'rejected'; break
      case 'cancelled': entry.state = 'cancelled'; break
      default: entry.state = 'invalidated'; throw new Error('Invalid approval outcome')
    }
    return entry.state
  }

  check(token: symbol, current: ExecutionBinding): string | undefined {
    try {
      const entry = this.#get(token, current)
      if (entry.state !== 'granted') return `Execution permit ${entry.state}`
      return undefined
    } catch { return 'Execution permit missing, expired or changed' }
  }

  /** Synchronous check-and-consume; there is no await between validation and consumption. */
  consume(token: symbol, current: ExecutionBinding): void {
    const entry = this.#get(token, current)
    if (entry.state !== 'granted') throw new Error(`Cannot consume ${entry.state} execution permit`)
    entry.state = 'consumed'
  }

  cancel(token: symbol): void {
    const entry = this.#entries.get(token)
    if (entry && (entry.state === 'pending' || entry.state === 'granted')) entry.state = 'cancelled'
  }
  state(token: symbol): PermitState | undefined {
    const entry = this.#entries.get(token)
    if (!entry) return undefined
    this.#expire(entry)
    return entry.state
  }
  finish(token: symbol): void { this.#entries.delete(token) }
  get size(): number { return this.#entries.size }

  #expire(entry: Entry): void {
    if ((entry.state === 'pending' || entry.state === 'granted') && this.now() >= entry.expiresAt) entry.state = 'expired'
  }
  #get(token: symbol, current: ExecutionBinding): Entry {
    const entry = this.#entries.get(token)
    if (!entry) throw new Error('Unknown execution token')
    this.#expire(entry)
    if (entry.digest !== digestJson(bindingSchema.parse(current))) {
      if (entry.state === 'pending' || entry.state === 'granted') entry.state = 'invalidated'
      throw new Error('Execution binding changed')
    }
    return entry
  }
}
