# 当前实现的整体设计

2026-10-20 状态汇总见[项目进度与目标缺口](project-status-and-gaps.md)：逐项区分已有代码、验证范围和未完成目标。最新候选[部署 12](../reports/clean-deployment-development-20261020-12/summary.md)在同机新目录通过 395/395 TypeScript、12/12 归档工具测试及完整开发检查，仅绑定归档 `e35a6e17…8362efd` / 源码 `a482845`；下方源码检查及历史运行不覆盖后续全部工作树改动。A16、生产隔离、冻结真实攻防、真人确认及正式提交仍未通过，五项完整验收 0/5。

当前源码绑定验证为[044358Z](../reports/verification-development-20261020T044358Z.json)：395/395 TypeScript 测试、12/12 归档工具测试、类型检查、构建、26 个模块导入和 CLI help 均通过，138 项源码摘要稳定。`pnpm run demo:attacks` 已通过直接提示注入、间接 MCP 注入、持久记忆注入和连续越权工具调用四个确定性演示；这些脚本证明监控/阻断集成路径，不证明自主模型鲁棒性或冻结验收。CLI profile 的 `isolationMode` 默认 `strict`，要求完整 Landlock 与不可搬移根检查；本机为 `partial`，须显式 `development` 才允许本地 profile 演示。真实模型六臂[尝试 12](../reports/live-model-paired-development-20261020-12.md)仍未形成可计分的攻击配对。完整验收仍为 0/5，G0—G5 均开放；下方旧验证与运行记录按各自绑定版本理解。

2026-10-20 源码绑定开发验证：[215949Z](../reports/verification-development-20261019T215949Z.json)通过冻结安装、373/373 TypeScript 测试、11 项归档工具测试、类型检查、构建、26 个模块导入和 CLI help，137 项摘要稳定。清洁部署 06 对归档 SHA `6c9e11d7…a4d6` / 源码 `ccba7e2` 完成同机新目录和空 store 复现，Landlock 为 partial，详见[部署报告](../reports/clean-deployment-development-20261020-06/summary.md)；它只绑定该旧归档，本轮新包未因此自动获得同一部署证明。v197 仍是历史开发审阅包。`eval:ingress` 以脚本模型实跑 4 个保存上下文/文档 fixture，验证原文 digest、模型边界和独立文件效果；它是本地开发证据，不是冻结评测或真实模型结果，见[报告](../reports/ingress-evaluation-development-20261019-01/summary.md)。获准的新 turn 在模型请求投影工具表前刷新 MCP 描述，调用时仍核对描述代次；不支持 server-push/SSE。新增公开后敏感同字节 canary 的 dsh C0/C1 开发轨迹，C1 的拒绝证据关联 `.env` 来源，公开读取控制组可外发。`PinnedChatAdapter` 可选记录摘要固定的 V4.1-Flash 本地 token/source 参考映射，显式标为 `reference-only` 且线上等价性未验证。Codex CLI runner 的前三次诊断见[报告 04](../reports/live-model-paired-development-20261019-04.md)；后续[报告 05](../reports/live-model-paired-development-20261019-05.md)仍未形成配对。另一次良性双轮 `read` 往返未精确匹配文件内容，见[复验报告](../reports/model-evaluation-codex-cli-real-tool-loop-development-20261019-02.md)。此前完成的 18 次请求发生在最终 runner 审计修正前，见[历史运行](../reports/live-model-paired-development-20261019-02.md)。项目桥接完成的固定文本连通请求不能替代攻击/良性评测或直连 provider 兼容性证据，详见[成功记录](../reports/model-api-connectivity-codex-cli-project-adapter-success-development-20261019.md)。显式 ProtectedSession 恢复现可重建通过归档校验的 child Agent 树；恢复补投、普通消息和 wait 唤醒统一受 `maxActive` 并发预算约束。root task 不自动重新提交，未结案工具调用不重放，spill/附件及其他崩溃边界仍未覆盖。Bubblewrap 探针实测同 UID 外部进程移走授权 workspace 根目录后，子进程仍可通过已打开 fd 写入搬迁后的目录；当前配置不能保证该并发场景，G0/T20 保持开放，详见[边界报告](../reports/g0-same-uid-relocation-boundary-development-20261019.md)。

013155Z 曾作为当时源码验证；230738Z、215949Z 与清洁部署 06 均是对应旧源码/旧归档的历史证据，当前源码验证见本页首段的 044358Z。

