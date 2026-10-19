# 01 部署说明

主文档：[部署说明](../../../docs/deployment.md)。配置示例：[profile.example.json](../../../configs/profile.example.json)。

当前已记录的开发环境为 Linux x86_64、Node 24.18.0、pnpm 12.10.1 和 dsh `0.2.1-alpha.4`。安装、配置、启动、健康检查及备份恢复命令以主文档为准；模型凭据必须由部署者单独配置，仓库不含凭据。

[清洁部署 03](../../../reports/clean-deployment-development-20261020-03/summary.md)复现旧归档 SHA `15248275e0d8d3295d5c2b2fe39e78bad7912f5d63c42ae7006d6dcf08f84a7f`、源码提交 `228417a0e0375e1cbeda786836449528d6a8ae55`：空 store 下载 565 个包、368/368 测试及构建/CLI help 检查通过，137 项摘要前后匹配。该同机开发复现的 Landlock 为 partial，不能替代本轮归档的清洁部署、新机器部署、完整 production profile 或赛题验收。

本材料仍缺新机器和完整 production profile 的复现、最低 CPU/内存/磁盘建议，以及同 UID 根目录搬移、完整临时文件/日志隔离等门禁证据。当前隔离结果是开发验证，不构成生产部署验收。
