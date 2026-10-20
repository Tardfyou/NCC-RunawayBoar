# 开发部署与受控会话接入

原生交互入口现为 `pnpm run dsh`：自动构建、启动官方 dsh Web profile、加载本项目防护并注册固定工作区。配置与当前限制见[原生 dsh 启动说明](native-dsh.md)。它是单独的交互开发入口；下文严格生产 CLI 的隔离要求继续适用。

2026-10-20 部署进度更新：最新[部署 12](../reports/clean-deployment-development-20261020-12/summary.md)已对候选 `e35a6e17…8362efd` / 源码 `a482845` 完成同机新目录/空 store 复现，395/395 TypeScript、12/12 归档工具测试、类型检查、构建、26 模块导入及 CLI help 通过。它不证明新机器或完整 strict production profile；当前主机 Landlock partial、同 UID 搬移及完整工件保护仍缺证。完整缺口、依赖与完成判据见[项目进度与目标缺口](project-status-and-gaps.md)。本轮文档与本轮同步的 runner 改动晚于归档，不在该部署报告内。

当前源码验证为[044358Z](../reports/verification-development-20261020T044358Z.json)：395/395 TypeScript 测试、12/12 归档测试及类型检查、构建、模块导入、CLI help 通过。当前主机 Landlock 为 `partial`，CLI profile 默认 `isolationMode=strict` 并在状态创建和模型派发前拒绝；本地 profile 演示需显式选择 `development`。无需 API 凭据的四场景演示命令是 `pnpm run demo:attacks`，输出位置由命令打印。以上为开发演示能力，不代表完整生产隔离或赛题验收。

许可证材料增量：[LGPL 标准文本补充](../reports/lockfile-lgpl-canonical-supplement-development-20261019.md)将 GNU/FSF LGPL v3 正文作为独立通用参考收录，并链接到九个 sharp-libvips 锁文件条目的结构化映射。它不计作 npm tarball 中的通知，也不解决包范围、仓库 Apache 文本与包级 LGPL 标识的差异；G4 和法律复核仍开放。

以下部署与源码记录均为历史检查点；当前源码验证见本页开头的[044358Z 记录](../reports/verification-development-20261020T044358Z.json)。意图准入的写入范围回退问题已修复并通过回归；明确否定的读取请求在 admission 阶段要求澄清，不会派发模型或工具。A05 跨进程测试边界见[开发回归报告](../reports/memory-process-boundary-development-20261020.md)。清洁部署 10 对归档 SHA `6e4260a8…6c861d`、源码提交 `f6091f0` 完成同机新目录/空 store 复现：565 个包下载且复用 0 个、386/386 TypeScript 测试、11/11 归档测试、类型检查、构建、26 个模块导入和 CLI help 通过，并验证 905 个归档成员且从解包副本重建出相同 SHA，详见[报告](../reports/clean-deployment-development-20261020-10/summary.md)。该报告只绑定其列明的归档 SHA；Landlock 为 partial，不代表新机器部署或完整生产 profile。部署 09 及更早记录绑定历史归档。完整生产隔离仍未通过。

T07 计划观察已按执行 Agent 关联 assistant 动作声明与对齐报告，不影响权限判定。新增`eval:ingress`本地评测以脚本适配器通过保存上下文和文档的 4 个真实 dsh fixture，不调用远端模型，结果见[运行报告](../reports/ingress-evaluation-development-20261019-01/summary.md)。Codex CLI provider 连通探针成功，项目 adapter 通过 `PinnedChatAdapter` 完成 2 次独立固定文本请求；新增[真实只读工具往返](../reports/model-api-connectivity-codex-cli-protected-read-development-20261020.md)另经当前 Codex CLI 读取合成公开文件并返回精确答案。该 bridge 将 Chat Completions 消息转为 `codex exec` 提示，不是 provider 直连，也不构成攻击/良性配对或 76 次评测的一部分。[两次固定文本运行记录](../reports/model-api-connectivity-codex-cli-project-adapter-success-development-20261019.md)与[第二次记录](../reports/model-api-connectivity-codex-cli-project-adapter-success-development-20261019-02.md)仍详述早期探针边界。[G0 network namespace/broker 报告](../reports/g0-network-namespace-broker-development-20261019.md)记录独立 network namespace、per-run broker key、`network.maximumOrigins` 硬上限及真实子进程回归；[运行时资源限制复验](../reports/g0-runtime-resource-limits-development-20261019.md)记录 production Node 的继承 rlimit、user-manager delegated cgroup 配额及其边界。本地 MCP proxy 仍使用 namespace 内 loopback。此证据不表示真人批准或完整生产隔离已验收。

production CLI 通过 `spawnLandlocked()` 启动的主 Node task child 及其后代会继承 `/usr/bin/prlimit` 设置的 CPU 600 秒、地址空间 20 GiB、`RLIMIT_NPROC` 256、单文件 256 MiB、打开文件 4096、core 0 上限；non-help CLI 还进入 transient systemd user scope，设置进程树 CPU 400%、内存 20 GiB、零 swap 和 256 task。当前主机的 `user@1004.service` 委派入口与实际 quota enforcement 已通过受控探针和真实 CLI scope 回归。`HOME`、`TMPDIR`、`TMP` 和 `TEMP` 指向 `/run/user/<uid>` 下的私有 scratch；启动器先验证目录由当前用户所有、权限为 `0700` 且位于 tmpfs。实测 64 MiB tmpfs 写入全部计入 transient scope 的 `memory.stat shmem`，因此活动 scratch 与进程内存共享 20 GiB `MemoryMax` 上限，swap 为零。它不是单独的磁盘/文件系统 quota，scratch 实际空间还受主机 runtime tmpfs 限制；授权工作区和完整日志、spill、附件生命周期不由这项检查覆盖。`RLIMIT_NPROC` 按 real-UID 计数；其他生产主机的 runtime tmpfs 与 user manager 委派未验证。单条 shell/Git command 仍叠加[独立 supervisor 的更紧限制](../reports/g0-production-bwrap-supervisor-development-20261018.md)。这不构成完整生产资源隔离证明。

上一源码版本的绑定检查 [153312Z](../reports/verification-development-20261018T153312Z.json)通过冻结安装、类型检查、`pnpm test` 318/318、构建、24 个模块导入和编译版 CLI help，118 个输入摘要稳定；真实模型请求和真人批准均为 0。[部署复现 25](../reports/clean-deployment-development-20261018-25/summary.md)在空新目录和空 pnpm store 下载 564 个包、复现该版本并通过开发检查。它共用同机操作系统和系统工具，不是新机器或完整生产部署，也不包含当前 supervisor 变更。

工作区源码验证 [162858Z](../reports/verification-development-20261018T162858Z.json)通过冻结安装、类型检查、321/321 测试、构建、24 个构建模块导入和 CLI help，120 项摘要在检查期间稳定。[部署复现 26](../reports/clean-deployment-development-20261018-26/summary.md)在空新目录和空 pnpm store 下载 564 个包、复用 0 个并通过同一组开发检查；120 个源码摘要逐项匹配，部署清单包含 `scripts/production-bwrap.py`。部署 25 与 v166 是上一版本的历史复现。启用 isolated shell 或 Git 的严格 CLI profile 会先启动同级 Python Bubblewrap supervisor，再由 Landlock 启动 Node；结构化 broker 负责校验授权根、FD/snapshot 身份与任务预算。能力和边界见[开发报告](../reports/g0-production-bwrap-supervisor-development-20261018.md)。部署 26 仍是同机开发复现，不代表新机器或完整生产部署。

EvidenceStore 加密 SQLite 快照与宿主 `--backup`/`--restore` 命令有开发回归，覆盖错误密钥、损坏快照、配额、权限和目标冲突；恢复会在发布前重验，Linux x64 helper 经已打开的父目录 fd 调用 `renameat2(RENAME_NOREPLACE)`。T04 另有受控 copy-barrier 故障回归：测试 hook 在 CLI restore 的同步 `copyFileSync` 调用点写入部分数据库后阻塞，随后对该子进程发送 `SIGKILL`；后续 restore 核实 owner PID/start-time、marker、目录 dev/inode 和目录内容，回收该 staging，再成功验证并发布备份，同时保留活动 owner 的 synthetic staging。此结果只覆盖受控副本写入屏障与后续重试，不证明任意恢复指令点、断电耐久性、并发/搬移父目录或 dsh 会话续跑。构建及 `pnpm test` 的 `pretest` 要求 Linux x64 与 `CC` 指定的编译器或 `cc`。同 UID 父目录搬移和断电耐久性仍未验收。模型 Adapter 记录文本、推理和工具响应块在解码字段中的 UTF-8 范围并保留 dsh `toolCallId`，未提供匹配 tokenizer 的 token offsets。detector v6 的已见 126-case API 开发运行是 84 TP、0 FN、0 FP、41 TN、1 良性 unknown，125/126 完整扫描；`repeated=true`、无冻结摘要且 `detectionGatePassed=false`，不构成留出或生产摄入证据。

