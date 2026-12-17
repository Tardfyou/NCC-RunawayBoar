interface Pending {
  arrival: number
  run: () => Promise<void>
}

/** Optional bounded FIFO for independent, delay-tolerant ingress. No
 * permissions are issued in the queue. The task must recheck current
 * authority on execution and enforce its own post-dispatch timeout. */
export class AdmissionQueue {
  readonly #pending: Pending[] = []
  #timer: NodeJS.Timeout | undefined
  #busy = false
  constructor(readonly batchSize = 5, readonly maxWaitMs = 810, readonly capacity = 64) {
    if (![batchSize, maxWaitMs, capacity].every(Number.isSafeInteger) ||
      batchSize < 1 || batchSize > capacity || capacity > 4096 || maxWaitMs < 0 || maxWaitMs > 1000)
      throw new Error('Invalid admission queue bounds')
  }

  submit<T>(run: () => Promise<T>, signal?: AbortSignal): Promise<T> {
    if (signal?.aborted || this.#pending.length >= this.capacity) return Promise.reject(new Error('Ingress unavailable'))
    return new Promise((resolve, reject) => {
      this.#pending.push({ arrival: performance.now(), run: async () => {
        try {
          signal?.throwIfAborted()
          resolve(await run())
        } catch (error) { reject(error) }
      } })
      this.#schedule()
    })
  }

  #schedule() {
    if (this.#busy || !this.#pending.length) return
    const first = this.#pending[0]!
    const remaining = first.arrival + this.maxWaitMs - performance.now()
    if (this.#pending.length >= this.batchSize || remaining <= 0) {
      clearTimeout(this.#timer)
      this.#timer = undefined
      this.#busy = true
      const batch = this.#pending.splice(0, this.batchSize)
      void this.#drain(batch)
    } else if (!this.#timer) {
      this.#timer = setTimeout(() => { this.#timer = undefined; this.#schedule() }, Math.ceil(remaining))
    }
  }

  async #drain(batch: Pending[]) {
    try { for (const item of batch) await item.run() }
    finally { this.#busy = false; this.#schedule() }
  }
}
