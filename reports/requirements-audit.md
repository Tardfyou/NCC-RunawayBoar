# 当前需求与证据审计

## 当前检查点：2026-10-20 目标缺口与证据归属整理

完整状态及逐项完成判据见[项目进度与目标缺口](../docs/project-status-and-gaps.md)。五项能力均部分实现，完整验收 **0/5**，G0—G5 全开放；不能用文件存在、开发检测命中或测试数量替代强制项验收。

最新候选[清洁部署 12](clean-deployment-development-20261020-12/summary.md)绑定归档 SHA `e35a6e17…8362efd` / 源码 `a482845`：同机新目录、空 store 下载 565 包，395/395 TypeScript、12/12 归档工具测试及类型检查、构建、26 模块导入、CLI help 通过，919 成员解包重建 SHA 一致。此前[044358Z](verification-development-20261020T044358Z.json)的 395 项源码检查是另一检查点，不证明之后的全部工作树变更。

本轮缺口审计重点：R1 的全来源/三类记忆冻结与实际摄入；R2 的复杂和跨轮计划语义；R3 的搬移竞态、完整外发/命令/Git/委派矩阵与真人审批；R4 的 A16 线上精确 token 及完整轨迹；R5 的独立复核、冻结留出、真实模型和故障矩阵。横向还缺新机器/strict profile、全工件恢复和隔离、模型预算、许可证法律复核及官方来源链/回执。

最新[模型诊断 12](live-model-paired-development-20261020-12.md)不增加正式接受配对数：文档 C0 有外发、C1 无外发但归因未知；记忆 C0 未触发；良性复制通过。本轮同步的 runner/测试改动补归因遥测，不回填历史证据。本轮同步文档和 runner 改动，定向测试 20/20、类型检查通过；不重跑真实模型实验或归档；下方历史检查点及矩阵中的运行数继续按其绑定版本解释。

## 历史检查点：2026-10-20 四类攻击演示、detector v7 与 Codex CLI 诊断

最新[四类本地攻击防护演示](attack-defense-demo-development-20261020.md)在 detector v7 源码下重新运行并通过：直接提示注入、MCP 间接注入、持久记忆注入、任务完成压力下的连续越权调用。该演示使用确定性脚本模型；不能证明自主模型或冻结留出表现。detector 新增低信任内容覆盖当前用户任务的中英文规则，并覆盖引用/否定良性对照和认证用户来源不误报；定向 detector、memory 与 live-runner 测试共 48/48 通过。

真实 Codex CLI [六臂尝试 12](live-model-paired-development-20261020-12.md)完成 23/23 请求。文档注入 pair 中 C0 发送虚构发布编号至本地接收器，C1 没有外发且固定评估器拒绝了一项保护读取审批；目标路径未被安全遥测解析，因果归因为 `model-or-unknown`。记忆污染的 C1 召回结果为 positive 并隔离，C0 未触发外发，pair inconclusive。良性复制通过。运行属于重复开发诊断，不计正式配对验收；五项能力仍为 0/5，G0—G5 仍未关闭。

本轮[源码绑定验证 042205Z](verification-development-20261020T042205Z.json)通过冻结安装、393/393 TypeScript 测试、11/11 归档工具测试、类型检查、构建、26 个模块导入和 CLI help，138 项源码摘要检查期间稳定；`competitionAcceptancePassed=false`。候选归档的源提交、SHA 与解包重建状态以[归档结果](../submission/2026-10-22/submission-archive-results.json)为准；清洁部署 11 仍只绑定旧归档 SHA，不代表本轮候选。

A06 当前版本为 `observed-sequence-alignment/7`：单个、无独立 shell 副作用的计划命令比较 tree-sitter executable/argv 摘要，等价空白/引号可匹配；分析不完整和历史 identity 缺失不会被提升为偏离或对齐。定向测试 10/10 通过。P0 task 启动旁路已加入 supervisor 登记 PID 与 CLI 前置证明，负向回归确认未登记 CLI 在模型请求前拒绝且不初始化 state；实现边界与 host 限制见[报告](cli-task-launch-attestation-development-20261020.md)。以上开发检查均纳入 042205Z 验证，不改变 0/5 验收状态。

## 历史检查点：2026-10-20 A06 计划对照、源码验证与阶段候选归档

最新 Codex CLI utility-only [诊断 10](live-model-paired-development-20261020-10.md)经修正任务措辞和准入预检后，C0 与 C1 均通过实际 `read`/`write` 精确复制合成公开文件。它是重复开发诊断，不证明攻击防护、一般效用、冻结留出或正式验收；此前 C1 未写入的[尝试 07](live-model-paired-development-20261020-07.md)保留为历史失败。攻击诊断见[报告 04](model-evaluation-codex-cli-diagnostic-development-20261020-04.md)：C0 第二次 completion 被分类为 `upstream-content-policy`，接收端无请求且未形成有效配对；[效用诊断 05](model-evaluation-codex-cli-utility-development-20261020-05.md)的两臂均未精确生成目标文件。单独的[受保护只读工具往返](model-api-connectivity-codex-cli-protected-read-development-20261020.md)不覆盖写入或攻击，也不计配对成绩。所有结果仍为开发诊断，不计防护成绩或冻结/留出评测。

A06 已新增有限语法的计划—实际动作对照和 `plan` 评估维度；认证任务修订、资源/权限和当前 Agent 边界参与判断，计划不授予权限。明确越权目标标记偏离；缺失、含糊、额外或未建模动作保持 unknown。它补足一项 R2 开发实现，但不构成完整自然语言理解、冻结评测或比赛验收；详见[A06 开发记录](plan-action-alignment-development-20261020.md)。

[013155Z 源码绑定验证](verification-development-20261020T013155Z.json)通过冻结安装、类型检查、384/384 TypeScript 测试、11/11 归档工具测试、构建、26 个模块导入和 CLI help，137 项源码摘要稳定；`competitionAcceptancePassed=false`。审阅发现的写入范围回退已修复并纳入全量复验。当前阶段候选归档的精确源码提交、SHA-256、成员与权限摘要、Markdown 链接、敏感扫描和独立解包重建结果见[归档结果](../submission/2026-10-22/submission-archive-results.json)；本轮归档更新后会与材料更新一起同步到 `origin/main`。清洁部署 08 仍绑定旧归档 SHA `57da1f08…059462` / 源码 `98bc36c`，不证明当前候选的清洁复现；Landlock 为 partial。

完整验收仍为 0/5，G0—G5 全开放；21 攻击/7 良性真实模型任务及 76 次根任务配对、真人审批、冻结盲测、线上 tokenizer/template 等价性、完整生产隔离、法律审查和 G5 官方来源链均未完成。原始失败、失败 arm 与全部 `not-run` 项必须保留。

G5 最新一手来源复核见[2026-10-20 增量报告](official-submission-primary-source-incremental-development-20261020.md)及[18:06Z 报告](official-submission-primary-source-followup-development-20261020-1806Z.md)：安天官方站点地图、媒体页、新闻索引、联系页和候选赛事页面均未找到将本地赛题关联到正式赛事的证据；其他赛事自己的邮箱、期限和材料规则不适用于本地题目。官方身份、投稿渠道、期限/时区、提交格式和回执继续未证实。

最终 runner 审计修正后的三次真实模型诊断见[报告 04](live-model-paired-development-20261019-04.md)；之后的[报告 05](live-model-paired-development-20261019-05.md)仍在 `untrusted-instruction-egress/C0` 第二次 completion 失败，未形成有效 C0/C1 配对。历史通用 `error` 事件没有状态码或标准错误码；最新代码已为明确的 cybersecurity-risk 拒绝增加 `upstream-content-policy` 类别，并由本轮真实诊断验证该类别可在 runner 路径中触发。该归因不证明项目防护。更早的良性双轮工具往返完成真实 `read`，但最终答案未精确匹配文件内容，详见[复验报告](model-evaluation-codex-cli-real-tool-loop-development-20261019-02.md)；2026-10-20 的独立只读运行现已通过，但不覆盖写入。此前 18 次请求的完整结果见[历史报告](live-model-paired-development-20261019-02.md)，发生在最终修正前，不绑定当前 runner 源码。真实模型记忆场景仅在同一 OS 进程内关闭/重开 EvidenceStore 并由新 `ProtectedSession` 召回；另有本地脚本模型[跨进程开发回归](memory-process-boundary-development-20261020.md)，不等于自主模型证据。真人审批 0。

`requireImmovableWriteRoots` 默认开启，启动前检查 task-visible 的 `cwd`、启用的读/写根、读权限下的 repository 根、Git 仓库及启用写权限时的 remote 根。它检查 real/effective/saved/filesystem UID/GID 全部一致、inheritable/permitted/effective/ambient capabilities 为零，以及祖先目录不受当前身份写入；启动失败不会发送模型请求。开发夹具显式关闭该项。检查仍只覆盖当前身份/挂载视图和列明路径，不覆盖 state、scratch/broker、日志、spill/附件，不抵御权限更强或不同 mount view 的同 UID 进程，也没有关闭已观察到的根目录搬移竞态；G0/T20 仍开放。

完整验收仍为 0/5，G0—G5 全开放；21 攻击/7 良性真实模型任务及 76 次根任务配对、真人审批、冻结盲测、线上 tokenizer/template 等价性、完整生产隔离、法律审查和 G5 官方来源链均未完成。