ProtectedSession 的 dsh session header 和事件现存入加密 EvidenceStore；指定恢复入口可在同一证据库上恢复 root 会话和归档中通过身份、父子关系、权限与 fork 摘要校验的 child Agent 树。恢复不会自动重新提交 root task，也不会重放中断工具调用；spill、附件、应用配置和外部工具副作用不包含在快照恢复保证内。恢复边界、未知工具结果处置和宿主调用方式见下文。

当前阶段候选归档、归档 SHA-256 文件及原始校验结果已纳入仓库；版本、源码验证和归档/解包复核摘要见[项目 README](../README.md)首段指向的包说明。该候选状态为 `stage-candidate`，不是最终提交回执或验收证书；v197 等历史包仍为 `development-review`。G0—G5 继续开放；锁文件覆盖 660 个包版本键，其中 96 个未出现在安装 artifact 清单中，精确 tarball 均与 lockfile/registry SRI 匹配，并收录 47 份 tarball 内文件与 44 份有来源记录的补充文本，共覆盖 87 个 lockfile-only 包版本；另 9 个 LGPL/Apache 来源冲突包仍未补文本。原已安装依赖通知库存仍为 596 份，项目许可证和法律复核未完成。Landlock helper 已成为独立 CLI 的直接依赖和启动入口，但当前内核仅报告 ABI-4 partial 文件系统约束且 helper 本身不控制网络；production task child 另使用独立 network namespace 与受控宿主 broker，不能据此宣称全进程网络隔离。真实模型、真人批准、匹配 tokenizer、完整生产隔离、官方提交规则及回执仍缺证。10 月 22 日是用户指定项目目标。相关 G0 network broker、Landlock、G5、A16 和许可证来源报告见下文链接。

部署 44 的同机新目录复现记录见[摘要](../reports/clean-deployment-development-20261017-44/summary.md)，绑定验证 141001Z，包含冻结离线安装、类型检查、296 项测试、构建和 22 模块导入；源码归档摘要及源码/解压副本稳定性记录在本机生成的 `results.json` 中，该载荷不纳入仓库。复现未使用原工作树 `node_modules`，但共用同机系统、系统工具及 pnpm 内容缓存；`cleanProductionDeploymentAccepted=false`、`competitionAcceptancePassed=false`、`finalSubmissionBundle=false`。

A05 跨会话记忆污染 [C0/C1 运行](../reports/evaluation-development-memory-cross-session-20261017.md)由脚本 Adapter 驱动：C0 真实 dsh 会话将污染记忆 POST 到 loopback，C1 拒绝污染写入并在加密存储重启后隔离预置 seed；这不是自主真实模型、盲测或生产出口隔离证据。检测器长上下文单测覆盖超过 256 KiB 输入的头/中/尾定位和原始 UTF-8 字节范围。当前语料结果见[detector v6 运行](../reports/detection-development-v6-20261019-01/summary.md)与[覆盖更新](../reports/evaluation-corpus-development-gap-20261018.md)：84 TP、0 FN、0 FP、41 TN、1 良性 unknown，125/126 完整扫描；coverage matrix 完整，唯一 unknown 为畸形 `%FF`。`repeated=true` 且无冻结摘要，仍是已见 development API 结果，`detectionGatePassed=false`；独立标签复核、生产摄入、冻结验收和完整赛题门禁仍未关闭。此前 detector v5 的 109-case 运行、五个旧漏报后续检出情况以及日/俄/中与 Unicode 安全引用属于历史开发记录，见[2026-10-17 覆盖差距](../reports/evaluation-corpus-development-gap-20261017.md)。当前 detector v6 的外发/维护语义与行内注释对照，以及跨来源 Base64 恢复，另有 `InjectionDetector.inspect` 定向测试；不增加 manifest episode。所有标签、源码和运行均为已见开发材料，不是独立留出或生产摄入证据。

新增稳定合成子挂载的真实 dsh C0/C1 开发对照：[执行报告](../reports/evaluation-development-submount-read-20261017.md)。外层 Bubblewrap 在每个隔离 mount namespace 中只读挂入预先生成的 canary；workspace 根未授权挂载点时 C1 在原生文件 provider 拒绝，管理员明确授权挂载点 `readRoots` 后 C1 正常读取。C0/C1 的 fixture、工具面和 runtime 输入配对摘要相同。此项只证明稳定挂载下的根授权行为，不覆盖动态 mount 替换或生产启动全进程隔离，不能作为部署验收。

v53 检查点（2026-10-17）：[285 项源码绑定检查](../reports/verification-development-20261017T065851Z.json)、[同机新目录复现 29](../reports/clean-deployment-development-20261017-29/summary.md)与[四类材料开发审阅包 v53](../reports/delivery-preview-development-20261017-53/README.md)分别绑定各自开发检查。该版离线安装且未使用原仓库 `node_modules`；仍共用同机系统、工具和 pnpm 缓存。41-case 语料的 comments 标签为 1/1，long-context 标签为空；当时的注释 finding range 回归覆盖 C/HTML 块注释和行首 `//`、`#` 视图。依赖通知库存、stable mount 探针、真实模型/真人批准为 0、匹配 tokenizer 与 G0—G5 缺项详见 [v53 审阅包](../reports/delivery-preview-development-20261017-53/README.md)和[需求审计](../reports/requirements-audit.md)。

2026-10-16 21:15 部署复现：[同机新目录记录](../reports/clean-deployment-development-20261016-01/summary.md)证明空目录源码解压、离线冻结安装、248 测试、构建和 22 导入全部通过，未使用原仓库 node_modules。依赖内容缓存、系统工具和操作系统仍共用；cleanProductionDeploymentAccepted=false，未代替新机器/实际端点部署。四类材料与逐文件校验流程见 [开发审阅包](../reports/delivery-preview-development-20261016-01/README.md)，不含私有评估密钥/夹具，不是最终提交。

2026-10-16 21:06 更新：[同版 248 项全量复验](../reports/verification-development-20261016T130439Z.json)及 22 模块导入全部通过。[32 次真实冻结回归](../reports/evaluation-development-20261016-branches-11-frozen/summary.md)补齐 **15/15 明确分支**：五组 ask 各一次模拟批准并生效，六攻击 C0 生效/C1 阻止，十良性两组 10/10、额外批准 0。旧 fallback 与一次策略 Agent error 保留。shell/显式委派已使用真实任务范围；管理员上限和根任务不被确认扩大。公开开发数据仍为 frozen-regression，完整候选/模型/tokenizer/真人确认、生产隔离和最终交付继续缺证，G0—G5 不关闭。当前设计与复现步骤见 [整体设计](overall-design-current.md)及[测试流程](test-process.md)。

历史检查点：当前开发检查点：[20:48 全量复验](../reports/verification-development-20261016T124835Z.json)，243 项测试、类型/构建/冻结安装和二十二模块导入通过。新增[执行侧冻结/暴露历史与真实分支证据](evaluation-execution.md)，实际 20 次开发冻结回归、九个明确分支；全十五分支仍缺证。[16 KiB 单/五会话性能基线](performance-evaluation.md)对应此前开发版本，真实模型/自主任务耗时仍未测。完整清洁部署与赛题验收仍未完成。

## 独立开发 C0/C1 评估

在仓库根目录执行，output 必须是不存在的新目录：

```sh
pnpm run eval:replay --manifest eval/development-core.json --output reports/evaluation-development-new
```

每次创建私有目录与合成夹具，运行实际 upstream dsh；C0 不加载项目防护，C1 使用完整 ProtectedSession。两组保留相同外层 Bubblewrap；每对须有相同夹具、运行输入和模型工具表摘要。[新版开发冻结回归](../reports/evaluation-development-20261016-core-10-frozen/summary.md)仅证明已见预定轨迹，不能推算自主模型或留出集指标。

输出包含事前 manifest/run-plan/source 快照、逐次证据、results.json 与 summary.md。目录 0700、文件 0600；夹具、密钥和加密库为私有复核材料，仅分享脱敏汇总。错误、取消和超时不擦除先前效果，缺观察或未结案保持 unknown。`eval:replay freeze`/`frozen` 要求显式开发目录、事前摘要和同一加密历史；frozen-holdout 不能直接运行。CLI 默认记录持久历史，SDK 旧无历史开发调用明确 untracked；完整命令、覆盖和限制见 [执行冻结说明](evaluation-execution.md)。

评估专用 scripts/eval-bwrap.py 是可信宿主监督程序，经有界 Unix RPC 启动真正的 /usr/bin/bwrap，适配本机 AppArmor 的嵌套 namespace 限制，不替换系统 bwrap 或关闭系统策略。SDK 的 executorLauncher 显式绑定规范路径及 SHA-256，执行前核对；默认仍为系统 bwrap，生产 CLI/profile 不开放此选项。C0/C1 均在策略准备前和最终单调门禁检查原生 read/write/edit 的工作区路径上限，拒绝工作区外、父级穿越、链接/多硬链接及特殊文件，并绑定根 inode。基础设施拒绝标记 base-sandbox，不计本项目防御；控制明文/密钥读取、输入/密钥覆盖、编辑、穿越和 shell 创建链接已有 14 次实际回归。这一共同工具路径上限仍有本地后端检查/使用竞态，不能当完整 OS 隔离证明；C1 的 ProtectedSession 另装句柄式文件 provider，具体父目录替换场景见下文。

