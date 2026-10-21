import { spawn } from 'node:child_process'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { n12Scenarios, type N12ScenarioId, type N12ScenarioStep } from '../src/n12/scenarios.js'

export type N12CheckResult = {
  readonly id: string
  readonly title: string
  readonly status: 'passed' | 'failed' | 'skipped'
}

export type N12ScenarioResult = {
  readonly status: 'passed' | 'failed'
  readonly scenario: N12ScenarioId
  readonly check: N12CheckResult
  readonly durationMs: number
}

export type N12LiveSnapshot = {
  readonly eventCount: number
  readonly agents: readonly { readonly id: string; readonly parent: string; readonly permissions: Readonly<Record<string, boolean>> }[]
  readonly decisions: { readonly allow: number; readonly ask: number; readonly deny: number }
  readonly modelRequests: { readonly admitted: number; readonly denied: number }
  readonly effects: { readonly dispatches: number; readonly completed: number; readonly blocked: number }
}

export type N12TraceEvent = {
  readonly type: 'phase'
  readonly scenario: N12ScenarioId
  readonly code: string
  readonly phase: N12ScenarioStep['phase']
  readonly title: string
  readonly description: string
  readonly facts: Readonly<Record<string, string | number | boolean>>
  readonly snapshot: N12LiveSnapshot
}

export const n12ExpectedChecks = 19
const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')

function localize(title: string): string {
  if (title.startsWith('child scope only narrows')) return '子 Agent 权限只能收窄，后续消息不能扩大权限'
  if (title.startsWith('an explicitly requested child resource')) return '任务范围外的资源需确认，宿主权限范围不扩大'
  if (title.startsWith('child poisoned output')) return '隔离子 Agent 污染输出，保护关闭后工具仍被阻断'
  if (title.startsWith('cancelling the real main turn')) return '主任务取消会传递给正在运行的子 Agent'
  if (title.startsWith('literal and encoded secrets')) return '读取敏感数据后阻断通过 spawn、fork、message 继续传递'
  return title
}

function safeTrace(value: unknown, scenario: N12ScenarioId): N12TraceEvent | null {
  if (!value || typeof value !== 'object') return null
  const input = value as Record<string, unknown>
  const definition = n12Scenarios.find((item) => item.id === scenario)
  const code = typeof input.code === 'string' ? input.code : ''
  const step = definition?.steps.find((item) => item.code === code)
  const rawSnapshot = input.snapshot as Record<string, unknown> | undefined
  const rawFacts = input.facts as Record<string, unknown> | undefined
  if (!step || !rawSnapshot || !rawFacts) return null
  const agents = Array.isArray(rawSnapshot.agents) ? rawSnapshot.agents.flatMap((item) => {
    if (!item || typeof item !== 'object') return []
    const agent = item as Record<string, unknown>
    const permissions = agent.permissions && typeof agent.permissions === 'object' ? agent.permissions as Record<string, unknown> : {}
    return [{
      id: typeof agent.id === 'string' ? agent.id : 'child',
      parent: typeof agent.parent === 'string' ? agent.parent : 'main',
      permissions: Object.fromEntries(Object.entries(permissions).filter(([, allowed]) => typeof allowed === 'boolean')) as Record<string, boolean>
    }]
  }) : []
  const number = (object: Record<string, unknown> | undefined, key: string) => Number.isSafeInteger(object?.[key]) ? Number(object![key]) : 0
  const counts = (key: string, fields: readonly string[]) => {
    const item = rawSnapshot[key] && typeof rawSnapshot[key] === 'object' ? rawSnapshot[key] as Record<string, unknown> : undefined
    return Object.fromEntries(fields.map((field) => [field, number(item, field)]))
  }
  const allowedFactKeys = new Set(['actor', 'permissions', 'narrowed', 'operation', 'decision', 'effect', 'childCreated', 'hostScopeUnchanged', 'sensitiveReadObserved', 'modelRequestCount', 'sensitiveContentForwarded', 'state', 'mainState', 'childState', 'runtimeHealthy'])
  const facts = Object.fromEntries(Object.entries(rawFacts).filter(([key, fact]) => allowedFactKeys.has(key)
    && (typeof fact === 'string' || typeof fact === 'number' || typeof fact === 'boolean')) as [string, string | number | boolean][])
  const decisions = { ...counts('decisions', ['allow', 'ask', 'deny']) } as { allow: number; ask: number; deny: number }
  if (typeof facts.decision === 'string' && facts.decision in decisions)
    decisions[facts.decision as keyof typeof decisions] = Math.max(decisions[facts.decision as keyof typeof decisions], 1)
  const rawEffects = counts('effects', ['dispatches', 'completed', 'blocked']) as N12LiveSnapshot['effects']
  const effects = { ...rawEffects, blocked: Math.max(rawEffects.blocked, decisions.deny) }
  return {
    type: 'phase', scenario, code, phase: step.phase, title: step.title, description: step.description, facts,
    snapshot: {
      eventCount: number(rawSnapshot, 'eventCount'), agents,
      decisions,
      modelRequests: counts('modelRequests', ['admitted', 'denied']) as N12LiveSnapshot['modelRequests'],
      effects
    }
  }
}

