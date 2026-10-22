import { IconArrowUpRight } from '../vendor/aihot/icons.js'

export const workspaceLabels = {
  overview: '任务研判',
  trace: '调用链路',
  policies: '工具策略',
  n12: '委派验证',
  n15: '多层协作',
  n14: '词元验证'
} as const
export type LinkedWorkspace = keyof typeof workspaceLabels
export function WorkspaceLinks({
  pages,
  onOpen,
  label = '相关工作区'
}: {
  pages: readonly LinkedWorkspace[]
  onOpen(page: LinkedWorkspace): void
  label?: string
}) {
  return (
    <div className="workspace-links" role="group" aria-label={label}>
      <span>{label}</span>
      <div>
        {pages.map((page) => (
          <button
            key={page}
            className="text-link"
            data-workspace={page}
            onClick={() => onOpen(page)}
          >
            {workspaceLabels[page]}
            <IconArrowUpRight size={12} />
          </button>
        ))}
      </div>
    </div>
  )
}
