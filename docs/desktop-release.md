# 桌面完整安装包初版 v0.1.0-desktop.2

安装、首次 SSH 连接、配对码与加密私钥操作见[桌面安装与首次连接](desktop-installation.md)。

[下载预发布](https://github.com/Tardfyou/NCC-RunawayBoar/releases/tag/v0.1.0-desktop.2)。每个平台/CPU 架构只有一个完整包，均提供 SSH 接入、本机运行、离线示例及对应本机镜像/工具。应用内部版本为 0.1.0，不按 SSH/本机拆分产品版本。

| 平台 | 完整安装包 |
| --- | --- |
| Windows x64 | `Tianpeng-0.1.0-desktop.2-win-x64-development.exe` |
| Apple Silicon Mac | `Tianpeng-0.1.0-desktop.2-mac-arm64-development.dmg` |
| Intel Mac | `Tianpeng-0.1.0-desktop.2-mac-x64-development.dmg` |

Windows 为未签名开发构建。Mac 使用 ad-hoc 开发签名，尚无 Developer ID 签名和公证；开发签名允许库验证回退，正式签名仍使用独立的生产 entitlement。发布附件提供逐包 `SHA256SUMS`、第三方通知与验证记录。安装器不提供自动更新通道。

安装后可以直接查看内嵌示例，不需要模型配置。连接 SSH 环境时，按 [常驻服务部署说明](../deploy/service/README.md) 部署 Linux 服务，核验主机指纹，再输入管理员的一次性配对码。SSH 使用系统 OpenSSH，私钥留在原位置。模型设置由所属服务加密保存，安装包不含用户凭据；未配置模型时任务准入拒绝。

选择本机运行后才初始化专用 WSL2 发行版或 Lima VZ 客体，并在需要时请求系统授权。准备过程检查镜像摘要、架构和安装归属；选择 SSH 不初始化 WSL/VM。当前 Lima 材料要求 macOS 26.0.0；较旧 Mac 的兼容构建仍待补齐。缺少实际 full strict 保护时任务拒绝执行。

Mac 包由 [原生构建工作流](https://github.com/Tardfyou/NCC-RunawayBoar/actions/workflows/desktop-preview.yml) 分别在同架构 Mac runner 生成，并记录 DMG、ad-hoc 签名、工具架构、材料摘要和有限平台测试结果。它们不等同于完整 VZ、凭据、文件导出、休眠/恢复或升级/卸载验收。Windows 原生安装/运行、WSL2、DPAPI 以及所有正式签名/公证继续保持待验。

开发检查与 Linux 工具/效果验证分别见 [开发记录](../reports/verification-a-runtime.json)、[strict 目标记录](../reports/verification-desktop-target.json) 和 [镜像记录](../reports/verification-desktop-images.json)。按用户要求，真实模型请求为 0，自动审批不计真人审批。完整目标和剩余项见 [交付设计](desktop-delivery-design.md) 与 [实现台账](desktop-delivery-progress.md)；最终逐包摘要以 [构建记录](../reports/verification-desktop-build.json) 和 Release 附件为准。