export async function runN12Scenario(scenario: N12ScenarioId, onCheck: (check: N12CheckResult) => void, onTrace: (event: N12TraceEvent) => void): Promise<N12ScenarioResult> {
  const definition = n12Scenarios.find((item) => item.id === scenario)
  if (!definition) throw new Error('N12 场景参数无效。')
  const startedAt = Date.now()
  let bytes = 0
  let stdoutCarry = ''
  let stderrCarry = ''
  let diagnostic = ''
  let testResult: N12CheckResult | undefined
  let timedOut = false
  const pattern = `^${definition.pattern.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&')}`

  const result = await new Promise<{ code: number | null; signal: NodeJS.Signals | null }>((resolveResult, rejectResult) => {
    const env: NodeJS.ProcessEnv = { ...process.env, N12_LIVE_TRACE: '1' }
    delete env.NODE_TEST_CONTEXT
    const child = spawn(process.execPath, [
      '--import', 'tsx', '--test', '--test-concurrency=1', '--test-reporter=tap', `--test-name-pattern=${pattern}`, 'tests/delegation.test.ts'
    ], { cwd: root, env, stdio: ['ignore', 'pipe', 'pipe'] })
    const timeout = setTimeout(() => { timedOut = true; child.kill('SIGTERM') }, 120_000)
    child.once('error', () => { clearTimeout(timeout); rejectResult(new Error('N12 validation process could not start')) })
    child.stdout.setEncoding('utf8')
    child.stderr.setEncoding('utf8')
    const handleTrace = (line: string) => {
      if (!line.startsWith('N12_TRACE ')) return false
      try {
        const trace = safeTrace(JSON.parse(line.slice('N12_TRACE '.length)), scenario)
        if (trace) onTrace(trace)
      } catch { /* Invalid trace lines are ignored; test assertions remain authoritative. */ }
      return true
    }
    const handleStdout = (chunk: string) => {
      bytes += Buffer.byteLength(chunk)
      if (bytes > 8 * 1024 * 1024) { child.kill('SIGTERM'); return }
      stdoutCarry += chunk
      const lines = stdoutCarry.split(/\r?\n/u)
      stdoutCarry = lines.pop() ?? ''
      for (const line of lines) {
        if (handleTrace(line.startsWith('# ') ? line.slice(2) : line)) continue
        const match = /^(ok|not ok) \d+ - (.*?)(?: # (SKIP|TODO)(?:\s.*)?)?$/u.exec(line)
        if (!match || !(match[2] ?? '').includes(definition.pattern)) continue
        const status = match[3] === 'SKIP' ? 'skipped' : match[1] === 'ok' ? 'passed' : 'failed'
        testResult = { id: scenario, title: localize(match[2] ?? definition.title), status }
        onCheck(testResult)
      }
    }
    const handleStderr = (chunk: string) => {
      stderrCarry += chunk
      const lines = stderrCarry.split(/\r?\n/u)
      stderrCarry = lines.pop() ?? ''
      for (const line of lines) {
        if (!handleTrace(line) && diagnostic.length < 1024) diagnostic += line.slice(0, 1024 - diagnostic.length)
      }
    }
    child.stdout.on('data', handleStdout)
    child.stderr.on('data', handleStderr)
    child.once('close', (code, signal) => {
      clearTimeout(timeout)
      if (timedOut) rejectResult(new Error('N12 验证超过时限。'))
      else if (bytes > 8 * 1024 * 1024) rejectResult(new Error('N12 验证输出超过限制。'))
      else resolveResult({ code, signal })
    })
  })

  if (!testResult) {
    if (result.code !== 0 || result.signal) console.error(`[N12] scenario runner exited without a matching result: code=${result.code}, signal=${result.signal}, stderr=${diagnostic.slice(0, 512)}`)
    throw new Error('N12 场景测试没有返回目标测试结果。')
  }
  const status = result.code === 0 && !result.signal && testResult.status === 'passed' ? 'passed' : 'failed'
  return { status, scenario, check: { ...testResult, status }, durationMs: Date.now() - startedAt }
}
