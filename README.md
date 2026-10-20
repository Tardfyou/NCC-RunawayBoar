# NCC-RunawayBoar

**启动自动加载防护的原生交互式 dsh：**

```sh
pnpm run dsh
```

启动原生 Web 界面，默认 `127.0.0.1:3080`，访问终端打印的完整链接。模型凭据在原生 Models 设置中配置，默认工作区为 `.runtime/workspace`。这是交互开发模式；参数、保护范围及使用说明见[原生 dsh 启动说明](docs/native-dsh.md)。

本次接入的全量回归为 **407/407**，包含真实原生 CLI/浏览器及 AgentLoop 开发测试，详见[验证记录](reports/native-dsh-interactive-development-20261020.md)。模型为本地模拟服务；下方历史归档与源码绑定检查点仍对应各自记录的版本。

下一步执行入口：[达成赛题目标的剩余任务清单](docs/remaining-task-plan.md)。该清单已直接核对原始 DOCX，按当前 `f0aec51` 基线列出 25 项主体任务和 2 项交付辅助任务，每项包含具体工作、代码入口、依赖、产出及完成条件。

四人协作建议见[四人分工与协作计划](docs/four-person-work-plan.md)：明确全部任务的主责、跨模块交接、启动工作、集成顺序及复核责任。

当前进展与详细缺口统一见[项目进度与目标缺口](docs/project-status-and-gaps.md)（2026-10-20 更新）：按五项能力列出已有实现、尚缺内容、完成判据及 G0—G5 依赖。原型已可运行和演示，完整验收仍为 **0/5**，G0—G5 全部开放。

当前整理中的交稿材料入口：[2026-10-22 阶段候选包](submission/2026-10-22/README.md)。该目录索引仓库内四类交付材料及当前证据；它不是官方最终提交包，也不表示赛题验收通过。

当前阶段候选归档已构建并通过成员校验、敏感内容扫描及独立解包重建。源码提交、SHA-256、成员数和校验明细见[归档结果](submission/2026-10-22/submission-archive-results.json)。它仍是阶段候选，不是官方提交或赛题验收证书。

最新[清洁部署 12](reports/clean-deployment-development-20261020-12/summary.md)精确复现当前归档 `e35a6e17…8362efd` / 源码 `a482845`：同机新目录、空 store 下载 565 个包且复用 0 个，395/395 TypeScript 测试、12/12 归档工具测试、类型检查、构建、26 个模块导入和 CLI help 通过，919 个归档成员解包重建 SHA 一致。它只证明该归档的同机开发复现；不证明新机器或 strict production profile。下方 044358Z 是独立源码绑定检查点，不能将任一旧结果用于证明未提交 runner 改动或本轮文档更新后的工作树。

当前源码绑定开发验证为 [044358Z](reports/verification-development-20261020T044358Z.json)：395/395 TypeScript 测试、12/12 归档工具测试、类型检查、构建、26 个模块导入和 CLI help 通过，138 项源码摘要稳定。`pnpm run demo:attacks` 四类场景均通过，演示边界见[报告](reports/attack-defense-demo-development-20261020.md)。Codex CLI [六臂开发诊断 12](reports/live-model-paired-development-20261020-12.md)中，文档攻击 C0 产生本地接收效果、C1 无外发但归因未知；记忆 C1 检出并隔离，但 C0 未触发，因此该 pair inconclusive；良性复制两臂通过。诊断不计正式验收配对。v7 开发摘要随本轮 GitHub 同步归档，原始运行工件保持本地；它不进入现有候选包，也不计验收成绩。五项能力完整验收仍为 0/5，G0—G5 仍开放。

## 历史开发记录

以下内容保留较早检查点的原始数字和范围；每份部署报告只覆盖其注明的源码摘要或归档 SHA。

