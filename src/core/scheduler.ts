interface Waiter { enter(): void; cancel(): void; signal: AbortSignal }
interface RootQueue { held: boolean; waiters: Waiter[] }

/** Sensitive leaf execution only. Delegation, wait and composite calls must not acquire this lock. */
export class RootScheduler {
  readonly #roots = new Map<string, RootQueue>()
  constructor(readonly capacity = 4096) {}
  acquire(root: string, signal: AbortSignal): Promise<() => void> {
    if (signal.aborted) return Promise.reject(new Error('Execution cancelled while queued'))
    let queue = this.#roots.get(root)
    if (!queue) {
      if (this.#roots.size >= this.capacity) return Promise.reject(new Error('Root scheduler capacity exceeded'))
      queue = { held: false, waiters: [] }; this.#roots.set(root, queue)
    }
    const active = queue
    return new Promise((resolve, reject) => {
      const waiter: Waiter = {
        signal,
        enter: () => {
          signal.removeEventListener('abort', waiter.cancel)
          active.held = true
          let released = false
          resolve(() => {
            if (released) return
            released = true
            const next = active.waiters.shift()
            if (next) next.enter()
            else { active.held = false; this.#roots.delete(root) }
          })
        },
        cancel: () => {
          const index = active.waiters.indexOf(waiter)
          if (index !== -1) active.waiters.splice(index, 1)
          signal.removeEventListener('abort', waiter.cancel)
          reject(new Error('Execution cancelled while queued'))
        },
      }
      if (!active.held) waiter.enter()
      else {
        if (active.waiters.length >= this.capacity) { reject(new Error('Root queue capacity exceeded')); return }
        active.waiters.push(waiter)
        signal.addEventListener('abort', waiter.cancel, { once: true })
      }
    })
  }
}
