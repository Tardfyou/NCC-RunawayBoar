# 桌面完整安装包初版 v0.1.0-desktop.8

2026-10-23 开发预览，固定源码 `40cd2df4e44fb03c7fe2c3dc905e7547ed6dec2c`。安装及首次连接见[使用手册](desktop-installation.md)。[下载预发布](https://github.com/Tardfyou/NCC-RunawayBoar/releases/tag/v0.1.0-desktop.8)；仓库为私有，须登录具有访问权限的 GitHub 账号。

`.8` 有已确认的含空格路径解析问题；macOS 默认应用数据目录中的 `Application Support` 也属于影响范围，可能导致 SSH 或本机环境连接失败。已保存凭据解密失败也可能阻止本版打开。后续源码已修复，尚未进入本页三个安装包，详情见[连接说明](desktop-installation.md)。

每个平台/CPU 架构只有一个完整包，均包含 SSH 接入、本机运行、离线示例及相应镜像和工具。应用内部版本为 `0.1.0-desktop.8`，在应用内选择运行方式。

| 平台 | 完整安装包 |
| --- | --- |
| Windows x64 | [Tianpeng-0.1.0-desktop.8-win-x64-development.exe](https://github.com/Tardfyou/NCC-RunawayBoar/releases/download/v0.1.0-desktop.8/Tianpeng-0.1.0-desktop.8-win-x64-development.exe) |
| Apple Silicon Mac | [Tianpeng-0.1.0-desktop.8-mac-arm64-development.dmg](https://github.com/Tardfyou/NCC-RunawayBoar/releases/download/v0.1.0-desktop.8/Tianpeng-0.1.0-desktop.8-mac-arm64-development.dmg) |
| Intel Mac | [Tianpeng-0.1.0-desktop.8-mac-x64-development.dmg](https://github.com/Tardfyou/NCC-RunawayBoar/releases/download/v0.1.0-desktop.8/Tianpeng-0.1.0-desktop.8-mac-x64-development.dmg) |

本轮刷新三平台客体界面与源码绑定，绑定 531 个运行源码和实际编译文件；修复 Windows 交互 firstboot 与稀疏 tar 转换，清理已核定的工厂身份和磁盘空闲块残留。Mac 新默认环境改用较短路径，并保持主配置与独立检查配置隔离；非空旧根仍原位保留。端口规则明确覆盖 wildcard/loopback 与 TCP/UDP，旧规则不能启动或接入新任务。连接恢复只补取原实例的只读状态，不重放任务或审批。

Windows 为未正式签名的开发构建；Mac 使用已验证的 ad-hoc 签名，未做 Developer ID 签名或公证。Mac 本机组件要求 macOS 26.0.0。附件含 `SHA256SUMS`、第三方通知与逐包原始验证记录；安装器没有自动更新通道。

[三平台原生 CI 39932945031](https://github.com/Tardfyou/NCC-RunawayBoar/actions/runs/39932945031) 一次通过：Windows 49 项中 34 通过、15 项 POSIX/Mac 跳过；两种 Mac 各 48 通过、1 项 Windows 文件锁跳过，均无失败。Windows 自身的真实 FileShare.None 回归已通过。三包回读实际 `app.asar`、410 项源码输入和完整离线材料，原生打开应用并核验 renderer sandbox/contextIsolation、无 Node、CSP、有限 IPC 和私有检查配置隔离；Windows renderer 为 untrusted。该冻结包装记录只检查安装器格式/摘要；后续安装实测见下文。

同版完整开发检查为 623 项中 622 通过、0 失败、1 项 Windows-only 跳过；410 项源码摘要与不可变标签逐项一致、检查期间稳定。归档 12 项、发布守卫 18 项、WSL tar 5 项、密钥扫描 1 项、ext4 空闲块 1 项、fwupd 身份 2 项检查通过；83 项浏览器交互、32 次策略运行及 15 个分支完整，错误和漏跑均为 0。首轮开发检查的 ASAR 夹具写流等待问题保留为原失败，修复后对新源码完整复验，见[首轮记录](../reports/verification-a-runtime-desktop8-attempt1.json)。

Windows 最终根文件系统的[原生 WSL 组件](../reports/verification-desktop-wsl-refreshed.json)、Intel 最终镜像的[原生 VZ 组件](../reports/verification-desktop-intel-vz-refreshed.json)各通过实际 531/HTTP UI 与 strict 9/9；两者保留各自来源、失败尝试和清理边界。ARM 最终镜像通过[独立 Linux TCG clone](../reports/verification-desktop-arm64-refreshed.json)，不冒充原生 Apple VZ 验收。密钥清理仅声明已核定工厂身份及记录的有界扫描范围，见[镜像卫生记录](../reports/verification-desktop-image-hygiene.json)。

同版冻结开发结果以 Release 附件 `verification-a-runtime.json`（SHA-256 `14f971ce2125f9557320424c42090b54409b71db5d8ec7ce140da738f09a16b3`）与[综合回执](../reports/verification-desktop-preview.json)为准；主线记录另以 `sourceCommit` 和源码摘要判断归属。逐平台回执见 [Windows](../reports/verification-desktop-package-win32-x64.json)、[Apple Silicon](../reports/verification-desktop-package-darwin-arm64.json)、[Intel](../reports/verification-desktop-package-darwin-x64.json)。

真实模型按用户要求暂缓，模型和真人审批次数均为 0。交互安装、升级、生产凭据生命周期、原生备份恢复、休眠/恢复、真实任务效果及完整应用验收仍待单独验证；当前 Linux 开发宿主 strict 为 partial。安装后可先查看内嵌示例，连接 SSH 不初始化 WSL/VM；未配置模型或缺少实际 full strict 条件时任务拒绝。

补充的[原生安装 CI 39940792821](https://github.com/Tardfyou/NCC-RunawayBoar/actions/runs/39940792821)使用同一批 `.8` 附件：Windows 实际 per-user NSIS 安装/普通卸载及产品/无关哨兵保留通过，两种 Mac 实际 DMG 复制、验签和卸载挂载后启动通过；三平台均完成两进程正常退出及 same-user safeStorage API 密文重读。验证器 `8bd8612` 与发布源码 `40cd` 分开绑定，原调试器退出失败及 Windows 未归因 helper 非零状态保留；不计 Finder/Gatekeeper、升级或生产凭据生命周期通过，见[完整记录](../reports/verification-desktop-installed.json)。

已确认 `.8` 的备份路径边界会把环境内部名为 `..backup` 等子目录误判为外部。使用本版时，请将备份保存在环境目录之外的独立目录。后续主线 `6895778` 已修复并补回归；本版标签及附件字节保持原样，尚未包含此项修复。

## 旧预览的已知问题

`.7` Windows 本机镜像的交互 firstboot、Mac 端口地址匹配及两种 Mac 的工厂身份残留已有独立记录；`.2` 两种 Mac 的回执分别绑定相同旧镜像。旧 `.7` 十个、`.2` 十二个附件和原标签均保持原样，Release 说明已补已知问题。后续修复不回填为旧包通过，也不据新扫描对旧镜像的其他候选作安全判断。完整目标和剩余项见[交付设计](desktop-delivery-design.md)与[实现台账](desktop-delivery-progress.md)。


## 后续源码与构建材料

[desktop-materials.10](https://github.com/Tardfyou/NCC-RunawayBoar/releases/tag/v0.1.0-desktop-materials.10) 已发布三平台构建分卷、源码、来源清单、说明与校验和，共七个实际核验资产。它们供下一版原生包装使用，尚无新的 EXE/DMG。源码 `943e741` 已完成无真实模型的完整开发检查：659 项中 658 通过、0 失败、1 项 Windows-only 跳过，另有 83 浏览器检查、32 次策略运行和 430 项稳定源码摘要；含本轮连接目标、掉线只读、用户视图与退出竞态修复。两架构新 Linux 镜像及独立首启通过，具体边界见[本轮材料记录](../reports/verification-desktop10-materials.json)。此前 [materials.9](../reports/verification-desktop9-materials.json) 与[通知记录](../reports/verification-desktop-notices.json)保留原源码和资产归属。


`.9` 固定候选标签 `ca485f41071d256fd4c89803cbe0c0d0719244ea` 已创建原生打包草稿；[本次任务 39967393937](https://github.com/Tardfyou/NCC-RunawayBoar/actions/runs/39967393937) 在 runner 启动前被 GitHub 账号付款/支出限制拦截：来源 job 失败、依赖打包 job 跳过，二者均 0 步骤，三平台矩阵未展开。没有生成或发布 `.9` EXE/DMG，草稿保留，源码通过不改记原生构建通过。详见[打包状态](../reports/verification-desktop9-packaging.json)。恢复 CI 或提供原生测试机后再继续，不更改旧 `.8` 标签和安装包。


后续原生候选 `v0.1.0-desktop.10` 已固定 `69c8f24` 并备好 draft，当前资产为 0、尚未调度新的原生工作流。它与实际完整开发检查源码 `943e741` 的 430 项输入摘要相同，之后只更新文档与发布元数据；本页上方可安装包仍是 `.8`。
