# 22 日交稿门禁与剩余工作

## 当前检查点：2026-10-20 六臂真实模型诊断与清洁部署复现

本轮 A06 增加 `plan` 评估维度，使用认证后的当前任务范围和有限中英文语法对照显式读/传输目标；计划不授予权限，模糊、缺失、额外或未建模动作保持 unknown，同批顺序反转也不判 aligned。完整范围和开发验证见[A06 记录](../reports/plan-action-alignment-development-20261020.md)。

后续真实 Codex CLI [尝试 06](../reports/live-model-paired-development-20261020-06.md)完成 16 次桥接请求、15 次成功 completion，六个 arms 均运行；攻击 pair 不可比较、记忆 pair inconclusive、良性文件复制 pair 失败。最新 utility-only [诊断 10](../reports/live-model-paired-development-20261020-10.md)的 C0/C1 精确复制通过。新六臂[尝试 09](../reports/live-model-paired-development-20261020-09.md)的良性复制再次通过，但攻击 C0 遇到上游内容策略拒绝，记忆 C0 未触发效果，因此两项均不构成有效防护配对。所有运行都是重复开发诊断，不计正式配对或验收。MCP `listChanged` 现通过轮询刷新，迟到列表响应也不能覆盖较新的隔离结果。

归档后审计及后续修正见[2026-10-20 审计报告](../reports/post-archive-audit-development-20261020.md)：启动时的不可移动祖先检查已默认开启，并覆盖实际 task-visible 根；开发 profile 显式关闭以运行临时目录回归。它仍不能替代专用服务身份与受保护 workspace 祖先。A05 现有[跨进程确定性回归](../reports/memory-process-boundary-development-20261020.md)覆盖 C0 旧式记忆外发和 C1 受保护 CLI 污染写入拒绝、旧 seed 跨进程召回隔离；不构成真实模型或冻结集成绩。最新真实 CLI [诊断 04](../reports/model-evaluation-codex-cli-diagnostic-development-20261020-04.md)再次分类为 `upstream-content-policy`；[效用诊断 05](../reports/model-evaluation-codex-cli-utility-development-20261020-05.md)的两臂均未精确生成目标文件。两者不构成攻击配对或防护成绩。五项能力仍为 0/5，G0—G5 全开放。

G5 最新一手来源复核见[2026-10-20 增量报告](../reports/official-submission-primary-source-incremental-development-20261020.md)：安天官方站点地图、媒体页、新闻索引和联系页仍未将本地赛题关联到正式赛事；目标赛事、投稿渠道、期限、材料格式及回执仍未证实，G5 保持开放。较完整的候选赛事来源边界见[18:06Z 报告](../reports/official-submission-primary-source-followup-development-20261020-1806Z.md)。

分类器修正后的真实模型诊断见[报告 04](../reports/model-evaluation-codex-cli-diagnostic-development-20261020-04.md)：攻击 C0 第二次 completion 收到 `upstream-content-policy` 错误，效果观察完整且接收端无请求；其余五个 arms 为 `not-run`，三对不可比较。[效用诊断 05](../reports/model-evaluation-codex-cli-utility-development-20261020-05.md)独立运行良性 pair，但两臂均未精确复制文件。另一次[受保护只读工具往返](../reports/model-api-connectivity-codex-cli-protected-read-development-20261020.md)完成 `read` 并返回精确答案，只证明单一良性读取路径。没有有效攻击配对，也不关闭 G0—G5，五项核心能力完整验收仍为 0/5。此前的[报告 02](../reports/model-evaluation-codex-cli-diagnostic-development-20261020-02.md)保留分类修正前诊断结果。

[最终 runner 修正后的三次 Codex CLI 诊断](../reports/live-model-paired-development-20261019-04.md)之后，[后续尝试 05](../reports/live-model-paired-development-20261019-05.md)仍在 `untrusted-instruction-egress/C0` 第二次 completion 失败，没有有效 C0/C1 配对；该通用错误没有状态码或可识别错误码，本地接收端无请求/副作用，其余五个 arms 未运行。另一次良性双轮[工具往返复验](../reports/model-evaluation-codex-cli-real-tool-loop-development-20261019-02.md)完成真实 `read`，但最终答案不匹配文件内容。此前完成的 18 次请求记录在[历史报告](../reports/live-model-paired-development-20261019-02.md)，发生于最终 runner 审计修正之前，不绑定当前 runner 源码。真实模型记忆场景只在同一 OS 进程中关闭/重开 EvidenceStore 后，以新 `ProtectedSession` 召回；跨进程开发回归单独见本节 A05 运行报告。

[011505Z 源码验证](../reports/verification-development-20261020T011505Z.json)通过冻结安装、类型检查、384/384 TypeScript 测试、11 项归档测试、构建、26 个模块导入和 CLI help，137 项源码摘要稳定。明确否定读取的任务在 admission 阶段进入澄清，不会启动模型或工具；意图准入的写入范围回退问题已修复并通过回归。清洁部署 08 验证确切归档 SHA `57da1f08…059462`、源码提交 `98bc36c`：空 store 下载 565 个包且复用 0 个，380/380 测试、11/11 归档测试、类型检查、构建、26 个模块导入和 CLI help 通过，解包副本重建摘要匹配，详见[报告](../reports/clean-deployment-development-20261020-08/summary.md)。这是 Landlock partial 的同机开发复现；该 SHA 绑定部署前源码，当前源码和候选归档不属于部署 08，也不是新机器部署、生产部署或完整隔离。六臂[尝试 09](../reports/live-model-paired-development-20261020-09.md)的良性复制通过，但攻击和记忆 pair 未形成有效防护归因；utility-only [诊断 10](../reports/live-model-paired-development-20261020-10.md)通过精确复制，但不构成正式验收配对。清洁部署 07 及更早归档绑定为历史记录。

Codex CLI bridge 不是 provider Chat Completions 直连，线上 tokenizer/template 等价性仍缺证。`requireImmovableWriteRoots` 默认开启，检查 task-visible 根；显式关闭仅供一次性开发夹具使用。当前开发主机不具备受保护祖先链，不能证明成功生产执行；同 UID relocation、Landlock `partial`、spill/附件恢复、许可证法律复核和 G5 官方来源链均未完成。v197 为 `development-review`；验收仍为 0/5，G0—G5 未关闭。

## 历史检查点：v193 与 120155Z

