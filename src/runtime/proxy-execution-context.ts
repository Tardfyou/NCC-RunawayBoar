import { AsyncLocalStorage } from 'node:async_hooks'

export interface ProxyExecutionContext {
  readonly operation: 'mcp_forward' | 'local'
  readonly targetTool: string
  readonly effectCallId: string
  readonly parentCallId: string
  readonly agentId: string
}

const context = new AsyncLocalStorage<Readonly<ProxyExecutionContext>>()

export function withProxyExecutionContext<T>(value: ProxyExecutionContext, run: () => T): T {
  return context.run(Object.freeze({ ...value }), run)
}

export function currentProxyExecutionContext(): Readonly<ProxyExecutionContext> | undefined {
  return context.getStore()
}