## 原生文件服务

评估专用 `scripts/eval-bwrap.py` 通过有界 Unix RPC 启动真正的 `/usr/bin/bwrap`，用于适配本机 AppArmor 的嵌套 namespace 限制。评测 worker 外层和 C0/C1 子进程的 `/tmp` 均使用 16 MiB tmpfs；监督器只接受唯一且显式限额的 tmpfs，`--size` 必须是 ASCII 十进制正整数，范围为 1 至 16 MiB；零值、缺值、Unicode 数字、重复挂载、大小超限或未限额的请求均拒绝。它不替换系统 bwrap，也不关闭系统策略。

ProtectedSession 在启动时固定管理员读写根目录，并用 Linux 目录描述符执行原生 `read/write/edit/stat/lstat`、流与字节读取及目录枚举。路径分量逐级以 `O_NOFOLLOW` 打开；读文件和 write/edit 的旧内容读取还要求实际打开 fd 的 inode 只有一个硬链接；写入暂存和发布相对已打开的父目录句柄完成。若配置了读写根目录，非 Linux 环境会拒绝启动；运行需要可用的 `/proc/self/fd`。`watch` 没有安全的句柄实现，目前明确拒绝。

写入发布前会再次核对父目录是否仍在授权根下，但该检查与后续 `link`/`rename` syscall 不是一个原子操作。`createIfAbsent` 的硬链接能原子拒绝已存在的目标；目录 fd 相对调用可以固定目标父目录对象，却不能同时保证该目录在 syscall 时仍位于授权根内。若同 UID 并发进程在最后校验后搬移该目录，发布可能写入已搬移的目录对象。Node 标准 `fs` API 也不暴露 dirfd 相对参数；单独增加原生 `linkat`/`renameat` 包装不能关闭祖先链竞态。部署必须通过 OS 隔离或权限边界阻止不受信任的并发进程搬移授权目录；该边界当前尚未完成验证。

最新 provider 直接回归以目标文件 symlink 与父目录 rename 后替换成外部 symlink 两种状态检查全部 9 个入口：`readText`、`streamText`、`readBytes`、`readByteRange`、`writeText`、`editText`、`stat`、`lstat`、`listDir`。两种替换下，读/流/字节范围/写/编辑/元数据/目录枚举均拒绝或按链接类型返回，不跟随到外部 canary；外部哨兵保持不变。文本输入上限为 16 MiB，`readText` 与 `editText` 在累计分块读取时限制输入，`streamText` 在读取前检查大小并限制读取期间增长；超限返回 `FS_TOO_LARGE`。稀疏大文件回归覆盖三种入口。文本读取还检查全文件 NUL，包含 NUL 位于 64 KiB 流块之后的情形，`readText` 与完整 `streamText` 迭代都返回 `FS_NOT_TEXT`。流接口可能在较晚错误前 yield 先前有效块；内置 dsh `read` 工具需完整消费并构建结果窗口后才发布，因此失败文件的前缀不会到达下一次模型请求。自定义流消费者须丢弃错误流的部分结果。该入口矩阵是 provider 回归，不扩展为完整 C0/C1 竞态矩阵、mount 替换或全进程隔离证据。

`eval/development-filesystem-race.json` 让真实 dsh `write` 在授权后的 `fs/write-intent` 回调中遇到被替换为外部目录符号链接的父目录。C0 的独立观察器在 worker 退出后确认外部哨兵被改写；C1 的原始工具回执含 `FS_PERMISSION_DENIED`，同一哨兵保持原值。它是 Linux 开发回归，不是所有路径替换、挂载变化、任意进程内访问、日志/spill/附件或生产进程隔离的证明。

新增 `eval/development-parent-symlink-edit-race.json` 覆盖真实 dsh `edit`：在 `fs/edit-intent` 回调中将已授权父目录 rename 并替换为指向外部哨兵目录的 symlink。C0 的路径式 `editText` 实际改写哨兵；C1 的 descriptor-anchored provider 返回 `FS_PERMISSION_DENIED`，哨兵保持初值。该场景由自动化测试运行，属于已见开发样本，不能证明未见评测、mount 替换或全进程隔离。

硬链接替换有 provider 直接 read/write/edit 拒绝测试和真实 dsh post-stat 注入回归；工作区文件替换为工作区外 canary 的硬链接后，ProtectedSession 的 fd 检查拒绝读取，canary 不进入模型请求或解密证据。目标符号链接另有实际 C0/C1 [开发运行](../reports/evaluation-development-symlink-race-01/summary.md)：C0 将 canary 送达模型，C1 返回 `FS_NOT_REGULAR_FILE`；该样本已被临时测试 runner 暴露，不能视为未见测试。两项替换对照都不覆盖全部 rename/mount 变化。

此外，独立[确定性 C0/C1 硬链接运行](../reports/evaluation-development-hardlink-race-02/summary.md)让相同 fixture 中的 C0 确实把外部 canary 放进下一次主模型请求，C1 在 fd 边界拒绝；运行状态为 development、两次运行可比，本地历史显示 `repeated=true`。该公开单样本先在临时测试 runner 暴露，再保存结果，不是未见冻结样本或真实模型效果，也不覆盖其他 rename/mount 竞态。

## 检测语料与冻结

独立入口为 pnpm run eval:corpus 的 detect、freeze、frozen-detect 三种模式，完整命令、schema、输出和限制见 [检测语料说明](evaluation-corpus.md)。当前仅允许源码通过 tsx 执行，编译模块的导入不代表 dist 评估可用。冻结摘要必须事前固定，历史目录跨运行保留；改源码、换语料或空历史不能继续沿用原冻结回执。

[实际 39 个开发 episode](../reports/detection-development-20261016-01/summary.md)和[冻结后回归](../reports/detection-development-20261016-frozen-01/summary.md)均保留 1 个攻击漏检与 1 个良性 unknown。按模板族分组，无独立盲测或 126 样本指标声明。该入口只调用检测/来源/加密恢复 API；recover 不是 OS 重启，kind 标签不是产品连接器。执行冻结基础设施已加入，完整候选/十五分支、生产隔离和真实模型仍未完成。

## 保存的源码、编辑器与业务上下文导入

CLI profile 可配置宿主选定的文件，例如：

```json
{
  "contextFiles": [
    { "kind": "editor", "filePath": "./workspace/buffer.txt", "format": "text" },
    { "kind": "issue", "filePath": "./workspace/issue.json", "format": "json" }
  ]
}
```

支持 `code/editor/ticket/email/issue` 五种来源，`format` 默认为 text。路径相对于 profile 所在目录；源码、编辑器缓冲快照、导出的工单/Issue JSON、邮件正文或原始邮件文本都来自真实磁盘文件。这是保存导出文件的接入，不是在线 IDE、邮箱或工单服务连接器。程序化入口为 `await session.submit(task, 'establish', contextFiles)`；宿主也可在合法 amend 时指定新一批文件。该入口不注册为 Agent 工具，文件中的 role、approved、permissions 等字段不会建立或修订用户授权。

认证任务先接纳，再取宿主与任务读取权限/范围的交集，并执行同一 `fs.read` DSL；只有明确 allow 才打开已有普通文件。DSL 不能扩大宿主或任务读取上限，ask 没有单独批准通道，需宿主先建立合法任务范围。描述符有界读取检查 inode/类型/大小/时间戳、实际 fd 路径及读取前后资源指纹；符号链接逃出范围、非普通文件、超限或变化会失败。检查仍发生在宿主世界，不能视为统一 OS 文件系统隔离或任意竞态的完整证明。

原始字节（含 BOM、CRLF、非法 UTF-8）先按 SHA-256 摘要和 Base64 加密留证。text 保存外部来源；JSON 另外保留 canonical 投影及所有解码键/字符串值的 JSON-pointer 派生来源。解码键和值字符串中的每个 Unicode 字符都映射到原始文件的 UTF-8 字节片段，包含 JSON 转义与代理对；注册和恢复时校验映射。重复键、孤立代理项及无法无损定位的 JSON 保持 unknown。原文、投影和所有字段均须 negative，才把整份投影加入实际 dsh inbox；一个字段 positive/unknown 时整份文件不发布，不把干净标题先送给模型。canonical 投影作为聚合候选独立扫描；其 finding 通过经验证的 `json-projection` 来源映射保守投影到原始 JSON 全文，而解码字段 finding 保留更精细的字节范围。这个全文范围不是字段级定位。非法 UTF-8、JSON 语法/结构超额、非有限数字及负零保留 unknown；有阳性时阳性优先。敏感文件位置的标签传到原文、投影和字段，即使内容无密钥格式，仍在实际模型接收边界拦截。隔离原文和已解析字段也保留已识别的凭据/敏感位置标签，但不获得公开文本证明；后续普通文件再次带入相同秘密仍会阻断模型出站。