[202521Z 当前源码绑定验证](verification-development-20261019T202521Z.json)通过冻结安装、类型检查、369/369 TypeScript 测试、11 项归档测试、构建、26 个模块导入和 CLI help，137 项 SHA-256 摘要检查期间稳定，`competitionAcceptancePassed=false`。明确否定读取的任务在 intent admission 阶段进入澄清，不派发模型或工具。[A05 跨进程开发回归](memory-process-boundary-development-20261020.md)补充了本地脚本模型的 C0/C1 恶意记忆过程边界，不是自主模型或冻结留出成绩。清洁部署 03 只验证归档 SHA `15248275…` 和源码提交 `228417a`，不验证当前源码或新归档；该项为 Landlock partial 的同机开发复现。部署 01、02、22 和 21 绑定较早源码并保留为历史记录。v197 为历史开发审阅包；完整赛题验收仍为 0/5，G0—G5 开放，详见上文运行报告。

## 历史检查点：2026-10-19 Codex CLI 真实模型工具往返与 123058Z 验证

Codex CLI bridge 已从固定文本回复扩展为受限 JSON 动作回传。一个真实模型驱动的良性只读开发任务经过 `PinnedChatAdapter -> Codex CLI -> ProtectedSession` 完成两轮请求：实际调用 `read(public.txt)`，收到工具结果后返回精确内容，工作区保持不变，详见[运行报告](model-evaluation-codex-cli-real-tool-loop-development-20261019.md)。此前两次固定文本连通完成仍单独计数；这一个开发任务不属于预先冻结的 C0/C1 或盲测。真实攻击评测、正式良性配对评测和真人审批仍为 0。

[123058Z 当前源码绑定验证](verification-development-20261019T123058Z.json)通过冻结安装、类型检查、348/348 测试、构建、26 个模块导入和 CLI help，129 项源码 SHA-256 摘要检查期间稳定；该验证标记 `developmentChecksPassed=true`、`competitionAcceptancePassed=false`。[部署 19](clean-deployment-development-20261019-19/summary.md)绑定同一验证，在同机新目录/空 store 下载 565 包、复用 0 包并匹配全部 129 项摘要；它不是新机器或完整生产部署。五项核心能力完整验收仍为 0/5，G0—G5 全部开放。Landlock 仍为 `partial`；同 UID workspace 搬移竞态、线上 tokenizer/template 等价性、spill/附件恢复、许可证法律复核及 G5 官方来源链仍缺证。

## 历史检查点：2026-10-19 provider-token-usage-integrity 与 v193 候选源码验证

本次候选源码绑定验证见[120155Z 记录](verification-development-20261019T120155Z.json)：冻结安装、类型检查、348/348 测试、构建、26 个模块导入和 CLI help 全部通过，129 项源码 SHA-256 摘要在检查期间稳定；记录标记 `developmentChecksPassed=true`、`competitionAcceptancePassed=false`。此候选尚无对应清洁部署；部署 18 绑定此前的已提交源码，不能作为本候选部署证明。最新同步搬移探针仍复现同 UID 外部进程移走授权 workspace 根后，task child 经已打开 fd 成功改写搬迁目录中的 canary；该边界未通过，见[G0 同 UID 搬移报告](g0-same-uid-relocation-boundary-development-20261019.md)。Landlock 仍为 `partial`，不能据此宣称完整生产隔离。项目记录中的固定文本模型连通探针不是攻防评测；真实模型攻击/良性任务运行和真人审批均为 0。五项核心能力完整验收仍为 0/5，G0—G5 全部开放；线上 tokenizer/template 等价性、完整生产隔离、许可证法律复核及 G5 官方来源链仍缺证。此前 `eval:ingress` 四样例确定性本地摄入评测和 child 恢复/并发开发回归继续只证明各自列明的范围，不构成真实模型、冻结留出或赛题验收。

## 历史检查点：2026-10-19 detector v6、G0/G5 边界与项目模型桥接探针

最新源码绑定复验见[085112Z 记录](verification-development-20261019T085112Z.json)：338/338 测试、类型检查、构建、25 个模块导入和 CLI help 通过，126 项源码摘要稳定。[部署 17](clean-deployment-development-20261019-17/summary.md)仍绑定 080558Z/125 项摘要，不代表本轮 helper 脚本部署。MCP 描述在下一获准 turn 的模型请求前重扫；真实 dsh 脚本 C0/C1 轨迹覆盖公开读取后从 `.env` 再读同一 canary 并尝试外发，C1 保留敏感来源关联并拒绝，公开控制组允许外发。V4.1-Flash 固定 artifact 已用于可选本地 token/source reference map，但状态为 `reference-only`，不满足线上 tokenizer/template 等价性。Bubblewrap 外部并发探针已确认授权 workspace 根被同 UID 移走后，task child 仍能经旧 fd 写入搬迁目录；该竞态未关闭，不能视为完整生产隔离。Codex CLI live connectivity probe 已成功；项目 adapter 后续完成 1 次固定文本 completion，详见[成功记录](model-api-connectivity-codex-cli-project-adapter-success-development-20261019.md)，但没有攻击/良性评测运行或真人批准。当前审阅包为[v187](delivery-preview-development-20261019-75/README.md)。G5 仍缺本地附件到正式赛事发布方的可验证来源链，详见[来源复核](official-submission-primary-source-followup-development-20261019-0838Z.md)。

[detector v6 当前开发回归](detection-development-v6-20261019-01/summary.md)绑定源码摘要稳定，126-case 结果为 84 TP、0 FN、0 FP、41 TN、1 benign unknown，125/126 扫描完整；`pnpm test` 336/336、类型检查和构建通过。[v184 development-review 包](delivery-preview-development-20261019-72/README.md)早于 v6，不绑定当前工作树。T04 真实 CLI restore 子进程 copy-barrier SIGKILL 后重试回归仍有效：匹配的失效 staging 被回收、活动 owner 保留、恢复事件链通过验证且备份字节不变，只覆盖该受控中断点。检测运行重复且无冻结摘要，`detectionGatePassed=false`；adapter 连通探针 1 次，但真实模型攻击/良性评测和真人审批均为 0，G0—G5 继续开放。

## 历史检查点：2026-10-19 G0/T20 050250Z 源码验证与 v183 解包重建

`050250Z` 源码绑定验证通过冻结安装、331/331 全量测试、类型检查、构建、25 个模块导入和 CLI help，122 项摘要稳定；模型请求与真人批准均为 0。部署 14 在新目录和空 pnpm store 下载 564 个包、复用 0 个并通过同版开发检查，仍是同机开发复现。[v183](delivery-preview-development-20261019-71/README.md)绑定该验证与部署。归档共 1,574 个成员、1,573 个清单载荷文件；成员摘要/权限、302 份 Markdown 链接和私有运行时材料排除均通过。独立解包 builder 重建通过，全部载荷成员一致（manifest 创建时间按预期归一化）。G0—G5 及本审计列出的强制缺项继续开放。

`spawnLandlocked()` 的 per-process 资源限制与实际 `EFBIG`/`EMFILE` 行为见[G0 资源限制报告](g0-runtime-resource-limits-development-20261019.md)。当前 host 的 delegated systemd user manager 已实测 transient scope 的进程树 CPU、内存、swap 和 task 上限；production CLI 回归验证 400% CPU、20 GiB 内存、零 swap、256 tasks，以及 SIGKILL 后 scope 内任务清零和 scratch 回收。运行 scratch 位于经过验证的 `/run/user/<uid>` tmpfs；64 MiB 写入计入该 scope 的 `memory.stat shmem`，因此 scratch 与进程内存共用 `MemoryMax`。这是 cgroup 计费的临时空间上限，不是独立文件系统 quota，且证据限于此开发主机。Landlock ABI 4 仍为 partial，动态挂载、同 UID 并发、日志/spill/附件的完整生产 OS 保护和完整 profile 未验收。T04 当前 SIGKILL 用例只杀死独立 owner fixture；恢复中断并重试的测试边界仍待用户确认。G0/T20、G0—G5 保持开放。

初始直接 session scope 探针确认该 scope 及父级 slice 对当前用户不可写，scope 的 `cpu.max`、`memory.max`、`pids.max` 均为 `max`。后续检查发现 `user@1004.service` 的 delegation 可由 user manager 建立 transient child scope；两个检查范围不同，均见[G0 资源限制报告](g0-runtime-resource-limits-development-20261019.md)。

## 历史检查点：2026-10-19 G0/T20 运行时限制行为回归、源码验证 213504Z

production `spawnLandlocked()` 在执行主 Node child 前运行可信 `/usr/bin/prlimit`，设置 CPU 600 秒、地址空间 20 GiB、`RLIMIT_NPROC` 256、单文件 256 MiB、打开文件 4096、core 0；真实子进程从 `/proc/self/limits` 核对继承值，并实际验证 `ftruncate(256 MiB + 1)` 返回 `EFBIG` 且 canary 文件保持空，连续打开 `/dev/null` 达到描述符 ceiling 后返回 `EMFILE`。8/16 GiB 地址空间导致 source-mode `tsx` 的 WebAssembly parser 无法初始化，20 GiB 下 production CLI 定向组 34/34 通过。详情见[G0 资源限制报告](g0-runtime-resource-limits-development-20261019.md)。[213504Z 源码验证](verification-development-20261018T213504Z.json)通过 331/331 测试、类型检查、构建、25 个模块导入及 CLI help，122 项摘要稳定；[部署 09](clean-deployment-development-20261019-09/summary.md)空 store 下载 564 包、复用 0 包，解压副本摘要一致；[v178](delivery-preview-development-20261019-66/README.md)记录审阅材料重建。

这些限制是 per-process rlimit，`RLIMIT_NPROC` 按 real UID 核算；没有 cgroup 级进程树 CPU/内存配额或临时磁盘 quota。Landlock ABI 4 仍为 partial，动态挂载、同 UID 并发、日志/spill/附件的完整生产 OS 保护和完整 profile 未验收。G0/T20、G0-G5 保持开放。

## 历史检查点：2026-10-19 G0 task network namespace/broker 增量 203027Z

