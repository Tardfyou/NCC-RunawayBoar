# 01 部署说明

主文档：[部署说明](../../../docs/deployment.md)。配置示例：[profile.example.json](../../../configs/profile.example.json)。

当前已记录的开发环境为 Linux x86_64、Node 24.18.0、pnpm 12.10.1 和 dsh `0.2.1-alpha.4`。安装、配置、启动、健康检查及备份恢复命令以主文档为准；模型凭据必须由部署者单独配置，仓库不含凭据。

[清洁部署 05](../../../reports/clean-deployment-development-20261020-05/summary.md)精确复现归档 SHA `bdb0abcd…`、源码提交 `86933b9`：空 store 下载 565 个包、369/369 测试、构建与 CLI help 检查通过，137 项摘要检查后匹配。该同机开发复现的 Landlock 为 partial，且绑定的是后续文档/索引刷新前的归档，不能替代刷新后新包的复现、新机器部署、完整 production profile 或赛题验收。

本材料仍缺新机器和完整 production profile 的复现、最低 CPU/内存/磁盘建议，以及同 UID 根目录搬移、完整临时文件/日志隔离等门禁证据。当前隔离结果是开发验证，不构成生产部署验收。
