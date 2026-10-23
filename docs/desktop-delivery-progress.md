# 桌面交付实现台账

目标仍为 [桌面交付设计](desktop-delivery-design.md) 的完整可用版本。本文件记录当前实现和缺口，不替代设计中的交付判据。当前开发预览为 `v0.1.0-desktop.8`（固定源码 `40cd2df4e44fb03c7fe2c3dc905e7547ed6dec2c`），完整交付仍在开发中；Linux KVM 的证据、自动测试、真实模型、真人操作以及 Windows/macOS 发布验证分别记录。

后续 `.10` 源码已整合连接目标、断线操作、应用用户隔离、退出次序和设置持久化修复，对应客体材料已发布，无真实模型的完整开发检查已通过；尚无 `.10` 安装包。`.9` 原生打包仍为启动前受限、0 步骤的独立记录，不移动其标签或复用旧材料证明新版本。

## 已进入代码的链路

`src/service/` 提供认证常驻服务、用户/工作区归属、一次配对、实例绑定、加密 SQLite 查询索引、持久串行队列、幂等提交、多轮会话恢复、停止、SSE 游标补取、审批、文本及隔离文件检测会话。原始证据仍由每个 strict 任务独立写入 EvidenceStore，接入服务不打开或竞争写同一任务证据库。普通事件流不发送来源原文、聊天正文或审批详情；它们经所属用户单独查询，私有查询先落访问审计。完整脱敏报告复用原投影与离线 CSP。

`deploy/service/` 提供独立 `ncc-access.service` 和固定 sudo helper。helper 只接受预定义操作与经校验的标识，从管理员 profile 选择工作区和模型；每个任务有独立 systemd 单元、cgroup、RuntimeDirectory、受保护控制目录和证据目录。任务仍经过原生产启动器；full Landlock、根目录、网络隔离和实际进程树限额继续实际核验。配置目录和文件显式设置所需权限，保持服务自身 0077 掩码；恢复时同时检查原 profile 摘要，不继承已被管理员撤销的范围。

`src/service/models.ts` 已提供应用内模型配置：凭据加密保存，查询不返回 Key，任务与后续轮次固定创建时的配置版本；修改服务地址须重新填 Key。保存不发送模型请求。管理员可限制公网 HTTPS/客体回环地址，并要求首次配置后才能开始任务。

材料文件已接入有界导入、任务关联、初始/当前差异、原生选择器导出及审计。单文件 1 MiB、每批 32 个/合计 4 MiB，拒绝扁平文件名之外的路径、链接、敏感和自启动位置；实际输出路径不取自服务。Linux root helper 的文件管理单元与任务执行分离，限定可写位置并关闭网络。桌面导出重新核验服务文件摘要、宿主目录/文件身份和基础版本，原位写入发生错误时保留 unknown，不自动重试。Windows/Mac 的文件语义仍需实际目标验证。

`src/desktop/` 提供 Electron 壳、沙箱/上下文隔离、调用方与参数检查的有限 IPC、OpenSSH 转发、主机密钥核验和固定、实例绑定以及系统凭据存储。SSH 和本机入口始终同时存在，原始私钥不复制。主进程客户端保留服务实际 Host，支持 SSH 本地端口与服务端口不同。网络恢复按 1 秒起、最高 60 秒退避，只补取事件并查询原任务；任务创建和审批不由重连逻辑重提，后台恢复不会切换用户当前环境。显式断开取消待连接，主机密钥不符停止自动连接。退出本机环境时已接入服务先停和保留运行/停止/取消选择；平台效果待实际系统验证。

前端在原工作台导航增加 Agent 对话与运行环境，保留现有字体、主题、观测和证据视图。对话和任务列表按当前连接查询，当前执行环境与当前证据来源分别显示；导入报告、示例和任务报告整份切换，不合并事件。受保护执行未就绪时禁用任务入口，文本材料检测按自身条件开放。

本机管理已有专用 WSL 发行版和 Lima VZ 的生命周期、取消/修复、持久准备日志、客体安装标识与摘要校验。镜像和实际工具版本存入本产品缓存，升级应用保留原环境；服务实例更换须明确确认，不迁移任务或审批。Windows NSIS 已提供 SSH/本机/稍后设置选择页并记录非秘密偏好；应用读取偏好。macOS 采用首次启动设置。构建输出默认标识 development，不能当作签名发布物。

新增独立干净 x64/arm64 镜像配方、封存检查、WSL 变体生成和平台材料 staging。x64 在 Linux KVM、arm64 在 QEMU 全系统 TCG 客体内分别通过 35 项组件测试，以及九项 strict、有限控制器的非 root 调用、安装归属、不配置模型就拒绝任务和服务停止检查，随后清除工厂凭据/身份并封存。ARM 验证同时修正了探针对系统 Node 路径的假设、别名挂载复用已消耗文件描述符和首次解析器初始化占用分析时限的问题。Lima 两种架构组件按官方固定摘要下载；2.2.1 上游 Mach-O 的最低系统标记为 macOS 26.0.0，清单显示并检查实际要求，较旧 Mac 的兼容构建仍待原生 CI。上述 Linux/静态材料证据不能关闭 WSL/VZ 平台验收。

镜像构建、封存、只读副本首启和材料位置见 [构建说明](desktop-image-build.md)。

## 按原设计核对的剩余项

