import { mkdtempSync, mkdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { randomUUID } from 'node:crypto'
import { Context } from '@deepseek-ai/cordis'
import LlmRuntime, { LlmAdapter, createUserMessage, ToolCallId, type GenerateOptions, type StreamChunk } from '@deepseek-ai/dsh-llm'
import Sessions, { SessionId } from '@deepseek-ai/dsh-session'
import Projections from '@deepseek-ai/dsh-session-projection'
import SystemPrompt from '@deepseek-ai/dsh-system-prompt'
import Tools from '@deepseek-ai/dsh-tools'
import WorkingDirectory from '@deepseek-ai/dsh-working-directory'
import Approval from '@deepseek-ai/dsh-user-approval'
import * as FsTools from '@deepseek-ai/dsh-tool-fs'
import Agents from '@deepseek-ai/dsh-agent'
import AgentLoop from '@deepseek-ai/dsh-agent-loop'
import { anchoredFileSystemPlugin } from '../../src/runtime/anchored-fs.js'
import { NativeProtection } from '../../src/native-dsh/plugin.js'

export function prompt(text: string) {
  const source = { kind: 'user' as const, rpcId: randomUUID() }
  return createUserMessage({ content: [{ type: 'text', text }], source })
}

export function text(text: string): StreamChunk[] {
  return [{ type: 'block-start', index: 0, blockType: 'text' }, { type: 'text-delta', index: 0, text },
    { type: 'block-end', index: 0, block: { type: 'text', text } }, { type: 'finish', reason: { kind: 'stop' } }]
}
export function call(name: string, args: unknown): StreamChunk[] {
  const id = ToolCallId('native-' + name + '-' + randomUUID()), argumentsJson = JSON.stringify(args)
  return [{ type: 'block-start', index: 0, blockType: 'tool-call' }, { type: 'tool-call-delta', index: 0, id, name, argumentsDelta: argumentsJson },
    { type: 'block-end', index: 0, block: { type: 'tool-call', id, name, arguments: argumentsJson } }, { type: 'finish', reason: { kind: 'tool-calls' } }]
}
class ScriptedAdapter extends LlmAdapter {
  readonly requests: GenerateOptions[] = []
  constructor(readonly replies: StreamChunk[][]) { super() }
  override async *stream(request: GenerateOptions) {
    const reply = this.replies[this.requests.length]
    this.requests.push(request)
    if (!reply) throw new Error('Fixture script exhausted')
    yield* reply
  }
}
export async function setup(replies: StreamChunk[][], location?: string, capabilities: Partial<import('../../src/native-dsh/config.js').NativeConfig> = {}) {
  const directory = location ?? mkdtempSync(join(tmpdir(), 'ncc-native-test-')), workspace = join(directory, 'workspace')
  mkdirSync(workspace, { recursive: true })
  const ctx = new Context(), adapter = new ScriptedAdapter(replies)
  await ctx.plugin(LlmRuntime); await ctx.plugin(Sessions); await ctx.plugin(Projections)
  await ctx.plugin(SystemPrompt); await ctx.plugin(Tools)
  await ctx.plugin(anchoredFileSystemPlugin({ cwd: workspace, readRoots: [workspace], writeRoots: [workspace] }))
  await ctx.plugin(WorkingDirectory, { defaultDirectory: workspace }); await ctx.plugin(Approval, { policy: 'ask' })
  await ctx.plugin(FsTools, { readImage: false }); await ctx.plugin(Agents); await ctx.plugin(AgentLoop, { agents: [] })
  const protection = new NativeProtection(ctx, { ...capabilities, workspace, stateDirectory: join(directory, 'evidence'), policyFile: capabilities.policyFile ?? resolve('policies/default.yaml'), maxModelRequests: capabilities.maxModelRequests ?? 64 })
  await protection.install()
  ctx.llm.registerAdapter(['native-fixture'], adapter)
  const create = (id = 'native-test') => ctx.agents.create({ sessionId: SessionId(id), meta: { cwd: workspace }, agentOptions: { provider: 'native-fixture', model: 'fixture' } })
  return { ctx, adapter, protection, create, directory, workspace, async close() { await ctx.fiber.dispose(); await protection.close() } }
}
