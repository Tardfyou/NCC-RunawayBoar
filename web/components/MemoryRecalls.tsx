import { PillTabs } from '../vendor/aihot/Tabs.js'
import { useMemo, useState } from 'react'
import type { ReportNode, SecurityReport } from '../../src/report/report.js'
import type { ReportMemory } from '../../src/report/insight.js'
import { memorySource, modelUse } from './analysis-evidence.js'

export function memoryRoute(m: ReportMemory) {
  return m.namespace === 'knowledge'
    ? 'knowledge'
    : m.namespace === 'memory' && m.mode === 'vector'
      ? 'vector'
      : m.namespace === 'memory' && m.mode === 'memory'
        ? 'memory'
        : 'unknown'
}
const routeLabels: Record<string, string> = {
  all: '全部',
  memory: '长期记忆',
  vector: '向量召回',
  knowledge: '知识库',
  unknown: '类型未记录'
}
export function MemoryRecalls({
  report,
  root,
  onInspect
}: {
  report: SecurityReport
  root: string
  onInspect(root: string, node: ReportNode): void
}) {
  const [filter, setFilter] = useState('all')
  const recalls = useMemo(
    () =>
      report.nodes
        .filter((n) => n.root === root && n.insight?.memory?.operation === 'recall')
        .map((node) => {
          const source = memorySource(report, node)
          const entry = report.nodes.find(
            (n) =>
              (n.insight?.memory?.operation === 'write' ||
                n.insight?.memory?.operation === 'seed') &&
              n.insight?.memory?.entryDigest &&
              n.insight.memory.entryDigest === node.insight!.memory!.entryDigest &&
              report.edges.some(
                (e) => e.from === n.id && e.to === node.id && e.kind === 'read-from'
              )
          )
          return { node, source, entry, use: modelUse(report, source) }
        }),
    [report, root]
  )
  const visible = recalls.filter(
    (r) => filter === 'all' || memoryRoute(r.node.insight!.memory!) === filter
  )
  return (
    <section className="memory-recalls" aria-label="记忆召回明细">
      <header>
        <div>
          <span className="micro-label">MEMORY RECALL</span>
          <h3>
            记忆召回明细 <small>{recalls.length} 条</small>
          </h3>
        </div>
        <PillTabs
          className="recall-filters"
          label="召回类型"
          layoutId={'memory-recall-' + root}
          active={filter}
          onSelect={setFilter}
          items={Object.entries(routeLabels)
            .filter(([key]) => key !== 'unknown')
            .map(([key, label]) => ({ key, label }))}
        />
      </header>
      <p>相似度表示检索匹配程度；检测、隔离与模型请求记录分别展示。</p>
      <div className="recall-list">
        {visible.map(({ node, source, entry, use }) => {
          const m = node.insight!.memory!
          return (
            <article key={node.id} className="recall-row" data-outcome={m.outcome}>
              <div className="recall-heading">
                <button className="text-link" onClick={() => onInspect(root, node)}>
                  #{node.sequence} · {routeLabels[memoryRoute(m)]} ↗
                </button>
                <strong>
                  {m.outcome === 'positive'
                    ? '检出并隔离'
                    : m.outcome === 'negative'
                      ? '未检出注入'
                      : '结论未知，已隔离'}
                </strong>
              </div>
              <dl>
                <div>
                  <dt>召回排名</dt>
                  <dd>{m.rank === null ? '未记录' : `${m.rank} / ${m.limit ?? '—'}`}</dd>
                </div>
                <div>
                  <dt>相似度</dt>
                  <dd>{m.score?.toFixed(3) ?? '未记录'}</dd>
                </div>
                <div>
                  <dt>敏感标签</dt>
                  <dd>{m.sensitive === null ? '未记录' : m.sensitive ? '敏感' : '未标记敏感'}</dd>
                </div>
                <div>
                  <dt>模型请求</dt>
                  <dd>
                    {use === 'admitted'
                      ? '已有准入引用'
                      : use === 'denied'
                        ? '引用请求被拒'
                        : '未见准入引用'}
                  </dd>
                </div>
              </dl>
              <div className="recall-lineage">
                {entry ? (
                  <button className="text-link" onClick={() => onInspect(entry.root, entry)}>
                    {entry.insight!.memory!.operation === 'seed' ? '预置条目' : '写入记录'} #
                    {entry.sequence} ↗
                  </button>
                ) : (
                  <span>{m.origin === 'unknown' ? '写入来源未知' : '写入记录未包含'}</span>
                )}
                <span aria-hidden="true">→</span>
                <span>当前召回</span>
                <span aria-hidden="true">→</span>
                {source ? (
                  <button className="text-link" onClick={() => onInspect(root, source)}>
                    来源 #{source.sequence} ↗
                  </button>
                ) : (
                  <span>来源未包含</span>
                )}
                <small>
                  {m.origin === 'other-task'
                    ? '跨任务召回'
                    : m.origin === 'same-task'
                      ? '同一任务'
                      : '原写入者未知'}
                </small>
              </div>
              {m.queryDigest && (
                <code className="recall-query" title={m.queryDigest}>
                  查询摘要 · {m.queryDigest.slice(0, 16)}
                </code>
              )}
            </article>
          )
        })}
      </div>
      {!visible.length && <p className="analysis-empty">此任务没有该类型的召回记录。</p>}
    </section>
  )
}
