import { randomUUID } from 'node:crypto'
import type { TaskRunner, RunningTask } from './runner.js'
import { ServiceError, ServiceStore, type TaskPayload } from './store.js'
import type { WorkerMessage } from './protocol.js'

/** One durable queue, one strict worker. Transport reconnects never enter this submission path. */
export class TaskQueue {
  #active: { id: string; running: RunningTask } | undefined
  #closed = false
  #maintenance = false
  #maintenanceDone: Promise<void> = Promise.resolve()
  #pumping = false
  #pumpPromise: Promise<void> = Promise.resolve()
  constructor(
    readonly store: ServiceStore,
    readonly runner: TaskRunner
  ) {}
  async recover() {
    for (const task of this.store.interrupted()) {
      const payload = this.store.unseal<TaskPayload>(task.payload, task.id)
      // No pipe can be recovered after the access process died. Stop only this known unit.
      await this.runner.stopJob(payload.jobId)
      this.store.setState(task.id, 'unknown')
    }
    this.store.db
      .prepare("UPDATE approvals SET state='closed' WHERE state='pending'")
      .run()
    this.kick()
  }
  kick() {
    if (!this.#closed && !this.#pumping)
      this.#pumpPromise = this.#pump().catch(() => {
        this.#closed = true
      })
  }
  async #pump() {
    this.#pumping = true
    try {
      while (!this.#closed && !this.#maintenance) {
        const task = this.store.queued()
        if (!task) return
        const payload = this.store.unseal<TaskPayload>(task.payload, task.id)
        let result:
          | Extract<WorkerMessage, { type: 'result' }>['result']
          | undefined
        let hasReport = false,
          launched = false
        try {
          const preflight = await this.runner.probe(task.workspace, task.model)
          if (this.#closed || this.#maintenance) return
          if (!preflight.ready) {
            this.store.setState(task.id, 'denied')
            continue
          }
          if (this.store.task(task.id, task.owner).state !== 'queued') continue
          this.store.assertCapacity()
          // Persist running before handing the job to the launcher; a crash is never re-queued.
          this.store.setState(task.id, 'running')
          launched = true
          const running = this.runner.start(
            {
              taskId: task.id,
              jobId: payload.jobId,
              workspaceId: task.workspace,
              modelId: task.model,
              text: payload.text,
              resumeSessionId: task.root,
              ...(payload.model ? { model: payload.model } : {})
            },
            (message) => {
              switch (message.type) {
                case 'event':
                  this.store.event(task.id, message.id, 'evidence', {
                    node: message.node,
                    sequence: message.sequence,
                    hash: message.hash
                  })
                  break
                case 'approval':
                  this.store.addApproval(task.id, message.request)
                  break
                case 'approval-closed':
                  this.store.closeApproval(message.id)
                  break
                case 'report':
                  this.store.saveReport(task.id, message.report)
                  hasReport = true
                  break
                case 'result':
                  if (result) throw new Error('Duplicate terminal task result')
                  result = message.result
                  if (message.result.answer !== null)
                    this.store.event(
                      task.id,
                      randomUUID(),
                      'assistant.message',
                      { text: message.result.answer, turn: task.turn }
                    )
                  break
                case 'ready':
                  break
              }
            }
          )
          this.#active = { id: task.id, running }
          const code = await running.done
          const stopped =
            this.store.task(task.id, task.owner).state === 'stopping'
          this.store.setState(
            task.id,
            stopped
              ? !result
                ? 'unknown'
                : 'stopped'
              : result && hasReport && (code === 0 || code === 2)
                ? result.status
                : 'unknown',
            result?.root
          )
        } catch {
          this.store.setState(task.id, launched ? 'unknown' : 'failed')
        } finally {
          this.#active = undefined
        }
      }
    } finally {
      this.#pumping = false
    }
  }
  async stop(id: string, owner: string) {
    const task = this.store.task(id, owner)
    if (task.state === 'queued') {
      this.store.setState(id, 'stopped')
      return
    }
    if (
      !['running', 'stopping'].includes(task.state) ||
      this.#active?.id !== id
    )
      throw new ServiceError(409, '任务已结束或运行状态需要核验。')
    this.store.setState(id, 'stopping')
    await this.#active.running.stop()
  }
  answer(
    taskId: string,
    owner: string,
    id: string,
    digest: string,
    allow: boolean
  ) {
    if (
      this.#active?.id !== taskId ||
      this.store.task(taskId, owner).state !== 'running'
    )
      throw new ServiceError(409, '任务审批通道已关闭。')
    this.store.consumeApproval(taskId, owner, id, digest, allow)
    // If delivery fails, the committed answer stays consumed; it can never be replayed.
    this.#active.running.answer(id, digest, allow)
  }
  async close() {
    this.#closed = true
    if (this.#active) {
      await this.#active.running.stop()
      await this.#active.running.done
    }
    await this.#pumpPromise
    await this.#maintenanceDone
  }
  async whileIdle<T>(operation: () => Promise<T>): Promise<T> {
    if (
      this.#closed ||
      this.#maintenance ||
      this.#active ||
      this.store.queued()
    )
      throw new ServiceError(409, '请先等待当前任务结束，再处理工作区文件。')
    this.#maintenance = true
    let drained!: () => void
    this.#maintenanceDone = new Promise((resolve) => {
      drained = resolve
    })
    try {
      return await operation()
    } finally {
      this.#maintenance = false
      drained()
      this.kick()
    }
  }
}
