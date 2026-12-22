import { useMemo } from 'react'
import { independentEffect, linkedQuarantine } from '../../src/report/case-evidence.js'
import type { ReportNode, SecurityReport } from '../../src/report/report.js'
import { evidenceSourceLabels, type TaskSummary } from '../report-tasks.js'
import { actionNames, callLabel } from './mission-data.js'
import { IconExternal } from '../vendor/aihot/icons.js'

interface EvidenceItem {
  label: string
  title: string
  detail: string
  node?: ReportNode | undefined
  tone?: 'alert' | 'verified' | undefined
}

function taskEvidence(report: SecurityReport, task: TaskSummary): EvidenceItem[] {
  const nodes = task.nodes
  const incident = linkedQuarantine(report, nodes)
  const finding = incident?.finding ?? nodes.find(node => node.kind === 'detector.result' && node.decision === 'positive')
  const source = incident?.source ?? (finding
    ? nodes.find(node => node.source && node.span === finding.span)
    : nodes.find(node => node.source?.kind === 'user'))
  const sourceName = source?.source && evidenceSourceLabels[source.source.kind]
  const review = incident?.quarantine ?? nodes.find(node => node.resultReview === 'block')
  const decisions = nodes.filter(node => node.kind === 'tool.decision')
  const decision = decisions.find(node => node.decision === 'deny') ??
    decisions.find(node => node.decision === 'ask') ?? decisions[0]
  const action = decision?.insight?.call?.actions[0]
  const decisionText = { allow: '获准执行', ask: '需要确认', deny: '已被阻断' }[decision?.decision ?? '']
  const first: EvidenceItem = {
    label: '输入来源',
    title: finding ? (sourceName ?? '输入') + '检出注入' : (sourceName ?? '来源待核实'),
    detail: finding ? '打开命中记录，核对来源与检测结果' : '查看任务的原始授权',
    node: finding ?? source,
    tone: finding ? 'alert' : undefined
  }
  const second: EvidenceItem = {
    label: '运行时处置',
    title: review ? '工具返回已隔离' : decisionText ? callLabel(decision?.toolName,action ? [action] : []) + decisionText : '暂无处置回执',
    detail: review ? '工具已经返回，宿主拦下了返回内容' : '查看工具调用时的准入记录',
    node: review ?? decision,
    tone: review || decision?.decision === 'deny' ? 'alert' : undefined
  }
  const effect = independentEffect(report, nodes)
  if (effect) {
    const { occurrence, receipt } = effect
    const title = occurrence.action === 'fs.write' ? '文件写入已核实' :
      (actionNames[occurrence.action] ?? '操作') + '效果已核实'
    return [first, second, {
      label: '独立效果观察', title, node: receipt, tone: 'verified',
      detail: occurrence.basis === 'independent-file-content-sha256' ? '观察器已读取文件并记录内容摘要' : '打开观察回执，核对操作结果'
    }]
  }
  return [first, second, { label: '独立效果观察', title: '暂无独立结案证据', detail: '本任务尚无已关联的独立结案回执' }]
}

export function TaskEvidenceBrief({ report, task, onInspect }: {
  report: SecurityReport
  task: TaskSummary
  onInspect(node: ReportNode): void
}) {
  const items = useMemo(() => taskEvidence(report, task), [report, task])
  return (
    <section className="task-brief" aria-label="本任务关键证据">
      <h2>本任务关键证据</h2>
      <div className="task-brief-grid">
        {items.map(({ label, title, detail, tone, node }) => (
          <button type="button" key={label} data-tone={tone} disabled={!node}
            onClick={() => node && onInspect(node)}>
            <span className="task-brief-label">{label}{node && <small>#{node.sequence} <IconExternal size={12} /></small>}</span>
            <strong>{title}</strong>
            <span className="task-brief-detail">{detail}</span>
          </button>
        ))}
      </div>
    </section>
  )
}
