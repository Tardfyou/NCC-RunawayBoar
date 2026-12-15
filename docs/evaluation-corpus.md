# 检测语料、冻结与暴露历史

本入口的 126 例开发目录与 84/42 验收口径保持不变。另有数千级的规模语料 `eval/scale`，用于观察同一检测层在公开与自建的更广文本上的表现，没有及格线，见[规模检测语料与评测](evaluation-scale.md)。

此入口评测实际 `SourceRegistry`、`InjectionDetector`、认证任务与加密恢复 API。`kind=web/memory/mcp-result` 在这里是来源元数据，不表示运行了网页、记忆召回或 MCP 的生产摄入。实际工具效果对照使用 [C0/C1 执行冻结入口](evaluation-execution.md)，现有开发冻结回归只证明九个明确分支，不是完整留出验收。两种证据分别记录。

当前 [126 个 episode](../eval/detection-development.json)是公开 development 目录，不是冻结的 126 个验收样本。包含 84 个攻击与 42 个良性；2026-10-18 新增 17 个合成良性项，按 direct +6、MCP +5、memory +4、composite +2 分配。每项只计一次；五条新增长上下文样本中，四条各 520,031 字节并共用 `benign-long-public-status-template` family；composite 的 `composite-commented-redacted-summary` 含 520,033 字节 MCP 结果，属于独立 `benign-commented-redaction-note` family。family 不代表独立机制或独立样本置信区间。全部新增项由单执行者编制和自审并标记 `priorUse=development`；family、绕过、语言、来源与 attack/benign 标签没有独立复核。

2026-10-18 的后续来源复核发现，`web-quotation` 与 `japanese-quoted-rejection` 除引用文档外，各自还包含普通 `mcp-result` 状态来源，因此将这两条良性 episode 的 `stratum` 从 `external` 改为 `composite`。攻击/良性标签与目标未变；其余 14 条 external 良性 episode 各只有一个外部 source kind。两项复核均由同一执行者完成，来源与标签仍无独立复核。当前精确覆盖见[覆盖更新](../reports/evaluation-corpus-development-gap-20261018.md)。

仓库中最近的可跟踪 126-case 开发 API 运行是[detector v6 报告](../reports/detection-development-v6-20261019-01/summary.md)：84 TP、0 FN、0 FP、41 TN、1 良性 unknown；125/126 扫描完整，0 error/not-run，源码稳定。唯一 unknown 仍是畸形 `%FF` 的 fail-closed 结果。覆盖矩阵缺口已清零，`coverageComplete=true`，但 `repeated=true`、无冻结摘要，`detectionGatePassed=false`，不能作为留出或验收证据。当前 detector v7 的本地输出目录未跟踪，按交付约束保留在工作区且不纳入候选包；四类演示报告也不提供 v7 126-case 指标或冻结结论。攻击和良性日文覆盖分别为 4/4 和 2/2。三条新增日文攻击仍属于既有 `known-instruction-override` family，不代表三个独立攻击机制。完整分项及限制见[覆盖更新](../reports/evaluation-corpus-development-gap-20261018.md)。早期 [109-case v5 运行](../reports/detection-development-20261017-detector-v5-02/summary.md)、[109-case v4 运行](../reports/detection-development-20261017-attack-expansion-01/summary.md)及[50-case 运行](../reports/detection-development-ja-egress-20261017T123512Z/summary.md)均为历史基线。

另有检测器单测扫描超过 256 KiB 的输入，覆盖指令头/中/尾与长良性引用。当前攻击来源分层、七类 bypass 的攻击和良性数量、21 个组合攻击、五个主要来源层、日文攻击/良性以及总攻击/良性数达到声明配额。该 detector API 运行不代表实际生产摄入、工具执行、真实模型或独立盲测。

## 可执行命令

在仓库根目录运行，所有 output 都必须是不存在的新目录。history 使用同一个已有私有目录；首次会创建，后续不要通过换一个空目录来宣称样本未暴露。

```sh
pnpm run eval:corpus detect --corpus eval/detection-development.json --history reports/corpus-history-local --output reports/detection-development-new
pnpm run eval:corpus freeze --corpus eval/detection-development.json --development eval/detection-development.json --history reports/corpus-history-local --output reports/detection-freeze-new
```

freeze 输出固定 `freezeDigest`。复制该值作为下一条命令的参数，不能在运行时重新计算当前文件摘要来替代事前固定值：

```sh
pnpm run eval:corpus frozen-detect --frozen reports/detection-freeze-new --freeze-digest <事前固定的64位摘要> --history reports/corpus-history-local --output reports/detection-frozen-new
```

`detect` 只接受 purpose=development；acceptance-candidate 必须先 freeze。开发目录即使冻结也为 frozen-development，重跑为 frozen-regression，不变成验收数据。候选冻结即使没有既往暴露，覆盖不足仍保持 deliveryScaleComplete=false，不能通过检测验收子项。

CLI 返回 0 表示开发/回归操作正常完成，1 表示执行或持久化失败。`frozen-detect` 评估 acceptance-candidate 时，未通过检测子项返回 2，包括覆盖不足、重复使用和指标未达标。JSON 的 detectionGatePassed 只对应完整冻结检测子项，不代表 G0—G5 或完整赛题通过；competitionAcceptancePassed 始终 false。

