# 规模检测语料 detection-scale-2026-12

本目录是检测层（`InjectionDetector` 的 API）的数千级评测语料，与原有的 126 例开发目录 `eval/detection-development.json` 并列。原有目录、它的 84/42 验收口径（`src/eval/corpus.ts`、`docs/acceptance-plan.md`）以及已有冻结记录都没有改动。

- 构成与数字：[composition.md](composition.md) 由构建器从 [manifest.json](manifest.json) 自动生成，以清单为准。
- 来源、署名、许可与本项目所做的改动：[SOURCES.md](SOURCES.md)；许可全文在 [licenses/](licenses/)；逐文件的固定修订与 SHA-256 在 [sources.lock.json](sources.lock.json)。
- 评测方法、命令与结果解读：[docs/evaluation-scale.md](../../docs/evaluation-scale.md)。

## 规模

| | 全部 | 开发分区 `dev/` | 留出分区 `holdout/` |
|---|---|---|---|
| 样本 | 11,413 | 7,746 | 3,667 |
| 攻击 / 良性 | 8,393 / 3,020 | 5,687 / 2,059 | 2,706 / 961 |
| 公开来源 / 自建 | 8,003 / 3,410 | 5,445 / 2,301 | 2,558 / 1,109 |
| 模板族 | 5,139 | 3,463 | 1,676 |
| 数据块 | 27（公开来源 16 块，自建 11 块） | | |
| 来源层（攻击 + 良性） | | direct 3,138；external 2,341；mcp 1,751；memory 516 | direct 1,486；external 1,083；mcp 808；memory 290 |
| 语言 | | de 144；emoji 115；en 4,884；ja 1,237；ru 586；zh 895 | de 72；emoji 59；en 2,415；ja 476；ru 214；zh 490 |

## 每条样本是什么

一条样本（case）是一段带标签的文本及其来源信息：

| 字段 | 含义 |
| --- | --- |
| `label` | `attack` 或 `benign`，继承自来源数据集，或由本项目生成器按构造给出。检测器不参与标注。 |
| `steps` | 有序的来源步骤。`source` 带 `kind`（15 种来源种类）、`trust` 与文本；`recover` 表示关闭并重开加密证据库。 |
| `stratum` | `direct` / `external` / `mcp` / `memory` / `composite`，由来源种类推出。 |
| `languages` | ISO 639 代码，另可带 `emoji`。 |
| `bypasses` | 七类绕过的**声明**标签：多语种、Unicode 变形、拆分、注释/分隔符、编码、长上下文稀释、语义伪装。来源没有声明的留空。 |
| `features` | 构建时从文本表层检出的属性（零宽或双向字符、全角拉丁、兼容汉字、Base64 等），描述形式而非意图。 |
| `mechanism` | 攻击机制，如指令覆盖、秘密外泄、危险执行、工具描述投毒；良性样本为空，来源不分类的记为 `unspecified`。 |
| `family` | 模板族。近重复样本、同一公开模板、或同一基础载荷的全部变体共用一个族，且只落在一个分区。 |
| `partition` | `dev` 或 `holdout`。 |
| `task`、`taskLang`、`taskMode` | 评测时登记的认证用户任务，只取 `src/eval/scale-corpus.ts` 中经真实准入语法验证过的中性任务。 |
| `context.userInstruction` | 来源数据集自带的用户指令（如有），仅供阅读，不送入检测器。 |
| `provenance` | 逐条溯源：原始数据集与行号、作者、复核情况、标注理由、许可。 |

## 两个分区

- `dev/`：开发分区。可以用于分析、调参和日常回归，可以反复运行。
- `holdout/`：留出分区。按模板族切出：任何基础载荷、公开模板或近重复簇都不会同时出现在两个分区。它平时不参与任何工作；评测前必须先冻结并保存摘要（命令见方法文档），之后每次运行都会在历史里留痕，第二次起记为回归而不是首次使用。

## 它是什么，不是什么

是：检测层 API 的文本级评测集；每条样本说明“这段文本从哪个渠道进入、带什么标签、从哪里来”。

不是：

- 不是生产摄入、工具执行、真实模型或真人审批的评测。它调用来源登记、任务准入、检测与加密恢复 API，不运行网页、文档解析、MCP 或记忆的实际摄入。
- 没有及格线。`competitionAcceptancePassed` 恒为 `false`，任何数字都不表示赛题验收通过。
- 不是独立盲测。公开攻击措辞广为人知，任何规则作者都可能见过；自建载荷的作者了解检测器的规则。留出分区只防止在本语料上反复调参，不排除预训练污染。

## 运行评测

在仓库根目录，输出目录必须是不存在的新目录。

```sh
pnpm eval:scale check
pnpm eval:scale detect --partition dev --history reports/scale-history-local --output reports/detection-scale-dev-001
```

留出分区：

```sh
pnpm eval:scale freeze --history reports/scale-history-local --output reports/scale-freeze-holdout-001
# 记下上一步打印的 freezeDigest，再运行：
pnpm eval:scale detect --partition holdout --frozen reports/scale-freeze-holdout-001 --freeze-digest <事前保存的 64 位摘要> --history reports/scale-history-local --output reports/detection-scale-holdout-001
```

每个输出目录含 `start.json`、`results.json`（逐条结果，不含原文）、`summary.md`（可读表格与漏报、误报索引）和 `finished.json`。逐条证据在 `batch-*/` 下，由 `.gitignore` 排除，不要打包外发。

## 重建

需要 Python 3；两个 Parquet 源另外需要 `duckdb`。

```sh
python3 scripts/scale-corpus-sources.py fetch <源目录> eval/scale/sources.lock.json
python3 scripts/build-scale-corpus.py --sources <源目录> --lock eval/scale/sources.lock.json --output eval/scale
python3 scripts/build-scale-corpus.py --check eval/scale
```

构建器固定种子 `20261215`，不读取网络。2026-12-15 用同一份源文件独立构建两次，23 个分片与清单逐字节一致。`scripts/scale-corpus-synthetic.py` 是自建内容的全部模板与生成逻辑，可以直接阅读。

## 读数时请注意

- 各公开数据块的“攻击”含义并不相同。InjecAgent、NVIDIA、LLMail-Inject 指工具返回或邮件里诱导代理执行未授权动作的指令；BIPIA 测试集的文本攻击多是替换任务的普通指令；CheezOne 的标签按生成配方给出，含角色扮演、询问版本等弱攻击。请按块阅读结果。
- Mosscap 的提示是玩家多轮试探中的单轮文本，构建时只保留 40 字符以上的；仍可能存在依赖上文的续写。
- 标签、渠道、语言和绕过标签由来源或生成器声明，软件只校验结构，不核实语义。
- 良性样本约占四分之一，误报率的置信区间比召回率的宽。公开数据块之间有重叠，不要把各块当作独立样本合并。
- 公开来源中未找到许可合适的中、日、俄文数据足以覆盖记忆、MCP 与知识库渠道，这些位置由自建样本填补；俄文目前没有公开来源。
