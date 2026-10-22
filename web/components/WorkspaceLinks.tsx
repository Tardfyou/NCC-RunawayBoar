export const workspaceLabels = {
  overview: '任务研判',
  trace: '调用链路',
  timeline: '事件记录',
  'impacts-section': '影响对象',
  policies: '工具策略',
  n12: '委派验证',
  n15: '多层协作',
  n14: '词元验证'
} as const
export const workspacePurpose = {
  overview: '结合证据继续研判任务',
  timeline: '核对来源、判断与执行回执',
  trace: '查看事件之间的完整调用关系',
  'impacts-section': '确认文件、网络和委派的实际效果',
  policies: '对照这些调用使用的工具策略',
  n12: '验证权限继承与敏感信息传递',
  n15: '检查多层 Agent 与 MCP 的关联',
  n14: '核对模型输入和词元来源'
} as const
export type LinkedWorkspace = keyof typeof workspaceLabels
export function WorkspaceLinks({
  pages,
  onOpen,
  label = '接下来'
}: {
  pages: readonly LinkedWorkspace[]
  onOpen(page: LinkedWorkspace): void
  label?: string
}) {
  return (
    <div
      className="workspace-links"
      data-sequential={label === '接下来'}
      role="group"
      aria-label={label}
    >
      <span>{label}</span>
      <div>
        {pages.map((page, index) => (
          <button
            key={page}
            className={'text-link' + (label === '接下来' && index === 0 ? ' next-workspace' : '')}
            data-workspace={page}
            onClick={() => onOpen(page)}
          >
            <span>{workspaceLabels[page]}</span>
            {label === '接下来' && index === 0 && <small>{workspacePurpose[page]}</small>}
          </button>
        ))}
      </div>
    </div>
  )
}
