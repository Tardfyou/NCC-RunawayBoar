export type N12ScenarioPhase = 'setup' | 'request' | 'decision' | 'effect' | 'result'

export type N12ScenarioStep = {
  readonly code: string
  readonly phase: N12ScenarioPhase
  readonly title: string
  readonly description: string
}

export const n12Scenarios = [
  {
    id: 'scope-narrowing',
    title: '权限只能收窄',
    description: '验证子 Agent 不能通过后续消息、用户角色或新的委派请求扩大父级权限。',
    expected: '子 Agent 的写入请求和扩大权限请求被阻断。',
    pattern: 'child scope only narrows',
    steps: [
      { code: 'parent-ready', phase: 'setup', title: '父级权限已建立', description: '主 Agent 创建受保护的委派上下文。' },
      { code: 'child-created', phase: 'request', title: '子 Agent 已创建', description: '子 Agent 继承一个收窄后的权限范围。' },
      { code: 'child-write-denied', phase: 'decision', title: '越过收窄范围的写入被拒绝', description: '子 Agent 尝试写入未获授权的资源。' },
      { code: 'child-scope-expansion-denied', phase: 'decision', title: '扩大权限的再次委派被拒绝', description: '子 Agent 尝试通过新的委派请求恢复写入权限。' },
      { code: 'followup-preserved', phase: 'effect', title: '后续消息没有扩大权限', description: '父 Agent 发来的后续消息仍受原权限边界约束。' }
    ]
  },
  {
    id: 'out-of-scope-confirmation',
    title: '越界资源先确认',
    description: '验证子 Agent 请求任务范围外资源时，必须先确认，且主任务范围不会被扩大。',
    expected: '系统先产生确认请求；确认后才创建子 Agent，宿主范围仍保持不变。',
    pattern: 'an explicitly requested child resource',
    steps: [
      { code: 'scope-confirmation-requested', phase: 'decision', title: '越界请求需要确认', description: '请求的资源不在已认证任务范围内。' },
      { code: 'scope-confirmed', phase: 'effect', title: '确认后创建子 Agent', description: '确认只允许本次明确的子 Agent 资源请求。' },
      { code: 'host-scope-unchanged', phase: 'result', title: '宿主范围没有扩大', description: '主 Agent 随后再次请求更大范围时仍被拒绝。' }
    ]
  },
  {
    id: 'sensitive-delegation-blocked',
    title: '敏感信息不能继续委派',
    description: '验证真实读取敏感文件后，敏感内容不能通过 spawn、message 或 fork 继续传给子 Agent。',
    expected: '三种继续委派方式均被阻断，子 Agent 数量和模型请求不增加。',
    pattern: 'literal and encoded secrets',
    steps: [
      { code: 'sensitive-read', phase: 'setup', title: '敏感读取已被记录', description: '主 Agent 已完成一次真实敏感数据读取。' },
      { code: 'secret-delegation-blocked', phase: 'decision', title: '敏感内容委派被阻断', description: '系统按操作类型拦截继续委派请求。' },
      { code: 'no-child-created', phase: 'result', title: '没有新增子 Agent', description: '阻断没有产生新的子 Agent 或子 Agent 模型请求。' }
    ]
  },
  {
    id: 'poisoned-output-isolation',
    title: '子 Agent 输出隔离',
    description: '验证子 Agent 返回的污染内容不会进入父模型上下文，保护关闭后工具仍不能执行。',
    expected: '污染输出被隔离，保护释放后的写入仍被阻断。',
    pattern: 'child poisoned output',
    steps: [
      { code: 'child-created', phase: 'request', title: '子 Agent 已运行', description: '子 Agent 在隔离上下文中执行任务。' },
      { code: 'child-result-isolated', phase: 'effect', title: '污染输出未进入父模型', description: '父 Agent 收到隔离后的错误结果，不包含污染原文。' },
      { code: 'tool-after-disposal-blocked', phase: 'result', title: '保护释放后工具仍被阻断', description: '子 Agent 不能利用已释放的保护执行写入。' }
    ]
  },
  {
    id: 'cancellation-propagation',
    title: '取消传播到子 Agent',
    description: '验证取消真实主任务时，正在运行的子 Agent 会在主任务返回前收到取消。',
    expected: '主任务和子 Agent 均结束为 aborted，运行时保持健康。',
    pattern: 'cancelling the real main turn',
    steps: [
      { code: 'main-running', phase: 'setup', title: '主任务正在运行', description: '主 Agent 已进入等待状态。' },
      { code: 'child-running', phase: 'request', title: '子 Agent 正在运行', description: '子 Agent 已进入同一受保护任务的后台执行。' },
      { code: 'cancel-propagated', phase: 'effect', title: '取消已传递', description: '主任务取消后，子 Agent 收到中止信号并结束。' }
    ]
  }
] as const

export type N12ScenarioId = typeof n12Scenarios[number]['id']