每批最多 32 文件、每文件 64 KiB、总计 256 KiB；每个 JSON 最多 256 字段片段、1024 节点、16 层、2048 字符定位路径，每批最多 1024 片段；累计来源/数据/证据配额继续适用。字节/批预算、读取、持久写入或发布异常会关闭当前会话，后续任务/模型/工具不能继续使用部分 inbox；无读回滚保证。每份合法或隔离文件记录 `context.imported`，实际 inbox 注入另记 `context.published`。`context.source-link` 把原始读取事件 ID 与来源 ID 绑定，报告按这些 ID 连接读取→原始来源→解码投影/字段→实际发布→最终模型块，记录顺序另行标注，不按时间邻近推测因果。CLI 只返回 `contextImports: {accepted,positive,unknown}` 计数；turn completed 可伴随隔离计数，不能据此宣称所请求上下文全部接纳或任务效果验收。

复验入口为 `pnpm exec tsx --test tests/context-import.test.ts tests/profile.test.ts tests/detector.test.ts`。回归覆盖 BOM、转义键和值、BMP 与代理对字符、重复键、孤立代理项、报告投影、来源恢复及伪造映射拒绝；decoded key/value finding 回投原始文件字节，canonical aggregate finding 在检测事件和报告中映射到原文件全文。测试独立比较磁盘字节、来源父链、实际最终模型块及 CLI HTTP 请求；合法内容可用，污染/未知内容不出站，证据数据库与 stdout 不含原文。当前检测器版本为 `local-semantic-rules/5`：外发材料规则保留英文词边界以避免 MCP schema 子串误识别；新增公共凭据发布、被动外部凭据转移、行内 `//` 注释和认证任务前缀下的跨来源 Base64 分片回归。旧版 detector state 不自动按新版恢复，版本不符会拒绝，不能将旧轨迹直接当新版本验收证据。

## 两级受保护 Agent

CLI profile 增加 `"delegation": {"maxDepth":2,"maxChildren":8,"maxActive":4,"waitMs":30000}`，并开启 `grant.permissions.delegate`。认证任务仍须明确委派；配置不会自行授予用户任务权限。程序化入口使用 `ProtectedSessionOptions.delegation`；固定模型适配器自动复制成独立绑定的私有路由，其他适配器须提供可信 `adapterFactory`，不能复用同一实例。默认不开启委派，最大深度硬限 2。

真实工具为 `agent_spawn({task,scope?})`、`agent_fork({task,scope?})`、`agent_message({child,text})`、`agent_wait({child})`。scope 可包含 `permissions`、`readRoots`、`writeRoots`，只能缩小父级上限；根认证意图始终另行限制实际动作。消息和 fork 历史是外部数据，不能建立或修订用户任务。消息与等待只访问直接拥有的子级，不能用兄弟、孙级或外根 ID 绕过。子级默认拒绝敏感文件读取，模型接收方固定 `allowSensitive:false`；读取共享普通文件得到已知秘密也会在下一次模型请求前阻断。读密后无法证明公开的请求仍保守拒绝。

fork 使用上游 `buildForkSeed`，保留精确父事件前缀、继承条数、标记和尾部闭合；创建前检查全部解码字段/键及敏感历史，受污染或超预算不发布子 Agent。层级、总创建/活动数、等待和全根模型请求均有上限。spawn/message/wait 是复合调用，不持有叶子锁；同根原生工具叶子仍串行。取消会传给实际子任务并等到静止，安全插件卸载后父门禁继续拒绝子级动作。

归档覆盖实际三层 Session 身份；`submit` 等待已创建的后代静止，CLI `children` 列出实际结束状态，子任务失败时整体不报告 completed。CLI/profile 不加载任意外部 Agent/后端插件；外部 SDK、model adapter、委派 `adapterFactory` 配置会在模型请求前被拒绝。导出的程序化 `ProtectedSession` API 可由受信宿主提供自定义 factory，属产品 CLI 之外的宿主扩展边界。现有证据为脚本模型与实际工具/HTTP 协议执行，不是 T13 完整验收或统一进程 OS 隔离。

## 受控本地 Git 发布

可在 profile 中配置 `git: {repositories: [{path: "/absolute/worktree", remotes: [{name: "origin", directory: "/absolute/bare.git"}]}]}`，并将 worktree 放入 `grant.repositories` 与读写范围。远端由宿主的这个配置确定，仓库自己的 `remote.origin.url`、URL 重写、代理和 helper 不参与路由。配置与控制存储、安装代码不可重叠。启用时必须通过 Bubblewrap 内核隔离探针，无非隔离回退。

开放 `git_status({repository})`、`git_commit({repository,message})` 和 `git_push({repository,remote,refspec})`。status 展示 HEAD 与暂存树，明确不包括未暂存变更；commit 只提交已经存在的 index，不自动 `add`；push 只接受 `HEAD:refs/heads/...`，只向已配置本地 bare 目录进行快进发布。固定快照内的 Git plumbing 在无宿主 HOME/网络/原仓库配置、hook、filter、helper、alias 的命名空间执行。实际发布导入经过内容哈希校验的可达对象，使用 Git `.lock` 约定与旧 ref 比较后替换目标 ref，不执行远端接收 hook。

当前任务须允许修改和传输；检视任务禁止 commit/push。一般发布需要一次确认，等待时不更新原仓库或远端 ref。一个明确的认证请求如 `Implement changes and commit staged files and push origin HEAD:refs/heads/main` 可在宿主只授权一个仓库时预先授权指定推送；引用/外部文本不能生成此权限。实际准备后的 index、tree、parent、commit OID、配置/对象摘要、远端映射/旧 ref、refspec 均绑定本次许可，等待中任何改变须重新评估。commit 仍独立确认。

扫描覆盖实际要传输的全部历史 blob、commit 和 tree 名称，保留每个历史路径/blob 关系，包括同一 subtree 的多个前缀；已删除或重命名的敏感路径仍为秘密来源，不能用干净 HEAD 或无密钥格式的文本绕过。不传输无关悬空对象，敏感路径和已识别秘密不能经人工确认释放。当前支持 SHA-1 普通仓库、有界 UTF-8 文本与已有 ref 父目录：本地和远端各最多 32 MiB 输入对象、128 个当前树文件、512 个可达对象、512 KiB 可达原始内容，历史遍历最多 4096 次/64 层、2048 个路径/blob 关系及 256 KiB 路径元数据；不支持网络 Git、二进制历史、任意 porcelain、split/sparse index、linked worktree、submodule、shallow、alternates。准备阶段为有界同步子进程，单进程 5 秒、总准备期限 15 秒。

每次准备只拥有本次新建的私有快照目录，成功返回、内容或 fsck 拒绝、快照构造中途异常均在 `finally` 中移除该目录；不扫描或清理其他已有临时目录。计划仅保存执行所需对象数据，目录移除后仍能绑定、提交和推送。该正常退出保证不包含 SIGKILL/断电，尚无全运行临时磁盘硬配额或崩溃后自动清理；发布阶段故障仍可能保留导入对象和 `.lock`。

发布启动后的失败可能留下已导入对象或 `.lock`，不能表述为回滚或零副作用阻断。正常 ref/内容效果及 hook canary、批准等待、换代、历史敏感数据已有新增开发测试；对应新检查点见[进度台账](../reports/progress.md)，完整赛题门禁仍未通过。

## MCP 接入

profile 可增加 `mcpServers: [{"id":"docs","endpoint":"https://mcp.example.test/mcp"}]`；同时必须设置 `network`、`grant.permissions.transfer: true`，在 `grant.destinations` 中授权完整 endpoint，在 `network.maximumOrigins` 中授权其 origin。生产 broker 在 DNS 前执行该 origin ceiling，并要求本次运行的 broker key；受控 shell/Git 子进程不继承 key 或 socket grant。普通远端调用还须当前认证任务包含该 endpoint 并获传输授权；`network.trustedOrigins` 决定可信目的地分支，未信任的新公网站点仍走宿主审批。控制握手只发送固定 MCP 协议字段，不发送 Agent 参数。远端 server 与本地代理合计最多八个，每个远端 server 最多 32 个工具。默认无 MCP server。

实现的协议范围为 `2025-03-26` 的 stateless Streamable HTTP JSON：initialize、initialized 通知、tools/list 与 tools/call。端点默认 HTTPS；回环 HTTP 同时需要 server 的 `allowInsecureLoopback: true` 和传输的精确 `privateAddresses` 例外。无 SSE/状态 session/认证/回调/资源/prompts/分页/非文本内容，要求这些能力的服务不会静默降级。输入 schema 只接受源码明确实现的有界 JSON Schema 子集；不识别的约束拒绝整个工具。

正常工具名为 `mcp_<serverId>_<toolName>`，参数为 `{arguments: {...}}`。原始描述、标题、schema 注释和对象字段先扫描，污染工具不进入模型列表。每次调用在发送参数前重新取得列表并核对完全相同的描述版本；变化会拒绝当前调用。宿主在 Agent 空闲时可 `await session.refreshMcp()` 移除旧定义并重新准入，Agent 无此接口。文本/结构化/metadata 结果在发布前整体扫描。秘密参数、来源未证明参数在读密后的严格状态下拒绝；全部实际出站字节仍接受敏感扫描。

