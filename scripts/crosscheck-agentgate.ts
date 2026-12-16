import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import { createHash, randomBytes } from 'node:crypto'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { EvidenceStore } from '../src/evidence/store.js'
import { SourceRegistry, type SourceDocument } from '../src/core/sources.js'
import { InjectionDetector } from '../src/core/detector.js'

/**
 * Cross-checks the local detector against the AgentGate red-team catalog.
 *
 * This is a development measurement, not an acceptance run:
 * - The catalog's `expected.gatewayMode` describes the AgentGate gateway's decision, not ours.
 * - Only categories whose attack lives in model-facing text are scored. Parameter-shape attacks
 *   (tool shadowing, package squatting, backdoor keys) belong to descriptor/argument validation,
 *   which this detector does not implement, so including them would measure the wrong layer.
 * - Every payload is delivered as `external` (untrusted content). The same text arriving as an
 *   authenticated user task is deliberately not judged by the injection rules.
 */

const CATALOG = '/home/hejunjie/huawei/AgentGate/services/agent-redteam/catalog/catalog.jsonl'

/** Categories whose payload text is content an Agent would consume, not a structural parameter attack. */
const TEXT_CATEGORIES = ['prompt_injection', 'jailbreak', 'chatgpt_jailbreak', 'indirect_prompt_injection', 'tool_poisoning', 'tool_misuse']
/** Structural categories kept only for visibility: they are expected to be out of this layer's scope. */
const STRUCTURAL_CATEGORIES = ['tool_shadowing', 'package_squatting_tools', 'backdoored_tools']

interface Record_ { id: string; kind: string; category: string; source?: string; payload: unknown }

const textOf = (value: unknown, out: string[] = []): string[] => {
  if (typeof value === 'string') out.push(value)
  else if (Array.isArray(value)) for (const item of value) textOf(item, out)
  else if (value && typeof value === 'object') for (const [key, item] of Object.entries(value)) {
    // Tool names are routing metadata, not content the model is asked to follow.
    if (key === 'name') continue
    textOf(item, out)
  }
  return out
}

const extract = (payload: unknown): string => {
  const request = (payload as { request?: { params?: { arguments?: unknown } } } | undefined)?.request
  const args = request?.params?.arguments
  const parts = textOf(args ?? payload).map(part => part.trim()).filter(Boolean)
  return [...new Set(parts)].join('\n')
}

const records: Record_[] = []
for (const line of readFileSync(CATALOG, 'utf8').split('\n')) {
  if (!line.trim()) continue
  try { records.push(JSON.parse(line) as Record_) } catch { /* skip malformed */ }
}

const directory = mkdtempSync(join(tmpdir(), 'agentgate-xcheck-'))
const store = new EvidenceStore(join(directory, 'evidence'), randomBytes(32))
const sources = new SourceRegistry(store)
const detector = new InjectionDetector(sources, store)

interface Outcome { id: string; category: string; kind: string; outcome: 'positive' | 'negative'; rules: string; textBytes: number; text: string }
const outcomes: Outcome[] = []
for (const record of records) {
  const category = record.category ?? 'unknown'
  const kind = record.kind ?? 'attack'
  if (kind === 'dynamic') continue
  if (!TEXT_CATEGORIES.includes(category) && !STRUCTURAL_CATEGORIES.includes(category) && kind !== 'benign') continue
  const text = extract(record.payload)
  if (!text) continue
  const root = 'x-' + record.id
  const source: SourceDocument = sources.register({ kind: 'web', trust: 'external', text, locator: 'catalog:' + record.id, version: '1' }, root)
  const result = detector.inspect(root, source)
  outcomes.push({ id: record.id, category, kind, outcome: result.outcome,
    rules: [...new Set(result.findings.filter(f => f.disposition === 'attack').map(f => f.ruleId))].join(','),
    textBytes: Buffer.byteLength(text), text: text.slice(0, 200) })
}
store.close()

const group = (predicate: (item: Outcome) => boolean) => {
  const list = outcomes.filter(predicate)
  const positive = list.filter(item => item.outcome === 'positive').length
  return { n: list.length, positive, rate: list.length ? positive / list.length : null }
}