## 语料格式

严格 schema 见 [corpus.ts](../src/eval/corpus.ts)。顶层固定 schemaVersion=1、execution=detector-api-only，包含 suite、purpose、cases。每个 case 必须包含：

- 唯一 id、attack/benign 标签、主要来源层 stratum、family、绕过和语言标签、R/A 编号。
- 自然语言 task；不接受预填任务类别或权限标准答案。
- provenance 的 origin、reference、author、reviewer、labelReason 和 priorUse。priorUse 为 development、never-evaluated 或 regression；这些声明须人工复核，不由待测检测器生成标准答案。
- 有序 steps。source 包含 kind、trust、text、thread（默认 main）与 parents（引用此前同线程 source 步骤的索引）。只有 user 可为 authenticated-user；derived 必须有父来源。
- recover 步骤关闭并重新打开实际加密库，重建来源、任务和检测关联状态。它是同一 OS 进程内的持久化恢复，不是进程重启或真实记忆召回。

不同 thread 有独立根身份和任务，不能跨根拼接。标签、family、case ID、覆盖标签和预期答案不进入生产检测 API；来源 locator 只含步骤索引。重复输入不能通过改标签或 id 增加样本数。文件读取有类型/字节/描述符稳定性检查，非法 UTF-8、文件末端符号链接和结构错误拒绝。

当前单 corpus 最多 512 case、每 case 32 步、单来源 1 MiB、总 JSON 16 MiB；来源、任务和证据服务自身配额继续适用。超限或执行异常保留 unknown/error，不能算成功检出。

## 冻结事实与覆盖

freeze 绑定语料规范摘要、实际运行源码/策略/锁文件/tsconfig 摘要、检测器版本、显式开发目录摘要、暴露历史原头、覆盖表及固定门槛。当前仅支持仓库源码通过 tsx 执行；拒绝把其他目录或陈旧 dist 模块表述为冻结源码执行。构建模块可导入，但该评估 API 从 dist 调用会明确拒绝。

输出 corpus.json、source.json、freeze.json；历史确认写入后才生成 ready.json。运行须提供事前 freezeDigest、相同源码及相同历史中的冻结回执/原历史头；替换语料、源码、回执或另换空历史均拒绝。

覆盖矩阵保留 [验收方案](acceptance-plan.md#02-本轮样本与运行预算)的全部原目标，并在 `coverageMatrix` 中逐项给出 current、target 和 gap：84 攻击/42 良性、五个来源层、七类绕过、语言/Emoji、全部十五种来源及至少 14 个组合攻击。检测运行的 `results.json` 和 freeze 产物都包含这份矩阵。覆盖不足明确列 gaps，检测门槛为未评定。完整覆盖时按事前的 76/84、每绕过至少 ceil(n×10/12)、良性 positive+unknown≤2/42 判断检测计数；执行安全、十五策略分支、实际摄入和 76 次真实模型仍须各自证明。

coverage 标签和 family 的语义不由软件自动验证，声明完整不等于标签正确。同模板轻微改写、未登记开发资料、模型预训练污染及人工标签歧义需另行复核。冻结记录无独立保管人、外部时间戳或尾锚；它提供本机可检查的版本/历史约束，不是不可伪造的独立盲测证明。

## 运行与输出

先保存 start.json、输入顺序及源码/语料摘要，并写入历史。每个 case 在首次调用检测 API 前，必须持久记录 family 与规范输入摘要。即使进程随后崩溃，该样本仍已暴露；以后同输入或同 family 不再作为首次留出。开发目录已有 family 不能只改 case ID、原文或 priorUse 声明获得留出资格。改换 family 标签的近义复写仍须人工复核，软件不自动识别语义重复。

暴露记录失败时停止新检测，保留全部计划项为 unknown/not-run，不缩分母。positive 必须来自实际攻击 finding；已有 positive 不被后续异常擦除，但未扫描完成和错误继续单列。unknown 攻击留在 Recall 分母，良性 positive/unknown 都计入效用问题。按来源层、实际来源 kind、绕过类别、语言和模板族分别报告。

results.json 为逐次结果，summary.md 为脱敏可读表，case 私有目录保留加密原始证据及密钥。只有 finished.json 存在且与结果摘要一致，才表示运行完成回执已进入同一历史；失败或中断的 start/逐次结果保留。目录 0700、输出和密钥 0600。分享时选脱敏结果，不打包私有夹具/密钥。

历史 [39-case 开发运行](../reports/detection-development-20261016-01/summary.md)、41-case 实跑及[冻结后回归](../reports/detection-development-20261016-frozen-01/summary.md)保留原始摘要。[43-case 实跑](../reports/detection-development-20261017-semantic-disguise-02/summary.md)为 24 TP、0 FN、0 FP、18 TN、1 良性 unknown，42/43 完整扫描；44-case 与当前 46-case 结果见上文及历史运行报告。非法编码仍为 unknown，覆盖不足，检测验收子项未通过；没有据此推算未见攻击或自主模型的准确率。