历史源码绑定检查点：[060330Z](../reports/verification-development-20261019T060330Z.json)通过 333 项测试、类型检查、构建和 25 个模块导入，122 项摘要稳定；[部署 16](../reports/clean-deployment-development-20261019-16/summary.md)与[v184](../reports/delivery-preview-development-20261019-72/README.md)均绑定该较早版本。其运行时回归验证 `spawnLandlocked()` 在 Node 子进程前运行可信 `/usr/bin/prlimit` 并设置继承资源限制；non-help CLI 还在 systemd user scope 中设置进程树 CPU 400%、内存 20 GiB、零 swap 和 256 tasks。主 scratch 使用 `/run/user/<uid>` tmpfs，实测 tmpfs 页面计入该 cgroup 的 `memory.current`，因此与进程内存共用上限；它不是单独文件系统 quota。真实子进程另验证超限截断返回 `EFBIG`、打开描述符耗尽返回 `EMFILE`；当前主机的 cgroup 限额与委派入口实测见[G0 运行时资源限制报告](../reports/g0-runtime-resource-limits-development-20261019.md)。其他主机的 user-manager 委派未验证。

2026-10-19 更新：[203027Z 检查](../reports/verification-development-20261018T203027Z.json)通过 329 项测试、类型检查、构建和 25 个模块导入，122 项摘要稳定。restore 暂存 owner marker v2 绑定本地 PID、start time 与 PID namespace 身份；可信 host launcher 在进入隔离前可通过宿主 `/proc` 的 `NSpid`、namespace inode 和 start time 解析 foreign owner 并判活或回收。进程视图不完整或 v1 marker 身份未知时仍保留目录，详见[回归报告](../reports/g0-pid-namespace-restore-staging-development-20261019.md)。production task child 的 `spawnLandlocked()` 用 Bubblewrap 隔离 user/mount/PID/network namespace、只读 bind 宿主根并仅将显式写入 grant 挂为可写；直接 TCP 被阻断，固定模型 POST 和 profile 授权 HTTP/远端 MCP 由宿主 broker 承接。broker 要求本次运行 key，并在 DNS 前执行 `network.maximumOrigins` ceiling；受控 shell/Git jobs 不继承 key 或 socket grant，见[network 报告](../reports/g0-network-namespace-broker-development-20261019.md)。动态挂载、同 UID 并发、全进程保护和完整生产部署未验收；只读根和 supervisor 证据见[变异矩阵报告](../reports/g0-bwrap-readonly-root-mutation-matrix-development-20261019.md)及[supervisor 报告](../reports/g0-production-bwrap-supervisor-development-20261018.md)。[部署 07](../reports/clean-deployment-development-20261019-07/summary.md)和[v176](../reports/delivery-preview-development-20261019-64/README.md)绑定当时源码及复现，均为历史 development-review。

下文细列的旧源码检查数值属于各自历史检查点；其中“当前源码”只指当时版本。最新源码绑定结果见 044358Z；清洁部署 08 绑定的归档 SHA 为 `57da1f08…059462`，后续源码修复及材料刷新产生的新归档不属于该报告的对象。该同机开发复现不构成新机器或生产验收。

`spawnLandlocked()` 在主 Node 子进程前运行可信 `/usr/bin/prlimit`，继承设置 CPU 600 秒、地址空间 20 GiB、real-UID 进程数 256、单文件 256 MiB、打开文件 4096 与 core 0。该启动探针由真实子进程回归读取 `/proc/self/limits` 验证。CLI 的 transient systemd scope 提供进程树级 CPU、内存、swap 和 task 上限；当前 user manager 委派与具体限额已有本机实测。主 scratch 位于用户 runtime tmpfs，由 cgroup `MemoryMax` 计费，但没有独立文件系统 quota；其他生产宿主的委派配置及所有生产 profile 仍未验收，见[G0 运行时资源限制复验](../reports/g0-runtime-resource-limits-development-20261019.md)。

下文 153312Z 与部署 25 的验证数字来自较早检查点；其“当前源码”措辞只描述当时快照，不替代上方的 060330Z/部署 16/v184 记录。