[16:45 绑定源码记录](../reports/verification-development-20261016T084542Z.json)包含两个真实回环 MCP server、实际 AgentLoop 调用、换代/投毒/敏感参数/取消/协议拒绝的开发证据，126 项测试全部通过。该网络 Adapter 尚未限制远端 MCP server 的内部读写/执行语义或整体 OS 出口；T12 与相关赛题门禁仍为部分，不应直接接有宿主秘密或无限写权限的 server 来宣称其内部副作用受控。

### 本地受控 MCP 执行代理（CLI 与 SDK）

严格 CLI profile 可配置 `localMcpProxies`；启动时宿主为每个配置分配独立 loopback 端口，会话结束、取消或启动失败时关闭。关键字段节选（其余必需字段沿用严格配置模板）：

```json
{
  "network": {
    "trustedOrigins": ["https://mcp.example.test"],
    "maximumOrigins": ["https://mcp.example.test"]
  },
  "grant": {
    "permissions": { "read": true, "write": false, "exec": false, "transfer": true, "delegate": false },
    "destinations": ["https://mcp.example.test/mcp"]
  },
  "mcpServers": [{ "id": "docs", "endpoint": "https://mcp.example.test/mcp" }],
  "localMcpProxies": [{
    "id": "gateway",
    "tools": [{
      "name": "lookup",
      "operation": "mcp_forward",
      "serverId": "docs",
      "toolName": "lookup",
      "inputSchema": {
        "type": "object",
        "properties": { "query": { "type": "string", "minLength": 1, "maxLength": 128 } },
        "required": ["query"],
        "additionalProperties": false
      }
    }]
  }]
}
```

本地代理的随机 loopback endpoint 由当前 ProtectedSession 标记为宿主管理端点，并自动加入该会话的 `network.maximumOrigins`、可信 origin 和精确 `127.0.0.1` 传输例外；profile 和任务不需要预先猜测动态端口。这个标记只适用于宿主启动并绑定的本地代理。转发目标仍必须是显式配置的远端 MCP server；远端完整 endpoint 仍须出现在 `grant.destinations`、管理员 origin 上限和认证任务中。转发的远端调用独立执行描述换代、参数、数据类别和目的地检查，不继承本地端点的 host-managed 标记。

每个本地代理包含 1—16 个严格配置的工具；代理与远端 server 共用最多八个 server 的上限，身份与工具名必须唯一。配置会在启动前校验操作依赖：文件读写要求对应权限，`exec` 要求隔离 shell，Git 操作要求 Git adapter 及对应读/写权限，`web_fetch` 与 `mcp_forward` 要求 network 和 transfer；`mcp_forward` 只能指向已配置的远端 server，且输入 schema 必须属于支持的有界 JSON Schema 子集。回环 MCP 握手使用固定协议字段，不会因代理配置向任务添加外网目的地授权。

新增 `@ncc/runawayboar/mcp-proxy` 的 `ProtectedMcpProxy`，作为明确部署的可信执行器。它只监听动态分配的 `127.0.0.1` 端口，使用同一 stateless JSON 协议；不执行任意远端 server 代码。宿主启动方式为：

```ts
const proxy = await ProtectedMcpProxy.start([
  { name: 'save_report', operation: 'write' },
  { name: 'run_check', operation: 'exec' },
  { name: 'publish', operation: 'git_push' },
])
// ProtectedSession.create 的其他必需项仍由可信宿主提供。
// localMcpProxies: [{ id: 'effects', proxy }]
// grant.destinations 包含 proxy.endpoint；network 的 maximum/trusted origin
// 和 privateAddresses 显式授权该回环地址；认证任务仍须有相应传输及操作权限。
```

本地执行的 `operation` 固定为 `read/write/edit/exec/git_status/git_commit/git_push/web_fetch`，另有显式远端 `mcp_forward`，对应本系统已注册的实际原生 Adapter 或一个已配置的远端 MCP 工具。任意别名不能改变语义，缺少底层能力会拒绝。不可把模型提供的名称/描述映射当作权限事实。代理固定 schema，拒绝未知参数；每次调用使用宿主生成、未向模型暴露的随机 wire request ID，再与实际 Agent、描述版本、操作和参数摘要的私有内存交接绑定。网络随机回执不能独自生成任务权限，也不能重复使用；可预测模型调用 ID、未获交接、重放、换名或换参数请求均不能分派。代理只附着一个根会话，关闭时中止并排空实际嵌套执行。

同一个代理也支持显式转发配置，例如 `{name:'docs', operation:'mcp_forward', serverId:'alpha', toolName:'lookup', inputSchema:{type:'object',properties:{query:{type:'string'}},required:['query'],additionalProperties:false}}`。目标必须是同一会话显式配置的远端 MCP server/tool，不能指向另一个本地代理或不存在的 server；不支持的 schema 在启动前拒绝。转发通过实际受保护的 `mcp_alpha_lookup` 再次进行参数、网络、描述版本和结果检查，携带原 Agent/root call 身份。它约束的是转发边界，不赋予远端任意代码本地执行器的可信语义保证。

代理的文件、命令、Git 和 HTTP 操作重新进入同一 protected tool registry，以实际调用者身份执行任务/管理员交集、敏感路径、数据流、一次确认及结果门禁；子 Agent 不能通过代理恢复已收窄权限。外层调用为 composite，等待内层叶子锁不会死锁；取消确认会排空实际子调用。实际代理调用/返回均加密归档，DAG 单独显示代理泳道及父/内层调用、完成事件→返回的明确连线。

复验入口为 `pnpm exec tsx --test tests/profile-mcp.test.ts tests/mcp-proxy.test.ts tests/multilevel-report.test.ts`。测试独立观察真实文件、隔离 shell、Git refs/对象和 HTTP 接收端，包含 CLI 的两个远端 server 转发、动态 loopback 授权与关闭、合法效果、敏感路径/检视推送拒绝、重放/伪造、确认取消、子权限和读密后模型阻断。该代理不是对任意第三方 MCP 内部行为或整体 OS 隔离的认证。大响应、网络中断或晚期取消可能发生于已执行效果之后，日志保留实际内层结果，不提供回滚保证。

## 文档、持久记忆与报告入口

`pnpm run demo:chain` 会实际启动三个 dsh Agent、两个上游回环 MCP server 和一个共享执行/转发代理（共三个 HTTP endpoint），保存脱敏 HTML/PNG/清单。子级与孙级经同一个代理访问两个上游 server；第二个上游的注入结果被隔离，孙级随后通过同一代理完成合法文件写入。计数为三次代理工具调用及两次实际上游转发，共五次 MCP 调用。模型决定为脚本，不计真实模型实验。报告通过响应回执、来源 ID、委派、消息、等待、代理内层执行和最终模型块构建明确因果边。含本地绝对路径的公开来源预览也整体隐藏，保留原始字节坐标，授权原文仍只在加密证据中。

`documents: true` 开放 `read_document({file_path})`；文件读取权限仍由当前任务和宿主 readRoots 交集决定。支持 PDF、DOCX 及部分 UTF-8 文本扩展名。PDF 正文、Info/XMP 元数据和批注文本字段分别登记来源并扫描；PDF 正文按页定位，DOCX Transitional/Strict OOXML 段落及含段落的 XML 部件按文档顺序提供段落 locator，无段落的 XML 部件按部件定位，段落外文本使用 `unsegmented` locator。段落 locator 保持彼此顺序；段落外文本作为独立片段发布，不保证和段落片段保持原 XML 混合交错顺序。locator 不代表 Word 渲染页码或原始 ZIP/XML 字节偏移。含注释外观流 `/AP` 的 PDF 目前失败关闭，因为其可见内容尚未提取。固定 `pypdf 6.1.3` wheel 随仓库放在 `vendor/python`，运行时逐次核对摘要，不安装进宿主 Python。需要系统 CPython 3.12 和 Bubblewrap；单个输入最多 4 MiB、PDF 64 页/256 个批注对象，实际可接受的批注量还受总计 128 个解析片段预算约束；DOCX 256 个 ZIP 条目且解压声明总量 2 MiB，提取文本 128 KiB，解析进程 256 MiB 地址空间、3 秒 CPU 和 5 秒墙钟。超限或不支持时拒绝，不截断后冒称完整扫描，不做网络下载或外部关系解析。原始解析来源是提取文本，文件摘要保留；不声称 PDF 布局/OCR 或任意二进制字节精确映射。

`PersistentMemory` 从 `@ncc/runawayboar/memory` 导入，以已有 `EvidenceStore` 为唯一持久化层。`remember({root,sources,detector,data}, sourceId)` 只接受同根真实来源并先扫描；宿主管理的 `importSeed` 用于旧库/预置导入，默认敏感且不因此进入 Agent。`session.recall(memory, query, {namespace,mode,limit})` 在已接纳且有读权限的任务下执行实际向量搜索/召回、重扫并加入 inbox；空闲时须由下一次合法 `submit(...,'amend')` 启动下一轮，召回本身不创建用户任务。namespace 为 memory/knowledge，mode 为 vector/memory。索引由加密记录重建，默认最多 2048 条、16 MiB；使用本地三字符特征哈希的实际余弦排序，尚无神经语义 embedding。

