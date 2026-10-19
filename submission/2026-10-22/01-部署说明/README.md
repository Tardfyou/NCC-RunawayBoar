# 01 部署说明

主文档：[部署说明](../../../docs/deployment.md)。配置示例：[profile.example.json](../../../configs/profile.example.json)。

当前已记录的开发环境为 Linux x86_64、Node 24.18.0、pnpm 12.10.1 和 dsh `0.2.1-alpha.4`。安装、配置、启动、健康检查及备份恢复命令以主文档为准；模型凭据必须由部署者单独配置，仓库不含凭据。

本材料仍缺新机器和完整 production profile 的复现、最低 CPU/内存/磁盘建议，以及同 UID 根目录搬移、完整临时文件/日志隔离等门禁证据。当前隔离结果是开发验证，不构成生产部署验收。