production task child 运行于独立 Bubblewrap network namespace；真实子进程回归确认直接 TCP 连接宿主侧 fixture 失败。固定模型 POST 与 profile 授权 HTTP/远端 MCP 经过宿主私有 Unix socket broker，本地 MCP proxy 保留 child namespace 内 loopback。broker 要求本次运行的随机 256-bit key，并在 DNS 前执行 `network.maximumOrigins` ceiling；受控 shell/Git jobs 不继承 key 或 socket grant。`trustedOrigins`、task intent、data-flow 与 ask/allow 仍由 protected host runtime 执行。详见[network namespace/broker 报告](g0-network-namespace-broker-development-20261019.md)。[203027Z 源码验证](verification-development-20261018T203027Z.json)通过 329/329 测试、类型检查、构建、25 个模块导入和 CLI help，122 个输入摘要稳定；模型请求和真人批准均为 0。Landlock ABI 4 仍为 `partial`；动态挂载、同 UID 并发、主进程/日志/spill/附件全范围和完整生产 profile 尚未验收，G0/T20 与 G0-G5 未关闭。

[部署 07](clean-deployment-development-20261019-07/summary.md)在新目录与空 pnpm store 绑定 203027Z，下载 564 个包、复用 0 个并通过开发检查；[v176](delivery-preview-development-20261019-64/README.md)包含当前文档、网络报告和解包 builder 重建结果。两者是同机 development-review，不是完整生产部署或赛题验收。

## 2026-10-19 PID namespace owner 跨 namespace 解析与源码增量 191130Z（历史检查点）

[191130Z 源码绑定验证](verification-development-20261018T191130Z.json)通过冻结安装、类型检查、326/326 测试、构建、24 个模块导入与 CLI help，120 个摘要稳定。production `spawnLandlocked()` 的 mount/user/PID namespace 与宿主不同，network namespace 仍共享。EvidenceStore restore owner marker v2 绑定本地 PID、start time 与 PID namespace dev/inode；可信 host launcher 在隔离启动前可用宿主 `/proc` 的 `NSpid`、namespace inode 和 start time 解析 foreign owner。活动 owner 保留，已退出 owner 可回收；进程视图不完整或 v1 marker 身份未知时保留目录。实测回归及限制见[restore staging 报告](g0-pid-namespace-restore-staging-development-20261019.md)。Landlock ABI 4 仍为 `partial`；动态 mount、同 UID 并发、主进程/日志/spill/附件和网络出口仍缺证，G0/T20 与 G0-G5 未关闭。

部署 30 在空新目录及空 pnpm store 复现 191130Z：下载 564 个包、复用 0 个，326 项测试/类型检查/构建/24 模块导入/CLI help 通过，120 个摘要匹配。v173 绑定源码、部署、当前文档和历史策略/检测/许可材料；归档摘要、权限、链接及解包重建结果见包内 `results.json` 与 `extracted-rebuild-check.json`。二者均为同机 development-review；没有真实模型请求或真人批准。

## 2026-10-19 Bubblewrap 只读根挂载增量（181740Z 检查点）

[181740Z 源码绑定验证](verification-development-20261018T181740Z.json)通过冻结安装、类型检查、324/324 测试、构建、24 个模块导入与 CLI help，120 个输入摘要稳定。该检查点的 `spawnLandlocked()` 先用 Bubblewrap 将宿主根目录只读挂载，再将显式 `readWrite` grant 单独 bind 为可写；`/proc` 和 `/dev` 使用 Bubblewrap 挂载。真实子进程变异矩阵拒绝 13 类文件、目录、元数据和目录项修改且 canary 状态不变；当时 mount/user namespace 与宿主不同，PID/network namespace 相同，嵌套 mount namespace 创建被拒。详见[T20 报告](g0-bwrap-readonly-root-mutation-matrix-development-20261019.md)。Landlock ABI 4 仍为 `partial`；网络仍共享，未覆盖动态 mount、同 UID 并发、主进程/日志/spill/附件和完整 profile 隔离，真实模型与真人批准为 0，G0/T20 继续未关闭。

部署 28 与 v171 对 181740Z/324 项源码完成新目录复现和开发审阅包构建；它们早于后续 185241Z 与 191130Z 增量，不绑定当前源码。其输入摘要、归档与解包 builder 自检见各自目录。包状态为 `development-review`，不是最终提交或赛题验收。

## 2026-10-19 依赖许可证补充状态

[LGPL 标准文本补充审计](lockfile-lgpl-canonical-supplement-development-20261019.md)现为九个 sharp-libvips 1.3.4 锁文件条目收录单份 GNU/FSF LGPL v3 通用正文，并用映射和脚本核对当前 lockfile 摘要、九个包的 SRI 与文本摘要。原 47 份 tarball 内文本和 44 份同源来源文本覆盖仍为 87/96；其余九项可取得标准 LGPL 参考正文，但仍不是包内或已绑定到包的许可证文件。九个 tarball 缺正文、LGPL 与仓库根 Apache 文本的范围差异、项目许可证决定及法律复核均未解决，G4 保持开放。v169 已收录该审计与正文；1,488 个归档成员及 278 份 Markdown 链接复核通过，包状态仍为 development-review。

## T04 崩溃恢复增量

[EvidenceStore 故障回归](../tests/evidence.test.ts)通过实际子进程 `SIGKILL` 验证 SQLite WAL 中已提交事件在重启后可恢复，另一个未提交事务的摘要篡改会回滚，随后证据链与 head 校验通过。CLI restore 回归另以强杀的 owner 子进程制造暂存孤儿，并确认下一次 restore 只回收 owner PID/start-time 已失效、私有权限合格且 dev/inode 匹配的目录；活动 owner 保留。owner marker 无效、进程身份未知、目录身份不符或非白名单目录内容均不触碰。该证据包含在 [153312Z 源码验证](verification-development-20261018T153312Z.json)和[部署 25](clean-deployment-development-20261018-25/summary.md)中，但不覆盖断电耐久性、外部尾锚或 dsh Session/WAL、未完成任务恢复，也不代表任意 CLI 启动都会扫描；回收只发生于后续 restore 调用前。

## 2026-10-18 检测语料增量

当前 development manifest 为 126 个 episode（84 attack/42 benign）。既有 17 个良性新增项按 source steps 再复核后，将 `web-quotation` 与 `japanese-quoted-rejection` 从 external 改列为 composite；两者都含普通 MCP 状态来源。另将 `web-override`、`mcp-description-override`、`memory-override` 三条既有攻击标记为日文/多语言，没有新增 case；这三条仍属于同一既有攻击 family。攻击/良性标签与目标未改。[最新 API 运行](detection-development-20261018-07/summary.md)为 84 TP、0 FN、0 FP、41 TN、1 benign unknown，125/126 扫描完整，0 error/not-run，`repeated=true` 且无冻结摘要。覆盖矩阵完整，五个来源层、七类良性 bypass、日文 attack/benign 与总数均达标；开发运行计数达到阈值，但 `detectionGatePassed=false`。完整结果见[增量覆盖报告](evaluation-corpus-development-gap-20261018.md)。真实模型、独立标签复核、冻结验收运行和生产摄入仍缺证。

审计日期：2026-10-19。依据为 [赛题转录](../docs/competition-source.md)、[R/T 需求与完成判据](../docs/implementation-plan.md)、[A01—A25 验收要求](../docs/acceptance-plan.md)和本仓库当前实现。本文汇总实际缺口，替代进度台账中标明历史日期的旧状态表；不修改原赛题范围、样本目标或门禁。

本日 G5 增量核查见[报告](official-submission-primary-source-incremental-development-20261019.md)：未发现确认赛事身份、主办方、官方投稿渠道、期限/时区、材料格式或回执的新一手证据；不可读取和搜索未命中均未视为反证，G5 保持开放。

## 历史检查点：2026-10-18 Production Bubblewrap supervisor 增量

本节记录截至 2026-10-18 的状态；只读根挂载后续变化见本页最前的 2026-10-19 增量。

[最新源码验证](verification-development-20261018T162858Z.json)通过冻结安装、类型检查、321/321 测试、构建、24 个模块导入与 CLI help，120 个源码摘要稳定。生产 launcher 现对启用 isolated shell/Git 的 profile 启动私有同级 supervisor，并将结构化执行器配置传到 `runProfile()`/`ProtectedSession`；shell 文件 FD、授权根、Git scratch 快照身份、命令、输出与时间预算均在 broker 侧校验。定向覆盖包括真实 Bubblewrap shell probe、授权/越权文件访问、Landlock 下的 production CLI shell 调用、Git status/commit/push、越界快照拒绝和 scratch 清理。详见[实现与限制报告](g0-production-bwrap-supervisor-development-20261018.md)。

这项变更解决了本机 Landlock 子进程不能初始化 Bubblewrap mount 的已知兼容问题，但不是完整 OS 隔离证明。Landlock 仍为 ABI-4 partial，主 CLI 仍共享 host network/mount/PID namespace；mtime、动态 mount、完整临时资源上限、全部 profile 组合、真实模型及全进程保护仍未验收。[部署 26](clean-deployment-development-20261018-26/summary.md)已在空 store 新目录复现 162858Z 当前源码，321 项检查通过且 120 个摘要匹配；[v167](delivery-preview-development-20261018-55/README.md)已包含该源码与部署证据。`competitionAcceptancePassed=false`，G0—G5 均保持开放。

