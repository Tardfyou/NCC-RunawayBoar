# 桌面完整安装包初版 v0.1.0-desktop.7

2026-10-23 已发布开发预览，固定源码 `8be2297dc74fdd4518711882d04b0e60f46293ff`。安装、首次 SSH 连接、配对码与加密私钥操作见[桌面安装与首次连接](desktop-installation.md)。

已知问题：本版 Windows 本机镜像首次启动会停在等待终端输入的系统配置，服务和 strict 预检尚不能开始；请等待修复后的新预览版再初始化 Windows 本机环境。SSH 入口可继续使用。原安装包、摘要及历史验证均保留，具体诊断与修复进度见[实现台账](desktop-delivery-progress.md#原生客体测试条件)。

[下载预发布](https://github.com/Tardfyou/NCC-RunawayBoar/releases/tag/v0.1.0-desktop.7)。仓库为私有，下载时须登录具有该仓库访问权限的 GitHub 账号。每个平台/CPU 架构只有一个完整包，均提供 SSH 接入、本机运行、离线示例及对应本机镜像/工具。应用内部版本为 `0.1.0-desktop.7`，不按 SSH/本机拆分产品版本。

| 平台 | 完整安装包 |
| --- | --- |
| Windows x64 | [Tianpeng-0.1.0-desktop.7-win-x64-development.exe](https://github.com/Tardfyou/NCC-RunawayBoar/releases/download/v0.1.0-desktop.7/Tianpeng-0.1.0-desktop.7-win-x64-development.exe) |
| Apple Silicon Mac | [Tianpeng-0.1.0-desktop.7-mac-arm64-development.dmg](https://github.com/Tardfyou/NCC-RunawayBoar/releases/download/v0.1.0-desktop.7/Tianpeng-0.1.0-desktop.7-mac-arm64-development.dmg) |
| Intel Mac | [Tianpeng-0.1.0-desktop.7-mac-x64-development.dmg](https://github.com/Tardfyou/NCC-RunawayBoar/releases/download/v0.1.0-desktop.7/Tianpeng-0.1.0-desktop.7-mac-x64-development.dmg) |

Windows 为未签名开发构建。Mac 使用 ad-hoc 开发签名，尚无 Developer ID 签名和公证；开发签名允许库验证回退，正式签名仍使用独立的生产 entitlement。发布附件提供逐包 `SHA256SUMS`、第三方通知与验证记录。安装器不提供自动更新通道。

安装后可以直接查看内嵌示例，不需要模型配置。连接 SSH 环境时，按 [常驻服务部署说明](../deploy/service/README.md) 部署 Linux 服务，核验主机指纹，再输入管理员的一次性配对码。SSH 使用系统 OpenSSH，私钥留在原位置。模型设置由所属服务加密保存，安装包不含用户凭据；未配置模型时任务准入拒绝。

选择本机运行后才初始化专用 WSL2 发行版或 Lima VZ 客体，并在需要时请求系统授权。准备过程检查镜像摘要、架构和安装归属；选择 SSH 不初始化 WSL/VM。当前 Lima 材料要求 macOS 26.0.0；较旧 Mac 的兼容构建仍待补齐。缺少实际 full strict 保护时任务拒绝执行。

[三平台原生 CI](https://github.com/Tardfyou/NCC-RunawayBoar/actions/runs/39842917791) 最终在 attempt 2 成功：Windows 入口回归为 24 通过、13 个既有平台跳过，两种 Mac 各 37/37 通过。三包均完成包内源码/材料摘要、原生应用启动、真实 renderer 有限 IPC/CSP 和系统沙箱核验并上传；页面启用 sandbox/contextIsolation，关闭 nodeIntegration，Windows renderer 为 untrusted。Windows 首次运行的私有 profile 清理 `EPERM` 仍保留为失败记录；第二次在相同固定源码上完成全部原生断言、清理和上传，不将首次结果改写为通过。

同版开发验证为 598/598 项源码测试、12 项归档检查、83 项浏览器检查、32 次策略运行和 17 项发布守卫，396 个源码摘要匹配且检查期间源码稳定。汇总与逐包身份/摘要见 [预览验证记录](../reports/verification-desktop-preview.json)、[Windows 回执](../reports/verification-desktop-package-win32-x64.json)、[Apple Silicon 回执](../reports/verification-desktop-package-darwin-arm64.json) 和 [Intel 回执](../reports/verification-desktop-package-darwin-x64.json)。旧 `.2` 的构建及 Mac 报告保留原工件归属。

本轮未正式验收干净安装及安装器执行、WSL2/VZ 受保护执行、原生备份恢复、DPAPI/Keychain、文件导出、休眠/恢复、升级/卸载；原生壳和沙箱通过不关闭这些判据。封存 guest 的后端、策略和锁定运行依赖与构建输入核验一致，guest 内浏览器 UI 仍为较早封存基线。后续主线的浏览器连接和视图恢复增量未包含在本轮安装包中。

`.7` 的冻结开发记录随本 Release 附件保存；主线的 [开发记录](../reports/verification-a-runtime.json) 可能对应较新源码，以其中 `sourceCommit` 为准。Linux 工具/效果及镜像分别见 [strict 目标记录](../reports/verification-desktop-target.json) 和 [镜像记录](../reports/verification-desktop-images.json)。按用户要求，真实模型请求和真人审批次数均为 0，宿主 strict 仍未就绪。完整目标和剩余项见 [交付设计](desktop-delivery-design.md) 与 [实现台账](desktop-delivery-progress.md)。

### `.7` 本机镜像已知问题补充（2026-10-23）

旧 Mac 端口配置存在监听地址匹配缺口；Intel 原生日志记录过 UDP 转发尝试。修复后的控制器已通过独立 TCP/UDP 对照，但尚未包含在 `.7`。此外，旧 Intel 镜像的完整 raw 扫描实证三把可恢复的工厂主机私钥，原始镜像摘要在扫描前后不变。现阶段请等待新预览版再初始化本机环境；源码、扫描范围和新镜像修复见[镜像记录](../reports/verification-desktop-image-hygiene.json)及[端口记录](../reports/verification-desktop-port-isolation.json)。这不是对安装后用户密钥的验证；Apple Silicon 旧镜像也已独立确认三把工厂 SSH 主机私钥及一把 fwupd RSA 签名私钥，另有未决候选保留在同一记录。原有 `.7` 标签和十个附件没有替换。
