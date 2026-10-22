import type { ReportNode } from '../../src/report/report.js'
import type { ScopeKind } from '../../src/report/insight.js'

export const scopeLabels: Record<ScopeKind, string> = {
  read: '读取范围',
  write: '写入范围',
  excludedRead: '禁止读取',
  excludedWrite: '禁止写入',
  repositories: '代码仓库',
  destinations: '传输目的地'
}
export function TaskAuthority({
  nodes,
  selected,
  verified,
  onInspect
}: {
  nodes: readonly ReportNode[]
  selected: ReportNode | undefined
  verified: boolean
  onInspect(node: ReportNode): void
}) {
  const revisions = nodes.filter((n) => n.insight?.intent)
  const selectedIndex = revisions.findIndex((n) => n.id === selected?.id)
  return (
    <section className="authority-history" aria-label="任务授权与修订">
      <header>
        <div>
          <span className="micro-label">AUTHORITY HISTORY</span>
          <h3>任务授权与修订</h3>
        </div>
        <span>
          {selectedIndex < 0
            ? '本次调用的授权记录缺失'
            : `${verified ? '本次调用绑定' : '按记录顺序定位至'}第 ${selectedIndex + 1} 条授权记录`}
        </span>
      </header>
      <div className="authority-versions">
        {revisions.map((node, index) => {
          const intent = node.insight!.intent!,
            previous = revisions[index - 1]?.insight?.intent
          const initial = node.kind === 'task.established'
          const linked =
            initial ||
            Boolean(intent.previousVersion && intent.previousVersion === previous?.version)
          const changes = Object.entries(intent.permissions).filter(
            ([key, value]) => previous && previous.permissions[key] !== value
          )
          const scopeChanges =
            linked && previous?.scopes && intent.scopes
              ? Object.entries(intent.scopes).flatMap(([kind, targets]) => {
                  const before = previous.scopes![kind as ScopeKind]
                  const added = targets.filter((t) => !before.includes(t)).length,
                    removed = before.filter((t) => !targets.includes(t)).length
                  return added || removed
                    ? [`${scopeLabels[kind as ScopeKind]} +${added} / −${removed}`]
                    : []
                })
              : []
          return (
            <button
              key={node.id}
              className={node.id === selected?.id ? 'is-current' : ''}
              aria-current={node.id === selected?.id ? 'step' : undefined}
              onClick={() => onInspect(node)}
            >
              <span>
                {initial ? '初始授权' : '认证修订'} · #{node.sequence}
              </span>
              <code>{intent.version?.slice(0, 12) ?? '版本未记录'}</code>
              <small>
                {!linked
                  ? '前序版本未包含或无法核对'
                  : changes.length
                    ? changes
                        .map(
                          ([k, v]) =>
                            `${({ read: '读取', write: '写入', exec: '执行', transfer: '传输', delegate: '委派' } as Record<string, string>)[k]}${v ? '开启' : '收回'}`
                        )
                        .join('、')
                    : index
                      ? '权限种类未变，范围以本条记录为准'
                      : '来自认证用户'}
              </small>
              {scopeChanges.length > 0 && <small>{scopeChanges.join('；')}</small>}
            </button>
          )
        })}
      </div>
      {selected?.insight?.intent?.scopes ? (
        <details
          className="authority-scopes"
          open={Boolean(
            selected.insight.intent.scopes.excludedRead.length ||
              selected.insight.intent.scopes.excludedWrite.length
          )}
        >
          <summary>查看本次授权的资源范围与明确排除</summary>
          <p>资源使用脱敏标识；相同标识对应相同目标。明确排除优先于目录授权。</p>
          <dl>
            {Object.entries(selected.insight.intent.scopes).map(([kind, targets]) => (
              <div key={kind} data-excluded={kind.startsWith('excluded')}>
                <dt>
                  {scopeLabels[kind as ScopeKind]} · {targets.length}
                </dt>
                <dd>
                  {targets.length
                    ? targets.map((target) => (
                        <code key={target} title={target}>
                          #{target.slice(0, 10)}
                        </code>
                      ))
                    : kind.startsWith('excluded')
                      ? '未记录明确排除'
                      : '未授权此类资源'}
                </dd>
              </div>
            ))}
          </dl>
        </details>
      ) : (
        <p>报告未提供本次调用的资源范围。</p>
      )}
    </section>
  )
}