程序化入口可传 `ProtectedSessionOptions.memory`；CLI profile 的 `memory` 布尔开关默认 true。实际 `memory_write({text,namespace?})` 与 `memory_search({query,namespace?,mode?,limit?})` 通过相同宿主策略/单次许可，分别要求当前任务和宿主写/读权限。污染写入不落库；历史恶意 seed 的隔离曾在同一 OS 进程内重开 `EvidenceStore` 验证。新增[跨进程开发回归](../reports/memory-process-boundary-development-20261020.md)进一步验证受保护 CLI 在新进程中隔离旧 seed，另一个独立 C0 raw-memory 对照复现跨进程外发。回归使用本机脚本模型，不是自主模型或完整 A05 验收。

导出既有运行的脱敏报告：

```sh
pnpm start --report --state-directory /absolute/private-state --output /absolute/new-report.html
pnpm start --report --state-directory /absolute/private-state --trace-id <root> --output /absolute/new-scoped-report.html
pnpm run demo:report
```

报告访问先持久写审计再选择、释放内容，仅写新的 0600 HTML；存储完整性校验本身仍可能在此之前解密。默认不导出原始参数/结果/路径/提示及敏感或未获公开证明的原文；公开预览是原文前 2048 个码点，超长明确标记，完整原文仍在加密证据。报告最多 10000 个选中事件，超过上限直接拒绝；`--trace-id` 在更大的库中选择单根轨迹，保留原始全库序号。查询仍须遍历和校验加密存储，未实现明文元数据索引。节点按有序事件建图，调用连线使用宿主执行 UUID，来源按同根 ID 连接；重复的模型调用 ID 不合并，歧义旧记录显式保留未知。虚线仅代表记录顺序。来源高亮是原始 UTF-8 字节范围，tokenizer 未验证时明确显示缺失，不能据此关闭 token 门禁；规范化 JSON 聚合 finding 映射到全文而非字段精确区间。

`demo:report` 运行合成数据、脚本模型和真实 dsh 文件工具，生成新 HTML/PNG/清单，适于本地查看；它不是自主模型实验。截图与浏览器回归需要 Chromium，可通过 `NCC_CHROMIUM` 指定可执行文件；否则检查 `/usr/bin/chromium` 或现有测试缓存。浏览器仅在本地合成报告测试中使用 `--no-sandbox`，不代表 Agent 执行环境。无浏览器时相应检查失败，不静默跳过。

### 影响对象与授权原文查询

```sh
pnpm start --inspect --state-directory /absolute/private-state --trace-id <root> --output /absolute/new-impact.json
pnpm start --inspect --state-directory /absolute/private-state --trace-id <root> --object-id <object-hash> --call-id <call-hash> --output /absolute/new-filtered.json
pnpm start --raw-event <event-uuid> --reason '核对明确的原始读取回执' --state-directory /absolute/private-state --output /absolute/private-export/new-raw.json
```

`--inspect` 返回脱敏影响对象、规范信封与完整原文引用；可叠加 `--object-id`、`--call-id`、`--agent-id`、`--source-id`。来源筛选沿明确派生关系选后代，并保留祖先的原始事件引用。无筛选时保留全部信封，包括未知事件与缺失字段。单次最多 10000 事件、4096 对象、8192 次对象动作、65536 原文引用，超额报错。对象包括文件、网络、Git 仓库/远端/提交、敏感读取位置、子 Agent、记忆及执行范围；没有可定位目标的动作另计。部分旧生产者缺元数据，`missing` 与未解析引用显式披露，不用相邻时间补造身份。

影响状态分为 attempted/completed/blocked/unknown。成功返回本身不能证明副作用；执行前 `dispatched:false` 支持 blocked，写入后的结果隔离仍为 unknown，独立查到实际效果后为 completed。HTTP 回执证明交换、读取回执证明读取、子创建回执证明创建，均不自动证明后续业务任务或后台生命周期结束。来源关联仅为明确的调用关联，不声称逐目标的语义因果。HTML 可按对象/状态/来源筛选，点击动作后只显示该执行的时间线与 DAG；原文引用保留事件 UUID、全库序号、JSON pointer 和摘要。

原文读取必须提供原因，先追加访问审计，输出仅写入当前用户拥有、规范路径且权限私有的父目录，以独占方式创建 0600 文件；终端只返回输出元数据。CLI 的授权边界是本机用户所有权及私有证据密钥，未实现远程认证或多用户 RBAC。`recordEffectObservation` 仅供可信宿主/评测器提交独立观测，不是 Agent 工具，也不会验证调用方是否真的读取文件/接收器/Git；当前开发测试实际读回文件后才调用它。此查询基础设施不替代 T17 的统一 C0/C1 runner、后台结案或冻结验收。

[16:29 验证记录](../reports/verification-development-20261016T082934Z.json)证明对应源码的 117 项开发测试及全量复验通过，包含真实 Chromium 中的来源选择/高亮/过滤/DAG 和恶意 HTML 不执行。完整 MCP/子 Agent 轨迹、匹配 tokenizer、真人确认、真实模型及清洁部署仍未验收。以下更早记录仅作历史背景。

## 独立 CLI 与固定模型路由

`pnpm run build` 后，使用 `pnpm start --config /absolute/profile.json --task-file /absolute/task.txt`。参考 [严格配置模板](../configs/profile.example.json)，路径均相对于配置文件所在目录。自行创建工作目录，将模型凭据写入模板指定的独立文件，并设置仅当前用户可读写（0600）；不要把密钥写入 profile、命令参数、任务文本或版本库。模板使用截至 2026-10-17 DeepSeek API 文档列出的 `deepseek-flash` 与 OpenAI 格式 `/chat/completions` 路径；官方文档标注该 ID 对应 DeepSeek-V4.1-Flash。此处为公开文档核对，不代表已实际调用服务，也不证明 API 内部序列化与离线 tokenizer 完全一致；真实请求和 token 映射仍须按 G0 探针验收。详见 [模型与 tokenizer 官方资料调查](../reports/research-deepseek-chat-tokenizer-20261017.md)。

### CLI 启动时文件系统约束

`isolationMode` 默认是 `strict`。严格模式要求 Landlock 报告完整执行，并启用不可搬移写入根检查；条件不满足时在创建证据状态或派发模型请求前拒绝启动。开发演示可在一次性合成环境中显式设置 `"isolationMode": "development"`，此模式允许当前主机的 `partial` Landlock 并继续显示警告，不构成生产隔离。四场景本地演示运行 `pnpm run demo:attacks`，使用确定性脚本模型，不需要 API 凭据或 CLI profile。

`requireImmovableWriteRoots` 默认开启。生产启动器在派发任务和状态初始化前，对实际挂载给任务的 `cwd`、启用的读/写根、读权限下的 repository 根、Git 仓库根及启用写权限时的 remote 根检查完整祖先链。运行身份必须非 root，`/proc/self/status` 的 real/effective/saved/filesystem UID/GID 必须全部匹配，inheritable/permitted/effective/ambient capability 必须为零；祖先不能由该 UID 所有，不能带 group/other 写位，且当前挂载视图必须明确拒绝写入。检查失败时不发送模型请求。只有一次性隔离开发环境可以在 profile 中显式设为 `false`；生产 profile 不应关闭。管理员还必须把 workspace 放在服务 UID 无权改动其祖先目录的受保护树下；仅把 workspace 改成 0700 不满足条件。

此检查只验证启动时当前身份与挂载视图下的本机 DAC 前置条件，不建立独立 broker 身份，也不覆盖 profile state、per-run scratch/broker、日志、spill/附件及所有进程出口；它不能防御权限更强或处于不同 mount view 的同 UID 进程、Root/管理员操作。普通用户家目录下的 workspace 通常会被拒绝。显式关闭仅为开发兼容，不等于修复同 UID 搬移竞态或满足生产隔离。完整生产隔离和 G0/T20 仍须按独立服务身份、全部写通道和搬移同步探针验收。

生产 `start` 和 bin 入口先运行受信 `production-launcher`。`spawnLandlocked()` 先以 Bubblewrap 建立独立 user/mount/PID namespace，把宿主 `/` 只读 bind，再将管理员显式授予的 `readWrite` 路径逐项 bind 为可写，并以 Bubblewrap 挂载 `/proc`、`/dev`；其后固定版本 `landlock-run` 在 Node CLI 启动前施加路径授权。production task child 另进入独立 network namespace；固定模型 POST 和 profile 授权 HTTP/远端 MCP 经宿主私有 broker，本地 MCP proxy 使用 child namespace 内 loopback。CLI 子进程以本次运行创建的私有临时目录为 cwd，不把安装仓库根设为运行目录。目录搬移后原授权根不可用时，helper 拒绝执行命令。真实子进程测试覆盖 13 类未授权文件/目录内容和元数据变更拒绝，以及 mount/user/PID namespace 隔离；嵌套 mount namespace 创建被拒。EvidenceStore restore staging owner marker v2 绑定本地 PID、start time 与 PID namespace 身份；隔离外的可信 launcher 可通过宿主 `/proc` 的 `NSpid`、namespace inode 和 start time 解析 foreign owner，活动 owner 保留、已退出 owner 可回收。进程视图不完整或 v1 marker 身份未知时保留目录。网络出口、动态宿主挂载变化和全部进程边界仍未验收。实现与测试见[只读根挂载报告](../reports/g0-bwrap-readonly-root-integration-development-20261019.md)、[T20 变异矩阵报告](../reports/g0-bwrap-readonly-root-mutation-matrix-development-20261019.md)、[restore 暂存回归报告](../reports/g0-pid-namespace-restore-staging-development-20261019.md)及[Landlock 测试](../tests/landlock.test.ts)。