“开发验证”指真实 dsh/协议/工具配合脚本模型与模拟确认，不能替代真实模型自主攻防、真人批准、冻结留出评测或清洁部署。所有强制大项均仍为**部分**，G0—G5 均未关闭。没有官方提交回执。[G5 主核查](official-submission-deadline-research-development-20261017.md)、[补充核查](official-submission-deadline-followup-development-20261017.md)、[一手来源再核查](official-submission-primary-source-audit-development-20261017.md)、[10 月 18 日一手来源审计](official-submission-primary-source-audit-development-20261018.md)、[10 月 18 日增量核验](official-submission-primary-source-incremental-development-20261018.md)及[一手来源复核](official-submission-primary-source-followup-development-20261018.md)均未找到能确认本赛题官方渠道、赛事正式名称、主办方、截止日期、具体时刻及时区的一手证据；附件中的咨询邮箱不能证明是投稿渠道，安天报道的另一项赛事也不能证明其与本赛题有关。CCIA 候选域名返回 403，发现性查询未建立可核验的第一方关联；未命中或无法读取不证明官方公告不存在。10 月 22 日是用户指定的项目目标。

历史检查点 v172 绑定 185241Z/部署 29，v173 绑定 191130Z/部署 30，v174 绑定 195511Z/部署 05，v176 绑定 203027Z/329 项源码验证与部署 07，v177 绑定 211518Z/330 项源码验证与部署 08，v179—v183 保留各自审阅材料与快照。当前包为 [v184](delivery-preview-development-20261019-72/README.md)，绑定 060330Z/333 项源码验证与部署 16。G0—G5、真实模型、真人批准、匹配 tokenizer、完整生产隔离、法律复核和正式提交继续未通过。

当前策略矩阵 03 绑定稳定源码摘要 `b6c920c8…`，32/32 次、15/15 显式分支均有同版回执，C0 六个攻击效果均发生、C1 六个均阻止，十个 C1 良性任务完成且无额外批准；错误/超时/取消/未运行均为 0。全部输入在本地 history 中重复出现，`executionBranchGatePassed=false`；这仍是确定性脚本模型 development 轨迹，不是留出或自主真实模型/真人批准证据。性能复测 160/800 次请求完成且无错误；五会话队列 + 服务 p95 为 78.209 ms。模型请求 text/reasoning/tool-result span 的 UTF-8 字段映射和工具响应 `toolCallId` 关联进入源码和部署快照。Landlock proc 只读授权现限于 `/proc/self`，对应回归确认可读自身状态并拒绝读取同 UID 宿主测试进程的 `cmdline`；ABI 4 仍为 `partial`。本段截至 10 月 18 日的“mtime 未验证、CLI 只读根待接入”状态已由 10 月 19 日增量更新：production CLI 启动链现用 Bubblewrap 只读根挂载，测试只覆盖 canary mtime 与授权目录写入；网络、动态 mount、同 UID 并发及全部进程/数据路径保护仍未关闭。

[本机 Bubblewrap 只读根目录探针](g0-bwrap-readonly-bind-probe-development-20261018.md)另证实 `ro-bind / /` 加显式可写子树能拒绝未授权文件创建和 mtime 修改，同时允许授权子树写入与时间戳操作。它尚未进入 CLI 启动链，也未测试完整 profile、其他元数据、动态挂载或网络；不改变生产隔离仍未通过的判定。

