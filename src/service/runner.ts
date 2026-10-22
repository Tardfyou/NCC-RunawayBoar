import { spawn } from 'node:child_process'
import { writeFileSync, unlinkSync } from 'node:fs'
import { join } from 'node:path'
import { z } from 'zod'
import type { StrictPreflight } from '../runtime/preflight.js'
import type { ServiceConfig } from './config.js'
import { workerMessage, type WorkerMessage } from './protocol.js'
import { privateDirectory } from './store.js'
import type { StoredModel } from './model-schema.js'

export interface RunSpec {
  jobId: string
  taskId: string
  workspaceId: string
  modelId: string
  text: string
  resumeSessionId: string | null
  model?: StoredModel
}
export interface RunningTask {
  answer(id: string, bindingDigest: string, allow: boolean): void
  stop(): Promise<void>
  done: Promise<number>
}
export interface TaskRunner {
  probe(workspaceId: string, modelId: string): Promise<StrictPreflight>
  start(spec: RunSpec, emit: (message: WorkerMessage) => void): RunningTask
  stopJob(jobId: string): Promise<void>
  materials?(input: {
    operation: 'import' | 'snapshot'
    batchId: string
    workspaceId: string
    modelId: string
    files?: { name: string; base64: string; sha256: string }[]
  }): Promise<unknown>
}
const helper = '/opt/ncc/app/deploy/service/task-control'
function control(
  args: string[],
  input?: string,
  limit = 65_536
): Promise<{ code: number; output: string }> {
  return new Promise((resolve, reject) => {
    const child = spawn('/usr/bin/sudo', ['-n', helper, ...args], {
      stdio: ['pipe', 'pipe', 'ignore'],
      env: { PATH: '/usr/bin:/bin', LANG: 'C.UTF-8' }
    })
    let output = '',
      bytes = 0
    const timer = setTimeout(() => {
      child.kill('SIGKILL')
      reject(new Error('Task controller timed out'))
    }, 30_000)
    child.stdout.on('data', (chunk) => {
      bytes += chunk.length
      if (bytes > limit) {
        child.kill('SIGKILL')
        return
      }
      output += chunk.toString()
    })
    child.once('error', (error) => {
      clearTimeout(timer)
      reject(error)
    })
    child.once('close', (code) => {
      clearTimeout(timer)
      resolve({ code: code ?? 1, output })
    })
    child.stdin.end(input)
  })
}
export class ProductionTaskRunner implements TaskRunner {
  #probes = new Map<
    string,
    { expires: number; promise: Promise<StrictPreflight> }
  >()
  constructor(readonly config: ServiceConfig) {
    privateDirectory(join(config.dataDirectory, 'jobs'))
  }
  async probe(workspaceId: string, modelId: string): Promise<StrictPreflight> {
    const key = workspaceId + ':' + modelId,
      previous = this.#probes.get(key)
    if (previous && previous.expires > Date.now()) return previous.promise
    const promise = this.#probe(workspaceId, modelId)
    const entry = { expires: Date.now() + 30_000, promise }
    this.#probes.set(key, entry)
    void promise.then(
      () => {
        entry.expires = Date.now() + 3000
      },
      () => {
        this.#probes.delete(key)
      }
    )
    return promise
  }
  async #probe(workspaceId: string, modelId: string): Promise<StrictPreflight> {
    const result = await control(['probe', workspaceId, modelId])
    const parsed = JSON.parse(result.output) as StrictPreflight
    if (
      parsed.schemaVersion !== 1 ||
      typeof parsed.ready !== 'boolean' ||
      !Array.isArray(parsed.checks) ||
      (result.code !== 0 && parsed.ready)
    )
      throw new Error('Invalid strict probe receipt')
    return parsed
  }
  async stopJob(jobId: string): Promise<void> {
    z.uuid().parse(jobId)
    const result = await control(['stop', jobId])
    if (result.code !== 0) throw new Error('Could not stop task cgroup')
  }
  async materials(
    input: Parameters<NonNullable<TaskRunner['materials']>>[0]
  ): Promise<unknown> {
    const jobId = crypto.randomUUID(),
      path = join(this.config.dataDirectory, 'jobs', jobId + '.json')
    writeFileSync(path, JSON.stringify(input), { mode: 0o600, flag: 'wx' })
    try {
      const result = await control(['materials', jobId], undefined, 6_000_000)
      if (result.code !== 0)
        throw new Error('Material operation did not complete')
      return JSON.parse(result.output)
    } finally {
      try {
        unlinkSync(path)
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
      }
    }
  }
  start(spec: RunSpec, emit: (message: WorkerMessage) => void): RunningTask {
    const path = join(this.config.dataDirectory, 'jobs', spec.jobId + '.json')
    writeFileSync(path, JSON.stringify(spec), { mode: 0o600, flag: 'wx' })
    const child = spawn('/usr/bin/sudo', ['-n', helper, 'run', spec.jobId], {
      stdio: ['pipe', 'pipe', 'ignore'],
      env: { PATH: '/usr/bin:/bin', LANG: 'C.UTF-8' }
    })
    let buffer = Buffer.alloc(0),
      failed = false
    const fail = () => {
      failed = true
      child.stdin.end()
      void this.stopJob(spec.jobId).catch(() => {})
    }
    child.stdout.on('data', (chunk: Buffer) => {
      if (failed) return
      buffer = Buffer.concat([buffer, chunk])
      if (buffer.length > 16_777_216) {
        fail()
        return
      }
      let end: number
      while ((end = buffer.indexOf(10)) >= 0) {
        const line = buffer.subarray(0, end)
        buffer = buffer.subarray(end + 1)
        try {
          emit(workerMessage.parse(JSON.parse(line.toString('utf8'))))
        } catch {
          fail()
          return
        }
      }
    })
    child.stdin.on('error', fail)
    const done = new Promise<number>((resolve) => {
      child.once('error', () => {
        failed = true
      })
      child.once('close', (code) => {
        try {
          unlinkSync(path)
        } catch {
          /* Retain the terminal state if the spool was already removed. */
        }
        resolve(failed || buffer.length ? 1 : (code ?? 1))
      })
    })
    return {
      done,
      answer(id, bindingDigest, allow) {
        if (failed || !child.stdin.writable)
          throw new Error('Task channel unavailable')
        child.stdin.write(
          JSON.stringify({ type: 'approval', id, bindingDigest, allow }) + '\n'
        )
      },
      stop: async () => {
        if (child.stdin.writable) child.stdin.write('{"type":"cancel"}\n')
        await this.stopJob(spec.jobId)
      }
    }
  }
}