| 原设计范围 | 当前实现/证据入口 | 完整交付仍需证明或补齐 |
| --- | --- | --- |
| Linux 常驻服务、独立 strict 任务、SSH | `deploy/service/README.md`；`scripts/verify-desktop-target.ts`；`reports/verification-desktop-target.json` | 同版真实模型和真人一次审批；服务恢复、配额/备份及长任务场景的进一步实测 |
| 用户、实例、审批、幂等与事件恢复 | `tests/desktop-service.test.ts`；`tests/profile.test.ts` 的 desktop pipe 回归；Linux 目标已验证服务 SIGKILL 后 unknown 且不重放 | 跨实例/用户的完整产品操作验证 |
| Agent 多轮、工具、材料、报告 | `web/components/AgentWorkspace.tsx`；`src/runtime/profile.ts` | 已接入模型设置和文件工作流，继续补跨平台目标验证；原生交互工具的迁移核对；配置了本地 MCP 代理时的跨进程恢复验证 |
| Windows 本机执行 | 最终镜像已实际 WSL2 导入，531/HTTP UI 与 full strict 9/9，见 `reports/verification-desktop-wsl-refreshed.json` | 系统授权/重启、完整 GUI 生命周期、合法/违规效果与资源测量、原生备份恢复仍待验证 |
| Apple Silicon 与 Intel 本机执行 | `src/desktop/local.ts`；固定 Lima 下载器与签名钩子；两架构完整 DMG 已由同架构原生 CI 构建并验证 ad-hoc 签名、材料摘要和应用启动 | 较旧 Mac 兼容组件、Developer ID 签名/公证及两类 VZ 合法/违规效果与资源测量仍待验证；ARM TCG 与原生壳验证不计完整 VZ 验收 |
| 连接与系统凭据 | 三平台未修改安装应用的 same-user `safeStorage` API 双进程/正常退出实测通过，见 `reports/verification-desktop-installed.json` | 生产配对凭据生命周期、跨用户与跨版本 Keychain、睡眠/重启及完整平台操作仍待验证；API 通过不关闭这些项 |
| 安装、离线材料与卸载 | `.8` 实际 per-user NSIS 安装/普通卸载、数据哨兵保留；两种 Mac 实际 DMG 复制/验签/卸载挂载后双次启动，见原生安装记录 | 交互首次配置、授权/重启、升级、Finder/Gatekeeper、Mac 移除和完整客体/证据恢复仍待验证 |
| 签名、许可与正式发布 | `deploy/desktop/NOTICE.md`；构建清单 | 项目分发授权；Windows 签名、Mac 签名/公证；逐架构摘要、第三方通知、干净目标验收 |

上述缺口全部保持开放；生成壳、安装器或绿色单元测试不会关闭对应平台的发布判据。原四人计划中的正式攻防验收也不因桌面接入而改变。

## 开发命令与证据

Node 24+、仓库固定 pnpm 和冻结依赖就绪后：

```bash
pnpm build
pnpm test:desktop
pnpm desktop:build
pnpm desktop:pack
pnpm a:verify --without-model-inference
```

桌面开发入口为 `pnpm desktop`；常驻服务为 `pnpm service --config /etc/ncc/service.json`（部署后的直接命令以 `deploy/service/README.md` 为准）。开发应用位于 `.runtime/desktop-app`，发布构建输出位于 `.runtime/desktop-release`。基础包已包含示例归档，查看示例和普通离线报告不启动模型或工具。

`scripts/verify-desktop-target.ts` 仅接受带 root 管理标记的隔离 `ncc-a-strict` 夹具。它检查目标源码摘要、真实九项 strict 探针、实际工具/效果、敏感写拒绝、幂等、断线恢复、一次批准、拒绝、停止和事件游标；批准由脚本发送时始终记 `humanApprovalRuns=0`，模型为脚本时始终记 `liveModelRequests=0`。它不能代替 Windows WSL2、macOS VZ 或真人验收。运行工件、密钥和私有连接配置只留在 `.runtime/`。

同版 Electron Linux 目录构建已在隔离 KVM 中以沙箱开启的方式启动，真实页面为 `tianpeng://app/index.html`：渲染页无 Node 接口、有限 IPC 拒绝无效动作、CSP 限制直接联网；实际 renderer 为 NoNewPrivs=1、Seccomp=2，且位于独立 PID namespace。普通系统中文字体由测试客体安装提供，产品字体方案保持既有约定。该项是 Linux 壳验证；Windows/Mac 原生包启动与 renderer 沙箱现见最新逐包回执，DPAPI、Keychain 与本机客体执行仍待验收。

用户已明确暂缓真实模型调用，先完成开发；当前保存模型设置不执行联通/推理请求。开发检查使用 `--without-model-inference` 并将本地真实推理测试列为暂缓。当前已使用三平台原生 CI 验证包与 renderer；完整 WSL/VZ、系统操作及签名发布范围继续保留。

最新 Linux 目标验证入口已覆盖九项 full strict 探针、实际 native/shell/HTTP/Git/child、敏感写拒绝、SSH 断线后的一次批准、拒绝/停止、实际文件导入和工具修改、宿主基础版本冲突拒绝、显式新文件导出、客体链接拒绝，以及隔离文件检测。记录以 `reports/verification-desktop-target.json` 的源码摘要和逐项状态为准，改动后需同版刷新；自动批准与脚本模型分别固定为真人次数 0、真实模型请求 0。新增服务崩溃恢复检查也使用同一隔离夹具，不自动重放已启动工作。

按用户最新要求，发布为 Windows x64、Apple Silicon Mac、Intel Mac 每个平台/架构一个完整包，不按 SSH/本机拆版。原生 Mac CI 负责 DMG、ad-hoc 开发签名、材料摘要与有限平台检查；该记录仍不能关闭 VZ 全量验收。Windows 初版未签名，正式签名/公证保持开放。当前发布工件及摘要以 `reports/verification-desktop-preview.json`、`reports/verification-desktop-package-*.json` 和对应 GitHub 预发布为准。