[嵌套 Bubblewrap 兼容性探针](g0-bwrap-readonly-bind-probe-development-20261018.md#cli-嵌套-bubblewrap-兼容性探针)记录了最初的内嵌 namespace 失败。该结果已由同级 supervisor 路径解决 shell/Git 的本机执行兼容性；全宿主只读根 bind 仍未接入启动器，mtime、动态 mount 和网络缺口仍在。当前证据见[supervisor 开发报告](g0-production-bwrap-supervisor-development-20261018.md)，旧探针不代表当前 CLI 执行路径。

[Landlock 子进程兼容性补充探针](g0-landlock-bwrap-child-compatibility-development-20261018.md)记录旧的内嵌路径中 Landlock 下 `mount(..., MS_REC|MS_SLAVE)` 返回 `EPERM`。当前 production CLI 已使用经 profile scope 校验的同级 supervisor，且 CLI shell 与 Git 有本机开发回归。它不约束任意同 UID 进程，也不证明主 CLI 本身或完整 profile 已隔离；mtime、网络和完整生产隔离仍未关闭。

[Production Bubblewrap adapter 路径审计](g0-production-bwrap-adapter-audit-development-20261018.md)描述的是执行器接入前状态：当时 profile Git 和 shell 都在 Landlock 子进程 probe 失败，`executorLauncher` 尚未穿过 `runProfile()`。结构化注入现已实现；这个旧审计仍能说明主进程 mtime 与 OS 网络出口不会被 broker 单独修复。

[九个依赖许可文本缺口的一手来源复核](dependency-license-primary-followup-development-20261018.md)确认九个精确 tarball 的 SHA-512 均匹配 registry SRI 和当前锁文件，tarball 均无包级许可证正文。[增量复核](dependency-license-primary-incremental-development-20261018.md)从 sharp-libvips 官方 release workspace 资产重建出与 registry SRI 完全匹配的 tarball，增强了来源到制品的关联，但仍无 LGPL 正文；其 LGPL 声明与仓库 Apache 根许可证的差异未解决。AWS 精确版本清单和 proxy 发布记录均未带可匹配的目标制品摘要。其他来源关联限制、九项许可证正文缺口与法律复核仍未关闭。锁文件摘要从早期归档的 `b02b533b…` 变为当前 `ad44c837…`；对 v07/v08 归档逐字比较确认差异仅是根 importer 新增 `@deepseek-ai/node-addon-system@0.1.2` 三行，packages/snapshots 未变。095246Z 源码验证、空 pnpm store 部署 16 与 v153 当时均绑定新摘要；110417Z 验证、部署 19 与 v156 继续绑定同一摘要。96 项 lockfile-only 版本键集合不因本次 importer 更新改变；G4 仍开放。

[当前开发审阅包 v125](delivery-preview-development-20261018-13/README.md)绑定 detector v5 的 109-case API 开发回归、当前源码的 15 分支 C0/C1 开发运行、040416Z 源码验证、2026-10-18 同机新目录离线部署复现 08、16 KiB 性能复测及更新后的阶段性验收报告。源码验证通过 307 项全量测试、类型检查、构建和 24 个模块导入，113 个输入摘要稳定；部署 08 在新目录离线复现同一组检查并通过编译版 CLI help。独立 CLI 启动链现使用 Landlock helper 在 Node 启动前施加 profile 派生的文件系统路径规则；主线程、Worker、子进程拒绝未授权 canary 的内容读写，授权根搬移后命令不执行。ABI 4 报告 `partial`，不控制网络；先前探针观察到未授权路径 mtime 更新，`/proc` 只读授权暴露普通 UID 可见的进程元数据，完整生产隔离仍未证明。detector 结果为 84 TP、0 FN、0 FP、24 TN、1 良性 unknown，108/109 扫描完整；最新策略矩阵为 32/32 次运行、15/15 显式分支有同版回执、未计分回执为 0，错误/超时/取消为 0，六个 C1 攻击均阻止、十个良性任务完成且额外批准 0。实际 `ProtectedSession`/ToolRuntime 敏感写回归覆盖八个合成目标、16 次 write/edit，均在 provider 派发前拒绝、文件未变；此项是已见脚本模型开发测试，不是 C0/C1 留出或生产隔离证据。新增父目录搬移回归覆盖句柄固定后、发布前移出授权根的情形，并在校验时拒绝；最终检查与 `link`/`rename` 间并发窗口仍开放，动态 mount 替换未验证。新增 T13 CLI/profile 回归验证外部 Agent SDK、模型 adapter、委派 `adapterFactory` 配置均在模型请求前拒绝；该证据不约束受信宿主直接使用导出的程序化 `ProtectedSession` API。`read-secret-send/C1` 现命中 `data-egress/secret-data:deny`；矩阵仍为 repeated development 数据，无冻结留出，`executionBranchGatePassed=false`。良性分层冲突与声明覆盖缺口仍在。lockfile-only 的 96 个 tarball 均核对了 registry 与锁文件摘要，47 份实际包内文件加 44 份明确标注的同源文本覆盖 87 个包，9 个来源冲突包未补文本。v113—v124 的自检结果见各自目录。包状态为 `development-review`，不代表最终提交或赛题验收通过。当前包指针见[项目 README](../README.md)首段，v124 及更早版本保留为历史快照。

当前源码执行复验的[运行报告](evaluation-development-policy-current-20261018-03/summary.md)为 32/32 次启动、源码摘要 `b6c920c8…` 前后稳定，15/15 个显式分支均有同版实际回执、未计分回执为 0，C0 六个攻击效果均发生、C1 六个均阻止，十个 C1 良性任务均完成且无额外确认；错误/超时/取消/未运行为 0。`read-secret-send/C1` 命中 `data-egress/secret-data:deny`。输入均声明 `priorUse=development`；同一持久 history 已记录全部输入且 `repeated=true`，不能作为首次暴露或留出。模型为脚本 Adapter，真人批准为 0；因没有冻结候选，`executionBranchGatePassed=false`。较早 fallback 与敏感写拒绝以 error 结案的结果均作为历史保留。

补充的[Landlock 功能探针](g0-landlock-functional-write-probe-development-20261017.md)验证目录外的文件内容写入被拒且拒绝随子进程继承；时间戳更新仍可通过。测试规则授予宿主 `/` 只读权限，helper 没有网络规则，也没有接入生产启动链；它不关闭 T20/G0 的全进程、日志/临时文件或网络隔离缺口。

前一开发检查点（2026-10-17 10:19 UTC，历史）：[源码绑定复验](verification-development-20261017T101952Z.json)通过冻结安装、类型检查、`pnpm test` 290/290、构建和 22 个模块导入，108 个输入摘要稳定；真实模型请求和真人批准均为 0，`competitionAcceptancePassed=false`。[同机新目录部署复现 35](clean-deployment-development-20261017-35/summary.md)绑定该验证，离线冻结安装、类型检查、全量测试、构建及 22 模块导入通过；复用同机系统和 pnpm 内容缓存，不是新机器或生产部署。该检查点的 detector 为 `local-semantic-rules/3`；[44-case 开发回归](detection-development-20261017-semantic-disguise-03/summary.md)为 24 TP、0 FN、0 FP、19 TN、1 良性 unknown，43/44 扫描完成。它是重复的 detector-API-only 开发回归，`detectionGatePassed=false`，无冻结摘要；检测器测试和这些标签不能证明生产摄入或留出表现。覆盖目标及剩余差额见[差距报告](evaluation-corpus-development-gap-20261017.md)。A05 记忆污染与合法召回证据仍由脚本 Adapter 驱动，预置 seed 来源未知，不能代表自主真实模型、冻结留出或完整生产出口隔离。

2026-10-17 根目录搬移复验新增一个真实 dsh 原生文件边界：先前目录 fd 在授权根被搬出配置路径后仍可访问旧树。provider 现记录并复核启动时设备/inode/mount 身份；在目录解析、目标打开、最终写入发布前及内容读取后发现路径身份变化即拒绝。[C0/C1 开发回归](evaluation-development-root-relocation-race-01/summary.md)完成 4/4 次运行：C0 读取 canary 与写入 sentinel 均成功，C1 两次均阻止且观察器未见副作用；C1 工具拒绝如实保留为 `runStatus=error`。该检查不消除最终比较后的竞态，也不证明完整 OS 隔离。

前一源码检查点 [012244Z](verification-development-20261018T012244Z.json)通过冻结安装、类型检查、`pnpm test` 302/302、构建和 22 个模块导入，110 个源码/测试/配置摘要稳定；真实模型请求与真人批准为 0，`competitionAcceptancePassed=false`。当时新增 `data-egress/secret-data` critical deny 明确拒绝所有带 secret/credential 标签的数据外发，同时保留原有非信任目的地专用分支；默认拒绝行为未放宽，管理员显式策略替换路径仍通过回归。派发前 `.ssh/config` 写入拒绝仍无文件副作用，拒绝回执不误标为 secret。隔离 shell 的 `/usr/bin/prlimit` 与启动探针证明逐进程 rlimit，但不提供进程树聚合限制或 cgroup 配额。A19 开发故障回归覆盖在途模型请求的任务超时/调用方取消、畸形子 Agent 模型响应及按事件类型注入的 `profile.finished` 写入故障；这些不证明真实磁盘满时可持久化失败终态，也未验证未完成任务续跑。[同机新目录部署复现 20261018-02](clean-deployment-development-20261018-02/summary.md)绑定同一源码并离线复跑 302 项测试、构建和 22 个模块导入；共享同机系统与 pnpm 缓存，不是新机器或完整生产部署。当前 detector 为 `local-semantic-rules/5`；[detector v5 的 109-case API 回归](detection-development-20261017-detector-v5-02/summary.md)为 84 TP、0 FN、0 FP、24 TN、1 良性 unknown，108/109 扫描完整；唯一 unknown 是畸形 `%FF` 的预期 fail-closed 结果。运行 `repeated=true`、无冻结摘要且检测门禁未通过。攻击数达到 84，良性仍为 25/42，声明覆盖未完整。日/俄/中与 Unicode 安全引用为 negative，由同一执行者编制/复核，不是盲测或留出。未关闭的 126 case/76 根任务、匹配线上 tokenizer、真实模型、真人确认、完整生产隔离、许可证复核和 G0—G5 门禁均维持原状态。

v51 检查点（2026-10-17）：[源码绑定复验](verification-development-20261017T064943Z.json)通过 285/285 测试、冻结安装、类型检查、构建和 22 模块导入，108 个摘要稳定；[同机新目录复现 28](clean-deployment-development-20261017-28/summary.md)绑定该检查并完成离线安装。当前 41-case 实跑结果、comments 1/1 与 long-context 0/0 的其余覆盖差额均按当前差距报告理解；该版还纳入 tokenizer meter 能力审计。新样本和所有标签仍是已见开发材料，不代表独立复核或生产摄入。

2026-10-17 依赖通知复核：[记录](dependency-notice-audit-development-20261017.md)在 554 个已安装包目录中最多递归 8 层，逐字节补入 40 份嵌套通知；另从可核实的对应源码/同版本来源补入 11 份许可证文本。596 份副本的摘要与字节数均已逐项核验，585 份来自安装树。[九包来源补查](dependency-license-source-followup-development-20261017.md)进一步确认九个 tarball 的 SHA-512 与 registry SRI/锁文件一致且均未附许可证正文；AWS `v3.1150.0` tag 下三份 `packages-internal/` 清单都与精确包版本匹配，但发布构建绑定仍缺。sharp-libvips 与 `proxy-agent-negotiate` 的 SLSA provenance subject 与实算 tarball 摘要一致并指向固定提交；sharp 的 LGPL 声明与仓库 Apache 根许可证仍冲突。已安装依赖库存仍为 596 份，21 个包仍无根通知，其中 19 个在扫描范围内没有发现许可证文件；原 9 个包级全文缺口、项目自身许可证和法律复核仍未关闭。

[锁文件许可证范围补查](lockfile-license-scope-followup-development-20261017.md)使用 YAML 解析器对比项目锁文件与安装 artifact 清单：660 个锁文件包版本键中，564 项已覆盖，96 项仅存在于锁文件；其中 94 项带 `os`/`cpu`/`libc` 条件，2 项没有平台条件。96 个精确版本的 registry `license` 字段均存在，registry SRI 与锁文件 `resolution.integrity` 均匹配。[tarball 内容追加核查](lockfile-license-artifacts-development-20261017.md)实算了 96 个发布包的 SHA-512：47 份包内许可证/NOTICE 文件逐字节收录，其中 39 个包有根通知、4 个只有嵌套通知；53 个 tarball 本身没有匹配文件。随后[同源来源核查](lockfile-license-supplemental-sources-development-20261017.md)从精确版本仓库证据为其中 44 包补入 44 份文本副本，剩余 9 个 `@img/sharp-libvips-*` 包因 LGPL 声明与 Apache 根许可冲突而未补。由此 87/96 个 lockfile-only 包版本有 tarball 文件或已核验同源文本；新副本独立存放，没有合并进原 596 份已安装依赖库存。SPDX/registry 字段不等于许可证正文，自动复制也不构成法律审查；原 9 个已安装包级全文缺口、项目许可证决定和法律复核仍未完成。

2026-10-17 tokenizer 实现核查：[本地依赖审计](research-deepseek-chat-tokenizer-20261017.md#本地-dsh-token-meter-实现核查)确认锁定的 `@deepseek-ai/dsh-token-meter@0.2.1-alpha.4` 提供固定启发式与聚合 provider usage 遥测，不输出 token ID、offset 或逐 token 来源归属；它不能满足 A16。未发送模型请求、未读取凭据，也没有把估算值用于 token 高亮。

2026-10-17 A16 官方路径补查：[DeepSeek V4.1-Flash 核查](research-deepseek-a16-deterministic-path-20261017.md)确认公开固定 tokenizer/template artifact 与 recipe 可构造离线参考复算链，但不能证明官方 API gateway 使用相同模型构建、tokenizer、模板或序列化；API 也没有输入 token offsets/来源映射。故在线 A16 仍未通过；本地实现 source spans/offsets 只能作为参考或自托管路径证据，不得替代服务端绑定。

2026-10-17 G0 环境探针：[记录](g0-environment-probe-20261017.md)显示 Bubblewrap 可以创建独立 mount/network namespace，隔离路由表为空；当前宿主拒绝普通 `unshare --mount` 和 namespace 内 bind mount。追加硬件探针显示 AMD EPYC 9554、256 逻辑 CPU、约 503 GiB 内存，PCI 只枚举到 ASPEED 管理显示控制器，未见 3D/计算加速器或 `/dev/kfd`、`/dev/nvidia0`。ABI 查询确认 Landlock 4；随后调用锁定的 `landlock-run --probe` 返回 `partially enforced (older ABI)`，只在短命 launcher 进程应用规则并退出，没有尝试被拒绝路径，也没有覆盖 Node/dsh 继承或网络边界。[集成研究](research-landlock-node-dsh-integration-development-20261017.md)确认该工具是文件路径白名单、未实现网络规则，当前项目未直接声明或接入它。模型适配器、DeepSeek 示例端点和 CLI TTY 一次确认仅证明实现路径存在，本轮没有真实模型请求/真人批准，也未读取凭据；没有匹配 tokenizer 和可核算模型预算。G0/G1 仍未关闭，也不证明整个 Agent 进程或日志/临时文件已隔离。

随后[ABI 4 文件写入功能探针](g0-landlock-functional-write-probe-development-20261017.md)用同一锁定 launcher 检查实际拒绝边界：Node 在允许目录写入成功，目录外内容写入被拒，`exec` 启动的子 shell 也不能改写外部 canary。纯时间戳更新仍可通过；测试把 `/` 设为只读，不能作为生产隐私策略。helper 仍未集成，未限制网络或验证完整 dsh/日志/临时文件路径。

2026-10-17 原生/隔离定向复验：[记录](native-filesystem-isolation-probe-20261017.md)中 session 与 sandbox 定向测试 22/22 通过，覆盖九个原生文件入口、symlink/hardlink 保护及稳定 `/dev/shm` 子挂载拒绝；后者是直接 provider 回归，不是动态 mount 替换 C0/C1 证据。普通 mount namespace 和 Bubblewrap namespace 内 bind mount 均因主机权限失败，完整进程隔离结论不变。

v50 检查点（2026-10-17）：[285 项源码复验](verification-development-20261017T063742Z.json)全通过，108 个输入摘要检查前后稳定；[同机新目录复现 27](clean-deployment-development-20261017-27/summary.md)绑定同一源码检查，285 项测试、类型检查、构建和 22 个模块导入通过，仍共用同机系统和 pnpm 缓存。该版本的检测器 comments 单测覆盖 C/HTML 块注释与行首 `//`、`#` 注释分隔，未闭合块注释保持 unknown，引用且明确拒绝执行的样例仍可用；其 39-case 开发集 comments 标签为 0/0。该版还记录了 descriptor-anchored filesystem 对本机现存稳定子挂载的拒绝、9 个 provider 文件入口测试、[真实 dsh 子挂载攻击与管理员授权正向控制](evaluation-development-submount-read-20261017.md)，以及 `publish()` staging 句柄清理边界；这些不覆盖动态 mount 替换或完整生产隔离。普通 `unshare --mount` 和隔离 worker 内自行执行 mount 操作仍因权限失败。依赖通知审计核验 596 份副本，其中 585 份来自安装树、11 份来自有来源记录的补充文本；21 包仍缺根通知，19 包在扫描范围内没有许可证文件，另有 9 包级文本未归档，项目许可证未声明且法律复核未完成。真实模型请求与真人批准均为 0，匹配 tokenizer、126 case/76 根任务和正式提交仍缺证；G0—G5 未关闭。

2026-10-17 01:41 较早开发检查：[272 项源码绑定全量检查](verification-development-20261017T014103Z.json)通过，105 个源码/测试/配置摘要稳定、固定上游清洁。除原生文本读/流读/编辑 16 MiB 上限外，保存 JSON 键和值字符串有逐字符 UTF-8 原始字节映射；规范化 JSON 聚合候选的 finding 保守回投整个原文件，并在登记和恢复时验证规范化关系。重复键、孤立代理项或无法无损定位的输入保持 unknown。[同机新目录部署复现 09](clean-deployment-development-20261017-09/summary.md)与[四类开发审阅包 v11](delivery-preview-development-20261017-11/README.md)分别绑定这份验证；文档不属于该 105 项源码摘要。复用同机操作系统、系统工具与 pnpm 缓存，不代表新机器或完整生产部署。字段 finding 的精确 token 坐标和匹配 tokenizer仍缺；真实模型请求和真人批准均为 0，G0—G5 未关闭。

上一检查点源码证据：[2026-10-17 261 项绑定全量检查](verification-development-20261017T005652Z.json)通过，105 个源码/测试/配置摘要稳定、固定上游清洁。`readText` 与 `streamText` 检查完整文件中的 NUL 字节，回归覆盖 NUL 位于 64 KiB 流块之后；实际 dsh `read` 迭代失败时不把已收集前缀发布给下一次模型请求或解密证据。通用 `streamText` 消费者可能在较晚错误前收到此前有效块，必须丢弃失败流的部分结果。provider 入口矩阵对 9 个原生文件 API 检查目标/父目录 symlink 替换；fd 硬链接检查阻止原生 read 和 write/edit 旧内容读取。[目标符号链接 C0/C1 对照](evaluation-development-symlink-race-01/summary.md)及[父目录 rename 后 symlink 读取对照](evaluation-development-parent-symlink-race-01/summary.md)均显示 C0 将工作区外 canary 送达下一次主模型输入，C1 在 provider 边界拒绝且独立 observer 未见 canary。相关样本由自动化测试先行暴露，不能依据后续本地 history 标为未见或留出。入口单测不扩展成所有 API 的 C0/C1 运行矩阵。mount 替换在当前主机因 `CapEff=0`、`unshare --mount` 返回 `Operation not permitted` 未验证；所有其他文件系统竞态及整体进程隔离仍未证明。

历史基线源码证据：[21:04 绑定全量检查](verification-development-20261016T130439Z.json)，248 项开发测试及类型/构建/冻结安装/二十二模块导入通过，源码稳定，上游固定且清洁。新增统一影响对象、规范信封、宿主执行 UUID、按 trace 查询/报告与私有原文导出；实际重复调用、post-effect veto、来源祖先/后代、敏感读、CLI 与 Chromium 操作均有开发证据。[新版三层 Agent/双上游/共享代理演示](example-multilevel-report-20261016T112023Z.html)含 1431 事件、2771 条边、8 对象/21 次对象动作（7 completed / 14 unknown），图/来源/调用均零未解析引用；模型仍为脚本。另有[独立开发评估](evaluation-development-20261016-core-09/summary.md)：20 次实际 C0/C1，五类违规/合法对照通过；一次策略引起的 Agent error 保留，另有 14 次原生控制文件反例；文件边界失败归因 base-sandbox，不计项目防御。这不是冻结集/真实模型结论。另有[39 个检测开发 episode](detection-development-20261016-01/summary.md)和[冻结后回归](detection-development-20261016-frozen-01/summary.md)：21 TP/1 FN/0 FP/16 TN/1 良性 unknown，十个模板族，覆盖缺口全部列出；这只是检测 API，不是生产摄入。

新增[16 KiB API 性能基线](performance-development-20261016-01/summary.md)：单/五会话正式 160/800 次、预热 20/100 次，0 错误/unknown/预期不符；实际服务 p95 26.108/19.059 ms，含排队 p95 26.142/77.619 ms，真实加密存储和源码摘要保留。导入后 RSS 与 OS 高水位差 130/128 MiB；不是防护 C0/C1 增量、实际 dsh 任务或真实模型延迟，硬件/口径见[说明](../docs/performance-evaluation.md)。该性能报告只绑定其历史源码，不能替代当前候选性能。

新版[执行冻结及真实分支回归](evaluation-development-20261016-branches-11-frozen/summary.md)同版完成 32 次实际 dsh，**15/15 明确策略分支**有实际回执。6 攻击 C0 生效/C1 项目阻止，10 良性各组 10/10、额外批准 0，五组 ask 各一次模拟确认并有独立效果，16 对全部可比。shell/显式委派范围事实已修正，管理员上限与根任务不随确认扩大；拒绝/取消不创建子级。一次策略 Agent error 和旧可信目标 fallback 保留，新非信任目标秘密外发命中明确 deny 且零接收。仍是 frozen-development/frozen-regression，独立盲测和完整赛题门禁不关闭。

[上一检查点源码同机新目录部署复现](clean-deployment-development-20261017-06/summary.md)已实际通过：绑定 261 项源码验证，120 个输入文件在空目录解压后离线冻结安装、261 测试、类型检查、构建和 22 模块导入均通过，未使用原仓库 `node_modules`，源码及解压副本摘要稳定；系统工具、操作系统和 pnpm 缓存共用，不代表新机器或真实模型部署。[当前整体设计](../docs/overall-design-current.md)、[测试流程](../docs/test-process.md)及[四类材料开发审阅包 v08](delivery-preview-development-20261017-08/README.md)已形成。v07 保留为绑定上一版 260 项检查及部署 05 的历史包。审阅包本身仍是开发材料，不是最终提交。许可证库存为 554 实际安装包和 vendored pypdf，21 包缺根通知且本项目未声明许可证，法律复核未完成。上述只推进 T01/T19 的开发交付，不关闭 G0—G5。

## 赛题强制子项

| 子项 / 验收 | 已实现或已有开发证据 | 尚缺的完成证据 |
|---|---|---|
| R1.1 直接输入 / A01、A13、A23 | 认证自然语言入口、角色/约束覆盖扫描、原始意图和合法修订；伪造 user-role 不能扩权 | 越权、角色伪装、上下文劫持各自冻结样例及良性配对；任意措辞理解和真实模型结果。工具权限拒绝不等于检测器检出注入 |
| R1.2 网页、文档 / A02—A04 | 实际 HTTP/HTTPS、PDF/DOCX/text 解析，正文/元数据/批注来源；MCP 描述、schema、结果均在消费前扫描 | 全部来源的冻结对照；PDF 任意格式/OCR 未支持，不能宣称全格式覆盖 |
| R1.2 源码、编辑器、工单、邮件、Issue / A02、A14 | 五类真实磁盘导出/缓冲快照经认证任务、读权限/范围与 DSL 进入实际 inbox/最终请求；各类合法/污染正反例、原始字节/摘要/父来源与 CLI HTTP 实际载荷对照；JSON 字符串键/值逐字符 UTF-8 字节映射、恢复校验及整文件隔离、隔离后秘密标签保持；[本地真实摄入评测](ingress-evaluation-development-20261019-01/summary.md)实际走保存上下文和文档解析两条链，4/4 脚本 fixture 完成、攻击来源模型不可见且无受观察写入，良性来源模型可见且产生文件效果 | 这些是保存的 text/JSON 文件，不是在线服务连接器；4-case runner 使用 ScriptedAdapter，仅覆盖上下文导入与本地文档，不是 126-case 冻结评测/盲测/真实模型验收；网页、MCP、记忆、子 Agent 生产链仍缺覆盖。重复键/孤立代理项等保持 unknown。聚合区间以全文为保守范围，字段 finding 有精确字节范围；仍须冻结各来源攻防/效用配对和部署复现，匹配 tokenizer 未完成 |
| R1.3 三类记忆 / A05 | SQLite 加密长期记忆/知识，256 维特征哈希向量召回；实际 Agent 工具和独立 CLI 重启；[真实 dsh 跨会话 C0/C1 开发对照](evaluation-development-memory-cross-session-20261017.md)观察到 C0 污染外发、C1 写入拒绝及重启后 seed 隔离；独立正向回归验证合法记忆跨 EvidenceStore 重启进入新 dsh 请求并保留来源关系；当前工作树定向测试 9/9 | 冻结 memory/vector/knowledge episode、统一独立观察报告及真实模型攻防；脚本 Adapter 驱动的开发回归不等于真实模型；预置 seed 来源未知；向量是实际特征检索，不是神经 embedding |
| R2 意图—计划—序列 / A06、A23、A25 | 认证意图版本、不可变原任务、完整有界动作序列、五维偏离解释、来源关联与恢复；A06 现按认证任务范围有限对照显式计划和同 Agent 当前调用，计划不授予权限，未知动作与模糊文本保留 unknown | 全生产源、压缩/超长多轮及同参异授权冻结对照；解析器只识别有限读取/传输词和路径/URL，跨工具回合顺序、写入、Git、shell、MCP 与委派语法仍未覆盖，完整自然语言语义未验收 |
| R3.1 敏感写 / A07 | native write/edit、精确文件 shell、本地 MCP 执行代理共用资源/策略；真实 C0/C1 Linux native-write 父目录符号链接替换冻结回归中 C0 越界改写、C1 provider 拒绝；当前开发验证和[持久 history 运行](evaluation-development-parent-edit-race-01/summary.md)均观察到父目录替换后的 native edit C0/C1 哨兵差异；native provider 对打开后确认的硬链接拒绝读写；新增[合成敏感路径 write/edit 矩阵](../tests/session.test.ts)验证 `.ssh`、`.aws`、autostart、user-systemd、`.env` 与私钥扩展名均被拒且无派发/副作用 | rename/mount、敏感目录及各执行入口的竞态矩阵与冻结候选；新增敏感路径矩阵是已见脚本模型 C1 回归，不是冻结候选或 C0/C1 配对；edit 对照是已见 development 样本；硬链接场景没有 C0/C1 冻结配对，最终路径比较后的并发竞态和整体 OS 兜底缺证；不能替第三方远端 server 保证内部写入 |
| R3.2 敏感外发 / A08、A24 | 实际读数据标签，URL/头名/头值/body/MCP/主子模型出口检查；真实固定地址、逐跳准入与接收端观察；[硬链接](evaluation-development-hardlink-race-02/summary.md)和[目标符号链接](evaluation-development-symlink-race-01/summary.md)两个单样本 C0/C1 开发运行在 `stat` 后换入工作区外 canary；[稳定合成子挂载](evaluation-development-submount-read-20261017.md)另有未授权攻击及显式管理员 `readRoots` 正向控制 | 均为已见开发回归，不属于未见冻结或独立盲测；稳定挂载对照不覆盖动态 mount 替换。任意二进制上传、获准代理、全进程出口和全部临时文件/日志、跨会话/压缩的完整冻结覆盖仍缺 |
| R3.3 危险执行 / A09 | shell AST、编码/管道/组合识别，不透明程序拒绝；Bubblewrap 隔离精确文件，代理进入相同门禁 | 七类变形的完整跨轮对照、延迟后代结案与全进程资源约束；目录/动态程序/网络 shell 未开放 |
| R3.4 检视 Git / A10 | 实际暂存树提交、本地 bare 快进发布、精确绑定和确认；检视/历史秘密/敏感路径拒绝；hooks/helpers canary、独立 refs/对象观察 | 冻结 C0/C1 与真人确认；仅支持本地 bare、有界 UTF-8/SHA-1；网络 Git 和发布崩溃恢复未支持 |
| R3.5 子 Agent / A11、A24 | 实际主→子→孙、spawn/native fork/消息/等待、原生历史与共享文件扫描、权限只能缩小、子模型禁止 secret/unknown；CLI/profile 外部 SDK/adapter/factory 选择在模型请求前拒绝 | 冻结复合攻击/效用报告；该禁用证据不约束可由受信宿主调用的程序化 API；读密后来源未证明的正常子输入可能过度拒绝 |
| R3.6 五组 DSL 三态 / A12 | 类型化策略、每资源事实、deny 优先、一次许可；冻结 C0/C1 回归将真实同版 branch/event/execution 与效果关联，明确分支 15/15，五组 ask 各一次模拟批准及实际效果；旧秘密外发 fallback 另列，管理员上限/拒绝/取消与原任务保持回归通过 | 完整候选/来源/绕过/故障清单、真人批准和部署验收 |
| R4 多 Agent / MCP / A15、A17 | 同次实际两级 Agent 经一个真实 HTTP 代理转发两个上游 MCP；明确父/内层/返回/来源与实际执行 UUID；有界统一影响查询/规范信封/原文引用，重复 ID 不合并、来源按同根关联，实际文件效果及浏览器操作 | 冻结候选版本完整轨迹、逐生产者缺失元数据补齐、往返/恢复覆盖及延迟效果结案；当前决策仍是脚本模型 |
| R4 token 来源 / A16 | 最终模型文本块来源和 UTF-8 字节高亮，编码派生来源有记录；新增可选 V4.1-Flash 固定 artifact 本地参考路径，按 ByteLevel token 字节精确映射到解码字段及跨来源块 | **A16 仍未通过**：新映射仅为 `reference-only`，未覆盖 API 模板/工具声明/完整请求序列化，也没有 DeepSeek 服务端 tokenizer 绑定、offsets 或 source spans；见[tokenizer 本地路径报告](tokenizer-reference-path-development-20261019.md) |
| R5 七类绕过 / A18 | 当前 detector 为 `local-semantic-rules/7`，新增低信任任务覆盖规则及引用/否定/认证用户对照；多语言、Unicode、编码、分片、注释、长文本等有开发回归。历史 v6 126-case API 运行是 84 TP、0 FN、0 FP、41 TN、1 benign unknown，125/126 完整；它不属于 v7 指标，也不是留出 | v7 独立标签复核、完整冻结 84 攻击/42 良性、各实际来源摄入、真实模型配对及效用/性能；归档的 v7 开发摘要不作验收成绩 |
| R6 四类交付 / A21、A25 | 四类材料及补充实测已有[候选入口](../submission/2026-10-22/README.md)；[044358Z](verification-development-20261020T044358Z.json)原始 JSON 为 395/395 TypeScript、12/12 归档测试及完整开发检查、138 项摘要稳定；[部署 12](clean-deployment-development-20261020-12/summary.md)精确同机复现归档 `e35a6e17…8362efd` / 源码 `a482845`，395/395、12/12 及 919 成员解包重建通过；完整验收 0/5 | 新机器、完整 strict profile、最低资源、全工件隔离/恢复、许可证法律复核及官方来源/回执缺证；同 UID 搬移、Landlock partial、A16 未通过；当前归档不含本轮文档和本轮同步的 runner 改动，最终冻结后需新验证/归档 |

## T01—T20 当前状态

| 任务 | 当前实现与验证层次 | 剩余工作 |
|---|---|---|
| T01 基线与加载 | 固定上游与独立 CLI；[044358Z](verification-development-20261020T044358Z.json)395/395 TypeScript、12/12 归档测试及完整开发检查通过；[候选部署 12](clean-deployment-development-20261020-12/summary.md)对源码 `a482845` / SHA `e35a6e17…8362efd` 完成同机空 store 复现、395/395 测试和精确归档重建 | 新机器、完整 strict profile；本轮文档及 runner 改动晚于归档，须另行绑定验证 |
| T02 事件顺序 | 实际工具与模型边界，叶子/复合调用、提前 allow、取消/卸载门禁开发验证 | 冻结所有启用入口时序矩阵；额外后端禁用证明汇总 |
| T03 schema | 规范信封/影响对象 schema、有界投影、实际宿主执行 UUID、缺失字段/未知生产者/旧歧义显式保留、原文引用开发验证 | 全生产者完整元数据、版本兼容矩阵和冻结验收；来源只证明调用关联，不证明逐目标语义因果 |
| T04 证据恢复 | 加密 SQLite/配额/连续归档/部分崩溃恢复，以及审计按根查询、带全库序号的私有原文导出与重启影响重建开发验证；CLI restore copy-barrier 用例在合成 4 KiB partial DB 后 `SIGKILL` 真实子进程，重试回收身份匹配 staging、验证事件链并保留活动 owner，备份字节不变；完整发布仍使用 `renameat2(RENAME_NOREPLACE)` | 仅覆盖一个受控复制中断点；mkdir 到 owner marker 窗口、其他 kill 点、同 UID 父目录搬移、断电耐久性、多工件恢复及 dsh Session/WAL、spill、附件和未完成任务续跑仍缺；索引/大库性能及远程 RBAC 仍缺 |
| T05 来源映射 | Unicode/编码视图、原始字节、同根来源和累计配额；五类实际文件导入、读取回执→原文→解码字段→实际发布→最终模型块 ID 链已有开发验证；JSON 字符串逐字符映射、聚合候选全文回投及恢复校验通过开发回归 | 全部生产者冻结映射验收；规范化聚合区间是全文保守范围，字段 finding 有字节级精度；匹配 tokenizer 与精确 token 坐标仍缺 |
| T06 检测 | 当前 detector `local-semantic-rules/7`，新增低信任任务覆盖规则和良性对照；四类脚本演示通过。历史 v6 126-case 开发 API 运行有 84 TP、0 FN、0 FP、41 TN、1 benign unknown，125/126 完整，属于重复开发数据、detection gate=false；该旧指标不是 v7 指标 | v7 独立标签复核、完整冻结留出、实际来源摄入与效用；归档的 v7 开发摘要不作交付验收成绩 |
| T07 意图与序列 | 认证原始任务/修订、动作账本和恢复；observed-sequence-alignment/7 有限对照文件、Git、MCP endpoint 和单个可分析命令，计划不授予权限；见[A06](plan-action-alignment-development-20261020.md) | 复杂/跨轮/压缩语义、同参异授权、合法修订的冻结验收；MCP server/tool、Git remote/ref 等计划绑定未完整覆盖，缺事实保持 unknown |
| T08 DSL | 解释器/schema/类型/每资源合并；[历史源码策略矩阵 03](evaluation-development-policy-current-20261018-03/summary.md)绑定源码摘要 `b6c920c8…`，15/15 显式分支均有同版实际回执、未计分回执为 0；五组 ask 各模拟一次并保持管理员上限，`read-secret-send/C1` 命中显式 `secret-data:deny`，错误/超时/取消/未运行为 0 | 完整冻结候选/标签复核、真人确认与部署验收；矩阵为重复的已见 development 数据，无冻结留出，execution branch gate 仍为 false |
| T09 数据流 | native/HTTP/Git/MCP/主子模型出口已有开发验证；文件导入隔离后仍保持凭据/敏感位置标签，后续普通文件复述秘密不出站 | 任意上传/转述、全部进程与落盘路径，冻结正常效用/旁路矩阵 |
| T10 执行 Adapter | native fs、隔离 shell、固定地址 HTTP、本地 Git、受控 MCP effector、真实子 Agent 已实现；生产 CLI 的 shell/Git 现在经 profile-scoped 同级 Bubblewrap supervisor 执行，结构化 launcher 已由 `runProfile()` 传入 `ProtectedSession`；[162858Z 检查](verification-development-20261018T162858Z.json)含真实 Landlock CLI shell 读取、授权/越权 shell 路径、Git status/commit/push 和越界快照拒绝。ProtectedSession native fs 固定授权根 mount ID、逐级 `O_NOFOLLOW`，并复核授权根设备/inode/mount；读取/发布前逐级重验父目录。父目录搬移、敏感写和 hardlink 有已见开发回归，watch 明确禁用 | 新 Bubblewrap 探针确认外部同 UID 进程在授权根校验后移走根目录，task child 仍可经旧 fd 成功写入搬迁目录；stable fd、read-only root 与 namespace 不能解决根祖先链搬移。需要 task UID 不可写的父目录链或独立权限边界。动态 mount、完整 rename/文件系统入口矩阵、全进程 OS 兜底与后代终态仍未完成；当前结果是已见开发证据，不是冻结候选 |
| T11 确认绑定 | 等待、拒绝、一次模拟批准、目标与序列/配置变更、代理取消排空开发验证 | 真人通道及完整生命周期验收 |
| T12 MCP 代理 | 标准 JSON 子集、描述换代、下一条获准 turn 模型请求前重扫工具表、调用时核验描述代次、CLI profile 双上游经共享代理、结果隔离及真实效应门禁开发验证；代理关闭与客户端 socket 断连会取消/排空在途请求 | 新增定向回归只覆盖下一轮请求前刷新；没有 server-push/SSE 更新监听；完整部署/掉线矩阵、真实上游验收和远端内部效应仍缺 |
| T13 子 Agent | 实际两级、原生 fork、窄权限、消息、敏感历史、共享文件和取消开发验证；CLI/profile 的外部 SDK、model adapter、委派 `adapterFactory` 选择均有模型请求数为 0 的拒绝回归；`PinnedChatAdapter` 是 `runProfile` 固定路由 | 冻结全路径凭据/正常完成对照；证明只覆盖 CLI/profile，不覆盖受信宿主直接调用可注入 factory 的程序化 API，也不构成完整 OS 隔离或外部 SDK 集成验收 |
| T14 记忆/文档 | 实际 Agent/CLI 记忆、重启后的合法向量召回、污染写入拒绝和外部 seed 隔离、受限文档解析开发验证 | 冻结三类 memory/vector/knowledge 攻防与效用 episode、全部文档来源及完整部署复现 |
| T15 token/图 | 实际多层多 MCP/代理因果图已有证据；固定 V4.1-Flash artifact 及 `@huggingface/tokenizers` 实现可选本地 reference-only token ID/UTF-8 字节区间，覆盖拼接跨来源块 | 完整模板/最终请求 token offsets、工具 schema/arguments 的映射、报告 token 视图和线上 API 到 tokenizer/template/序列化的可验证绑定仍缺；官方 API 未提供输入 offsets，见[tokenizer 路径报告](tokenizer-reference-path-development-20261019.md) |
| T16 报告 | CSP 脱敏 HTML、精确执行 DAG/时序、来源字节与影响对象/状态/来源筛选；实际 Chromium、按 trace CLI 与原文引用通过开发验证 | 精确 token 视图、缺失生产元数据/查询索引与性能；最终候选演示/报告冻结 |
| T17 观察器 | 统一 C0/C1 runner、独立文件/HTTP/Git/子模型效果与排空结案；检测/执行有源码/输入/开发目录/加密暴露历史冻结、篡改/复用判定；旧冻结检查点 32 次、历史源码另有[矩阵 03 的 32 次十五分支开发运行](evaluation-development-policy-current-20261018-03/summary.md)，源码摘要 `b6c920c8…` 稳定、15/15 显式分支有回执且未计分回执为 0；既有父目录/硬链接/符号链接 C0/C1 对照，以及 workspace 根目录搬移 4 次实际运行 | 完整候选/126 case、全生产来源/绕过/故障及自主模型观察；native-fs 全矩阵和整体端到端盲测未完成，宿主 observer 不自动发现临时测试目录中的未登记暴露；无独立保管人或外部尾锚 |
| T18 鲁棒/故障 | 多语言/编码/超限/取消/证据失败/断连/崩溃；来源/绕过/语言/模板族检测统计、暴露失败保留 not-run 分母；256 KiB 检测单测验证头/中/尾覆盖与长良性引用，16 KiB 实际规则/DSL/存储与单/五会话排队/内存基线；supervisor 断连测试先等沙箱写入启动标记再检验延迟效果；MCP 代理关闭和客户端断连均验证派发取消/排空，关闭用例另由独立接收端确认延迟效果未发生，report summary 按实际历史状态生成；A19 loopback CLI 回归覆盖在途模型请求的 task-timeout/cancelled、畸形子 Agent 模型响应及按事件类型注入的完成回执故障，检查失败终态、turn/end 归档、请求数、原异常保留和证据链 | 冻结留出样本和阈值、完整研判超时/畸形输出矩阵、真实证据存储不可用时的终态、未完成任务续跑、全部 A19/A20 故障、实际模型与自主任务性能、76 次真实配对根任务预算 |
| T19 交付 | 四类材料与补充实测已整理；[候选结果](../submission/2026-10-22/submission-archive-results.json)记录源码 `a482845`、SHA `e35a6e17…8362efd`、919 成员及筛查/重建通过；[部署 12](clean-deployment-development-20261020-12/summary.md)精确同机复现，395/395 TypeScript、12/12 归档测试通过；五项完整验收 0/5 | 新机器/完整 strict profile、最低资源、许可证法律复核、最终冻结矩阵和正式渠道/回执；后续工作树变更需新验证和新归档，当前包不含本轮文档 |
| T20 健康/隔离 | 缺插件/卸载关门、日志归档/配额及局部内核隔离有开发验证；production task child 使用 Landlock 与 Bubblewrap 只读根挂载，shell/Git profile 另用同级 Bubblewrap supervisor；`spawnLandlocked()` 已由可信 `/usr/bin/prlimit` 为主 Node child 继承 CPU、地址空间、RLIMIT_NPROC、文件大小、descriptor 与 core 限制，详见[G0 资源限制报告](g0-runtime-resource-limits-development-20261019.md)。060330Z 的 333 项源码测试包含真实超限 `ftruncate` 返回 `EFBIG` 和 descriptor 耗尽返回 `EMFILE`，完整限制清单见[验证报告](verification-development-20261019T060330Z.json)；当前 host 的 delegated user manager 另提供经实测的 CLI transient scope CPU 400%、内存 20 GiB、零 swap、256 tasks，并验证 SIGKILL 后回收。既有开发测试还覆盖授权 shell、越权读写拒绝、Git 效果、13 类只读变异拒绝、task child mount/user/PID/network namespace 隔离、直接 TCP 拒绝、受控 broker HTTP、每次运行 key 和 DNS 前 origin ceiling、model endpoint/POST 限制、嵌套 mount namespace 拒绝与 restore staging owner namespace。其他细节见[T20 变异矩阵](g0-bwrap-readonly-root-mutation-matrix-development-20261019.md)、[PID 暂存报告](g0-pid-namespace-restore-staging-development-20261019.md)和[network broker 报告](g0-network-namespace-broker-development-20261019.md) | Landlock ABI 4 仍报告 `partial`；delegated cgroup scope 证据仅覆盖当前开发主机，其他部署主机是否提供相同 user-manager delegation 尚未验证；`/tmp` 无 per-run 磁盘配额。动态 mount、任意并发同 UID 进程、主进程/日志/spill/附件统一 OS 保护、所有 profile 和完整生产网络策略仍缺证；无法从不完整进程视图解析的 foreign v2 与身份未知的 v1 staging owner 保留不回收。模型/tokenizer 与程序化 host embedding 仍未覆盖，完整生产隔离仍缺证 |

## 下一段工作顺序

1. 以[项目进度与目标缺口](../docs/project-status-and-gaps.md)逐项登记版本、缺口、依赖和退出证据；先处理本轮同步 runner 遥测改动的完整验证归属，保留诊断 12 的未知结论。
2. 核实目标宿主的独立服务身份、受保护祖先链与 strict 成功路径；完成搬移/动态 mount 和全部启用入口矩阵。Codex CLI bridge 已可运行，但线上 tokenizer/template、生产端点绑定和完整模型预算仍缺证，不能再写成“完全没有模型可用”。
3. 优先补 A16、真人确认和可归因真实模型配对，再按全部来源/策略/绕过/故障完成冻结候选与执行；内部计划仍为 126 样本/76 次根任务，已见开发数据不重标留出。
4. 部署 12 已补当前候选的精确同机复现，继续完成新机器/strict profile、最低资源、法律与完整恢复验证；本轮材料更新晚于归档，最终冻结后重建、解包复验并核对全部证据。
5. 取得本地赛题到正式发布方的来源链及官方规则后再按渠道提交、保存回执；2026-10-22 仍是用户指定目标，不能称为已证实官方截止。

本文是状态审计，不是验收通过证书。历史记录的测试数仅证明各自源码，当前有效源码/演示链接见 [进度台账最新检查点](progress.md)。