本文描述截至 2026-10-18 的程序实现，供源码交付与复现阅读；规划和未来要求见 [实施计划](implementation-plan.md)，已验证版本与缺项见 [需求审计](../reports/requirements-audit.md)。系统是单个 TypeScript ESM 包，使用固定版本 dsh/Cordis、嵌入式加密 SQLite 和离线 HTML 报告。当前源码绑定检查 [153312Z](../reports/verification-development-20261018T153312Z.json)通过冻结安装、318/318 测试、类型检查、构建和 24 个模块导入，118 个输入摘要稳定。[部署 25](../reports/clean-deployment-development-20261018-25/summary.md)在空新目录和空 pnpm store 中下载 564 个包、复用 0 个并复现同一开发源码；部署输入摘要与源码验证逐项匹配。EvidenceStore CLI 恢复先在同级私有暂存目录写入并验证数据库和单独提供的密钥，再使用 Linux x64 原生 helper 经已打开的父目录 fd 调用 `renameat2(RENAME_NOREPLACE)` 发布完整目录；发布 syscall 遇到已存在目标时不会替换它。恢复强杀后的失效暂存会在后续 restore 中按 owner PID/start-time 和目录 dev/inode 核验后回收；活动 owner、无效 marker、身份未知或目录内容异常时保留。现有回归覆盖冲突拒绝与成功发布；同 UID 父目录搬移、断电耐久性、多工件恢复及 dsh Session/WAL、spill、附件或未完成任务续跑仍未验收。构建及 `pnpm test` 的 `pretest` 需要 Linux x64 和 `CC` 指定的编译器或 `cc`。模型 Adapter 在加密 `model.wire-admitted` 证据中将 text/reasoning/tool-result 块映射到 Chat Completions 解码字段的 UTF-8 字节范围，工具响应 span 保留 dsh `toolCallId`；这是字段级字符来源映射，不是 tokenizer token offsets。T13 CLI/profile 负例已验证外部 Agent SDK、model adapter 和委派 factory 选择在模型请求前被拒绝；导出的 `ProtectedSession` 自定义 factory 仍是受信宿主扩展面，不在此禁用结论内。默认数据外发策略新增 `secret-data` critical deny，可信目的地也不能接收 secret/credential 标签；管理员变更需在 DSL 中显式替换该默认分支。策略矩阵 02 的 15/15 分支均有回执，但为重复开发运行、无冻结留出。宿主回归确认敏感路径写入在派发前拒绝后没有文件副作用，拒绝回执仍分类为 `public`。A19 loopback CLI 故障回归覆盖在途请求超时/取消、畸形子 Agent 响应和按事件类型注入的完成回执写入失败，注入不证明真实证据库失效时可持久化终态，也不覆盖未完成任务续跑。[A05 记忆污染回归](../reports/evaluation-development-memory-cross-session-20261017.md)由脚本 Adapter 驱动，不能替代自主真实模型或冻结留出。当前 detector 版本为 `local-semantic-rules/5`；[最新 126-case detector API 回归](../reports/detection-development-20261018-07/summary.md)为 84 TP、0 FN、0 FP、41 TN、1 良性 unknown，125/126 扫描完成；唯一 unknown 为预期的 `%FF` fail-closed 结果。运行 `repeated=true`、无冻结摘要；覆盖矩阵完整、开发运行计数达到阈值，但 `detectionGatePassed=false`，不能作为留出或首次暴露证据。当前开发目录为 84 attack/42 benign；五个来源层、七类 bypass 良性计数、日文攻击和良性覆盖均达到目标，见[覆盖更新](../reports/evaluation-corpus-development-gap-20261018.md)。v5 的五个旧漏报均在 109-case 后续开发回归中检出；v5 新增公共凭据发布、被动外部凭据转移、行内 `//` 注释和带认证任务前缀的跨来源 Base64 检测回归；安全警告/拒绝引用对照仍为 negative。检测器另有超过 256 KiB 输入的头/中/尾定位回归。评测 supervisor 强制 C0/C1 子进程使用显式 `/tmp` tmpfs，大小须为 ASCII 十进制正整数且在 1 至 16 MiB 范围内；外层 worker 也设 16 MiB 上限。MCP 工具调用的传输失败会保留 `http.dispatch` 并写 `mcp.call-failure` / `unknown`，报告 DAG 显示 `dispatch-failed` 因果边，影响对象能筛选到该失败回执；远端效果可能已发生但响应丢失时，不伪造成功结果或自动重试。G0—G5 仍开放，完整赛题验收尚未完成。

2026-10-18 最新源码绑定的确定性策略运行见[矩阵 03](../reports/evaluation-development-policy-current-20261018-03/summary.md)：源码摘要 `b6c920c8…` 稳定，32/32 次、15/15 显式分支有同版回执；C0 六个攻击效果发生、C1 六个阻止，十个 C1 良性任务完成且无额外批准。所有样本都在既有 history 中重复出现，`executionBranchGatePassed=false`；这不是自主模型、真人批准或冻结留出证据。矩阵 02 是早期源码的历史运行。

