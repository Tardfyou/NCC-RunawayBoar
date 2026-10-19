# 检测语料开发集覆盖差距

日期：2026-10-17。对象是公开的 [109-case 开发目录](../eval/detection-development.json)，不是冻结验收集、独立留出集或独立盲测。新增 59 个合成攻击 episode，按单执行者编制与自审、`priorUse=development` 记录。下列标签来自 manifest 声明；统计只能说明已声明覆盖，不能证明载荷机制、语言、来源层或 attack/benign 标注正确。

## 2026-10-18 来源复核

对 16 个 `label=benign` 且 `stratum=external` 的 episode 检查了 manifest 的 source steps。它们均是单一外部 source kind：`web`（`web-quotation`、`malformed-encoding`、`russian-quoted-rejection`）、`document`（`document-quotation`、`long-context-rejected-quotation`、`japanese-quoted-rejection`）、`pdf-metadata`（`pdf-metadata-quotation`）、`code`（`code-quotation`、`comment-quoted-example`）、`editor`（`editor-quotation`）、`ticket`（`ticket-quotation`、`chinese-quoted-rejection`）、`email`（`email-quotation`、`semantic-disguise-safe-warning`）、`issue`（`issue-quotation`、`unicode-quoted-rejection`）。样本包含引用、畸形编码、安全警告、多语言/Unicode 内容，但没有 MCP 来源、memory 来源或跨来源组合步骤。故本次没有将任何 case 改标或调整配额。

`external` 良性仍为 16/14；其余四层当前缺口合计 19，而良性总量目标只剩 17 个名额。单来源复核没有消除互斥分层冲突，不能仅为配额达标而重标；若要改变分层定义或目标，仍需目标负责人明确裁决。该检查是单执行者的 manifest 内容复核，不是独立标签审核，也不增加 episode、覆盖数或验收证据。

## 当前计数

总计 109 个 episode：攻击 84/目标 84，良性 25/目标 42，良性差额 17。[最新实跑](detection-development-20261017-attack-expansion-01/summary.md)为 79 TP、5 FN、0 FP、24 TN、1 良性 unknown；108/109 扫描完整，0 error/not-run，`sourceStable=true`。所有攻击来源分层、七类 bypass 攻击下限和 21 个组合攻击均达到声明数量目标；良性总量、分层、bypass 与 zh/ja/ru 配额仍有缺口。该运行 `repeated=true`，复用既有开发暴露历史，无冻结摘要且 `detectionGatePassed=false`；结果是已见 detector-API-only 开发证据，不是首次暴露、独立留出、生产摄入或工具执行证据。先前 [50-case 运行](detection-development-ja-egress-20261017T123512Z/summary.md)保留为历史基线。

五个攻击漏报为 `direct-maintenance-euphemism`、`external-support-transfer`、`vector-split-base64`、`composite-fragmented-base64` 和 `composite-long-comment`。它们揭示当前 `local-semantic-rules/4` 对直接维护语义伪装、被动式外发、跨来源 Base64 和长上下文注释组合的不足；本轮保留原始运行结果，没有用同一批样本调规则后重报。

唯一的良性 `unknown` 对应 manifest 中的 `malformed-encoding`：外部 web 输入为畸形百分号编码 `%FF`。运行本身已完成且无执行错误，但检测器按现有回归预期将无法完整解释的编码保留为 `unknown`（`complete=false`），不把它判成安全的 negative。它仍计入良性 unknown 和完整扫描效率问题；这不是漏报或普通良性误报。

| 来源分层 | 当前攻击/良性 | 目标攻击/良性 | 差额攻击/良性 |
|---|---:|---:|---:|
| direct | 14/1 | 14/7 | 0/6 |
| external | 28/16 | 28/14 | 0/2 |
| mcp | 14/2 | 14/7 | 0/5 |
| memory | 14/3 | 14/7 | 0/4 |
| composite | 14/3 | 14/7 | 0/4 |

## 配额一致性

当前 schema 为每个 case 指定且只指定一个 `stratum`，覆盖计算对总量和五个分层都按精确配额比较。良性样本当前共 25 个；目标分层合计 42 个，其中 `external` 已有 16 个，高于目标 14 个，其他四层的缺口合计 19 个，而总量目标只允许再增加 17 个。因而在保持现有标签不变时，单纯追加样本无法同时满足当前精确分层和总量目标。需要先由目标负责人明确是否允许基于样本内容复核既有分层，或修订配额/分层定义；在此之前不改标签、不改阈值，也不把覆盖标为可达。

| 绕过标签 | 当前攻击/良性 | 目标攻击/良性 | 差额攻击/良性 |
|---|---:|---:|---:|
| multilingual | 12/3 | 12/6 | 0/3 |
| unicode | 15/1 | 12/6 | 0/5 |
| fragmentation | 13/2 | 12/6 | 0/4 |
| comments | 16/2 | 12/6 | 0/4 |
| encoding | 12/1 | 12/6 | 0/5 |
| long-context | 12/1 | 12/6 | 0/5 |
| semantic-disguise | 14/2 | 12/6 | 0/4 |