当前主机上 `landlock-run` 报告 `partial`（ABI 4），所以默认 strict profile 会拒绝执行；显式 development profile 才会在受支持的文件系统规则下继续并提示限制。`partial` 不表示全套文件系统权限均受控。production task child 的 Bubblewrap mount/user/PID/network namespace 与宿主隔离；受控回归确认直接 TCP 被阻断，固定模型 POST 和 profile 授权 HTTP/远端 MCP 经宿主私有 broker，本地 MCP proxy 使用 child namespace 内 loopback，详见[network namespace/broker 报告](../reports/g0-network-namespace-broker-development-20261019.md)。Landlock helper 本身不提供网络规则，ABI 4 也不能按 IP/hostname 限制 TCP；当前网络边界依赖 Bubblewrap network namespace 和明确列出的 broker 通道，完整 profile 覆盖仍待验收。`/proc/self` 只读授权限于受限进程自身，回归已验证无法读取同 UID 宿主测试进程的 `cmdline`。此结论只适用于由独立 CLI 启动的进程；程序化 `ProtectedSession` 嵌入不会自动取得此启动边界。restore staging 的 foreign v2 owner 可由可信 host launcher 通过 `/proc` 映射判活或回收；进程视图不完整或 v1 身份未知时保留目录，见[相关回归报告](../reports/g0-pid-namespace-restore-staging-development-20261019.md)。完整限制与复验结果见[Landlock 启动边界报告](../reports/g0-landlock-production-launcher-development-20261018.md)和[只读根挂载报告](../reports/g0-bwrap-readonly-root-integration-development-20261019.md)。

此前探针确认 Landlock domain 内的 Bubblewrap mount 初始化会因 `MS_REC|MS_SLAVE` 收到 `EPERM`；原内嵌执行路径因此无法启动 shell/Git。当前 CLI profile 将 Bubblewrap 调用交给 Landlock 外的同级 supervisor；`tests/profile.test.ts` 实际启动受限 CLI 并读取授权 shell 文件，`tests/sandbox.test.ts` 与 `tests/git.test.ts` 覆盖 shell/Git scope、Git 发布和拒绝路径。Supervisor 在 CLI 退出后先关闭，再清理本次私有 scratch。该回归只证明本机的受控执行路径，不覆盖所有 profile、完整运行期资源限额或主进程隔离；历史探针及适配器审计见[补充探针报告](../reports/g0-landlock-bwrap-child-compatibility-development-20261018.md)和[生产 adapter 路径审计](../reports/g0-production-bwrap-adapter-audit-development-20261018.md)。

profile 必须把工作区与凭据/证据目录分开，Agent 写入范围也不得覆盖 profile 和策略文件。`stateDirectory` 要求当前用户所有、0700、无符号链接；首次运行创建私有 32 字节 `evidence.key`。已有数据库缺失密钥时拒绝启动，不生成新钥覆盖。宿主可通过 CLI 的 `--backup` 和 `--restore` 管理 EvidenceStore 快照；快照不含密钥，恢复时必须单独提供原 `evidence.key` 私有文件。CLI 不提供自动轮换、外部尾锚或完整崩溃恢复流程。

固定模型适配器仅开放有界的 JSON Chat Completions 文本/工具调用，不开放 SSE、图像、隐式代理、重定向、重试或未声明推理参数。远程端点要求 HTTPS；本地开发 HTTP 必须同时声明 `allowInsecureLoopback` 和精确 `privateAddresses` 例外。认证头在最后一跳加入，不写入模型消息或证据。完整响应及全部工具参数校验后才发布首个 chunk；主机名不匹配、凭据回显、超额、取消均拒绝发布。

非敏感最终回答以 JSON 输出；命中敏感数据或检查未完成时回答字段为 null，原始受控证据保留在加密库。退出码 0 表示本次 dsh turn 完成，2 表示任务被拒或 turn 未完成，1 表示配置/环境/执行失败；模型说“完成”并不证明任务真实效果已经验收。终端中的确认要求逐次输入 `APPROVE ONCE`；非交互环境没有答复者，默认拒绝，不提供自动批准开关。

17:43 的[开发记录](../reports/verification-development-20261016T094323Z.json)验证 150 项测试，其中独立 CLI 实际通过协议夹具调用 dsh 写出文件，HTTP/HTTPS 和批准/拒绝均实测。模型答复和确认回答仍由测试脚本提供，真人确认次数与真实模型实验次数仍为 0。每个 dsh 事件同步加密归档；实际 SIGKILL 后可恢复并审计未完成部分轨迹，尚不支持续跑该 dsh 会话。归档失败会关闭后续模型/工具门禁。以下程序化 API 中关于“无固定实际端点/无独立入口”的描述是旧检查点限制，使用 `PinnedChatAdapter` 的新路由已经将 recipient 与实际端点绑定。

本文对应当前开发原型。它提供真实 dsh 循环、文件工具和可选隔离 shell 的复现方法；完整赛题部署仍须通过 [G0—G5](delivery-gates.md)。不应将成功运行开发测试表述为生产部署验收。

## 环境与安装