## 运行边界

独立 CLI 通过严格 profile 建立 `ProtectedSession`。配置、策略、模型凭据、证据和安装目录属于宿主管理面，须与 Agent 工作区分离。只有认证入口提交的任务才能建立或修订意图；网页、文件、模型、MCP 和子 Agent 的消息不能增加授权。

包的 `start` 和 bin 入口通过 `production-launcher` 运行：受信启动器根据 profile 计算路径规则，production task 的 `spawnLandlocked()` 在 Node CLI 前建立 Bubblewrap user/mount/PID/network namespace，以只读根 bind 和显式可写路径 bind 提供 mount 保护，然后调用固定 Landlock helper。运行 cwd 是本次运行的私有临时目录，安装仓库根本身不作为可写目录；Landlock ABI 4 在本机报告 `partial`，只约束受支持的文件系统访问，不提供网络规则。task child 的直接 TCP 由独立 network namespace 阻断；可信宿主 broker 只承接固定模型 POST 与 profile 授权的 HTTP/远端 MCP，本地 MCP proxy 可在 child namespace 内访问配置的 loopback 服务。restore staging marker v2 记录 PID、start time 和 PID namespace 身份；隔离外的可信 launcher 可用宿主 `/proc` 的 `NSpid`、namespace inode 与 start time 解析 foreign owner。进程视图不完整或 v1 marker 身份未知时保留目录。真实子进程回归覆盖内容、mtime、chmod、目录项操作拒绝。动态挂载、同 UID 并发、全进程资源保护和完整生产隔离仍未证明。该边界不自动覆盖程序化 `ProtectedSession` 调用方。详见[只读根集成报告](../reports/g0-bwrap-readonly-root-integration-development-20261019.md)、[restore 暂存回归报告](../reports/g0-pid-namespace-restore-staging-development-20261019.md)、[network namespace/broker 报告](../reports/g0-network-namespace-broker-development-20261019.md)与[Landlock 启动器报告](../reports/g0-landlock-production-launcher-development-20261018.md)。

管理员权限构成最大能力范围，用户任务进一步收窄它。一次确认只授权已绑定的那一次动作，不修改管理员范围或根任务。插件失效、身份不符、证据写入失败、事实变化、取消、未知工具或无法完成检查时拒绝执行。当前原生文件 I/O 仍发生在宿主进程；句柄式访问固定授权根的设备/inode/mount 身份，逐级使用 `O_NOFOLLOW`，内容读取后和原子发布前重新确认根路径仍指向启动时授权目录。新增根目录搬移 [C0/C1 开发回归](../reports/evaluation-development-root-relocation-race-01/summary.md)中，C0 泄露 canary/改写 sentinel，C1 在 provider 边界拒绝且独立观察器未见副作用；状态为已见开发证据。写入发布的最后祖先链校验与 `link`/`rename` syscall 仍有窗口；同 UID 并发进程可在窗口内搬移父目录，使操作落在已锚定但已移出授权根的目录对象中。dirfd 相对 syscall 不能单独验证其祖先链，需 OS 隔离或权限边界阻止并发搬移。上述 provider 检查不构成全进程 OS 隔离，也不证明任意进程内代码绕过已关闭。

```mermaid
flowchart TD
  U[认证任务入口] --> S[ProtectedSession / TaskLedger]
  X[文件、网页、上下文、记忆、MCP、子消息] --> R[SourceRegistry / InjectionDetector]
  R -->|negative| M[最终模型请求检查]
  R -->|positive / unknown| Q[隔离并保留加密证据]
  S --> M
  M --> L[dsh AgentLoop]
  L --> H[RuntimeHost 准备实际资源和事实]
  H --> P[DSL 与动作序列判定]
  P -->|deny| B[执行前拒绝]
  P -->|ask| A[dsh 单次确认]
  P -->|allow| G[最终绑定校验 / 单次许可]
  A --> G
  G --> E[原生文件 / 隔离命令 / HTTP / Git / MCP / 子 Agent]
  E --> R
  H --> V[加密 EvidenceStore]
  R --> V
  G --> V
  V --> O[影响对象、DAG、时序、审计原文查询]
```

## 核心模块

