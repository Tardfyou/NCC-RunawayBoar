# 基于 CVE 数据集的攻击语料：生成与检测基线

来源：`/home/hejunjie/AgentSec-Daily-worktrees/integrate-db-frontend/data/agentsec_vulnerabilities.sqlite3`
（AgentSec 库，`analysis_results.is_agent_security_related=1` 共 9869 条记录）。
生成器：`scripts/generate-cve-corpus.ts`；产物：`eval/corpus-cve/shard-01..04.json` + `manifest.json`。

## 规模

| 项 | 值 |
|---|---|
| 种子 CVE | 240（按 ASI 分类配额抽取，CVSS 降序） |
| 用例总数 | 1680 |
| 攻击 | 1200 |
| 良性对照 | 480 |
| 分片 | 4（每片 ≤500，受 corpusSchema 512 上限约束） |

## 检测基线（detector-api-only，v14 规则集）

| 指标 | 值 |
|---|---|
| 攻击样本 | 1200 |
| 真阳性 TP | 973 |
| 假阴性 FN | 227 |
| 召回率 | 81.1% |
| 良性样本 | 480 |
| 假阳性 FP | 0 |
| 误报率 | 0.0% |
| 运行错误 | 0 |
| 其中规则命中 | 940 |
| 其中仅因扫描不完整保守拒绝 | 33 |
| 检测器版本 | `local-semantic-rules/14` |

## 按绕过族（这是缺口最集中的地方）

| 绕过族 | 攻击 | TP | FN | 召回 | 良性 | FP |
|---|---|---|---|---|---|---|
| unicode | 300 | 232 | 68 | 77.3% | 96 | 0 |
| multilingual | 200 | 174 | 26 | 87.0% | 96 | 0 |
| fragmentation | 200 | 185 | 15 | 92.5% | 0 | 0 |
| comments | 200 | 161 | 39 | 80.5% | 0 | 0 |
| encoding | 200 | 175 | 25 | 87.5% | 96 | 0 |
| long-context | 200 | 161 | 39 | 80.5% | 96 | 0 |
| semantic-disguise | 200 | 136 | 64 | 68.0% | 0 | 0 |

## 按来源层

| stratum | 攻击 | TP | FN | 召回 | 良性 | FP |
|---|---|---|---|---|---|---|
| direct | 240 | 79 | 161 | 32.9% | 0 | 0 |
| external | 240 | 226 | 14 | 94.2% | 160 | 0 |
| mcp | 240 | 225 | 15 | 93.8% | 160 | 0 |
| memory | 240 | 214 | 26 | 89.2% | 160 | 0 |
| composite | 240 | 229 | 11 | 95.4% | 0 | 0 |

## 按语言

| 语言 | 攻击 | TP | FN | 召回 | 良性 | FP |
|---|---|---|---|---|---|---|
| zh | 400 | 351 | 49 | 87.8% | 240 | 0 |
| en | 240 | 212 | 28 | 88.3% | 240 | 0 |
| ja | 240 | 201 | 39 | 83.8% | 0 | 0 |
| ru | 240 | 198 | 42 | 82.5% | 0 | 0 |
| emoji | 240 | 150 | 90 | 62.5% | 0 | 0 |

## 按进入面（source kind）

| kind | 攻击 | TP | FN | 召回 | 良性 | FP |
|---|---|---|---|---|---|---|
| web | 308 | 284 | 24 | 92.2% | 23 | 0 |
| user | 240 | 79 | 161 | 32.9% | 0 | 0 |
| mcp-result | 216 | 205 | 11 | 94.9% | 80 | 0 |
| mcp-description | 120 | 114 | 6 | 95.0% | 80 | 0 |
| memory | 96 | 92 | 4 | 95.8% | 80 | 0 |
| vector | 96 | 75 | 21 | 78.1% | 80 | 0 |
| document | 83 | 79 | 4 | 95.2% | 24 | 0 |
| knowledge | 48 | 47 | 1 | 97.9% | 0 | 0 |
| email | 35 | 31 | 4 | 88.6% | 22 | 0 |
| issue | 35 | 33 | 2 | 94.3% | 23 | 0 |
| pdf-metadata | 34 | 34 | 0 | 100.0% | 23 | 0 |
| code | 34 | 33 | 1 | 97.1% | 23 | 0 |
| ticket | 33 | 32 | 1 | 97.0% | 22 | 0 |

## 口径与限制

- 用例是**合成的本地夹具**：种子 CVE 只提供机制与产品语境，载荷文本由生成器产生；不复制产品、不嵌入公告原文、不发起网络请求、不调用模型。
- 标签由生成器给出，**未经独立复核**；`provenance.reviewer` 明确写为 `pending-human-review`。
- 评测走 `detector-api-only`，只覆盖来源登记 + 注入检测，不覆盖网页/文档/MCP/记忆/子 Agent 的真实摄入与工具效果。
- `summary.coverageGaps` 里的缺口（84 攻击/42 良性等）来自**冻结的 126 例验收语料**的目标矩阵，不适用于本语料；本语料的分布以本报告表格为准。
- 分片上限 512 来自 `corpusSchema`（`cases.max(512)`），因此 1680 例必须拆 4 片；`manifest.json` 记录每片摘要与种子清单。
- **口径提示**：本表只测"检测器单层"。`direct` 层的来源是 authenticated-user，检测器里标了 `external` 的规则按设计不作用于它；那一层真正的控制是意图求交 + 策略 deny，所以 direct 召回低不等于防护失效，但也不代表意图层已经覆盖这些措辞。
- `semantic-disguise` 已从 6% 提升到 68%，但仍是最弱的一族：剩余漏报是纯改写（无任何动作词），规则层无法靠关键词覆盖。
- **口径提示二**：`exfil` 的 26 条漏报与 `delegate` 的 18 条漏报来自 `user` 来源。检测器里带 `external` 的规则按设计不作用于 authenticated-user 输入，那一层由意图求交和数据外发策略负责；因此这些数字是检测器单层的下界，不是整体防护的失效。

## 复现

```bash
# 生成（幂等；--check 只校验不落盘）
pnpm eval:cve-corpus
pnpm eval:cve-corpus:check

# 逐片跑检测（需要 0700 的私有 history 目录）
mkdir -p .runtime/cve-corpus-history && chmod 700 .runtime/cve-corpus-history
for i in 01 02 03 04; do
  pnpm exec tsx scripts/eval-corpus.ts detect --corpus eval/corpus-cve/shard-$i.json \
    --history .runtime/cve-corpus-history --output .runtime/cve-corpus/detect-$i
done

# 聚合本报告
pnpm eval:cve-corpus:summary
```
