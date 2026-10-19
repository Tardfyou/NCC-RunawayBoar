# 01 部署说明

主文档：[部署说明](../../../docs/deployment.md)。配置示例：[profile.example.json](../../../configs/profile.example.json)。

当前已记录的开发环境为 Linux x86_64、Node 24.18.0、pnpm 12.10.1 和 dsh `0.2.1-alpha.4`。安装、配置、启动、健康检查及备份恢复命令以主文档为准；模型凭据必须由部署者单独配置，仓库不含凭据。

[清洁部署 02](../../../reports/clean-deployment-development-20261020-02/summary.md)只验证旧归档 SHA `3cd3415ce6ccfcdb3c4fb734a6b8ff9e2976414b943fb511c79487a7ae6c6ac0`、源码提交 `90a84d1dff1b026bcd7847308145c9f20ec29bd5`：空 store 下载 565 个包、366/366 测试及构建/CLI help 检查通过，137 项摘要前后匹配。当前候选源码已刷新并通过 [195349Z 开发验证](../../../reports/verification-development-20261019T195349Z.json)，新归档的清洁部署复现待完成。上述同机开发复现的 Landlock 为 partial，不能替代新机器部署、完整 production profile 或赛题验收。

本材料仍缺新机器和完整 production profile 的复现、最低 CPU/内存/磁盘建议，以及同 UID 根目录搬移、完整临时文件/日志隔离等门禁证据。当前隔离结果是开发验证，不构成生产部署验收。