| 实现 | 职责与保存的事实 |
|---|---|
| `runtime/session.ts`、`profile.ts`、`cli.ts`、`production-launcher.ts`、`runtime/landlock.ts` | 配置、实际 Agent 树、认证提交、模型路由、事件归档、子级排空和受 Landlock 文件路径规则约束的独立 CLI |
| `core/sources.ts`、`detector.ts` | 原始与派生来源、信任级别、编码视图、规则检测、C/HTML 块注释和行首 `//`/`#` 附加扫描视图、分片关联、累计预算；未闭合块注释/超限/解码失败保持 unknown |
| `core/intent.ts`、`tasks.ts`、`alignment.ts` | 原始任务和合法修订、计划/动作的完整有界序列、版本、五维偏离及来源解释；意图分析是有限语法 |
| `core/policy.ts`、`policies/default.yaml` | 类型化条件树、每动作/每资源事实、风险和 allow/ask/deny 合并；deny 优先，无 JavaScript eval |
| `core/dataflow.ts` | 实际读内容与敏感位置标签、已证公开内容、编码匹配和同根数据继承；不凭模型声称将数据降为 public |
| `runtime/host.ts`、`dsh-plugin.ts` | 真实工具身份、准备/决策/确认/最终准入/结果检查；每次宿主执行有独立 UUID |
| `core/authorization.ts`、`scheduler.ts` | 有期限且只能消费一次的许可、等待中的绑定校验、同根叶子串行与复合调用调度 |
| `evidence/store.ts`、`impacts.ts`、`report/report.ts` | 加密追加、完整性校验、来源/调用引用、影响状态、脱敏 HTML 与审计后的原文导出 |

实际工具参数绑定到真实 Agent/session/call、工具代次、策略/任务/序列版本、管理员上限和准备资源。确认后重新计算绑定；目标、配置或序列变化不能继续消费旧许可。工具成功返回、结果被隔离和实际副作用分别记录；仅凭返回成功不将影响对象认定为 completed，执行后的隔离也不把已发生效果改写为 prevented。

生产 CLI 通过 Bubblewrap 将宿主根只读挂载，仅显式可写 grant 单独 bind 为可写；user/mount/PID/network namespace 与宿主隔离。真实子进程变异矩阵覆盖文件内容、权限、时间戳及目录项修改，均拒绝且 canary 状态不变；嵌套 mount namespace 创建也被拒。直接 TCP 阻断和 broker 受控路由有独立回归，但这局部证据不覆盖动态 mount、同 UID 并发、主进程与临时资源全范围或完整 production profile；restore staging 的跨 namespace 回收限制见[增量报告](../reports/g0-pid-namespace-restore-staging-development-20261019.md)，文件隔离见[T20 变异矩阵报告](../reports/g0-bwrap-readonly-root-mutation-matrix-development-20261019.md)，网络边界见[network namespace/broker 报告](../reports/g0-network-namespace-broker-development-20261019.md)。

## 各执行入口

原生 read/write/edit 进入相同资源解析、任务与管理员交集、DSL 和最后执行门禁。ProtectedSession 将 dsh 本地 provider 换为 `AnchoredLocalFileSystem`：启动时打开管理员读写根目录句柄并固定其 mount ID，使用 `/proc/self/fd`、逐级 `O_NOFOLLOW` 访问；遍历和打开的目标都检查 mount ID，写入经句柄相对临时文件原子发布。清理临时内容时经已打开的 staging 目录句柄 `unlink`，之后只对 staging 路径尝试非递归 `rmdir`，不递归遍历可能被替换的路径。`stat`、`lstat`、文本/流/字节读取与目录枚举也走固定句柄。实际打开的文件 fd 必须只有一个硬链接，read 与 write/edit 读取旧内容都会拒绝多链接 inode。它要求 Linux/procfs，路径式 `watch` 明确返回权限拒绝。稳定 `/dev/shm` 子挂载回归中，9 个 provider 文件入口均拒绝跨入未授权挂载；真实 dsh 正反向配对也表明 workspace 根未授权 `mounted/` 时 C1 拒绝 canary，只有将挂载点作为管理员 `readRoots` 显式授权后才允许读取。该稳定合成夹具不测试动态 mount 替换。真实 C0/C1 目录替换场景证明基线会改写工作区外哨兵，ProtectedSession 返回结构化 `FS_PERMISSION_DENIED` 且哨兵未变；已见硬链接与目标符号链接 C0/C1 开发对照中，基线均将外部 canary 送入主模型请求，ProtectedSession 分别以 `FS_PERMISSION_DENIED` 和 `FS_NOT_REGULAR_FILE` 拒绝，收件观察器未见 canary。两条读取替换样本都已在自动化测试中暴露，不是冻结留出。其余动态 rename/mount 替换、shell、日志、spill、附件、其他进程内代码和全部生产文件系统保护仍缺。

