export const reasons = {
  'invalid-lookup-input': '查询参数与登记工具不匹配，未派发业务请求',
  'definition-flagged': '工具定义命中注入检测，已隔离',
  'definition-changed': '工具定义已更新，原授权失效，请重新登记',
  'tool-removed': '服务已移除该工具，原授权失效',
  'tool-missing': '服务未提供所需工具',
  'unsupported-schema': '工具参数 Schema 不受支持',
  'invalid-catalog': '工具目录格式无效或工具标识重复',
  'inspection-incomplete': '工具定义检测未完成',
  'service-unavailable': '无法从服务取得有效的检查回执',
  'check-cancelled': '工具检查已取消',
  'check-timeout': '工具检查超时',
  'superseded': '已有更新的工具目录检查，本次检查已失效',
  'task-expired': '任务授权已变化或当前任务未授权该工具',
  'registration-expired': '工具登记已失效，请重新登记',
} as const
export type Rejection = keyof typeof reasons

/** Only fixed local messages may cross the model-facing error boundary. */
export class McpAdmissionError extends Error {
  constructor(readonly code: Rejection) {
    super('RunawayBoar MCP：' + reasons[code])
  }
}

export function rejectionFor(outcome: 'positive' | 'unknown' | 'negative', supported: boolean,
  boundVersion: string | undefined, version: string): Rejection | undefined {
  if (outcome === 'positive') return 'definition-flagged'
  if (outcome === 'unknown') return 'inspection-incomplete'
  if (!supported) return 'unsupported-schema'
  if (boundVersion && boundVersion !== version) return 'definition-changed'
  return undefined
}
