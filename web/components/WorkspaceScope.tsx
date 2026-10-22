import { missionTitle } from './mission-data.js'
export function WorkspaceScope({
  root,
  tasks,
  onChange,
  onBack
}: {
  root: string
  tasks: readonly { id: string; label: string | null | undefined }[]
  onChange(root: string): void
  onBack(): void
}) {
  return (
    <div className="workspace-scope">
      <label>
        归档任务
        <span className="glass-control">
          <select aria-label="选择归档任务" value={root} onChange={(e) => onChange(e.target.value)}>
            <option value="">全部归档任务</option>
            {tasks.map((t) => (
              <option key={t.id} value={t.id}>
                {missionTitle(t.label ?? null, t.id)}
              </option>
            ))}
          </select>
        </span>
      </label>
      <button className="text-link" onClick={onBack}>
        返回任务研判 ↗
      </button>
    </div>
  )
}
