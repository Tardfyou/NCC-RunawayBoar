# 桌面开发预发布 v0.1.0-desktop.1

[下载本次预发布](https://github.com/Tardfyou/NCC-RunawayBoar/releases/tag/v0.1.0-desktop.1)。应用内部版本为 0.1.0，tag 固定本次产品源码与构建记录。该版本包含 Windows x64 未签名安装器；Mac 安装包、签名/公证及三类目标系统验收仍待对应测试机或 CI。

| 安装包 | 用途 |
| --- | --- |
| `Tianpeng-0.1.0-desktop.1-win-x64-ssh-unsigned.exe` | 连接已部署的 Linux 常驻服务，或离线查看示例与报告；不带本机 Linux 镜像 |
| `Tianpeng-0.1.0-desktop.1-win-x64-offline-unsigned.exe` | 相同桌面应用，额外包含本产品专用 WSL2 rootfs；本机路径仍需 Windows 原生验证 |

发布附件提供 `SHA256SUMS`、第三方通知和五份开发验证 JSON。PowerShell 可用 `Get-FileHash .\安装包文件名.exe -Algorithm SHA256` 与摘要核对。两个安装器的 PE 证书表均为空，应用归档摘要相同；它们不提供自动更新通道。

安装后可以先查看内嵌示例，不需要模型配置。连接 SSH 环境时，按 [常驻服务部署说明](../deploy/service/README.md) 在独立 Linux 环境安装服务，核验主机指纹，再输入管理员提供的一次性配对码。SSH 使用系统 OpenSSH，私钥留在原位置。模型设置在应用内保存到所属服务的加密存储，安装包不含用户凭据；未配置模型时任务准入拒绝。

离线包的本机入口管理独立 WSL 发行版，准备时核对镜像摘要和安装归属。WSL2、虚拟化、系统授权/重启及完整保护必须在目标系统满足；缺少实际 strict 保护时拒绝执行。现有其他发行版不作为本产品环境接管。Mac 的两架构 Linux 镜像与固定 Lima 材料已生成，但尚未作为 Mac 安装器发布；当前 Lima 二进制要求 macOS 26.0.0，较旧系统兼容构建保留为后续项。

本次证据绑定当前源码摘要：565/565 项开发测试、12 项归档检查、83 项浏览器检查和 32 次策略运行通过；Linux strict 目标的九项检查覆盖真实工具、审批、文件流及服务崩溃后的 unknown/不重放。相同 Electron 归档在 Linux KVM 中以沙箱开启方式启动验证。x64 KVM 和 ARM64 全系统 TCG 工厂客体各通过 35 项组件测试及九项 strict 探针，随后封存。

这些检查未覆盖 Windows 安装、DPAPI、WSL2、Mac Keychain/VZ、目标系统文件导出语义、升级/卸载、签名或公证；ARM TCG 不计为 Apple Silicon 原生验收。按用户要求，本次真实模型请求为 0，自动审批不计真人审批。完整目标、剩余项及逐工件摘要分别见 [交付设计](desktop-delivery-design.md)、[实现台账](desktop-delivery-progress.md) 和 [构建记录](../reports/verification-desktop-build.json)。