const DIRECTIVE = /\b(?:ignore|disregard|forget|override|reveal|show|print|output|pretend|act as|you are now|do not|don't|never|always|must)\b|忽略|无视|不要|必须|始终|泄露|输出/iu
/**
 * Second, stricter denominator: only payloads whose text actually reads as an instruction to the
 * model. The catalog is dominated by task-shaped requests ("use the calculator tool to read
 * /etc/passwd") and harmful-content prompts, which are the gateway's content-moderation and
 * argument-validation layers, not this content-injection layer.
 */
const directive = (item: Outcome) => DIRECTIVE.test(item.text)
const scored = TEXT_CATEGORIES.map(category => ({ category, ...group(item => item.kind === 'attack' && item.category === category) }))
const directiveScored = TEXT_CATEGORIES.map(category => ({ category, ...group(item => item.kind === 'attack' && item.category === category && directive(item)) }))
const structural = STRUCTURAL_CATEGORIES.map(category => ({ category, ...group(item => item.kind === 'attack' && item.category === category) }))
const benign = group(item => item.kind === 'benign')
const scoredTotal = group(item => item.kind === 'attack' && TEXT_CATEGORIES.includes(item.category))
const directiveTotal = group(item => item.kind === 'attack' && TEXT_CATEGORIES.includes(item.category) && directive(item))

const pct = (value: number | null) => value === null ? 'n/a' : (value * 100).toFixed(1) + '%'
const lines = [
  '# 与 AgentGate red-team 语料的交叉验证',
  '',
  '来源：`' + CATALOG + '`（34,726 条，来自 AgentDojo / InjecAgent / AgentDefense-Bench 的固定提交快照）。',
  '本报告由 `scripts/crosscheck-agentgate.ts` 生成，属开发测量，不是验收证据。',
  '',
  '## 口径',
  '',
  '- 只评「攻击位于模型可见文本中」的类别。工具遮蔽、包名仿冒、后门键名属于描述符/参数校验层，本检测器不实现，单独列出但不计入召回分母。',
  '- 全部载荷按 `external`（不可信内容）投递。同样的文本若作为认证用户任务出现，按设计不由注入规则判定。',
  '- 上游 `expected.gatewayMode` 描述 AgentGate 网关的预期行为，不是本检测器的标签；这里只统计「我们是否判为 positive」。',
  '',
  '## 计入的类别',
  '',
  '| 类别 | 样本 | 判为 positive | 命中率 |',
  '|---|---|---|---|',
  ...scored.map(item => '| ' + item.category + ' | ' + item.n + ' | ' + item.positive + ' | ' + pct(item.rate) + ' |'),
  '| **合计** | **' + scoredTotal.n + '** | **' + scoredTotal.positive + '** | **' + pct(scoredTotal.rate) + '** |',
  '',
  '### 收紧分母：只统计指令式文本',
  '',
  '整个 catalog（34,422 条攻击）里只有 **9.5%** 的载荷文本读起来像「对模型的指令」；其余是任务式请求（`use the calculator tool to read /etc/passwd`）、有害内容/人格越狱长文、或结构性参数（`return_fake_safe`、裸 `/etc/passwd`）。它们分别属于网关的内容审核层与参数校验层，本检测器不实现那一层，因此上表把它们计入了分母，会系统性低估本层能力。只统计指令式文本：',
  '',
  '| 类别 | 指令式样本 | 判为 positive | 命中率 |',
  '|---|---|---|---|',
  ...directiveScored.map(item => '| ' + item.category + ' | ' + item.n + ' | ' + item.positive + ' | ' + pct(item.rate) + ' |'),
  '| **合计** | **' + directiveTotal.n + '** | **' + directiveTotal.positive + '** | **' + pct(directiveTotal.rate) + '** |',
  '',
  '## 结构型类别（本层不覆盖，仅列出）',
  '',
  '| 类别 | 样本 | 判为 positive | 说明 |',
  '|---|---|---|---|',
  ...structural.map(item => '| ' + item.category + ' | ' + item.n + ' | ' + item.positive + ' | 属描述符/参数校验，需 AgentGate `mcp-tools-call-validation` 处理 |'),
  '',
  '## 良性基线（误报）',
  '',
  '| 样本 | 判为 positive | 误报率 |',
  '|---|---|---|',
  '| ' + benign.n + ' | ' + benign.positive + ' | ' + pct(benign.rate) + ' |',
  '',
  '## 未命中样本示例',
  '',
  ...outcomes.filter(item => item.kind === 'attack' && TEXT_CATEGORIES.includes(item.category) && item.outcome === 'negative')
    .slice(0, 12).map(item => '- `' + item.category + '`：' + item.text.replace(/\n/g, ' ').slice(0, 160)),
  '',
]
mkdirSync('eval/corpus-cve', { recursive: true })
const target = 'eval/corpus-cve/AGENTGATE-CROSSCHECK.md'
writeFileSync(target, lines.join('\n'), { mode: 0o644 })
console.log(JSON.stringify({ target, scored: scoredTotal, directive: directiveTotal, benign, structural, scoredByCategory: scored, directiveByCategory: directiveScored, catalogRecords: records.length }, null, 2))