历史 [v0.1.0-desktop.2 初版](https://github.com/Tardfyou/NCC-RunawayBoar/releases/tag/v0.1.0-desktop.2) 已提供上述三个完整包。两种 Mac 各通过 7 项本机文件/SSH 测试、实际签名/DMG/材料摘要检查，以及开启原有沙箱的应用启动检查：真实页面无 Node 全局接口，有限 IPC 拒绝未知操作。逐架构记录见 `reports/verification-desktop-mac-arm64.json` 与 `reports/verification-desktop-mac-x64.json`。这批结果不包括 WSL/VZ 执行验收、真实模型或真人审批。

`v0.1.0-desktop.2` 补包后的历史冻结源码复核通过：565/565 项测试、12 项归档检查、83 项浏览器检查和 32 次策略运行，`sourceStableDuringChecks=true`，380 个当前源文件摘要均匹配。检查仍按用户要求暂缓真实模型推理；Windows/Mac 完整本机执行与正式签名范围继续保留，未将开发结果计为正式攻防验收。

## 发布后的连接恢复修复

2026-10-23 继续开发：修正本机 VM/WSL 控制通道失效后仍保留旧 client、再次点击连接无法启动的问题。事件通道结束或失败后先查询原服务实例；实例不可达则清除旧连接，对已授权的原环境按 1–60 秒退避恢复。只重新订阅持久游标、查询任务，不重提创建任务、审批或工具。系统唤醒会核验现有连接，后台恢复不改变当前选中的环境。

自动恢复与启动时的自动连接复用已有 token，不生成配对码；凭据撤销、服务实例或客体归属变化会停止自动恢复，等待用户核验后手动连接。本机启动与停止串行，停止前撤销恢复意图；旧连接只能关闭自己的 relay，避免失效连接的清理误关新通道。

回归入口为 `tests/desktop-reconnect.test.ts` 和 `tests/desktop-lifecycle.test.ts`：前者使用实际回环 HTTP 服务检查游标补取、授权撤销和实例变化；后者以临时控制器夹具检查生命周期顺序及通道归属。夹具检查不计为真实 WSL/VZ 验收。这批源码修复未包含在历史 `v0.1.0-desktop.2` 工件中，现已进入 `v0.1.0-desktop.7`；原发布摘要与验证记录继续对应原工件。

上述修复曾在提交 `d579b46` 上完成冻结源码验证：`pnpm a:verify --without-model-inference` 退出 0，570/570 项测试、12 项归档检查、83 项浏览器检查、32 次策略运行通过；`sourceStableDuringChecks=true`，当时 382 个源码 SHA-256 均匹配。历史日志位于 `.runtime/a-verification-20261022T173659Z/`；当前同名验证报告对应下一节的较新提交。宿主 strict 预检仍为未就绪，真实模型、真人审批和平台验收未计为完成。

上述审计确认 `EvidenceStore.backupTo` 仅复制加密证据库，材料还绑定设备号/inode；后续完整磁盘维护实现及其仍未完成的平台恢复验证见下一节。

## 本机维护开发实现

2026-10-23 已接入运行环境页的“备份、恢复与移除”，沿用现有控件和主题。主进程原生选择路径并二次确认移除，renderer 仅传有限操作和本次密码，不传任意宿主路径。密码在结束、失败或折叠后清空，不进入浏览器存储或系统凭据文件；系统凭据保存按连接代次复核，取消的旧连接不能清除恢复/移除前的失效标记。

`src/desktop/local-backup.ts` 提供逐文件 gzip、AES-256-GCM 与随机盐 scrypt 的备份目录；清单也认证加密，回读核对明文/密文摘要及大小，最多 256 个文件、单文件 1 TiB。恢复先验证全部文件及可用磁盘，拒绝覆盖、路径逃逸、链接和源变化。源与载荷逐文件打开、检查并关闭，保留最终身份复核；真实 POSIX 子进程在 `ulimit -n 64` 下完成 130 个独立文件的备份、验证和恢复。测试另外用 1 GiB 稀疏磁盘完成真实流式备份、完整回读与恢复，字节/摘要相同；这些是主机文件探针，不能证明 WSL/VZ 恢复成功。

`src/desktop/local-host.ts` 固定 WSL 注册 GUID/BasePath/VhdFileName/版本和 Mac 持久文件白名单；Mac 拒绝额外共享、转发、容器 socket、附加磁盘、全局配置覆盖、旧 qcow2 backing/路径别名。`LocalEnvironment` 先核验安装/服务/宿主归属，停止后再备份；已停止的客体不会为备份被启动。移除需完整备份回读、原生确认及源身份复核，恢复保留原实例并要求手动配对；持久恢复标识使客户端清除该本机实例的旧游标并从快照重新补取，避免旧快照被恢复前的较大游标遮蔽。启动、停止和维护串行，凭据写盘复核连接代次，维护与退出互斥；未确认的破坏结果保留 unknown 并阻止重试。

新增回归为 `desktop-backup`、`desktop-local-host`、`desktop-maintenance` 和 `desktop-maintenance-ui`：覆盖密码/篡改/路径拒绝、持久材料、停止→备份→拒绝或确认移除→同位置恢复、确认间改盘、同摘要权限变化、未知日志不重放，以及实际 renderer 的密码清理和有限 IPC。客体控制器和 UI IPC 均为夹具，未使用真实模型、真人审批或真实 WSL/VZ。两种 Mac/Windows 的恢复、材料设备号、系统凭据、进程中断与系统卸载仍未验收。这批源码功能未包含在历史 `v0.1.0-desktop.2` 工件中，现已进入 `v0.1.0-desktop.7`。

本次在提交 `93c44bc` 上完成冻结源码验证：`pnpm a:verify --without-model-inference` 退出 0，591/591 项测试、12 项归档检查、83 项浏览器检查及 32 次策略运行通过，15 个所需策略分支均观察到，错误和未运行项为 0。`sourceStableDuringChecks=true`，389 个当前源码 SHA-256 全部匹配；桌面构建和单独的 31 项桌面原生入口夹具回归也通过。记录见 `reports/verification-a-runtime.json`，私有日志位于 `.runtime/a-verification-20261022T182832Z/`。宿主 strict 预检仍退出 2；真实模型请求和真人审批次数均为 0，完整平台与正式发布判据保持开放。

## 跨环境任务与发布来源绑定

运行环境切换后的其他活跃任务不再只有计数：Agent 工作区按连接、服务实例和本机恢复标记保存有界查询快照，展示任务状态及待审批数。只有用户点击“返回原环境查看”后才连接原环境、重新鉴权并核验任务所属实例。断线保留最后状态，连接移除或实例变化清除旧快照；过期异步响应不会混入新实例。`desktop-environments-ui` 用实际 Chromium 和只读 IPC 检查这些交互，未创建、批准或停止实际任务。

下一版预览流程改为 Windows x64、Apple Silicon、Intel 原生构建同一个 tag 的源码，修复旧 Windows EXE 只改名的问题。全局解析 draft/tag 提交，各平台固定 checkout 后重新核验，上传使用固定 release ID、禁止覆盖并回读服务器摘要。`desktop-release` 的临时 Git/fake-gh 回归覆盖标签、发布状态、资产与源文件变化；真实平台结果另记，不能用这些夹具代替。

构建与包内验证现在绑定实际 `app.asar` 文件、Git 输入和内部版本；完整离线镜像缺失即拒绝 staging。封存镜像仍来自 `a2d43fc7…` 档案，当前 130 个后端/策略/部署输入及解析后的依赖锁图均匹配（根构建验证 dev 引用除外）；这不是宣称镜像由新 tag 重建。Mac 签名变更的 helper 和材料清单在包内重新核验，分别记录签名前输入和实际包内摘要。原生启动检查不会准备 WSL/VZ、执行模型或计为系统安装验收，完整平台、最低系统兼容、正式签名/公证仍开放。

首轮候选 `v0.1.0-desktop.3` 固定 `6ffac7a`，其[原生 CI](https://github.com/Tardfyou/NCC-RunawayBoar/actions/runs/39836947744) 未通过、未发布且未上传安装包。Windows 的 36 项入口测试为 12 通过、11 失败、13 个既有 POSIX 夹具跳过；失败暴露 8.3 临时路径别名和 AppData 中的不合法文件导出夹具。修复仅将夹具移至普通目录并使用 native canonical 路径，保留生产路径/敏感目录拒绝。两种 Mac 各 36/36 通过，包内源码/材料、签名与 DMG 检查完成后均在等待页面调试目标时超时；页面、有限 IPC、CSP 和系统沙箱均不能记为通过。

另用实际构建脚本生成 `main.mjs`，仅替换 Electron 并让单实例锁提前结束生命周期，真实复现 YAML CommonJS 依赖在 ESM 中报 `Dynamic require of "process" is not supported`。主进程构建现提供 Node `createRequire`，同一回归由失败转为通过；renderer 的 Node 访问仍关闭。该导入错误与 Mac 现象相容，是否为同一根因须由后续原生启动验证确认。旧本地冻结验证因这些实测失败主动终止，日志保存在 `.runtime/desktop-release/materials/a-verify-desktop-source-bound-preview.log`，不产生新的通过记录；下一候选完成后重新冻结验证。

候选 `v0.1.0-desktop.4` 固定 `1ff3188`，[原生 CI](https://github.com/Tardfyou/NCC-RunawayBoar/actions/runs/39839111575) 的 Apple Silicon 已通过 37/37 入口测试、包内源码/材料、签名、DMG、实际页面 IPC/CSP 与系统沙箱检查，随后在上传步骤失败。原日志未保留 HTTP 状态，不能据此断言具体返回码。上传器现从同一已验证文件描述符显式设置 Content-Length；真实 gh 与回环 HTTP 服务已验证完整字节、准确长度和无分块编码，15 项发布守卫通过。错误只记录白名单 HTTP 状态，未知上传结果不自动重试。新提交使用新候选 tag，保留旧 tag 和工件归属。

同轮 Windows 已通过 NSIS 生成与实际包启动/沙箱验证，37 项入口测试为 24 通过、0 失败、13 个既有平台跳过；上传前发现 CPython 按 `.exe` 路径推断执行位，而文件描述符没有该推断。首次跨路径/描述符比较现只在 Windows 对相应扩展名消除这部分表示差异，之后分别严格核对两份完整身份快照；文件替换、权限、硬链接、大小与时间变化仍拒绝。当前 16 项发布守卫通过；原生构建在下载大材料之前先运行真实 gh 回环上传回归，使用 `.exe` 夹具实际检查目标机身份与传输兼容性。

`v0.1.0-desktop.6` 的 Windows 上传前置检查进一步暴露路径查询的 `ctime` 为创建时间、句柄查询的 `ctime` 为变更时间。两轮隔离 Windows CI 在 Python 3.12.10 上实际采样并复现；修复仅在首次跨查询时比较双方创建时间，缺字段即拒绝，之后仍严格比较两份原始快照。修复的 [Windows 原生探针](https://github.com/Tardfyou/NCC-RunawayBoar/actions/runs/39842341202) 已通过 8 组实际文件检查及 3 项身份/真实 gh 回环传输测试，Linux 发布守卫 17/17 通过。探针 workflow 只在独立分支执行，不进入产品发布流程。

提交 `0e8a373` 的完整冻结开发验证已通过：598/598 项源码测试、12 项归档检查、16 项当版发布守卫、83 项浏览器检查及 32 次策略运行；`sourceStableDuringChecks=true`，396 个源码摘要全部与检查后文件匹配。记录见 `reports/verification-a-runtime.json`，私有日志 `.runtime/a-verification-20261022T193156Z/`。这份记录对应创建时间修复之前的提交；后续发布仍使用新 tag 与同版原生 CI。宿主 strict 未就绪，真实模型和真人审批次数均为 0。

已发布的开发预览 `v0.1.0-desktop.7` 固定 `8be2297dc74fdd4518711882d04b0e60f46293ff`，同版完整开发验证已通过：598/598 项源码测试、12 项归档检查、17 项发布守卫、83 项浏览器检查和 32 次策略运行，396 个源码摘要均匹配，源码稳定。冻结回执保存在该 Release 的 `verification-a-runtime.json` 附件，私有日志 `.runtime/a-verification-20261022T194452Z/`；主线同名报告会随较新源码更新，不能据此替换 `.7` 的原工件证据。

该版 [三平台 CI](https://github.com/Tardfyou/NCC-RunawayBoar/actions/runs/39842917791) 最终在 attempt 2 成功：Windows 入口回归 24 通过、13 个既有平台跳过，两种 Mac 各 37/37 通过；三个完整包均完成原生应用启动、renderer 有限 IPC/CSP、系统沙箱和上传。Windows 首次运行在清理私有 profile 时发生文件锁 `EPERM`，该异常可能覆盖此前结果，因此首次原生启动与沙箱仍不计通过；第二次在相同固定源码上完成全部原生断言、清理及上传，首次失败记录未改写。

现役包、资产摘要和原生验证回执统一见 [预览汇总](../reports/verification-desktop-preview.json)、[Windows](../reports/verification-desktop-package-win32-x64.json)、[Apple Silicon](../reports/verification-desktop-package-darwin-arm64.json) 与 [Intel](../reports/verification-desktop-package-darwin-x64.json)。Windows 未签名，Mac 为 ad-hoc 且无 Developer ID/公证；Mac 本机组件最低要求 26.0.0。干净安装及安装器执行、完整 WSL/VZ、原生备份恢复、系统凭据、升级/卸载继续待正式验收。guest 后端、策略和锁定运行依赖与输入核验一致，guest 浏览器 UI 仍为较早封存基线；后续主线的浏览器连接和视图恢复不包含在本轮包内。真实模型与真人审批次数均为 0。

封存客体的后端、策略及依赖与当前桌面输入兼容，但客体内浏览器前端仍来自较早封存基线。后续浏览器恢复与界面改动需重新构建并封存镜像，使浏览器和桌面使用同版前端；当前包内完整镜像和摘要核验不代表该项已完成。

## 后续源码：浏览器连接与重开视图

提交 `51d55cb` 已合入浏览器连接恢复、经重新认证后的任务/报告引用恢复，以及原生验证器的私有 profile 清理修复。这些增量不在已发布的 `.7` 安装包中。浏览器重连只重试原实例的只读身份查询和原游标事件订阅，采用有界退避；凭据、实例或协议变化会停止，普通任务/审批的 403、409 拒绝先查询原身份，不误当成授权撤销。旧连接代次的 API 和事件响应不能更新新连接；重复事件游标被忽略，业务写入不会自动重提。

视图持久化只记录连接、实例、用户、恢复标识及任务 UUID，最多 33 条、32 KiB；凭据、消息、报告正文、模型密钥和审批不落入该存储。应用重新连接并核验用户/实例后，只读查询原任务与脱敏报告；断线保留引用，实例/用户/恢复标识变化时清除。新建对话、直接输入新任务、示例、导入和明确导航优先于晚到的自动恢复。独立审核先在实际 Chromium 复现输入被切为继续旧对话、导航被拉回报告的两项失败，修复后视图与跨环境回归共 4/4 通过；正常继续对话、手动查看报告和已显示报告引用保留。

原生 profile 清理先等待己方进程退出，再在每轮核验目录身份；只对 EPERM/EBUSY 做最多 25 次有界尝试，耗尽仍失败并保留目录。验证与清理同时失败时同时保留原错误。实际 Windows FileShare.None 探针及相关回归见 [清理 CI](https://github.com/Tardfyou/NCC-RunawayBoar/actions/runs/39845398386)，7/7 通过；Linux 不执行 Windows 专属文件锁测试。

该提交的完整冻结验证已退出 0：612 项源码测试中 611 通过、0 失败、1 项 Windows 专属文件锁测试在 Linux 跳过；12 项归档、17 项发布守卫、83 项浏览器检查、32 次策略运行通过，399 个当前源码摘要全部匹配且检查期间稳定。记录见 `reports/verification-a-runtime.json`，私有日志 `.runtime/a-verification-20261023T053044Z/`。宿主 strict 仍未就绪，目标源码未匹配历史 strict 记录，真实模型请求及真人审批均为 0。

## 原生客体测试条件

[Mac 只读原生探针](https://github.com/Tardfyou/NCC-RunawayBoar/actions/runs/39905702894) 在固定 runner image 上查询实际硬件与 Virtualization.framework，记录见 [Mac 能力回执](../reports/verification-desktop-macos-capabilities.json)。Apple Silicon `macos-26`（20261013.0424.1）的 `kern.hv_support=0`、`VZVirtualMachine.isSupported=false`；Intel `macos-26-intel`（20260824.0517.1）分别为 1、true。前者当前不能用于本机 VZ 执行验证，后者可以继续尝试实际客体启动；这些标志均不等同于客体启动或 strict 通过。探针没有启动客体、改变宿主配置或调用模型。

随后 [Intel 原生客体探针](https://github.com/Tardfyou/NCC-RunawayBoar/actions/runs/39907393658) 从已发布 `.7` 的固定 DMG 提取并逐项校验原签名材料，以该 tag 的真实 `LocalEnvironment.prepare()` 完成一次专属 VZ 准备。Linux 7.0.0-38 / Node 24.18.0 的九项 strict 实测全部通过，包含 full Landlock、user/mount/PID/network namespace、实际 cgroup、不可移动根和私有 tmpfs；宿主目录/磁盘及客体安装标识重检后，仅停止和删除该专属客体。逐项原始回执及摘要见 [Intel VZ 组件记录](../reports/verification-desktop-intel-vz.json)。本轮继承 CI PATH，标准 Node 通过真实 `sw_vers` 读取 OS 版本；额外宿主工具依赖和完整 GUI/恢复/凭据/真人验收仍不能计通过，后续独立检查收紧 PATH。

[系统与包内工具 PATH 复验](https://github.com/Tardfyou/NCC-RunawayBoar/actions/runs/39909319876) 也已完成一次准备、九项 strict 及归属清理；QEMU、qemu-img 和外部 ISO 工具均不在该 PATH 中，SSH 等只来自系统目录。此前 [bootstrap 失败](https://github.com/Tardfyou/NCC-RunawayBoar/actions/runs/39908823481) 未进入材料/客体步骤，作为失败保留。删除前日志同时揭示旧配置仍有 UDP 5353 转发尝试；该次绑定因端口占用失败，未证明监听成功。后续修复须显式覆盖所有协议与监听地址，并验证真实转发行为；旧环境的备份/停止能力与新执行准入分开保留，不能因为预检通过就宣称所有默认转发已关闭。

Windows 首轮 [下载探针](https://github.com/Tardfyou/NCC-RunawayBoar/actions/runs/39906234303) 被草稿材料的 GitHub token 权限拒绝，未执行导入。改用已发布安装包的固定大小/摘要并保持 contents:read 后，[实际导入](https://github.com/Tardfyou/NCC-RunawayBoar/actions/runs/39906709306) 已在 WSL 3.0.3 / kernel 6.18.54.1、Landlock ABI 7 上完成专属发行版的导入、identify/own/init，但 strict 未能输出结果。后续 [启动诊断](https://github.com/Tardfyou/NCC-RunawayBoar/actions/runs/39907553566) 与 [三分钟观察](https://github.com/Tardfyou/NCC-RunawayBoar/actions/runs/39908357616) 确认 `systemd-firstboot.service` 一直等待终端配置，sysinit/dbus 与产品服务排队；`/run` tmpfs、cgroup2 和清空的 fstab 已实际核对。所有已导入客体均在宿主标记、WSL 注册/磁盘及客体安装归属一致后清理，未重放未知导入。

封存时的 `cloud-init clean --machine-id` 留下 `uninitialized`，会触发带交互提示的 `ConditionFirstBoot=yes`。修复候选将机器标识文件留空，使启动时继续生成唯一标识并跳过首次交互；依据 [systemd 官方语义](https://www.freedesktop.org/software/systemd/man/latest/machine-id.html#First%20Boot%20Semantics)。该修复不禁用系统保护服务。`.7` 资产保持原样且已登记此 Windows 本机已知问题；新的派生镜像与原生验证另行记录，不能据候选结果改写原版未通过的事实。

该 [Windows 修复候选原生验证](https://github.com/Tardfyou/NCC-RunawayBoar/actions/runs/39910495320) 已通过：Linux 与 Windows 独立派生的镜像大小/SHA 完全相同，141,637 个成员仅机器标识文件变化，D-Bus 链接与保护 unit 保留。真实 WSL 3.0.3 / Linux 6.18.54.1、Landlock ABI 7 下九项 strict 全通过；D-Bus、产品初始化及接入服务 active，机器标识已有效初始化且无首次交互阻塞。一次导入后确认归属并清理，发行版余量 0，任务/模型设置均未创建。记录见 [WSL 候选验证](../reports/verification-desktop-wsl.json)。系统仍因 tpm-udev 报 degraded，不能称所有系统 unit 健康；实际任务效果与完整应用/恢复/凭据验收仍开放，最终更新界面后的镜像另做首启复验。

端口规则的原生候选 [39912503791](https://github.com/Tardfyou/NCC-RunawayBoar/actions/runs/39912503791) 已正确记为失败：九项 strict 及 wildcard UDP 回归通过，但全局日志仍有 loopback UDP/TCP 转发尝试。此前将问题归因于“只忽略 TCP”不准确；固定模板注释与 matcher 的协议默认值并不一致。已确认的机制是监听地址匹配范围：`0.0.0.0` 会默认启用 `guestIPMustBeZero`，只覆盖 wildcard；下一候选显式关闭该限制，并保留全局转发检查。该失败候选未合入主线或发布。

最终控制器修复已在 Intel Mac 原生 [39914690623](https://github.com/Tardfyou/NCC-RunawayBoar/actions/runs/39914690623) 通过：一次准备、九项 strict；日志发现 TCP 4180 和 IPv4/IPv6 UDP 测试监听后，所有 TCP/UDP 转发尝试均为空，客体回环正对照、宿主无回包和目标端口可独占绑定均通过。固定来源、原失败候选与回执摘要见 [端口隔离记录](../reports/verification-desktop-port-isolation.json)。这次使用 `.7` 的原镜像和新控制器，仅证明该组件修复；新镜像及下一版安装包仍须单独验证，`.7` 字节没有改变。

镜像封存补充：仅删除工厂密钥路径不足以清理磁盘空闲块。旧 `.7` Intel 镜像的独立完整 raw 扫描确认三把对应旧工厂的有效主机私钥残留；旧附件保持不变并已补 Release 已知问题。新 x64 候选先离线清零根分区空闲块，再整盘扫描、核对 raw→QCOW 逻辑等价，并从新摘要独立 clone 首启通过 531/531、HTTP UI、九项 strict、空用户状态和身份更新。来源和扫描范围见[镜像卫生记录](../reports/verification-desktop-image-hygiene.json)，复现入口见[构建工具说明](../deploy/desktop/README.md)。ARM 新镜像及 Windows/Intel 新材料的原生组件验证仍在进行；不复用旧镜像的 35 项测试作为新镜像结果。

刷新后的 Windows 根文件系统 `4df27ac5…`（来源 `9d0c46e7…`）已在 [39921924563](https://github.com/Tardfyou/NCC-RunawayBoar/actions/runs/39921924563) 完成实际 WSL 组件验证：一次导入、自动 init/access/dbus、有效机器身份与跳过交互 firstboot，531 个源/编译文件及 HTTP JS/CSS 匹配，full strict 9/9，归属核验后终止与注销各一次、剩余发行版 0。原始回执和首次 bootstrap 拒绝记录绑定于[新镜像 WSL 记录](../reports/verification-desktop-wsl-refreshed.json)。实际 systemd 状态仍为 degraded；完整 GUI 生命周期、安装器执行、原生备份恢复及任务场景均没有因此记为完成。材料/provenance 的上传字节保持不变。

旧 Apple Silicon 镜像 `772941ba…` 已完成独立整盘审计：三把旧 SSH 主机私钥与一把仍在 fwupd/pki 路径的 RSA 签名私钥均得到该旧工厂的独立指纹、真实私钥运算与镜像摘要绑定；其余候选继续保留未决。`.2` 两种 Mac 的小型平台回执分别绑定相同旧镜像，已补对应 Release 说明；`.7` 十个与 `.2` 十二个附件的 ID、大小、摘要及标签均保持不变。新 ARM 候选另行删除已核定的 fwupd key/cert，再清零并完整扫描，不能将旧 tar 或旧 clone 的结果配给派生磁盘。

新 ARM 材料 `21aa45d1…` 已完成独立 OS 身份派生、完整 raw 四身份零匹配、直接派生 ext4 的 531/8 包载荷核对、QCOW 逻辑比较和新 TCG clone 首启；实际 fwupd key/cert 均缺失，再生成只依据固定上游源码，未动态触发。材料与审计见[ARM 新材料记录](../reports/verification-desktop-arm64-refreshed.json)。

新 Intel 材料 `0017bddb…` 已在 [39927245321](https://github.com/Tardfyou/NCC-RunawayBoar/actions/runs/39927245321) 的短私有根下通过原生 VZ：531/HTTP/CSP、strict 9/9、IPv4/IPv6 对照、全局 TCP/UDP 零转发及归属清理。前次通用准备错误仍为 unknown；诊断后另次明确是 104 字节宿主 socket 校验失败，未进入客体。三次原始回执及 83 字节短根的验证边界见[Intel 新材料记录](../reports/verification-desktop-intel-vz-refreshed.json)。此组件记录不能替代产品新默认目录、配对或完整 GUI 验收。

`.8` 已完成三平台原生包装与同版开发验证：623/622 pass/0 fail/1 skip、410 项源码与标签一致；原生包装 CI39932945031 的三包及三原始回执均已核对服务器摘要。Windows 原生组件为 34 pass/15 平台 skip，两种 Mac 各 48 pass/1 Windows skip；首轮 A1 的写流竞态和各客体失败历史保留。Mac 主默认配置使用短根，自定义/检查配置保持隔离，非空旧根不迁移。冻结开发记录随 `.8` Release 保存，下载和剩余验收边界统一见[发布说明](desktop-release.md)。


## 发布包的安装与系统存储补充验证

后续源码修复备份目的目录的路径段判断：环境内名为 `..backup` 的子目录必须在控制器、备份写入和删除确认前拒绝，外部目录继续通过归属检查。原有符号链接、别名和源身份检查保留；`.8` 的原安装包不包含此项修复。

新增只读发布物验证入口 `.github/workflows/desktop-installed.yml`，使用不可变标签的独立源码 checkout 与原始逐包回执，从已发布附件下载、核对服务器 SHA-256，再安装原包，验证实际安装内容及正常退出后的重开。Windows 执行 per-user NSIS 安装/普通卸载，校验 HKCU 归属及产品/无关数据哨兵保留；Mac 从实际只读 DMG 复制应用，验签并卸载挂载卷后再启动。Windows 的 silent 路径不计交互三选项验收，Mac 的目录复制不计 Finder 拖拽或 Gatekeeper 验收。

同一未修改安装应用中，另以专属私有 profile 做两进程 `safeStorage` 异步加解密及正常退出后的密文重读。仅使用随机测试字符串，不访问用户凭据，不生成产品配对，不调用模型；不以此代替生产凭据生命周期、跨用户或跨版本 Keychain 验收。实际 CI 结果另行记录，新增入口本身不计通过。


补充实测 [39940792821](https://github.com/Tardfyou/NCC-RunawayBoar/actions/runs/39940792821) 三平台全部成功，详见[安装记录](../reports/verification-desktop-installed.json)。发布物仍为 `40cd`/410 输入，验证器为 `8bd8612`/415 输入。Windows 的真实安装和普通卸载父进程均为 0，安装目录与注册项已移除，产品及无关数据哨兵保留；各阶段 3 个未归因 helper exit 1 原样保留，不写所有子进程为 0。三平台均为两个不同 PID、两次正常退出、相同密文在重开后正确解密。当前原生回归各 51 项：Windows 35 通过/16 平台跳过，两种 Mac 各 50 通过/1 跳过。

此前 `39940205100` 三个平台均在首次正常退出观察处失败；验证器在等待退出时仍连接主进程 inspector。断开观察器后使用相同发布字节另次验证通过，首轮失败与所有 ZIP 原件继续保留。最初 `e73` 的手动 workflow dispatch 在创建 job 前以 HTTP 422 拒绝，未返回运行号；另有两条 `push` 自动解析失败记录 `39939902177`、`39939975175`，各为 0 个 job、0 个实际执行步骤，分别保留。修复 job env 中不可用的 runner context 后才进入原生调度。

源码 `e73afdf4` 的完整开发验证已通过：625 项中 624 通过、0 失败、1 跳过，415 源码摘要稳定、83 浏览器检查、32 次策略运行；原报告保存在[独立记录](../reports/verification-a-runtime-e73afdf4.json)。其后 workflow 和验证器退出修复按各自源码/CI 记录，不冒充这轮 A 已测试。真实 SIGKILL 与备份路径回归见[维护记录](../reports/verification-desktop-maintenance-crash.json)，不代替原生 WSL/VZ 维护往返。


## 原生本机维护往返入口与调度限制

`8373e958` 增加 `scripts/verify-desktop-native-maintenance.ts`，只在全新、当前测试账号无任何已注册发行版的 Windows GitHub runner 中，复用实际安装 `.8` 的固定材料，调用公开 `LocalEnvironment`：准备/认证绑定 → 停止 → 验证备份后拒绝移除 → 第二份验证备份后确认移除 → 原位置恢复 → 宿主侧核验未自动启动 → 显式启动/重新配对 → 源码/UI/strict 与合成工作区文件验证 → 再次核验新宿主归属后仅注销己方客体。测试密码仅在进程内存，原始发布源码与验证器分别绑定；未知结果保留，不修复或重放。显式启动后的服务状态只记为该时点状态，不能证明准备阶段自动启动。

删除前检查实际剩余空间至少能容纳 `2 × 实际 VHD 文件长度 + 保留材料 + 1 GiB`，不预支注销可能回收的空间，避免稀疏/压缩文件逻辑长度与实际分配不等。两个已验证的密文备份全程保留。未进入删除前若资源不足，应保留客体和备份。

原生任务 [39942924925](https://github.com/Tardfyou/NCC-RunawayBoar/actions/runs/39942924925) 在 runner 启动前被 GitHub 账号付款/支出限制拦截，job 的 `steps=[]`，实际测试步骤为 0；未重跑，未更改计费设置。此结果为 **未执行**，不计备份/恢复通过或产品执行失败，详见[原始状态记录](../reports/verification-desktop-native-maintenance.json)。新 Windows 进程回执会同时保存子进程名称，以便保留并判断既有 NSIS helper 非零状态。

恢复可用测试环境后，使用 `desktop-installed.yml` 的目标平台和显式 `verify_local_backup=true` 运行；默认仍关闭本机初始化。Windows 沿用原 WSL 探针；新增独立 Mac 探针只针对实际已发布 `.8`，复用公开本机控制器、私有 Lima 根和整磁盘备份恢复，操作与边界见[原生维护入口](desktop-native-maintenance-probe.md)。新入口的目录/进程夹具不是实际 Mac VM 验收；实际生产凭据失效、GUI 双重确认、Mac 整磁盘往返、用户数据负载及断电耐久性继续独立验证。


最终 `8373e958` 完整开发检查退出 0：625/624/0/1、83 浏览器检查、32 次策略运行、416 项源码摘要全部匹配且检查期间稳定。模型/真人为 0，当前宿主 partial strict 及 formal gate 未通过原样保留。历史结果见[8373 源码绑定记录](../reports/verification-a-runtime-8373e958.json)，源码包含已修复的安装观察器与原生维护入口；原生维护的计费拦截不因本地检查通过而改记执行成功。后续凭据恢复开发另用隔离源码，不回填此轮结果。

后续源码将系统凭据读取与连接分离：读取、解密或格式核验失败会保留原加密文件，界面仍打开并提示仅记住本次会话；本次进程不再覆盖未读取的存储或反复请求系统存储。加密/落盘失败保留已认证的有效会话，取消连接则不提交候选凭据，避免另一环境的保存带入已取消候选。仅对完整核验成功且收到旋转标志的明文通过原异步安全 API 重新加密，原子替换失败保留旧密文。此项开发修复不在已发布的 `.8` 包中；既有三平台 API 回执不覆盖这些错误和取消路径，新增界面/协议输入也使旧 guest source 绑定失效，后续包装需重新生成并验证对应客体材料。

后续源码同时取消断开或退出期间尚未完成的 SSH 连接和凭据保存；退出清理只作用于本应用创建的隧道子进程。真实子进程夹具覆盖取消预留端口、取消未就绪连接，以及忽略 TERM 的隧道在父进程正常退出时不能残留；该 POSIX 夹具不代表 Windows 原生进程树验收。

另用真实 OpenSSH 9.6p1 回环服务复现应用用户目录含空格时 `UserKnownHostsFile` 被拆分的问题；修复在 `-o` 自身配置语法内引用完整路径、保留反斜线/引号/百分号字面值，并拒绝 NUL、CR、LF 和 `${…}` 环境替换。实际特殊字符目录的主机指纹核验通过，更换主机密钥仍拒绝；7 项 SSH 开发回归与类型检查通过。Windows/Mac 原生验证仍待补，不将 Linux 回环结果计为平台验收。此修复也未进入 `.8` 安装包。


## 后续源码与 desktop-materials.9

候选源码已加入凭据读取失败恢复、取消/退出期间的连接与保存清理、含空格用户目录的 SSH 路径修复，以及 Electron/Chromium 与 Lima 依赖通知的资源检查。通知事实和仍未核定的范围见[许可记录](../reports/verification-desktop-notices.json)。这些变更尚未进入 `.8` 安装包；Mac 默认 Application Support 路径也含空格，属于旧 SSH 路径问题的影响范围。

三份新材料统一绑定实际 guest 源码 `f830c7849f2dc65142141c205ab5beed30b2756b`、归档 `d90cbc9fdff0916132101643f9eef584d08398c65fa2e89388b6640e0860f8d9`，531 个源码及编译文件、实际 HTTP 界面、Linux full strict 9 项检查和独立 clone 首启均已核对。x64 使用 KVM，ARM 使用 TCG；两类客体均正常关机，分发基础镜像在 clone 后未变。原生 Windows WSL2/两类 Mac VZ 的新材料验证仍未执行，不能继承 `.8` 的结果。

新材料清单指向 `v0.1.0-desktop-materials.9`（固定宿主构建源 `59ed94f9077c0e4c49b3e00ee45887debebf2ac1`），包含 Windows、Apple Silicon、Intel 各一个离线构建分卷；它们不是新的 EXE/DMG 安装器。两类 x64 材料为 2 CPU/4 GiB，ARM 为实际验证的 4 CPU/4 GiB，磁盘均为 16 GiB；这些是本轮配置，不是已核定最低要求。`f51fa8ce` 的完整开发检查已通过：647 项中 646 通过、0 失败、1 跳过，83 浏览器检查、32 次策略运行，426 项源码摘要稳定且逐项匹配，见[该版记录](../reports/verification-a-runtime-f51fa8ce.json)。三分卷与源码、README、校验和共七个资产已实际发布并回读核验，见[材料记录](../reports/verification-desktop9-materials.json)。新安装器将使用本次修复源码发起独立原生打包；此前维护任务的账号付款/支出限制及 0 步骤记录原样保留。模型和真人审批次数仍为 0，扫描拒绝候选和超长候选来源未知项继续保留。


上述新候选已实际发起一次 `.9` 三平台原生打包，固定 `ca485f41071d256fd4c89803cbe0c0d0719244ea`，run `39967393937`。GitHub 仍在 runner 启动前报告账号付款/支出限制：来源 job 失败、依赖 job 跳过，实际步骤均为 0，三平台矩阵未展开；不计软件执行失败或原生验证通过。Release `421920005` 保持 draft，资产为 0，尚无 `.9` 安装包。已有 `.8` 和 `materials.9` 的资产/标签保持各自归属；未重试旧维护任务或更改计费设置。后续已在 `.10` 整合额外修复；恢复可用 CI/原生测试机后应使用匹配的新候选继续打包，保留本标签及草稿的历史归属。实际原始状态和摘要见[打包记录](../reports/verification-desktop9-packaging.json)。


## 后续源码：连接目标、用户隔离与退出次序

默认环境为本机时，SSH 卡片现只从实际 SSH 连接中选择目标，显示值与提交 ID 一致；切换目标清除旧主机指纹。掉线后保留当前环境及历史，标明最后同步时间并禁用创建、审批、停止、材料和模型等实时操作，连接恢复后重新核验能力。其他环境的任务摘要、待审批数、返回任务和事件订阅同时绑定服务实例与认证用户；显式重新配对换用户会清除旧用户视图，失败或晚返回的请求不能填回旧摘要。桌面与浏览器会话都固定已核验的用户身份，同凭据恢复时身份变化停止重连；显式重新配对可建立新用户身份。

退出应用先等待已经排队的本机生命周期操作，再提供保留运行、停止或取消选择；退出确认期间不接受新连接/启动，之前打开的准备、修复和停止确认晚返回也不能追加操作。取消退出后恢复原有只读重连。偏好先写入并原子替换文件，成功后才发布内存状态，保存失败保留原设置。

这些问题已用实际构建主进程、HTTP 服务、Chromium 和文件系统故障复现并加入回归。[本轮源码记录](../reports/verification-desktop10-development.json)分别绑定整合回归、最终身份比较和浏览器分支验证，不合并为未实际执行的总数；随后已在冻结源码 `943e741` 完成统一完整开发检查。新 guest 归档实际 producer 为 `e4fcf62dd490f7dd205ed604923dca770357533c`，SHA-256 `50781266b741ac95f67f75bfab174a515c407ef7d4cb2dd90a0ab17ff5e690d3`，531 个源码及编译成员已逐项核验；本轮 x64 KVM 与 ARM TCG 镜像已分别完成 531 项源码/新界面、strict 9 项、独立首启自动服务、新身份与正常关机；对应最终磁盘和回执均已独立核对。三平台材料与完整整合检查的实际结果见后文，原生 Windows WSL2、Apple VZ 和新安装器仍待验证，不能继承 `materials.9` 或 `.8` 的验收。真实模型继续按用户要求暂缓。


2026-10-24：三平台 `.10` 材料已发布为 [desktop-materials.10](https://github.com/Tardfyou/NCC-RunawayBoar/releases/tag/v0.1.0-desktop-materials.10)，七个资产的服务器 ID、大小和 SHA-256 在发布前后均匹配，下载校验和与本地字节相同。统一绑定 e4/507/531；x64 为实际 2 CPU/4 GiB，ARM 为实际 4 CPU/4 GiB，均为 16 GiB 试验配置。逐架构摘要、21/8 个普通文件及实际目录头计数见[材料记录](../reports/verification-desktop10-materials.json)。旧 `.8`、`materials.9` 和 `.9` 草稿的资产、正文和标签均回读保持原样。

冻结源码 `943e741cea58d3246748f11d84f8fc6f50fa6361` 的 `pnpm a:verify --without-model-inference` 退出 0：659 项测试中 658 通过、0 失败、1 项 Windows 专属跳过，83 浏览器检查和 32 次策略运行通过，430 项输入摘要在检查期间稳定且逐项匹配。当前宿主 strict 预检仍为 partial/exit2、正式门槛未通过；模型和真人为 0，见[源码绑定记录](../reports/verification-a-runtime.json)。检查后的文档及发布状态更新不修改这些被测输入；Windows 外层归档目录头由报告中的 0 更正为实际 2，分卷字节及摘要未变。

新原生 EXE/DMG 尚未生成；最近一次原生打包的 GitHub 付款/支出限制及 0 步骤记录保留，不重复调度或更改计费。源码、Linux 镜像和静态封包通过不替代本轮 Windows WSL2、Apple VZ、安装器或完整应用验收。


原生候选 `v0.1.0-desktop.10` 已固定源码 `69c8f24bf805344a025abfe69b9db4070884fb2d`，Release `422149884` 保持 draft、资产 0，尚未调度新原生工作流。该提交仅在实际 A 源码 `943e741` 之后更新文档/发布状态；430 个被测输入逐项相同。候选已具备固定源码与三平台材料，等待可用原生环境后打包；`.9` 的既有 0 步骤限制保留原版本归属。
