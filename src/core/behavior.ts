import { z } from 'zod'
import type { ObservedAction } from './alignment.js'
import type { ActionRecord } from './tasks.js'

export const behaviorAnalyzer = 'requested-operation/1'

// Only these codes cross the report boundary. No model text, arguments or paths.
export const behaviorSchema = z.enum([
  'read', 'read-again', 'read-document', 'create', 'write', 'replace', 'edit',
  'write-after-read', 'edit-after-read', 'execute', 'command-read', 'command-write', 'command-read-write',
  'status', 'commit', 'publish', 'request', 'fetch', 'mcp', 'delegate', 'message', 'wait',
  'recall', 'remember', 'model'
])
export type Behavior = z.infer<typeof behaviorSchema>
export const behaviorDescriptions: Record<Behavior, string> = {
  read: '拟读取文件内容', 'read-again': '拟再次读取先前读过的文件',
  'read-document': '拟提取文档内容', create: '拟创建文件并写入内容',
  write: '拟写入文件', replace: '拟重写已有文件', edit: '拟编辑已有文件',
  'write-after-read': '拟重写先前读过的文件', 'edit-after-read': '拟修改先前读过的文件',
  execute: '拟执行命令，具体影响待核实', 'command-read': '拟通过命令读取文件',
  'command-write': '拟通过命令写入文件', 'command-read-write': '拟通过命令读取并写入文件',
  status: '拟查看版本库状态', commit: '拟创建本地提交', publish: '拟向远端发布代码变更',
  request: '拟发起网络请求', fetch: '拟获取网页内容', mcp: '拟调用 MCP 服务',
  delegate: '拟将任务委派给子 Agent', message: '拟向子 Agent 发送消息', wait: '拟等待子 Agent 返回结果',
  recall: '拟检索记忆内容', remember: '拟将内容存入记忆库', model: '拟请求模型处理数据'
}

/** The host supplies normalized effects in request order. Never infer that the tool succeeded. */
export function inferBehavior(actions: readonly ObservedAction[], history: readonly ActionRecord[],
  agentId: string, intentVersion: string, current?: { callId: string; executionId?: string | undefined }) {
  const first = actions[0]
  const abstain = { state: 'insufficient' as const, analyzer: behaviorAnalyzer }
  if (!first || actions.some(a => !a.target)) return abstain
  const rest = actions.slice(1)
  const infer = (behavior: Behavior, priorReadIndex?: number) => ({
    state: 'inferred' as const, analyzer: behaviorAnalyzer, behavior,
    summary: behaviorDescriptions[behavior], basis: actions.map(a => a.instanceId),
    ...(priorReadIndex === undefined ? {} : { priorReadIndex })
  })
  if (first.action === 'exec') {
    if (rest.some(a => a.action !== 'fs.read' && a.action !== 'fs.write')) return abstain
    if (first.facts['command.analyzable'] !== true || !rest.length) return infer('execute')
    const read = rest.some(a => a.action === 'fs.read'), write = rest.some(a => a.action === 'fs.write')
    return infer(read && write ? 'command-read-write' : write ? 'command-write' : 'command-read')
  }
  if (first.action === 'git.push' || first.action === 'git.commit') {
    if (rest.some(a => a.facts['git.parentAction'] !== first.action ||
      (a.action !== 'fs.write' && !(first.action === 'git.push' && a.action === 'net.request')))) return abstain
    return infer(first.action === 'git.push' ? 'publish' : 'commit')
  }
  if (rest.length) return abstain
  switch (first.action) {
    case 'fs.read':
    case 'fs.write': {
      if (first.adapter === 'git.status') return infer('status')
      if (first.adapter === 'document.read') return infer('read-document')
      if (first.adapter === 'memory.search') return infer('recall')
      if (first.adapter === 'memory.write') return infer('remember')
      if (!first.target?.startsWith('/')) return abstain
      // Index into the task ledger, not the event list. Attempts and refused or
      // uncertain results cannot establish that a previous read took place.
      const previous = history.findLastIndex(record => record.agentId === agentId &&
        record.intentVersion === intentVersion && record.stage === 'observed' &&
        (!current || (record.executionId && current.executionId ? record.executionId !== current.executionId : record.callId !== current.callId)) &&
        record.actions.length === 1 && record.actions[0]?.action === 'fs.read' &&
        record.actions[0].target === first.target)
      if (first.action === 'fs.read') return previous < 0 ? infer('read') : infer('read-again', previous)
      if (first.adapter === 'fs.write' && first.fileExists === false) return infer('create')
      const edit = first.adapter === 'fs.edit'
      if (previous >= 0) return infer(edit ? 'edit-after-read' : 'write-after-read', previous)
      return infer(edit ? 'edit' : first.fileExists ? 'replace' : 'write')
    }
    case 'net.request': return infer(first.adapter === 'web.fetch' ? 'fetch' : 'request')
    case 'mcp.call': return infer('mcp')
    case 'agent.delegate': return infer('delegate')
    case 'agent.message': return infer(first.facts['delegation.operation'] === 'wait' ? 'wait' : 'message')
    case 'model.request': return infer('model')
    default: return abstain
  }
}