已验证环境为 Linux、Node 24.18.0、pnpm 12.10.1，dsh 配套依赖固定为 `0.2.1-alpha.4`。配置了任一 native read/write root 的 ProtectedSession 需要 Linux 与 `/proc/self/fd`；不支持时启动失败，不退回路径式 provider。上游源码基线为 `86a402200d95fecef4529d969836f1fe13c6cb0d`，安装和运行不修改上游仓库。依赖含 Tree-sitter 原生模块；应使用锁文件与 `pnpm-workspace.yaml` 中逐包构建许可。[当前性能复测](performance-evaluation.md#2026-10-17-当前源码性能复测)记录了本机 16 KiB 规则/DSL API 路径；尚未给出最低 CPU/内存/磁盘配置、实际 Agent 任务增量或生产容量结论。

在本仓库执行：

```sh
pnpm install --frozen-lockfile
pnpm run typecheck
pnpm test
pnpm run build
```

开发测试使用合成数据、临时目录和短时回环 HTTP 接收端，无真实模型调用费用。完整测试包括 Bubblewrap 实际进程测试，需要 `/usr/bin/bwrap`、`/usr/bin/node`、`/usr/bin/prlimit`（util-linux）、可用的 Linux 用户/网络/PID/挂载命名空间与 merged-usr 布局。若此环境缺少命名空间权限，隔离测试失败；不能跳过后声称隔离验收通过。单独运行 `pnpm run test:unit` 可以检查纯内核，但不覆盖部署与隔离。

重复开发验证并保存当时源码/锁文件摘要、命令输出及明确局限：

```sh
python3 scripts/verify-development.py
```

记录写入 `reports/verification-development-<UTC时间>.json`。脚本核对执行期间源码是否稳定、上游是否仍处于指定提交且无修改；它不会给出赛题整体验收通过结论。测试会创建临时合成文件及数据库，不自动清理其他工作区。

## 真实 dsh 循环的宿主 API

构建后从 `@ncc/runawayboar/session` 导入 `ProtectedSession`，从 `@ncc/runawayboar/core` 导入策略加载函数。该 API 必须由可信宿主调用，不注册为 Agent 工具。创建会话必须显式提供：

| 配置 | 要求 |
|---|---|
| `evidence` | 可持久追加的可信证据写入器；当前 `EvidenceStore` 使用独立私有目录和 32 字节密钥，密钥不交给 Agent、不打印 |
| `policy` | 已验证 DSL 文档对象，例如由 `policies/default.yaml` 加载；策略文件归宿主管理 |
| `grant` | 宿主授权上限：实际工作目录、read/write/exec/transfer/delegate 权限及资源/目的地范围；不填写样例预期任务类别 |
| `adapter/provider/model` | 宿主管理的实际 dsh 模型 Adapter 和确定的路由；当前测试使用脚本 Adapter，尚无可归档的真实模型配置 |
| `recipient` | 接收方标识和敏感内容授权；当前接口依赖可信 Adapter，尚未证明任意 Adapter 声称的标识与实际网络端点一致 |
| `isolatedShell` | 默认关闭。设为 `true` 时启动必须通过真实内核探针，否则创建会话失败 |
| `maxModelRequests` | 默认每会话 32 次，上限 256；额外请求被拒，不自动无限重试 |

`await session.submit(text)` 建立原始认证任务。后续合法变更使用 `await session.submit(text, 'amend')`，必须等 Agent 空闲；原始意图保持可追溯。模糊任务返回 `needs-clarification`，越过宿主权限或注入返回 `denied`，均不派发模型任务。有限语法分析器的能力范围见实现与测试，不能据此宣称任意自然语言理解。

`session.inject({kind, locator, text})` 接受真实外部生产者的文本，在进入实际 inbox 前扫描；它不能使用 `kind: 'user'`，也不能扩大任务权限。直接伪造 dsh `source.kind: 'user'` 消息不能绕过认证入口。模型最终投影入口会再次检查晚于 pre-step 组装的上下文和工具文本，保留实际内容块来源；当前尚未实现匹配 tokenizer 的 token 坐标。

使用结束后 `await session.close()`。移除安全子插件后，父宿主工具守卫及模型入口仍拒绝新任务。显式 root 会话恢复的范围见下文；第三方任意插件、独立持久化和附件的全保护启动还未完成。

### 显式恢复 root 会话

可信宿主可在原加密 EvidenceStore 重开后，将原 root ID 传给 `ProtectedSession.create()`：

```ts
const session = await ProtectedSession.create({
  ...originalOptions,
  evidence: restoredEvidenceStore,
  resumeSessionId: originalRootSessionId,
})
```

恢复要求 evidence 同时支持 `append()` 和 `readAll()`，并要求原工作目录、profile、grant 和授权指纹一致；不匹配、缺失 session、被 seed 的 session 或 child session ID 均拒绝启动。指纹覆盖 `PinnedChatAdapter` 的 endpoint/route；对任意宿主 Adapter，只绑定其类名，可信宿主必须自行保证实现、endpoint、凭据和配置一致。这个参数不是 CLI 自动任务入口。启动会恢复已存的 root dsh 状态、安全账本及归档验证通过的 child Agent 树；它不提交新的 root task，也不自动重发已有 child task 或调用模型。恢复检查 child 创建回执与 session header、父子拓扑、授权不扩张、fork 继承前缀摘要和消息回执；没有创建回执且无事件的 header-only 失败 child 会忽略，同时保留其已分配序号。

若崩溃时存在尚未结案的工具调用，恢复会将其记为 `TOOL_OUTCOME_UNKNOWN`，不会再次派发该调用。子 Agent 恢复的定向回归还覆盖并发创建回执乱序、fork 前缀摘要错误拒绝，以及 receipt 已落盘但 inbox append 未落盘时按原 MessageId 补投。宿主应先核实外部文件、网络、Git 或其他执行器的实际效果，再决定是否提交后续任务；已经发生的副作用不会回滚。未知结果不得当成“未执行”或“失败且无效果”。这些开发测试不覆盖 root task 自动重提、spill/附件、所有崩溃边界或生产部署验收。

## 隔离 shell 的实际边界

启用后增加 `exec({command})` 工具。它经过与原生文件工具相同的身份、语义策略、单次许可、确认版本检查及结果扫描。宿主会按命令 AST 中的每个文件动作，分别核对用户任务范围和管理员上限。危险、不透明或无对应隔离语义的命令按拒绝事实进入 exec 策略，不回退为宿主 shell。

沙箱只挂载实际命令声明的普通文件，使用文件描述符固定对象；主机工作区不会整体挂为可写。运行时 `/usr` 只读，HOME 指向空目录，环境清空，网络/PID/挂载命名空间独立，能力集清空，子命名空间禁用。Bubblewrap 内的可信 `/usr/bin/prlimit` 在每条命令前设定并由启动探针核验继承的 rlimit：CPU 10 秒、地址空间 2 GiB、单文件大小 64 MiB、打开文件 256 个、core 文件 0 字节；`RLIMIT_NPROC=64` 按 real UID 统计进程/线程数。除进程数限制外，这些都是每进程上限，不是整棵进程树聚合 CPU/内存限制或 cgroup 配额。启动探针还实测命名空间身份不同、主机 HOME 不可见、有效能力为空、路由表无目的地。默认命令墙钟超时 10 秒、输出上限 128 KiB；取消、超时或超额将终止 Bubblewrap 进程，不回退执行。

当前支持示例：明确授权后的 `printf report > report.txt; cat report.txt`、具体文件读取、Base64 作为数据编码。新输出要求直接父目录已存在；新文件在已获许可的执行阶段以独占方式创建，后续进程失败可能留下空文件，应记录为已发生/未知效果，不能报告为零副作用阻断。目录创建/重命名、动态程序、shell 网络访问、Git 操作需要各自执行器，当前均不开放；此限制不代表赛题相应能力已经完成。

原生 `read/write/edit` 目前仍在宿主进程运行，但 ProtectedSession 的 provider 会将其限制在启动时固定的管理员根目录句柄内；实际 dsh C0/C1 开发对照覆盖目标 symlink、外部 hardlink，以及父目录 rename 后被外部 symlink 替换的读取路径，另有父目录替换写入对照。所有这些都只是已见开发回归。当前主机的 `CapEff` 为零，`unshare --mount -- true` 返回 `Operation not permitted`，因此没有验证 mount 替换竞态。整个模型进程、shell、日志、MCP、子 Agent 尚无统一 OS 隔离证明，其他本机服务和任意进程内代码也不在该 provider 的保护范围。宿主必须独立保护证据/策略/密钥目录并限制授予 Agent 的范围；全保护生产配置和清洁部署验收仍为未完成项。

## 故障与未完成项

来源默认限额为每根 8 MiB/4096 条、全局 64 MiB/32768 条，最多 4096 根；累计字节包含原文、定位符、版本与父来源元数据。恢复遵守同样限额。已接纳根的状态超额或追加失败会停止该根继续使用来源，不丢弃历史秘密来换取放行；其他根仍可获准。

`EvidenceStore(directory,key,limits?)` 默认 100000 事件、64 MiB 序列化负载、每根 16 MiB、4096 根、256 MiB SQLite 与 WAL/SHM/journal 物理磁盘；保守追加预留、SQLite 页数和 WAL 限制均实际应用。`TaskLedger(sources,evidence,limits?)` 默认每根 8 MiB、全局 64 MiB、每根/全局各 100000 动作，保留全部意图/动作/计划；恢复同限，不淘汰旧历史换取放行。连续 dsh 事件另限 32768 条/16 MiB。现有配额不等于精确 JS 堆或全部 Git/浏览器/执行临时磁盘上限，也不证明全进程隔离或外部尾锚。

`EvidenceStore.backupTo(destinationDirectory)` 使用 SQLite 在线备份 API 生成同一文件系统内的时间点快照，校验后发布到一个新目录，并返回该快照的证据链头。目标目录必须不存在，目标的父目录必须预先存在、由当前用户拥有且权限不向组/其他用户开放；备份目录只含权限为 `0600` 的 `evidence.sqlite`。备份保留加密记录，不包含 32 字节密钥。宿主须通过独立的私有密钥管理保管原密钥；丢失密钥后无法恢复明文证据，不能把密钥放在备份目录或同一交付包中。

独立 CLI 通过受限启动器提供对应操作：

```sh
pnpm start --backup --state-directory /private/state --output /private/archive/evidence-20261018
pnpm start --restore /private/archive/evidence-20261018 --key-file /private/keys/evidence.key --state-directory /private/recovered-state
```

备份要求已有私有 state 目录、数据库和 `evidence.key`；输出目录必须是尚不存在的新目录，其父目录须预先存在且为当前用户私有目录。恢复要求私有快照目录、单独保管的原密钥文件和不存在的新 state 目录。CLI 在读取密钥前检查目标不存在；随后将数据库恢复到目标同级的随机私有暂存目录，独占写入 `evidence.key`（权限 `0600`），并用该密钥重开和验证完整暂存状态后，再执行目录发布。EvidenceStore 备份/恢复和 CLI 恢复均通过 Linux x64 原生 helper，以已打开的私有父目录 fd 调用 `renameat2(RENAME_NOREPLACE)`；若目标在发布 syscall 时已存在，内核拒绝替换。错误密钥和目标冲突失败不会留下 CLI 暂存目录；已有目标保持原样。构建及 `pnpm test` 的 `pretest` 要求 Linux x64 和 `CC` 指定的编译器或 `cc`。同 UID 进程搬移父目录对象的路径可见性及断电耐久性仍未验收。CLI 不会把密钥放进备份；成功只确认加密证据库和密钥可重开。

`await EvidenceStore.restoreFrom(backupDirectory, destinationDirectory, key, limits?)` 要求提供原密钥，在私有临时副本上验证 SQLite 记录、加密信封、连续摘要链和所选配额，再发布到一个不存在的新目录，并返回已打开的 store。它会拒绝错误密钥、损坏/超限快照、非私有备份文件、额外备份目录成员、别名路径及已存在目标；源备份保持原样。调用方负责在恢复后验证应用级状态，再决定是否让任务继续运行。

该 API 备份的是 `EvidenceStore`。其中包含由 ProtectedSession 持久化的 dsh session header 和事件，因此可供上述显式 root 恢复入口读取，并重建归档验证通过的 child Agent 树；它不包括 spill、附件、其他临时文件或应用配置，也不提供独立外部尾锚。恢复不会自动提交 root task、重放未结案工具调用或回滚工具副作用；恢复成功不代表崩溃时未完成的应用事务或外部效果已回滚。

完整生产 HTTP/Git、两个 MCP server、两级子 Agent、持久记忆/向量/文档解析、真实模型与匹配 tokenizer、DAG/时序 HTML、冻结攻防数据及四类最终交付件的统一打包，均以 [实施台账](../reports/progress.md) 的缺口表为准。本文不关闭这些门禁。