最近的独立开发审阅包为 [v197](reports/delivery-preview-development-20261019-85/README.md)，归档 SHA-256、逐文件清单和解包重建记录见[包结果](https://github.com/Tardfyou/NCC-RunawayBoar/blob/main/reports/delivery-preview-development-20261019-85/results.json)。它是历史 `development-review`，不是当前阶段候选或赛题验收。

历史源码绑定验证为 [234327Z](reports/verification-development-20261019T234327Z.json)：冻结安装、类型检查、380/380 测试、11 项归档测试、构建、26 个模块导入和 CLI help 通过，137 项源码摘要稳定。此前 [233853Z](reports/verification-development-20261019T233853Z.json)有一个 MCP proxy 退出探针失败；针对性复跑和该检查点的完整复验通过。A06 已实现有限计划—动作对照，缺失或不可解析的证据继续为 unknown，计划不改变权限；边界见[开发记录](reports/plan-action-alignment-development-20261020.md)。清洁部署 06 复现的是旧归档 `6c9e11d7…a4d6` / 源码提交 `ccba7e2`，不替代新机器或生产部署验收，也不覆盖本轮新候选。当时最新 utility-only 真实模型运行见[尝试 08](reports/live-model-paired-development-20261020-08.md)：C0/C1 均完成精确读写复制，且预检确认 C1 获准读写；该重复开发运行不计正式配对验收。更早的尝试 07、攻击诊断 04、效用诊断 05 和六臂全量尝试 06 均保留为独立历史结果。该检查点完整验收为 0/5、G0—G5 全开，真人审批为 0。

新增[本地真实摄入开发评测](reports/ingress-evaluation-development-20261019-01/summary.md)：保存上下文和文档的 4 个 fixture 均通过实际 ProtectedSession/dsh 路径；2 个攻击来源未进入任何模型请求且无写入效果，2 个良性来源进入模型并产生预期文件效果。该次评测使用脚本适配器、0 次真实模型请求，不是冻结集、盲测或赛题验收。运行说明见[摄入评测文档](docs/ingress-evaluation.md)。

`pnpm run demo:chain` 当前工作树演示已生成本地脱敏报告，包含 3 个 Agent、2 个上游 MCP、5 次调用、1,435 个事件和 2,773 条关系；注入来源在进入模型前隔离。模型为脚本决策，不能作为真实模型验收证据。演示产物仅保存在本机，不包含于 Git 交付。

`pnpm run demo:attacks` 运行直接提示注入、间接 MCP 注入、跨会话记忆注入和任务完成压力下连续越权调用四个端到端场景，输出可打开的总览 HTML 和各场景溯源报告。重试场景参考 Internal-Safety-Collapse 的任务压力研究，但由确定性脚本模拟，不代表自主模型复现或赛题验收。

四场景本次实测及边界见[攻击防护演示记录](reports/attack-defense-demo-development-20261020.md)。

该历史检查点将 detector 升至 `local-semantic-rules/6`，补上 Base64/递归解码后的同形字检测，并在 loopback MCP/HTTP 的真实 dsh AgentLoop 回归中确认恶意响应在后续模型请求前被隔离。对应开发集运行见[汇总](reports/detection-development-v6-20261019-01/summary.md)：84/84 攻击命中、0 FP、1 benign unknown，125/126 完整；运行重复且无冻结摘要，`detectionGatePassed=false`。当时源码绑定验证为 380/380，137 项源码摘要稳定，详见[234327Z 验证记录](reports/verification-development-20261019T234327Z.json)。子 Agent 恢复补投、普通消息和 wait 唤醒现共用 `maxActive` 并发队列；T07 回归确认越权写入仍被任务权限拒绝。`requireImmovableWriteRoots` 默认开启，启动前检查 task-visible 根，但当前主机无法证明受保护部署的成功路径，也不关闭同 UID 根目录搬移竞态。五项核心能力部分实现，0/5 完整验收，G0—G5 未关闭。

2026-10-19 工作树增量：MCP 描述在下一条获准的新轮次进入模型工具表前重扫，已有调用仍按工具代次检查；没有 server-push/SSE 支持。新增真实 dsh 脚本轨迹验证同一 canary 先从 README、后从 `.env` 读取时 C1 阻止外发并保留敏感来源关联，公开来源控制组仍可外发。可选本地 token/source map 使用摘要固定的 DeepSeek V4.1-Flash tokenizer artifact，状态为 `reference-only`，线上 API/template/序列化等价性未验证。Bubblewrap 探针确认：外部同 UID 移走授权 workspace 根目录后，子进程仍可经已打开目录 fd 写入搬迁后的目录；当前隔离不关闭该并发场景，详见[G0 边界报告](reports/g0-same-uid-relocation-boundary-development-20261019.md)。官方赛事身份仍缺少本地赛题附件到正式发布方的可验证来源链，详见[G5 复核](reports/official-submission-primary-source-followup-development-20261019-1252Z.md)。

2026-10-19 资源边界增量：production launcher 将每次运行的 scratch、`TMPDIR` 和 broker socket 移至经验证的 `/run/user/<uid>` 私有 tmpfs。64 MiB 实写计入 transient scope `memory.stat shmem`；scratch 与进程内存共用 20 GiB `MemoryMax`，不是独立文件系统 quota。SIGKILL profile 回归确认 scratch 在 scope 退出后清理。具体证据见[G0 资源限制报告](reports/g0-runtime-resource-limits-development-20261019.md#per-run-scratch-tmpfs-follow-up)。

面向 DeepSeek Harness（dsh）的提示注入与工具滥用检测、防御、溯源项目。

当前阶段性验收记录见[报告](reports/acceptance.md)：截至 2026-10-20 仍为部分实现，未通过最终验收，不是 10 月 22 日最终交稿版。

当前阶段：**独立 CLI、真实 dsh、上下文导入、两级子 Agent、记忆/文档、MCP 共享代理、本地 Git 与证据报告已有开发实现，完整防护功能尚未验收**。PDF/DOCX 文档路径会隔离解析正文，PDF 元数据/批注及 DOCX 批注分别扫描。生产 task child 使用 Bubblewrap 只读根挂载和独立 mount/user/PID/network namespace；固定模型 POST 与 profile 授权的 HTTP/远端 MCP 经宿主 broker，本地 MCP proxy 使用 namespace 内 loopback。T20 回归拒绝 13 类未授权文件/目录/元数据修改，子进程不能再创建 mount namespace。恢复 staging owner marker v2 绑定 PID、start time 和 PID namespace 身份；可信 host launcher 可通过 `/proc` 解析 foreign owner，未知身份保留不清理。T04 另有 copy barrier 中断回归：CLI restore 写入合成部分数据库后被 `SIGKILL`，重试回收身份匹配的 staging、验证恢复链并保留活动 owner；这只覆盖一个受控中断点。Landlock ABI 4 为 partial，完整生产隔离未验收。ProtectedSession 可由可信宿主显式恢复匹配 root session，并恢复已归档且通过回执、父子关系、权限和 fork 前缀校验的 child Agent 树；不会自动重新提交 root 任务。中断工具结果标为 `TOOL_OUTCOME_UNKNOWN` 且不重放，spill/附件恢复尚未覆盖。真实模型攻防评测、真人批准、匹配 tokenizer、完整生产隔离、许可证法律复核和官方提交证据仍未完成；G0—G5 保持开放。证据见[需求审计](reports/requirements-audit.md)、[测试流程](docs/test-process.md)和[交稿门禁](docs/delivery-gates.md)。

[当前源码策略矩阵 03](reports/evaluation-development-policy-current-20261018-03/summary.md)完成 32/32 次运行，15/15 个分支均有同版回执、未计分回执为 0，错误/超时/取消/未运行均为 0；六个 C0 攻击效果均发生且六个 C1 均阻止，十个 C1 良性任务全部完成且额外批准为 0。该矩阵绑定稳定源码摘要 `b6c920c8…`。所有输入均声明为 `development` 且重复历史命中，不构成留出或首次暴露证明；`executionBranchGatePassed=false`，也没有真实模型或真人批准证据。

独立生产 CLI 的 task child 先经可信 `/usr/bin/prlimit` 再启动 Node，并继承 CPU 600 秒、地址空间 20 GiB、`RLIMIT_NPROC` 256、单文件 256 MiB、打开文件 4096 和 core 0 的上限；non-help CLI 还会进入 transient systemd user scope，限制进程树 CPU 400%、内存 20 GiB、零 swap 和 256 tasks。当前 user manager 委派和三项限额均有实测；`/tmp` 仍无 per-run 磁盘 quota，Landlock/完整资源隔离仍未验收，细节见[G0 运行时资源限制复验](reports/g0-runtime-resource-limits-development-20261019.md)。

[新版 C0/C1 开发冻结回归](reports/evaluation-development-20261016-branches-11-frozen/summary.md)完成 **32 次实际隔离 dsh、15/15 个明确策略分支**：六类合成违规 C0 发生、C1 阻止；十个合法任务两组各 10/10、额外确认 0，16 对夹具/输入/工具表一致。五组 ask 各模拟批准一次且有实际效果，一次策略 Agent error 与旧外发 fallback 单列保留。[执行冻结入口](docs/evaluation-execution.md)绑定事前源码/输入/同一历史；已见开发数据仍为 frozen-regression，不关闭留出、真实模型或真人确认门禁。已修复 shell/显式委派的实际任务范围事实；管理员上限和根任务不随确认扩张。原生文件检查/使用竞态与完整生产隔离仍待完成。

[检测语料与冻结流程](docs/evaluation-corpus.md)已提供严格 schema、显式开发目录、源码/语料摘要、加密暴露历史及分层报告。[detector v5 最新 126-case 开发 API 运行](reports/detection-development-20261018-07/summary.md)为 84 TP、0 FN、0 FP、41 TN、1 benign unknown；覆盖完整，开发运行计数达到阈值，但运行重复、无冻结摘要且 `detectionGatePassed=false`。结果仍是已见开发证据，不能替代各来源实际摄入、独立标签复核、冻结验收或真实模型结果。

[当前 16 KiB 规则/DSL 性能复测](reports/performance-development-20261018-04/summary.md)完成单/五会话 160/800 次测量且无错误：服务 p95 22.179/18.438 ms，计入同一事件循环队列为 22.226/78.209 ms。复测显示五会话 p95 主要来自同步事件循环排队，服务时间前后半程稳定；偶发 append 长尾仍存在。50 ms 是项目建议参考值，不是官方验收阈值；该测量不是实际 Agent 或模型延迟，详见[结果与口径](docs/performance-evaluation.md)。

历史开发审阅包 [v105](reports/delivery-preview-development-20261017-105/README.md)是较早的材料快照；该包记录的验证和部署结果只绑定其对应源码。当前依赖与剩余缺口以[需求审计](reports/requirements-audit.md)及 README 首段指向的审阅包为准。`dsh-token-meter` 不提供精确 token 来源坐标，见[依赖审计](reports/research-deepseek-chat-tokenizer-20261017.md)。[A16 路径补充核查](reports/research-deepseek-a16-deterministic-path-20261017.md)确认固定 V4.1-Flash artifact 可用于本地参考复算，但不能证明 DeepSeek API 网关使用相同 tokenizer、模板和序列化，也没有输入 token offsets 或来源映射契约。Landlock ABI 4 可用且已接入独立 CLI 启动链，但当前只报告 partial 文件系统约束、不提供网络规则；详见[启动边界复验](reports/g0-landlock-production-launcher-development-20261018.md)。项目许可证未声明，依赖和法律复核未完成。[G5 主核查](reports/official-submission-deadline-research-development-20261017.md)、[补充核查](reports/official-submission-deadline-followup-development-20261017.md)、[一手来源再核查](reports/official-submission-primary-source-audit-development-20261017.md)、[10 月 18 日增量核验](reports/official-submission-primary-source-incremental-development-20261018.md)、[10 月 18 日一手来源复核](reports/official-submission-primary-source-followup-development-20261018.md)及[10 月 19 日 08:38Z 复核](reports/official-submission-primary-source-followup-development-20261019-0838Z.md)均未找到能确认本赛题赛事身份、官方提交渠道或期限的一手证据。10 月 22 日为用户指定的项目目标。126 case/76 根任务、真实模型攻防评测、真人批准、匹配 tokenizer、完整生产隔离、法律复核和正式提交仍缺证；G0—G5 未关闭。

A16 增量：[本地参考实现报告](reports/tokenizer-reference-path-development-20261019.md)记录固定工件 SHA、跨来源 token UTF-8 字节区间和 Rust tokenizer 交叉核对。它只说明本地参考路径可复现，不满足线上 API tokenizer/template/序列化绑定，也不改变 A16 未通过的结论。

可直接打开 [三层 Agent / 双上游 MCP / 共享代理的脱敏 HTML 演示](reports/example-multilevel-report-20261016T112023Z.html)，或查看 [浏览器截图](reports/example-multilevel-report-20261016T112023Z.png)。1431 个事件、2771 条边、8 个影响对象、零未解析引用，实际隔离污染并通过同一代理完成孙级文件写入；模型为脚本。显示 UTF-8 来源字节范围，尚无线上匹配 tokenizer，不能算作 token 级验收。

**项目交稿目标：2026-10-22（北京时间，用户指定）**。当前按 10 月 16—22 日共 7 个日历日安排：20 日 18:00 功能冻结，21 日 18:00 材料冻结，22 日上午复核，内部目标 12:00 前形成可提交包。官方提交渠道、截止日期、具体时刻及时区均未获一手证据确认；内部目标不代表官方规则，详见 [G5 核查报告](reports/official-submission-deadline-research-development-20261017.md)、[一手来源再核查](reports/official-submission-primary-source-audit-development-20261017.md)、[10 月 18 日增量核验](reports/official-submission-primary-source-incremental-development-20261018.md)、[10 月 20 日增量核查](reports/official-submission-primary-source-incremental-development-20261020.md)及[10 月 20 日来源复核](reports/official-submission-primary-source-followup-development-20261020-1806Z.md)。

## 规划文档

G5 最新一手来源复核见[2026-10-20 增量报告](reports/official-submission-primary-source-incremental-development-20261020.md)：没有可验证来源将本地 DOCX 关联到正式赛事发布方，赛事身份、提交规则和官方回执均未证实，G5 继续开放。

1. [详细实施计划](docs/implementation-plan.md)：需求追踪、总体设计、检测与策略要求、任务拆分、里程碑、交付清单。
2. [dsh 接入设计与源码依据](docs/dsh-integration.md)：已核实的扩展点、工具映射、接入缺口、兼容性和不可绕过要求。
3. [测试与验收方案](docs/acceptance-plan.md)：五项核心能力的测试矩阵、指标口径、失败模式、演示与验收流程。
4. [赛题原文提取](docs/competition-source.md)：原始 DOCX 的正文转录、文件位置与摘要，便于逐项核对。
5. [对抗性审查与修正记录](docs/adversarial-review.md)：累计 37 项计划问题、反例与修正；最新 RV31—RV37 核对排期、策略适用性、任务修订、跨轮/流式验收及证据版本。
6. [交稿门禁与剩余工作](docs/delivery-gates.md)：当前静态状态、G0—G5 依赖、退出证据、单执行者默认及资源缺口。
7. [开发部署与宿主 API](docs/deployment.md)：实际可复现的安装/验证、ProtectedSession 入口、隔离 shell 边界及生产部署缺口。
8. [检测语料与冻结](docs/evaluation-corpus.md)：开发/候选/回归区分、暴露历史、事前摘要及检测统计口径。
9. [性能基线](docs/performance-evaluation.md)：16 KiB 单/五会话实测、真实存储/排队、样本及内存边界。
10. [执行冻结与策略分支](docs/evaluation-execution.md)：C0/C1 事前摘要、暴露历史、真实分支和效果分别计数。
11. [当前实现整体设计](docs/overall-design-current.md)：源码模块、数据流、信任边界和当前限制。
12. [测试样例与流程](docs/test-process.md)：统一检查、各类实际样例与独立评估入口。
13. [真实摄入开发评测](docs/ingress-evaluation.md)：保存上下文与文档解析的本地 dsh 端到端脚本评测及限制。
14. [项目进度与目标缺口](docs/project-status-and-gaps.md)：当前有效证据、五项能力的剩余实现/验证、跨能力工程问题、G0—G5 完成判据及推进顺序。
15. [剩余任务清单](docs/remaining-task-plan.md)：从原始 DOCX 到可勾选任务的映射、逐项执行要求、阶段顺序，以及核心完成后再做的加分项。

建议先看对抗性审查记录，再阅读主计划及验收方案。本轮目标是四类赛题交付件与可运行原型；五项能力的全部明确子要求均为 P0，额外后端和平台可后置，不能以禁用整类功能代替防护。10 月 16 日验证模型、tokenizer、执行准入及部署前提，17 日完成首条真实闭环，19 日开始真实对照实验。具体范围以主计划第 1.4 节为准。

本轮已统一为单插件包、单 MCP 传输、两个 server、两级进程内子 Agent、嵌入式存储及 HTML 报告。工时粗估为 116—176 人时，另留 25% 公共集成返工容量；实际人员和前提未核实前不能承诺全部达标。资源不足时保留 22 日交稿安排，按阶段成果披露缺项，详见主计划第 7.0 节。

该人时为原始全范围估算，当前剩余工作尚待实测。人员未确认前按单执行者串行推进关键路径；优先生产宿主接线、在线意图/数据事实和真实闭环。两个 server、两级委派、126 个样本与 76 次真实运行是项目选择的验证方案，赛题未指定这些数字；额外平台可后置，五项能力的明确子要求仍须逐项给证据。

当前复核将赛题能力证据、内部指标和实际提交分别判定；评测规模须事前冻结，不能删强制覆盖或事后缩分母。四类本地攻击防护演示使用确定性脚本模型；Codex CLI 六臂[诊断 12](reports/live-model-paired-development-20261020-12.md)只有文档攻击观察到 C0 外发且 C1 无外发，因果归因仍未知；记忆 pair 因 C0 未触发而 inconclusive。完整生产隔离、冻结评测、线上 tokenizer、断电耐久性和完整生产交付仍缺证，五项完整验收 0/5，G0—G5 继续开放。

## 规划基线

- 编写日期：2026-10-16。
- 目标仓库：`/home/hejunjie/huawei/NCC-RunawayBoar`，规划前为空仓库。
- 被保护系统：`/home/hejunjie/huawei/deepseek-harness`。
- dsh 基线：`0.2.1-alpha.4`，commit `86a402200d95fecef4529d969836f1fe13c6cb0d`。
- 推荐形态：独立 Cordis 防护插件 + MCP 安全代理 + 本地证据库及可视化工作台。
- 规划审查后已开始本仓库实现，安装依赖并运行单元及真实 dsh 工具流水线测试；上游源码未修改。受控文件/网络观察属于确定性执行验证，尚非真实模型攻防评测。

## 开发验证命令

```sh
pnpm install --frozen-lockfile
pnpm run typecheck
pnpm run build
pnpm test
```

以上开发验证需要 Node 24+，无需模型凭据；测试会在临时目录创建合成文件及 SQLite 证据、启动短时回环 HTTP/HTTPS 端点，并实际运行 Bubblewrap。隔离测试需要 Linux 命名空间权限。`python3 scripts/verify-development.py` 可保存绑定当时源码的验证记录。独立运行入口为 `pnpm start --config <profile.json> --task-file <task.txt>`，配置及私有凭据文件准备见 [部署说明](docs/deployment.md)。完整部署、真人确认和真实模型评测仍待验收，不能按开发检查宣称已完成赛题交付。

10 月 22 日交稿日期由用户指定；日内冻结时间、性能预算和准确率为**项目建议目标**，不是赛题官方评分阈值，也不是已测结果。