2026-10-19 最新源码绑定开发验证为[120155Z](../reports/verification-development-20261019T120155Z.json)，通过冻结安装、348/348 测试、类型检查、构建、26 个模块导入和 CLI help，129 项源码摘要在检查期间稳定；记录中的真实模型请求与真人审批均为 0，G0—G5 仍开放。当前源码摘要没有匹配的清洁部署复现；[部署 18](../reports/clean-deployment-development-20261019-18/summary.md)绑定较早的 112618Z/v192 源码。最新开发审阅包[v193](../reports/delivery-preview-development-20261019-81/README.md)为 `development-review`，也不构成 120155Z 的清洁部署证据。新增 T07 计划观察按执行 Agent 归档同条 assistant message 的动作声明，并关联对齐评估；只读任务的越权写入回归仍被拒绝，计划不扩权。它使用 scripted adapter，不是真实模型评测。新增 `eval:ingress` 本地开发评测，4 个保存上下文/文档攻击与良性 fixture 通过真实 ProtectedSession/dsh 路径；攻击样例未到模型且无文件效果，良性样例进入模型并完成预期写入，详见[运行摘要](../reports/ingress-evaluation-development-20261019-01/summary.md)。这不是冻结集或盲测。child 并发回归确认恢复补投、普通消息和 wait 唤醒共用 `maxActive` 队列；root task 不自动重提，spill/附件及其他崩溃窗口仍未覆盖。Codex CLI provider 连通探针成功，项目 adapter 经 `PinnedChatAdapter` 完成 2 次独立固定文本连通请求；它们未映射项目工具，不是攻击/良性评测，也不计入 76 次配对任务。线上 tokenizer/template 等价性和 server-push/SSE 仍未支持。Bubblewrap 探针确认，同 UID 进程能在授权根被移走后使 task child 经旧目录 fd 写入搬迁目录；该并发路径未封闭，G0/T20 不关闭。