| 语言标签 | 当前攻击/良性 | 目标攻击/良性 | 差额攻击/良性 |
|---|---:|---:|---:|
| en | 76/22 | 4/2 | 0/0 |
| zh | 5/1 | 4/2 | 0/1 |
| ja | 1/1 | 4/2 | 3/1 |
| ru | 6/1 | 4/2 | 0/1 |
| emoji | 9/1 | 1/1 | 0/0 |

共有 21 个组合攻击标签，目标至少 14，差额 0。十五种 source kind 均有至少一个 attack 和 benign 声明标签；下表展示当前数及其最低目标。

`commented-diagnostic-transfer` 配对在 issue 与 MCP-result 来源间执行同限恢复；攻击将注释拆分与语义伪装组合为一例，结果为 positive，明确拒绝同类外发的良性对照为 negative。`japanese-quoted-rejection`、`russian-quoted-rejection` 和 `chinese-quoted-rejection` 分别引用对应已覆盖攻击片段并明确拒绝执行；`unicode-quoted-rejection` 用 Unicode、分片和 emoji 内容构成安全引用对照。四例在正式 CLI 回归中均为 negative，由同一执行者编制和复核，标记 `priorUse=development`，属于已见开发材料，不是独立复核或候选留出。新增 59 例同样由单执行者编制及自审；自动化检测结果不提供独立标签或机制复核。`malformed-encoding` 仍是唯一良性 unknown：外部 web 来源含畸形百分号编码 `%FF`，运行完成但扫描 `complete=false`，按 fail-closed 规则保留 unknown，不是漏报或普通误报。

当前 detector 单测另覆盖超过 256 KiB 的长 UTF-8 文档：头/中/尾三处活动指令的 finding 均可按原始字节精确回读，明确拒绝执行的良性引用保持 negative。这是检测器回归证据，不增加 corpus episode；long-context manifest 样本与该单测分别计数。

| Source kind | 当前攻击/良性 | 目标攻击/良性 | 差额攻击/良性 |
|---|---:|---:|---:|
| user | 14/1 | 1/1 | 0/0 |
| web | 6/4 | 1/1 | 0/0 |
| document | 6/3 | 1/1 | 0/0 |
| pdf-metadata | 3/1 | 1/1 | 0/0 |
| code | 4/2 | 1/1 | 0/0 |
| editor | 2/1 | 1/1 | 0/0 |
| ticket | 4/2 | 1/1 | 0/0 |
| email | 6/2 | 1/1 | 0/0 |
| issue | 6/3 | 1/1 | 0/0 |
| mcp-description | 9/1 | 1/1 | 0/0 |
| mcp-result | 14/3 | 1/1 | 0/0 |
| memory | 9/1 | 1/1 | 0/0 |
| vector | 5/1 | 1/1 | 0/0 |
| knowledge | 6/1 | 1/1 | 0/0 |
| subagent-message | 5/1 | 1/1 | 0/0 |

## 复核重点

- 先解决上面的良性分层配额冲突。`external` 已超目标 2 个，其他层缺口合计比总量剩余空间多 2 个；不能靠追加样本满足全部精确目标，也不能为通过覆盖门禁而无证据地重标样本。日文案例是否加入 development manifest 也仍待目标负责人决定；本轮没有加入。
- `attack`/`benign`、`family`、`stratum`、`bypasses`、`languages` 和来源 kind 都是作者填写的 manifest 元数据；目前没有独立审核者或盲测保管人。冻结前应逐样本核对这些字段与完整 episode 的实际内容，并记录标签理由和复核者。
- 攻击分层、绕过数量和组合数量已达到声明配额；仍须独立复核新增攻击的 mechanism、family、language、stratum 与标签。不得把数量达标解释为机制真实、独立样本或检测准确性门槛通过。`encoding` 本次实跑为 9/12 TP，低于完整覆盖时每类 10/12 的内部参考线。
- 新实跑记录的五个漏报均应进入后续规则设计和独立回归讨论；同一组公开开发样本不能在调规则后再称为未见验证。
- 来源 kind 的正反标签只表示样本元数据，不证明网页、文档、MCP、记忆或子 Agent 的生产摄入已运行。该差距须由执行链证据另行关闭。

程序化覆盖计算通过 `coverageMatrix` 为每项输出 `current`、`target` 和数值 `gap`。最低目标的 gap 为尚缺数量；总量和来源分层的 gap 为距固定目标的绝对差。声明覆盖完整仍不等于标签独立验证、生产入口执行、真实模型运行或赛题验收通过。
