import { randomUUID } from 'node:crypto'
import type { ApprovalQuestion, ProfileResult } from '../runtime/profile.js'
import type { EvidenceEvent, EvidenceReceipt } from '../evidence/store.js'
import { digestJson } from '../core/identity.js'
import { projectReport, type SecurityReport } from '../report/report.js'
import { commandMessage, type WorkerMessage } from './protocol.js'

/** Private inherited pipes only. Tool subprocesses never inherit this stdin/stdout channel. */
export class WorkerChannel {
  #buffer = ''
  #bindings = new Map<string, unknown>()
  #pending = new Map<string, { digest: string; finish(allow: boolean): void }>()
  #writes = 0
  #writeFailure = false
  #drained: (() => void) | undefined
  constructor(readonly controller: AbortController) {
    process.stdin.setEncoding('utf8')
    process.stdin.on('data', this.#read)
    process.stdin.on('end', this.#disconnect)
    process.stdin.on('error', this.#disconnect)
    process.stdout.on('error', this.#outputError)
  }
  #send(message: WorkerMessage) {
    const bytes = Buffer.from(JSON.stringify(message) + '\n')
    if (bytes.length > 16_777_216)
      throw new Error('Service projection exceeds transport budget')
    if (
      this.#writeFailure ||
      process.stdout.writableLength + bytes.length > 33_554_432
    )
      throw new Error('Service channel unavailable or over budget')
    this.#writes++
    process.stdout.write(bytes, (error) => {
      if (error) this.#outputError()
      this.#writes--
      if (!this.#writes) this.#drained?.()
    })
  }
  #outputError = () => {
    this.#writeFailure = true
    this.controller.abort()
  }
  #disconnect = () => {
    // Losing the trusted host cannot turn pending approval into permission.
    for (const pending of this.#pending.values()) pending.finish(false)
    this.controller.abort()
  }
  #read = (chunk: string) => {
    this.#buffer += chunk
    if (Buffer.byteLength(this.#buffer) > 65_536) {
      this.#disconnect()
      return
    }
    let end: number
    while ((end = this.#buffer.indexOf('\n')) >= 0) {
      const line = this.#buffer.slice(0, end)
      this.#buffer = this.#buffer.slice(end + 1)
      try {
        const message = commandMessage.parse(JSON.parse(line))
        if (message.type === 'cancel') this.controller.abort()
        else {
          const pending = this.#pending.get(message.id)
          if (pending && message.bindingDigest === pending.digest)
            pending.finish(message.allow)
        }
      } catch {
        this.#disconnect()
      }
    }
  }
  evidence = (event: EvidenceEvent, receipt: EvidenceReceipt) => {
    const value = event.data as {
      data?: { binding?: unknown }
      callId?: unknown
    } | null
    if (
      event.kind === 'tool.decision' &&
      value?.data?.binding &&
      typeof value.callId === 'string'
    ) {
      if (this.#bindings.size >= 4096)
        throw new Error('Approval binding capacity exceeded')
      this.#bindings.set(value.callId, value.data.binding)
    }
    const node = projectReport([event]).nodes[0]
    if (node)
      this.#send({
        type: 'event',
        id: event.eventId,
        sequence: receipt.sequence,
        hash: receipt.hash,
        node: {
          ...node,
          sequence: receipt.sequence,
          // A single-event projection cannot reconstruct prior sensitive reads or split secrets.
          // Source text is released only through the separately authorized full report projection.
          source: node.source
            ? { ...node.source, preview: null, previewTruncated: false }
            : null
        }
      })
  }
  approve = (question: ApprovalQuestion): Promise<boolean> => {
    const binding = question.callId && this.#bindings.get(question.callId)
    if (!binding || question.signal.aborted) return Promise.resolve(false)
    return new Promise((resolve) => {
      const id = randomUUID(),
        digest = digestJson({
          id,
          binding,
          originalTask: question.originalTask
        })
      const timer = setTimeout(() => finish(false), 55_000)
      const cancel = () => finish(false)
      const finish = (allow: boolean) => {
        if (!this.#pending.delete(id)) return
        clearTimeout(timer)
        question.signal.removeEventListener('abort', cancel)
        this.#send({ type: 'approval-closed', id })
        resolve(allow && !question.signal.aborted)
      }
      this.#pending.set(id, { digest, finish })
      question.signal.addEventListener('abort', cancel, { once: true })
      this.#send({
        type: 'approval',
        request: {
          id,
          callId: question.callId!,
          rootSessionId: question.rootSessionId,
          tool: question.tool,
          reason: question.reason.slice(0, 12_288),
          originalTask: question.originalTask,
          bindingDigest: digest,
          expiresAt: new Date(Date.now() + 55_000).toISOString()
        }
      })
      if (question.signal.aborted) finish(false)
    })
  }
  report = (report: SecurityReport) => this.#send({ type: 'report', report })
  result(result: ProfileResult) {
    this.#send({
      type: 'result',
      result: {
        root: result.root,
        status: result.status,
        answer: result.answer,
        modelRequests: result.modelRequests
      }
    })
  }
  async close() {
    process.stdin.removeListener('data', this.#read)
    process.stdin.removeListener('end', this.#disconnect)
    process.stdin.removeListener('error', this.#disconnect)
    process.stdin.pause()
    for (const pending of this.#pending.values()) pending.finish(false)
    if (this.#writes)
      await new Promise<void>((resolve) => {
        const timer = setTimeout(() => {
          this.#writeFailure = true
          process.stdout.destroy()
          resolve()
        }, 5000)
        this.#drained = () => {
          clearTimeout(timer)
          resolve()
        }
      })
    process.stdout.removeListener('error', this.#outputError)
    if (this.#writeFailure)
      throw new Error('Service channel output was interrupted')
  }
}