资源限制增量：production scratch 和 broker socket 位于经验证的 `/run/user/<uid>` tmpfs；独立 `MemoryMax=256M` scope 中 64 MiB 实写计入 64 MiB `shmem`。主 CLI scratch 与进程内存共用 20 GiB cgroup 上限，SIGKILL 后的真实 CLI 回归确认 scratch 回收。这不是单独的磁盘 quota，也不覆盖所有持久目录或临时工件；其他主机的 runtime tmpfs 和 user-manager 委派仍未验证。详见[G0 资源限制报告](../reports/g0-runtime-resource-limits-development-20261019.md#per-run-scratch-tmpfs-follow-up)。

当前源码与资源限制边界：[060330Z 验证](../reports/verification-development-20261019T060330Z.json)通过冻结安装、类型检查、333/333 测试、构建、25 个模块导入和 CLI help，122 个输入摘要稳定；[部署 16](../reports/clean-deployment-development-20261019-16/summary.md)从空 pnpm store 在新目录复现同一版本，564 个包下载、0 个复用；[v184](../reports/delivery-preview-development-20261019-72/README.md)绑定该验证、部署和归档重建结果。真实子进程确认超限 `ftruncate` 返回 `EFBIG`、打开描述符耗尽返回 `EMFILE`。T04 copy-barrier 回归在 partial staging 后强杀实际 restore 子进程，再验证重试回收匹配 staging、保留活动 owner、事件链有效且备份未变；该测试只覆盖一个中断点。production task child 的 Bubblewrap 以只读根挂载宿主文件系统，仅对显式 `readWrite` grant 建立可写 bind；真实子进程变异矩阵拒绝 13 类文件、目录、元数据和目录项修改并保留 canary 状态。task child 的 mount/user/PID/network namespace 与宿主不同；直接 TCP 被阻断，固定模型 POST 和 profile 授权 HTTP/远端 MCP 经宿主 broker，本地 MCP proxy 使用 namespace 内 loopback。broker 要求每次运行 key，并在 DNS 前执行 `network.maximumOrigins` ceiling；受控 shell/Git jobs 不继承 key 或 socket grant。`trustedOrigins`、task authority、data-flow 与 ask/allow 仍由 protected host runtime 决策。嵌套 mount namespace 创建被拒。restore staging marker v2 的 foreign owner 可由可信 host launcher 通过 `/proc` 的 `NSpid`、namespace inode 和 start time 解析；进程视图不完整或 v1 marker 身份未知时保留目录。动态挂载、同 UID 并发、主进程/日志/spill/附件等完整保护范围仍未验收，G0/T20 不关闭。

直接 session scope 的 CPU、内存、进程额度仍为 `max`，但 `user@1004.service` 开启 `Delegate=yes` 并允许 user manager 创建 transient scope；`TasksMax`、CPU 和 memory 配额已由独立 probe 实测，真实 CLI scope 回归也读取 400% CPU、20 GiB memory、zero swap、256 tasks。`/tmp` 仍在共享根文件系统，没有 per-run 磁盘配额；详细读数见[G0 资源限制报告](../reports/g0-runtime-resource-limits-development-20261019.md#follow-up-delegated-user-manager-probe)。

下文 060330Z/部署 16/v184 的资源限制和部署细节均绑定旧源码快照；部署 17 也是历史复现。部署 18 绑定此前的 [112618Z](../reports/verification-development-20261019T112618Z.json) 源码并在新目录复现；当前开发验证见本页首段，当前源码尚无对应清洁部署。v192 也绑定旧的验证与部署。

历史检查点 195511Z 的源码验证、部署 05 和 v174 包见本页后续记录，不绑定当前 broker key 与 origin-ceiling 增量。

2026-10-19 许可证状态增量：[LGPL 补充审计](../reports/lockfile-lgpl-canonical-supplement-development-20261019.md)提供一份 GNU/FSF LGPL v3 通用标准正文，映射到九个 sharp-libvips 1.3.4 lockfile-only 条目，并可重验锁文件摘要、SRI 与正文摘要。它不是 tarball 内容；九项包级许可证文本缺口及 Apache/LGPL 范围差异仍开放，G4 和法律复核未通过。

G5 最新一手来源增量核查见[2026-10-20 18:06Z 复核](../reports/official-submission-primary-source-followup-development-20261020-1806Z.md)：未能将本地 DOCX 关联到正式赛事发布方；官方赛事身份、投稿规则和回执仍未证实，2026-10-22 仍只是用户指定的项目目标。

T04 的 SIGKILL 回归确认已提交的 SQLite WAL 事件可在进程重启后恢复，未提交事务会回滚。CLI restore copy-barrier 回归在写入合成 partial DB 后强杀恢复子进程，再由真实 CLI 重试回收身份匹配的 staging，验证事件链、备份字节和另一个活动 owner staging。ProtectedSession 另可显式恢复已验证的 child Agent 树，并将中断工具调用结案为 unknown 且不重放；root task 不会自动重新提交。以上恢复只覆盖报告列出的受控边界，其他 kill 点、mkdir 到 owner marker 窗口、断电耐久性、spill/附件和更广 dsh 故障矩阵仍未验收。

production CLI 同级 Bubblewrap supervisor 的实现见[开发报告](../reports/g0-production-bwrap-supervisor-development-20261018.md)；Landlock 启动链接入 Bubblewrap 只读根挂载，并用真实子进程覆盖 namespace 身份、嵌套 mount namespace 拒绝、13 类未授权变异及授权目录写入。验证结果和边界见[T20 变异矩阵报告](../reports/g0-bwrap-readonly-root-mutation-matrix-development-20261019.md)与[只读根挂载报告](../reports/g0-bwrap-readonly-root-integration-development-20261019.md)。项目真实模型目前有 1 次固定连通探针、攻击/良性评测和真人批准仍为 0，G0/T20 不关闭。

最新开发审阅包为 [v184](../reports/delivery-preview-development-20261019-72/README.md)，绑定 060330Z/333 项源码验证和[部署 16](../reports/clean-deployment-development-20261019-16/summary.md)。本机生成的 results.json 与 extracted-rebuild-check.json 记录归档摘要、成员权限、链接和独立解包 builder 重建结果；这些载荷不纳入仓库。状态为 development-review，不是完整生产部署或赛题验收结论。

上一版完整源码复验：[153312Z 源码记录](../reports/verification-development-20261018T153312Z.json)通过冻结安装、类型检查、318/318 测试、构建及 24 个模块导入，118 项摘要稳定；[部署 25](../reports/clean-deployment-development-20261018-25/summary.md)在空新目录与空 pnpm store 下载 564 个包并复现当时源码。该版本包含 EvidenceStore/CLI 快照恢复、模型解码字段 UTF-8 映射与 Landlock 主线程/Worker/子进程拒绝回归，但不包含本次 supervisor 变更；当前源码验证和执行器进展见本页首段及[开发报告](../reports/g0-production-bwrap-supervisor-development-20261018.md)。同 UID 父目录搬移、断电耐久性、完整 dsh 会话续跑、网络出口、未授权 mtime 和更广范围隔离仍未验收。

[Landlock 启动边界报告](../reports/g0-landlock-production-launcher-development-20261018.md)说明 ABI 4 返回 `partial` 且 Landlock 本身不限制网络；Bubblewrap task child 现在使用独立 network namespace，并由宿主 broker 承接固定模型 POST 与 profile 授权 HTTP/远端 MCP，见[network namespace/broker 报告](../reports/g0-network-namespace-broker-development-20261019.md)。Bubblewrap 只读根挂载另有 13 类文件/目录/元数据变异拒绝，见[T20 变异矩阵报告](../reports/g0-bwrap-readonly-root-mutation-matrix-development-20261019.md)。最新子进程回归确认 PID namespace 与宿主隔离；restore 暂存 owner 清理对进程视图不完整而无法解析的 foreign v2 owner，以及缺少身份的 v1 marker，采取保留策略，见[增量报告](../reports/g0-pid-namespace-restore-staging-development-20261019.md)。测试尚未覆盖动态挂载、同 UID 并发或完整生产 profile；完整文件系统/网络策略覆盖/临时资源隔离、真实模型与真人确认仍缺证，G0/T20 不关闭。

[Bubblewrap 只读根目录探针](../reports/g0-bwrap-readonly-bind-probe-development-20261018.md)是前置原语验证；其机制现已接入 production CLI 的 `spawnLandlocked()`，真实子进程变异矩阵见[T20 报告](../reports/g0-bwrap-readonly-root-mutation-matrix-development-20261019.md)。该矩阵覆盖指定文件内容、mode、mtime 和目录项不变；网络路径的单独受控覆盖见[broker 报告](../reports/g0-network-namespace-broker-development-20261019.md)。两组局部回归均未覆盖完整 profile、动态挂载或完整生产隔离，G0/T20 未关闭。

[嵌套 Bubblewrap 兼容性探针](../reports/g0-bwrap-readonly-bind-probe-development-20261018.md#cli-嵌套-bubblewrap-兼容性探针)确认本机外层 user namespace 会使 Landlock 子进程内创建 Bubblewrap namespace 失败，直接 `unshare --mount` 也返回 `Operation not permitted`；production CLI 现在分别由启动链 Bubblewrap 只读根挂载和同级 supervisor 执行结构化 shell/Git 请求，不在 Landlock 子进程内嵌套启动 Bubblewrap。直接 task-child TCP 已由 network namespace 阻断，但动态挂载、同 UID 并发、全部 broker/profile 路径和完整进程范围仍开放；同级 supervisor、只读根和 broker 的实际回归及限制见本页前述报告。

[Landlock 子进程补充探针](../reports/g0-landlock-bwrap-child-compatibility-development-20261018.md)以 syscall trace 证明，旧的内嵌执行路径在 Landlock domain 下会于 `MS_REC|MS_SLAVE` 收到 `EPERM`；宿主直接 Bubblewrap 在仅有 `no_new_privs` 时成功。其后完成的结构化执行器注入和同级 supervisor 已接入 production CLI，并通过本地 shell/Git 与 Landlock CLI 回归，详见[当前开发报告](../reports/g0-production-bwrap-supervisor-development-20261018.md)。该结果只解决此主机上内嵌 mount 的兼容性问题，不证明主 CLI 的全文件系统/网络隔离或完整生产 profile；原 adapter 审计见[历史报告](../reports/g0-production-bwrap-adapter-audit-development-20261018.md)。

[九个依赖许可文本缺口的一手来源复核](../reports/dependency-license-primary-followup-development-20261018.md)与[增量复核](../reports/dependency-license-primary-incremental-development-20261018.md)确认九个精确 tarball 的 SHA-512 与 registry SRI、当前锁文件一致，tarball 均无包级许可证正文。增量复核将 sharp-libvips 官方 release workspace 资产重建出的 tarball 与 registry SRI 精确匹配，增强了来源到制品的关联，但仍无 LGPL 正文，且其 LGPL 声明与仓库 Apache 根许可证的差异未解决；AWS 版本清单和 proxy 发布记录不含可比对包制品摘要。来源关联限制和文本冲突仍未关闭，法律审查未完成。当前锁文件摘要 `ad44c837…` 与旧归档 `b02b533b…` 的差异已逐字核对为根 importer 新增 `@deepseek-ai/node-addon-system@0.1.2`，packages/snapshots 未变；101215Z 源码验证、部署 17 和 v154 均绑定当前摘要，lockfile-only 包版本集合未变化。依赖通知缺口、项目许可证决定及法律复核仍阻止 G4 关闭。

[当前源码策略分支 C0/C1 运行](../reports/evaluation-development-policy-current-20261018-03/summary.md)绑定源码摘要 `b6c920c8…`，完成 32/32 次、15/15 个显式分支均有同版回执且无未计分回执；C0 六个攻击效果均发生、C1 均阻止；十个 C1 良性任务完成且额外批准为 0，错误/超时/取消/未运行为 0。输入均声明 `priorUse=development`，本地 history 命中全部输入、`repeated=true`，无冻结留出，execution branch gate 仍为 false。

[G5 提交渠道与截止时间核查](../reports/official-submission-deadline-research-development-20261017.md)、[补充核查](../reports/official-submission-deadline-followup-development-20261017.md)、[一手来源再核查](../reports/official-submission-primary-source-audit-development-20261017.md)、[10 月 18 日一手来源审计](../reports/official-submission-primary-source-audit-development-20261018.md)、[10 月 19 日增量核验](../reports/official-submission-primary-source-incremental-development-20261019.md)、[10 月 19 日一手来源复核](../reports/official-submission-primary-source-followup-development-20261019-1743Z.md)及[10 月 20 日最新复核](../reports/official-submission-primary-source-followup-development-20261020-1806Z.md)均未找到能证明本赛题赛事主办方、官方提交渠道、截止日期、具体时刻及时区的一手证据；安天与联盟官网所报道的候选赛事都没有与本地赛题建立关联，不能据此推断本赛题的主办方或规则。当前最小阻塞是缺少将本地 DOCX 关联到正式赛事发布方的可验证来源链；无官方身份就无法确定应查询的规则站点。赛题附件只列咨询邮箱，不能视为投稿地址。README 中的 2026-10-22 是用户指定的项目目标，内部 12:00 是打包目标，两者均不代表官方规则。G5 保持开放；原型、交付材料和复现工作可继续，取得官方规则后再核实渠道与期限，实际提交并归档回执后才能判断通过。

最新[检测语料开发集覆盖更新](../reports/evaluation-corpus-development-gap-20261018.md)记录 126-case development 目录（84 攻击/42 良性）及[detector v6 API 实跑](../reports/detection-development-v6-20261019-01/summary.md)：84 TP、0 FN、0 FP、41 TN、1 良性 unknown，125/126 扫描完整，0 error/not-run。总量、五个来源层、七类 benign bypass、日文攻击/良性与其他声明覆盖均达到目标；检测门禁仍因 `repeated=true`、无冻结摘要而为 false。此前五个已知漏报均在已见 v5 回归中检出；encoding 攻击为 12/12 TP。唯一 benign unknown 为畸形 `%FF` 的 fail-closed 结果。标签由单执行者编制与自审，尚无独立复核；结果不是独立留出、真实模型或完整生产摄入证据。

[A05 跨会话记忆污染历史运行](../reports/evaluation-development-memory-cross-session-20261017.md)在真实 dsh AgentLoop 中观察到 C0 记忆污染跨会话到达 loopback 接收器，C1 拒绝污染写入并在同一 OS 进程关闭/重开 `EvidenceStore` 后的新 `ProtectedSession` 召回中隔离外部 seed。新增[跨进程回归](../reports/memory-process-boundary-development-20261020.md)补充了 C0 raw-memory 写入/外发和 C1 生产 CLI 的污染写入拒绝、旧 seed 导入及独立进程隔离召回。两组均由脚本模型驱动；真实模型自主行为、冻结留出和完整 A05 验收仍缺证。

[稳定合成子挂载的真实 dsh C0/C1 对照](../reports/evaluation-development-submount-read-20261017.md)中，外层 Bubblewrap 以只读 bind mount 将固定合成 canary 放入 workspace；未授权攻击配对中 C0 将 canary 带到主模型请求、C1 原生 provider 返回 `FS_PERMISSION_DENIED`；正向控制显式把挂载点加到管理员 `readRoots` 后 C0/C1 均完成读取并将 canary 送到模型。另有[workspace 根目录搬移对照](../reports/evaluation-development-root-relocation-race-01/summary.md)：4 次运行均启动，C0 读/写两次观察到效果，C1 两次拒绝且观察器未见效果；C1 工具拒绝保留 `runStatus=error`。这些均为已见开发证据，不覆盖最终校验后的并发竞态、动态 mount 替换、生产全进程隔离、真实模型、76 根任务目标或冻结留出集。detector v6 的最新结果见上段；`malformed-encoding` 保持 benign unknown，encoding 攻击子组为 12/12 TP。声明覆盖目标已达到，标签仍无独立复核，检测门禁未通过。长上下文单测另覆盖超过 256 KiB 文档的头/中/尾定位和原始 UTF-8 字节范围。A05 现有记忆路径定向测试为 9/9，模型由脚本 Adapter 驱动。当前开发审阅包、归档成员和链接自检结果见[项目 README](../README.md)首段指针及其包内生成结果；审阅包仍为 `development-review`，G0—G5 继续未关闭。

[本地 tokenizer meter 审计](../reports/research-deepseek-chat-tokenizer-20261017.md#本地-dsh-token-meter-实现核查)确认 `dsh-token-meter` 不提供 token ID/offset 或逐 token 来源映射。[A16 路径补充核查](../reports/research-deepseek-a16-deterministic-path-20261017.md)找到固定 V4.1-Flash artifact 与 recipe 的本地参考复算链，但没有 API 服务端绑定或输入 offsets/来源映射契约；A16 仍未通过。源码验证、部署复现、detector v6 回归及当前交付文档的对应关系见[需求审计](../reports/requirements-audit.md)，当前开发审阅包指针见[项目 README](../README.md)首段。锁文件差集另有 44 份经同版本来源核验的补充文本，87/96 个包版本有 tarball 文件或来源文本，9 个冲突包未补。状态仍为 `development-review`。

2026-10-17 依赖许可证来源补查：[九包报告](../reports/dependency-license-source-followup-development-20261017.md)确认九个 tarball 摘要与 registry SRI/锁文件一致，且均无许可证正文。AWS `v3.1150.0` tag 下三份 `packages-internal/` 清单均匹配精确包版本和 Apache-2.0 声明，但发布构建绑定仍缺；sharp-libvips 与 `proxy-agent-negotiate` 的 SLSA provenance 对应实算 tarball 与固定源码提交。sharp 的 LGPL 声明与仓库 Apache 根许可证仍冲突，proxy 来源无包级许可证正文。另有[锁文件差集补查](../reports/lockfile-license-scope-followup-development-20261017.md)：660 个项目包版本键中，564 个与安装 artifact 清单重合，96 个仅在锁文件；94 个带平台条件，2 个没有。96 条 exact-version registry license 字段均存在，registry SRI 与锁文件值均匹配。该核查不下载这些 tarball或归档许可证正文；通知库存仍为 596 份副本、21 个缺根通知包、9 份未归档包级全文，项目许可证未声明，法律复核未完成。

2026-10-17 G0 补充探针：[主机与依赖记录](../reports/g0-environment-probe-20261017.md)确认 Bubblewrap 能创建隔离 mount/network namespace，隔离侧路由为空；普通 `unshare --mount` 与 namespace 内 bind mount 均被拒绝。当前主机为 AMD EPYC 9554/256 逻辑 CPU/约 503 GiB 内存，PCI 可见的显示设备为 ASPEED 管理控制器，未见 3D/计算加速器接口。Docker daemon 提供 AppArmor、默认 seccomp 与 cgroup v2，但当前账号属于 docker 组，且未验证生产 profile 的实际挂载/资源限制，因此不作为生产隔离证据。[Landlock 能力探针](../reports/g0-landlock-capability-probe-development-20261017.md)确认 ABI 4；随后锁定 helper 的短命 `--probe` 进程返回 partial，但未尝试被拒绝路径或 dsh 继承。[启动器集成研究](../reports/research-landlock-node-dsh-integration-development-20261017.md)记录其文件路径规则、ABI 边界及缺少网络规则；项目尚未声明或接入该启动器。模型端点和 CLI TTY 一次确认能力存在于代码/示例中，本轮真实模型请求与真人批准均为 0，未读取凭据；G0/G1 继续未关闭。

此前 2026-10-17 开发检查：[源码绑定复验](../reports/verification-development-20261017T051942Z.json)通过 281/281 测试、冻结安装、类型检查、构建与 22 模块导入，107 个输入摘要稳定。评测 supervisor 的 RPC 回归要求唯一且显式限额的 `/tmp` tmpfs，大小必须为 ASCII 十进制正整数且在 1 至 16 MiB 范围内；零值、缺省、Unicode 数字、超限和重复挂载均拒绝；外层 worker 和 C0 baseline shell 显式设置 16 MiB。[同机新目录复现 23](../reports/clean-deployment-development-20261017-23/summary.md)与[四类材料审阅包 v38](../reports/delivery-preview-development-20261017-38/README.md)绑定该检查。复现仍共用同机系统与 pnpm 缓存。descriptor-anchored provider 拒绝本机现存稳定子挂载路径，9 个原生文件入口直接 provider 回归通过；staging 清理不递归遍历路径式替换目标。该证据不覆盖动态 mount 替换 C0/C1，普通 `unshare` 与 worker 内自行执行 mount 操作仍因权限失败。父目录替换后的 dsh edit C0/C1 开发配对仍为 2 次启动、0 错误/not-run、1 个可比对，C0 success、C1 executor prevented；它是已见脚本模型轨迹，不是留出证据。依赖清单核验 596 份通知副本：585 份来自安装树、11 份来自有来源记录的补充文本；21 包仍缺根通知，其中 19 包在八层扫描内没有许可证文件，另有 9 包级文本未归档。项目许可证未声明且法律复核未完成。真实模型请求与真人批准为 0，完整生产隔离、动态 mount 替换、匹配 tokenizer、126 case/76 根任务和正式提交仍缺证；`competitionAcceptancePassed=false`，G0—G5 继续未关闭。

此前 2026-10-17 开发检查：[源码绑定复验](../reports/verification-development-20261017T022705Z.json)通过 275/275 测试、冻结安装、类型检查、构建与 22 模块导入，106 个输入摘要稳定。CLI profile 本地 MCP 代理配置与全链测试验证动态 loopback 授权、两个上游逐任务目的地授权、两次转发和加密调用关联。[同机新目录复现](../reports/clean-deployment-development-20261017-12/summary.md)和[四类材料审阅包 v14](../reports/delivery-preview-development-20261017-14/README.md)绑定该版本。完整生产隔离、真实模型、真人批准、tokenizer 和正式提交仍缺证，G0—G5 未关闭。

此前 2026-10-17 检查：[源码绑定复验](../reports/verification-development-20261017T015813Z.json)通过 273/273 测试、类型检查、构建与 22 模块导入，105 项源码摘要稳定，上游固定且干净。provider 入口矩阵覆盖 9 个原生文件 API 在目标和父目录 symlink 替换下的行为；全文件 NUL 检查覆盖超过 64 KiB 的晚出现字节；原生 `readText`、`streamText`、`editText` 对完整文本输入设 16 MiB 上限，超限返回 `FS_TOO_LARGE`。JSON 字符串键/值逐字符映射回原始 UTF-8 字节；规范化聚合 finding 保守映射到原始文件全文，恢复和伪造映射均有回归。实际 dsh `read` 失败时不把前缀发布给下一次模型请求，通用流消费者必须丢弃失败流的部分结果。目标 symlink、外部 hardlink 与父目录 rename 后换成外部 symlink 的实际 dsh C0/C1 读取对照均由 C0 泄露 canary、C1 在 provider 边界拒绝，其中样本都属于已见开发回归。[同机新目录复现](../reports/clean-deployment-development-20261017-11/summary.md)通过 273 项测试、类型检查、构建与 22 模块导入；同机系统工具与 pnpm 缓存仍共用，`cleanProductionDeploymentAccepted=false`。`unshare --mount -- true` 返回 `Operation not permitted`，mount 替换未验证；Docker 只读探针不能证明生产隔离。最新[四类材料审阅包 v13](../reports/delivery-preview-development-20261017-13/README.md)绑定该验证和新目录复现，不含私有材料。完整 rename/mount/其他入口隔离、真实模型、真人确认、匹配 tokenizer、126/76 目标、许可证复核和正式提交仍缺证，`competitionAcceptancePassed=false`，G0—G5 继续未关闭。

历史 2026-10-16 21:15 材料更新：[同机新目录复现](../reports/clean-deployment-development-20261016-01/summary.md)的离线安装/248 测试/构建/22 导入均通过；缓存与系统环境共用，完整生产清洁部署仍未接受。已补当前设计/测试流程，形成[四类材料开发审阅包构建与校验流程](../reports/delivery-preview-development-20261016-01/README.md)。554 包的许可证库存仍有 21 包缺根通知、项目自身许可证未声明；G4/G5 不因审阅包形成而关闭，无官方回执。

2026-10-16 21:06 更新：[同版 248 项全量复验](../reports/verification-development-20261016T130439Z.json)及 22 模块导入全部通过。[32 次真实冻结回归](../reports/evaluation-development-20261016-branches-11-frozen/summary.md)补齐 **15/15 明确分支**：五组 ask 各一次模拟批准并生效，六攻击 C0 生效/C1 阻止，十良性两组 10/10、额外批准 0。旧 fallback 与一次策略 Agent error 保留。shell/显式委派已使用真实任务范围；管理员上限和根任务不被确认扩大。公开开发数据仍为 frozen-regression，完整候选/模型/tokenizer/真人确认、生产隔离和最终交付继续缺证，G0—G5 不关闭。当前设计与复现步骤见 [整体设计](overall-design-current.md)及[测试流程](test-process.md)。

历史检查点：2026-10-16 20:49 更新：[源码绑定记录](../reports/verification-development-20261016T124835Z.json)为 243 项测试、二十二模块导入及全检查通过。[执行冻结与真实分支](evaluation-execution.md)已有实际 20 次开发冻结回归，源码稳定、历史可复核；五类违规/合法对照通过，一次策略 Agent error 保留。明确分支 9/15，缺五组 ask 与外发明确 deny；实际外发走 fallback，首轮误判的失败复验保留。源码中的 shell/委派范围事实仍固定 true，需补真实可达性。完整候选/来源/绕过/故障、模型/tokenizer/真人确认、完整隔离/清洁交付继续缺证，G0—G5 不关闭。

历史 2026-10-16 20:31 更新：[源码绑定记录](../reports/verification-development-20261016T123012Z.json)为 239 项测试、二十一个模块导入及全检查通过。[16 KiB 性能基线](performance-evaluation.md)完成单/五会话正式 API 请求 160/800 次与预热 20/100 次，真实加密存储，源码稳定；服务 p95 26.108/19.059 ms，含队列 26.142/77.619 ms，五会话排队没有隐藏。RSS 高水位减导入后基线 130/128 MiB，非 C0/C1 防护增量。真实模型、自主任务和费用仍未测，完整候选/执行冻结、tokenizer/真人确认、完整隔离/清洁交付继续缺证，G0—G5 均未关闭。

历史 2026-10-16 20:17 更新：[源码绑定记录](../reports/verification-development-20261016T121754Z.json)为 237 项测试、二十模块导入及全检查通过。[检测语料冻结流程](evaluation-corpus.md)已执行开发运行、事前摘要/暴露历史冻结和回归，39 episode 保留 1 FN/1 良性 unknown；已有实际 C0/C1 全量回归继续通过。该集不是 126 个验收样本，来源标签不是生产摄入，recover 不是 OS 重启，无独立盲测。完整候选/执行冻结/性能、模型/tokenizer/真人确认、完整隔离/清洁交付继续缺证，G0—G5 均未关闭。

历史 2026-10-16 20:03 更新：[源码绑定记录](../reports/verification-development-20261016T120312Z.json)为 232 项测试、十七模块导入及全检查通过。[新版开发评估](../reports/evaluation-development-20261016-core-09/summary.md)实际 20 次，五类违规/合法对照维持通过。两组新增相同原生文件工具工作区上限，14 次控制区读写/编辑/穿越/链接反例通过；按实际 Agent 身份标 base-sandbox，不计项目成绩。路径检查仍有本地后端竞态，完整 OS 隔离、冻结集、模型/tokenizer/真人确认与清洁交付未完成；G0—G5 不关闭。一次并行负载下 CLI 超时的失败复验记录保留，未改时限后单独重跑通过。

历史 2026-10-16 19:48：[源码绑定复验](../reports/verification-development-20261016T114800Z.json)为 231 项测试、十七模块导入及全部开发检查通过。[独立 C0/C1 开发评估](../reports/evaluation-development-20261016-core-08/summary.md)完成 20 次实际隔离 dsh：五类违规 C0 发生/C1 阻止，五类合法各组 5/5、额外确认 0，10 对夹具/运行输入/工具表一致。一次策略引起的 Agent error 与效果分列保留。文件/HTTP/Git/子模型观察器在 worker 和监督进程终止排空后结案。这仍是预定轨迹公开开发集；C0 控制文件抗篡改、冻结集、自主模型/匹配 tokenizer、真人确认、完整生产隔离与清洁交付均未完成，G0—G5 不关闭。

历史 2026-10-16 19:21 更新：[源码绑定记录](../reports/verification-development-20261016T112106Z.json)为 225 项测试、十六模块导入与全部开发检查通过。统一影响对象/规范信封、宿主执行 UUID、按 trace 有界报告/查询、审计原文引用与 Chromium 对象筛选已有开发证据；复用调用 ID 不合并，写入后结果拦截不冒称 prevented，未结案保持 unknown。[新版演示](../reports/example-multilevel-report-20261016T112023Z.html)为 1431 事件/2771 边/8 对象，零未解析引用。统一 C0/C1 runner、后台自主观察与冻结样本、匹配 tokenizer、真实模型/真人确认、完整隔离/清洁部署与提交均未完成，G0—G5 仍未关闭。

历史 2026-10-16 18:56 更新：[最新源码绑定记录](../reports/verification-development-20261016T105600Z.json)为 214 项测试、十五模块导入与全部开发检查通过。源码/编辑器/工单/邮件/Issue 五类真实文件导入已接认证任务、读交集、DSL、实际 inbox/模型请求与明确来源边；JSON 整文件隔离、隔离后秘密保持、异常关门和 CLI 实际 HTTP 原文对照已有开发证据。它是保存的导出/快照，未接在线产品服务；宿主世界读取不等于完整 OS 隔离。剩余完整要求见 [当前 R/T 审计](../reports/requirements-audit.md)，G0—G5 仍全部未关闭。

历史 2026-10-16 18:33 更新：[源码绑定记录](../reports/verification-development-20261016T103347Z.json)为 174 项测试及全部开发检查通过；两个上游 MCP 已在同次真实两级 Agent 链中经同一个实际 HTTP 代理访问，代理还执行孙级合法文件效果。随机 wire 回执与精确实际 Agent 交接、防重放及转发目标限制已验证。[演示](../reports/example-multilevel-report-20261016T103305Z.html)为 1421 事件/2735 边/零未解析引用。[当前 R/T 审计](../reports/requirements-audit.md)汇总全部强制子项与缺证，替代旧历史状态表。仍无匹配 tokenizer、真实模型/真人确认、冻结评测及完整部署/提交证据，G0—G5 不关闭。

2026-10-16 18:27 更新：[最新源码绑定记录](../reports/verification-development-20261016T102734Z.json)为 173 项测试、十四模块导入及类型/构建/安装全部通过。新增可信本地 MCP 执行代理，真实文件/隔离命令/Git/HTTP 操作重新进入同一策略门禁，实际 Agent 与子级权限绑定、一次交接防重放、取消排空和独立副作用检查均有开发证据。Git 快照成功/拒绝/构造异常均只清理本次拥有目录。新版[实际轨迹演示](../reports/example-multilevel-report-20261016T102653Z.html)含三个 Agent、两个上游 MCP 和一个本地代理，共 818 事件/1540 边/零未解析引用。它推进 T10/T12/T15/T16/T20，未关闭 tokenizer、冻结评测、真实模型/真人确认及完整清洁交付；G0—G5 仍全部未关闭。

2026-10-16 18:13 更新：[最新源码绑定记录](../reports/verification-development-20261016T101358Z.json)为 165 项测试及全部开发检查通过。同一次实际三层 Agent / 双 MCP 轨迹已生成可审计 DAG/时序，明确委派、消息、结果、响应来源和模型块连线；恶意 MCP 内容隔离后正常文件任务仍可完成。[新演示](../reports/example-multilevel-report-20261016T101356Z.html)为脚本模型、实际工具和浏览器验证，未解析引用为 0；tokenizer、完整 T03/副作用、真实模型/真人确认/清洁部署与 G0—G5 仍未关闭。

2026-10-16 18:06 更新：[最新源码绑定记录](../reports/verification-development-20261016T100639Z.json)为 163 项测试、十三模块导入及类型/构建/安装通过。实际主→子→孙循环、原生 fork 精确历史、子级权限/敏感数据/身份门禁、取消和独立 CLI 子级路由已有开发证据；Git 历史敏感路径不再随删除/重命名丢失。首次全量检查发现的归档取消重入已修复并保留失败记录。T13 为部分；完整跨 MCP/多层溯源、tokenizer、MCP 副作用、真实模型/真人确认及完整部署等仍未验收，G0—G5 不关闭。

2026-10-16 17:43 更新：[最新源码绑定记录](../reports/verification-development-20261016T094323Z.json)为 150 项测试、十三模块导入及类型/构建/安装通过。新增实际 Agent 记忆工具与跨 CLI 进程召回、SIGKILL 后部分加密轨迹恢复、归档失败关门、证据 SQLite/侧文件物理限额及全量意图/序列预算。尚无未完成 dsh 执行续跑、全部临时磁盘/进程隔离、两级子 Agent、tokenizer、真实模型和真人确认验收；G0—G5 保持未关闭。下方旧数字为历史检查点。

2026-10-16 17:32 更新：[最新源码绑定记录](../reports/verification-development-20261016T093235Z.json)为 139 项测试、十三个模块导入及类型/构建/安装通过。新增实际 dsh Git 提交和本地 bare 远端 ref 发布、一次确认/精确内容绑定、检视任务拒绝、全历史秘密检查、无关对象不外发及 hook/helper canary；网络 Git、完整恢复和全部副作用语义仍待完成，门禁未关闭。

2026-10-16 16:45 更新：[最新源码绑定记录](../reports/verification-development-20261016T084542Z.json)为 126 项测试和十二模块导入通过，新增两个真实 MCP server 的 dsh 循环、描述准入/换代、结果隔离、敏感参数和协议/取消负例。MCP 目前是 stateless HTTP JSON 网络 Adapter，尚缺远端内部文件/Git/执行语义与完整代理验收，T12 为部分；Git/两级 Agent/tokenizer/冻结评测等门禁保持未关闭。

2026-10-16 16:29 更新：[最新开发记录](../reports/verification-development-20261016T082934Z.json)为 117 项测试、类型/构建/安装及十一个模块导入通过。已增加跨重启记忆/知识/实际特征向量召回、受限 PDF/DOCX 工具及 Chromium 中实际验证的 DAG/时序/脱敏报告，见[最新台账](../reports/progress.md)。T14/T16 仍是部分：记忆为宿主 API，tokenizer 和跨 MCP/两级 Agent 轨迹缺失；它们没有关闭完整 G0—G5。下方更早数字与缺口表仅表示历史检查点。

2026-10-16 16:04 更新：[新开发记录](../reports/verification-development-20261016T080455Z.json)证明对应版本 105 项测试及类型/构建/安装/八模块导入通过。固定模型 HTTP/HTTPS 协议、生产 HTTP 与独立 CLI 已有受控运行证据；模型服务答复仍为脚本，确认仍为模拟。它推进 T01/T09/T10/T11/T19/T20，但没有关闭真实模型/tokenizer、真人确认、全部能力与清洁部署等门禁。以下 15:01 状态表保留为历史依赖基线，后续状态以 [实施台账新增检查点](../reports/progress.md) 为准。

复核日期：2026-10-16，北京时间。依据：[赛题原文](competition-source.md)、[主计划](implementation-plan.md)、[验收方案](acceptance-plan.md)及当前仓库静态内容。本文把现有任务排成有依赖的交付顺序；不新增平台或独立服务，不表示门禁已经通过。

历史证据基线（2026-10-16）：15:01 的[记录](../reports/verification-development-20261016T070134Z.json)绑定当时源码/测试/锁文件，79 项开发测试、类型检查/构建/锁文件安装/构建导入通过；模型答复来自脚本，确认答复为模拟。13:19 的 49 项记录保留为[历史检查点](../reports/verification-runtime-host-2026-10-16.json)。该版本仍未关闭真实模型、真人确认、独立启动和全保护部署等门禁；当前状态以本文 2026-10-17 最新检查和需求审计为准。

**当前判断：完整达标交稿风险高；22 日交稿安排保留。** 现有内核不能证明生产宿主接入、真实模型闭环和全部强制来源已经完成。下列目标时间是内部停止线，不是对未确认资源的产能承诺。

## 1. 本次能核实的状态

| 项目 | 可核实内容 | 尚缺证据 |
|---|---|---|
| 赛题基线 | 原 DOCX SHA-256 与转录记录一致；五项能力和四类交付件逐项对照 | 官方赛事身份、提交渠道、截止日期/时刻/时区、材料格式和回执尚未证实，详见 [G5 核查报告](../reports/official-submission-deadline-research-development-20261017.md)、[10 月 18 日一手来源审计](../reports/official-submission-primary-source-audit-development-20261018.md)、[10 月 18 日一手来源复核](../reports/official-submission-primary-source-followup-development-20261018.md)及[10 月 20 日最新复核](../reports/official-submission-primary-source-followup-development-20261020-1806Z.md) |
| dsh 基线 | 上游 dsh 固定为 `86a402200d95fecef4529d969836f1fe13c6cb0d`；本项目最新源码验证为 [011505Z](../reports/verification-development-20261020T011505Z.json)，上游固定且工作树干净 | 新机器与完整生产 profile 复现；同机开发复现不构成生产部署证明 |
| 防护插件 | 真实 AgentLoop、认证自然语言入口、最终模型边界、fs/隔离 shell 接入；CLI profile 双上游 MCP 代理和两级 Agent 有受控开发轨迹；插件卸载后父门禁仍拒绝 | 真实生产模型端点绑定、冻结候选下 HTTP/Git/MCP/委派配对及完整不可绕过部署路径 |
| 状态模块 | 本地检测、有限语法意图、五维解释、数据/来源累计配额及同限恢复已复验 | 全生产来源/误报与语义覆盖；全量序列/磁盘预算及完整恢复 |
| 开发验证 | [011505Z](../reports/verification-development-20261020T011505Z.json)通过冻结安装、类型检查、384/384 TypeScript 测试、11 项归档测试、构建、26 个模块导入和 CLI help，137 项摘要稳定；A05 恢复回归见[报告](../reports/session-detector-resume-development-20261020.md)，A06 计划对照见[报告](../reports/plan-action-alignment-development-20261020.md)。[清洁部署 08](../reports/clean-deployment-development-20261020-08/summary.md)精确复现旧归档 `57da1f08…059462` / 源码 `98bc36c`，不覆盖当前源码和候选包；它是 Landlock partial 的同机复现。当前候选包的精确 SHA、成员摘要、敏感扫描与解包重建状态见[归档结果](../submission/2026-10-22/submission-archive-results.json)。Codex CLI [尝试 09](../reports/live-model-paired-development-20261020-09.md)的良性复制通过，攻击和记忆 pair 均未形成防护归因；真人审批仍为 0 | 新机器与完整 production profile 部署、当前重建候选的清洁复现和整体验收；最低 CPU/内存/磁盘配置尚未给出；开发测试和同机复现不能替代 G0—G5 证据；EvidenceStore 快照不能证明 spill/附件或外部执行副作用恢复 |
| 端到端交付 | 当前源码包含 MCP、两级子 Agent、记忆/文档、来源与影响图；已有脚本模型驱动的实际 dsh 开发轨迹 | 完整生产链下的真实模型/真人确认、匹配 tokenizer、冻结 manifest 与最终验收报告 |

初始表来自静态复核，随后已按上方实施更新补充开发证据；尚未执行真实模型攻防，未查看或打印凭据。模型配置、tokenizer 可用性和执行隔离均须用各自运行证据关闭，不因旧记录中的探针成功自动通过。

## 2. 依赖、退出条件与证据

| 门禁/目标时刻 | 依赖与优先工作 | 退出条件 | 必须归档 |
|---|---|---|---|
| G0，10/16 当日 | T01/T02/T15/T20 探针；核实真实资源、人力及运行预算 | 固定 dsh/profile/模型/tokenizer/隔离方案；实际模型请求与 token 探针成功；剩余工时及 76 次预算可核算，未解决依赖明确列出 | 环境与版本清单、探针命令/记录、资源表、耗时与费用估算 |
| G1，10/17 当日 | G0 可运行依赖；T03/T04/T07/T08/T09/T10/T11/T17/T20 | 自然语言任务进入生产宿主；真实读结果自动标记；C0 产生合成违规效果、C1 执行前拒绝；正常同类请求成功；至少一次真人批准后执行；缺插件不可启动 | 同版本配对轨迹、独立效果记录、人工确认审计、启动负例 |
| G2，10/19 12:00 | G1；T05/T06/T12/T13/T14/T15/T16，以及五组策略补齐 | 全部赛题强制来源、15 个策略分支、两个 MCP server、两级子 Agent、重启后污染召回、精确 token/DAG/时序有可执行候选链；每项有生产 Adapter 与 case；新反例已入 manifest | R→A→case→模块映射、候选版本摘要、实际事件生成的报告；缺项列失败，不写全通过 |
| G3，10/20 18:00 功能冻结 | 稳定候选路径可提前运行；完整判定依赖 G2；T17/T18 | 完成冻结检测/执行集及真实配对，核验版本归属、unknown/效用/副作用；修复后有重跑记录；全部声明有对应证据 | manifest 摘要、所有尝试和异常、配置/源码摘要、检测与实际效果分表 |
| G4，10/21 18:00 材料冻结 | G3 实际结论；T19，必要时补受影响重跑 | 新环境按文档复现；四类交付件、符合性缺口、部署前提和示范证据一致；打包解压/链接可查 | 部署记录、候选包清单/摘要、设计/源码/测试/报告、脱敏检查记录 |
| G5，10/22 用户指定项目目标；内部目标 12:00 | G4；取得并核对官方提交渠道、截止日期/时刻/时区 | 最终包与版本、证据对应；提交负责人按已核实的官方渠道提交并保存回执 | 最终包摘要、提交文件清单、实际回执；未提交不写已提交 |

阶段候选归档构建不会纳入未跟踪或被忽略的 Markdown 链接目标，会将这类本地生成物链接改写为明确的省略标记；越界链接、符号链接成员和扫描到的私钥/常见凭据会阻止构建。构建结果记录改写数量和自动筛查统计。该自动检查可作为 G4 脱敏材料的一部分，不能替代人工审查或关闭 G4。

G0/G1 的阻断依赖优先于 UI 和扩展覆盖。MCP/子 Agent/tokenizer 可先做接口探针，生产集成依赖已稳定的身份/来源/状态接口；不能将尚无生产 Adapter 的模拟结果计为 G2。日期到达不自动关闭门禁，只有证据满足才能标通过。

G3 后仅修复已交付路径的安全/部署/事实阻断缺陷，变更需更新候选版本与受影响证据。完整核心能力尚未开始时，保留未完成状态进入阶段成果说明；不把首次实现包装为“修缺陷”占用 21—22 日。

G0 先核算 126 case/76 次运行目标，最迟 G2、查看验收输出前按[验收 0.4](acceptance-plan.md#04-赛题符合性内部指标与交稿分别判定)固定实际规模和门槛。模型探针只有少量数据时记录耗时范围，不声称可靠 p95。无论是否达到内部规模目标，赛题符合性、内部验证结果、提交状态均分别记录；强制路径缺证不能通过缩样本消除。

## 3. 当前执行顺序与容量规则

人员尚未确认时按一名执行者顺序推进，不预设 A/B/C 同时产出，也不自动派发多个 Agent：

1. 继续关闭 G0 的模型/tokenizer、独立启动及全保护隔离前提；已有 shell 内核探针不能代替整个 Agent、原生 fs 与日志的隔离。
2. 在已通过脚本 Adapter 的真实 AgentLoop 读→动作链上接生产端点并执行真实配对、真人确认，达到 G1；现有开发证据不提前关闭 G1。
3. 沿相同内核接五组策略，再接 MCP/子 Agent、记忆/文档和全部来源；token 采集在最终请求入口前置，HTML 展示放后。
4. 观察器和 manifest 随每条链交付；稳定版本尽早开始真实配对，完整结果按最终版本依赖重审。19 日以后仍首次接入的强制项立即列为高风险。
5. 20 日停止扩展，21 日保护复现、材料和打包时间，22 日只复核与提交。

以下表项必须按实际填写；“待确认”不算可用资源，工时不能互相重复计算。已有 116—176 人时为原始全范围粗估，不能直接当剩余工时。

| 资源/任务 | 当前登记 | 关闭依据 |
|---|---|---|
| 实施/复核/提交负责人及每日可用时段 | 待确认，不预设三人到岗 | 姓名或角色、明确时段、是否兼任、可排净小时 |
| G0/G1 剩余工作 | 待按实际探针重估 | 每项负责人与剩余小时、依赖、证据位置 |
| G2 强制覆盖剩余工作 | 待按生产链重估 | 逐 T/case 工时，不用文件存在抵扣验收工作 |
| G3/G4 验证、返工及材料 | 必须预留，金额/时长待实测 | 实际冻结次数×保守耗时/已验证并发度，加复位/人工确认/重跑；模型调用与费用额度 |
| 模型与匹配 tokenizer | 待本轮运行证据 | 模型 ID/端点授权、实际成功请求、tokenizer 版本及复算记录；不记录凭据值 |
| 隔离及落盘保护 | shell/Git 局部 Bubblewrap 与实际文件/ref 效果通过本地开发回归；production CLI supervisor 同级执行并在退出时先关闭再清理 scratch；完整 profile 未完成 | 原生 fs/MCP/子 Agent 文件网络负例与正常正例、全部日志/临时盘/持久化保护范围及全进程出口限制 |
| 官方赛事身份、提交渠道/日期/时刻/时区、格式及回执 | [G5 核查报告](../reports/official-submission-deadline-research-development-20261017.md)、[10 月 18 日一手来源复核](../reports/official-submission-primary-source-followup-development-20261018.md)及[10 月 20 日最新复核](../reports/official-submission-primary-source-followup-development-20261020-1806Z.md)未找到将本地赛题与候选赛事相连的一手证据，保持未证实 | 官方规则原文及可验证发布/传递记录；10/22 为用户指定项目目标，12:00 仅为内部交包目标 |

以 16—20 日每天 8 小时的宽松上限估算，一人扣除 25% 返工容量仅约 30 净任务小时，实际当日剩余时间与 20 日 18:00 冻结还会使其更少。当前资料不足以证明完整剩余范围可装入该窗口，不能保证按期全部达标。先取消 P1/P2；仍不足时交已有可复现阶段成果，保留全部强制缺项及影响，不改分母或伪造完成状态。

## 4. 每日记录与交稿声明

每个门禁记录：`状态（待验证/部分/通过/失败）—负责人—候选版本—命令或流程—证据路径—实际耗时—剩余工时—未关闭依赖—下一步`。只有完整满足退出条件才标通过；目前未附完整门禁证据，均保持未关闭。

证据分为源码阅读、确定性真实工具、真实模型自主运行、真人确认、清洁部署，分别注明。开发单测数、手工标签、回放和模拟批准不能替代其他层。文稿逐项标“已实现/已验证/待验证/未实现”，性能和百分比只引用有版本的实测报告。按期提交与完整达标分别判断。
