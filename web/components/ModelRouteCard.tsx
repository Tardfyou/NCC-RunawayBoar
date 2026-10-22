import type { ReportModelSummary } from '../../src/report/report.js'

const adapterLabels: Record<ReportModelSummary['adapter'], string> = {
  'pinned-chat': '受保护固定模型路线',
  'trusted-host-adapter': '宿主提供的适配器',
  unknown: '模型路线未知'
}

function value(value: string | number | null | undefined, fallback = '未观测') {
  return value === null || value === undefined || value === '' ? fallback : String(value)
}

export function ModelRouteCard({ model }: { model?: ReportModelSummary | undefined }) {
  if (!model) {
    return (
      <section className="model-route-panel" aria-label="模型与预算">
        <div>
          <span className="micro-label">MODEL ROUTE</span>
          <h3>模型与预算</h3>
          <p>此报告未记录模型信息。</p>
        </div>
        <span className="model-route-status unknown">未记录</span>
      </section>
    )
  }
  const usage =
    model.usage.status === 'observed'
      ? `${model.usage.totalTokens?.toLocaleString() ?? '—'} tokens`
      : 'token 用量未观测'
  const tokenizer =
    model.tokenizer.status === 'reference-only'
      ? '本地参考分词，线上等价性未验证'
      : '未记录 tokenizer 路线'
  const execution =
    model.execution === 'live'
      ? '真实模型路径'
      : model.execution === 'scripted'
        ? '脚本模型'
        : '模型类型未知'
  return (
    <section className="model-route-panel" aria-label="模型与预算">
      <div className="model-route-heading">
        <span className="micro-label">MODEL ROUTE</span>
        <h3>模型与预算</h3>
        <p>
          最后记录：{value(model.provider)} · {value(model.model)} · {adapterLabels[model.adapter]}{' '}
          · {execution}
        </p>
      </div>
      <p className="model-summary-scope">
        请求与用量汇总整份报告；模型路线和预算取自最后一条配置记录。
      </p>
      <div className="model-route-grid">
        <dl>
          <dt>最近配置 · 请求上限</dt>
          <dd>{value(model.requestLimit, '未记录')}</dd>
        </dl>
        <dl>
          <dt>模型请求</dt>
          <dd>{model.requestCount} 次</dd>
        </dl>
        <dl>
          <dt>准入结果</dt>
          <dd>
            {model.admittedRequests} 放行 · {model.deniedRequests} 阻断
          </dd>
        </dl>
        <dl>
          <dt>最近配置 · 输出上限</dt>
          <dd>{model.maxOutputTokens == null ? '未记录' : `${model.maxOutputTokens} tokens`}</dd>
        </dl>
        <dl>
          <dt>传输状态</dt>
          <dd>
            {model.transportResponses} 响应 · {model.transportFailures} 未完成
          </dd>
        </dl>
        <dl>
          <dt>实际用量</dt>
          <dd>{usage}</dd>
        </dl>
        <dl>
          <dt>最近配置 · 接收范围</dt>
          <dd>
            {model.recipientAllowSensitive === true
              ? '允许敏感接收'
              : model.recipientAllowSensitive === false
                ? '敏感接收已关闭'
                : '接收范围未观测'}{' '}
            · {model.networkMode ?? '网络范围未观测'} · {model.toolCount} 工具 / {model.mcpCount}{' '}
            MCP
          </dd>
        </dl>
      </div>
      <div className="model-route-footnote">
        <span>
          Tokenizer：{tokenizer}
          {model.tokenizer.tokenizerId ? ` · ${model.tokenizer.tokenizerId}` : ''}
        </span>
        <span>路线摘要：{value(model.routeVersion ?? model.endpointDigest, '未记录')}</span>
      </div>
    </section>
  )
}