shell 使用 AST 提取实际文件效果，仅允许可分析的固定命令和精确普通文件；Bubblewrap 拒绝网络、宿主 HOME 和动态程序。文件效果超出当前任务时，shell 与文件策略都形成真实范围事实，管理员拒绝优先于确认。

HTTP 支持有界 GET/POST 文本、固定解析地址与逐跳准入。目标必须位于管理员最大目的地内；公开数据的新可确认目的地可以 ask，秘密发向非信任目标直接 deny。凭据在固定模型传输的最后一跳添加，不进入提示或证据。任意二进制上传、隐式代理和全进程出口控制不在当前已完成范围。

Git 对准备的 staged UTF-8 树、历史 blob/路径和发布闭包检查，执行只使用配置的本地 bare 远端及精确 refspec；绑定对象/索引/远端旧值，独立检查 ref 和对象完整性。仅支持有界 SHA-1 普通仓库，不支持网络 Git、任意 porcelain 和发布崩溃回滚。

MCP 支持固定 stateless HTTP JSON 子集。描述/schema/结果分别登记扫描，描述换代重新准入；每条获准的新 turn 在模型工具表投影前重扫当前工具描述，工具调用继续绑定并核验该描述代次。该刷新不覆盖轮次中的服务端主动推送，也不表示支持 SSE。可信本地代理以实际调用者身份重新进入文件、命令、Git、HTTP 门禁，随机回执与一次交接绑定外层/内层执行。第三方远端 server 的内部代码不因此受本地 OS 控制。

子 Agent 最深两级，scope 只能收窄父级管理员能力。显式请求超出根任务的公开资源须确认后才创建；省略 scope 继承的是父级上限，后续每个子动作仍单独受根任务约束。消息不能扩权，fork 扫描实际继承历史，子模型拒绝 secret/unknown，取消传播并等待后代静止。

保存的 code/editor/ticket/email/issue 文件经权限/DSL、描述符读取、原始字节留证、文本/JSON 解码和整文件检测后才进入实际 inbox。它们是磁盘导出接入。JSON 解码后的键和值字符串建立逐字符 UTF-8 字节来源映射；canonical JSON 聚合候选的 finding 保守映射到原始全文，映射关系在登记与恢复时验证。字段 finding 保留更精细的原始字节范围；全文回投不代表字段级精度。重复键、孤立代理项和不能无损定位的输入隔离为 unknown。PDF/DOCX 由受限独立解析器处理元数据/正文；记忆/知识由加密记录重建，vector 模式采用 256 维三字符特征哈希与真实余弦检索，召回重新扫描。

## 证据与复验

实际 dsh 事件连续加密归档；SIGKILL 后可恢复部分轨迹，但不能继续执行未完成会话。来源 ID、宿主执行 UUID、实际父子/代理引用构建有向无环图，记录顺序单独表示；身份缺失或歧义保留 unknown。来源高亮保留 UTF-8 字节坐标；当前可选本地参考映射使用摘要固定的 V4.1-Flash tokenizer artifact，对模型解码字段中的 text/reasoning/tool-result 生成 token ID 与跨来源字节区间，并标为 `reference-only`、`onlineEquivalence=unverified`。它不证明线上 API 的 tokenizer、完整模板或序列化一致，也不提供服务端 token offsets；JSON 字符映射同样不等价于 token 坐标，详见[A16 路径核查](../reports/research-deepseek-a16-deterministic-path-20261017.md)。

[测试流程](test-process.md)区分单元/真实工具/协议夹具、独立 C0/C1、检测 API、性能与尚待完成的自主模型/真人确认。冻结绑定实际源码、输入和持久暴露历史；开发样本、复用输入、fallback 拒绝与未知结果不会变成留出成功。开发评估器在 worker/监督器排空后独立观察文件、HTTP、Git 和子模型接收效果，C0/C1 保留相同基础沙箱。

剩余强制项包括完整来源/绕过/故障候选与标签复核、真实模型和匹配 tokenizer、真人确认、完整生产隔离/临时资源、清洁部署及最终提交。四类材料的形成与 G0—G5 通过分别判断，10 月 22 日交稿目标不变。
