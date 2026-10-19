# 01 部署说明

主文档：[部署说明](../../../docs/deployment.md)。配置示例：[profile.example.json](../../../configs/profile.example.json)。

当前已记录的开发环境为 Linux x86_64、Node 24.18.0、pnpm 12.10.1 和 dsh `0.2.1-alpha.4`。安装、配置、启动、健康检查及备份恢复命令以主文档为准；模型凭据必须由部署者单独配置，仓库不含凭据。

[清洁部署 01](../../../reports/clean-deployment-development-20261020-01/summary.md)从 SHA-256 为 `c9cc08ca7e2be9a3d37e525db1e7b89e5290c031d7fe6daa47cc409d7d768970` 的候选归档，在同机新目录和空 pnpm store 复现源码提交 `6e8b8601dd78e661dbe467789c5b37b7359d838a`：137 项摘要前后匹配，565 个包下载且 0 个复用，366/366 测试及构建/CLI help 检查通过。该结果是开发复现，Landlock 为 partial，不能替代新机器部署、完整 production profile 或赛题验收；本轮更新后的候选归档尚未重新部署。

本材料仍缺新机器和完整 production profile 的复现、最低 CPU/内存/磁盘建议，以及同 UID 根目录搬移、完整临时文件/日志隔离等门禁证据。当前隔离结果是开发验证，不构成生产部署验收。
