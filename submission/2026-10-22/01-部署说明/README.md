# 01 部署说明

主文档：[部署说明](../../../docs/deployment.md)。配置示例：[profile.example.json](../../../configs/profile.example.json)。

当前已记录的开发环境为 Linux x86_64、Node 24.18.0、pnpm 12.10.1 和 dsh `0.2.1-alpha.4`。安装、配置、启动、健康检查及备份恢复命令以主文档为准；模型凭据必须由部署者单独配置，仓库不含凭据。

[清洁部署 04](../../../reports/clean-deployment-development-20261020-04/summary.md)复现本轮归档 SHA `4b05f3434a77b9a23bd993476d112c60d14557d0d86dd15fa250ba3766d8b3d7`、源码提交 `8cd590b95ae7a1f90c191bbc3284866fc7fa0274`：空 store 下载 565 个包、369/369 测试及构建/CLI help 检查通过，137 项摘要前后匹配。该同机开发复现的 Landlock 为 partial，不能替代新机器部署、完整 production profile 或赛题验收。

本材料仍缺新机器和完整 production profile 的复现、最低 CPU/内存/磁盘建议，以及同 UID 根目录搬移、完整临时文件/日志隔离等门禁证据。当前隔离结果是开发验证，不构成生产部署验收。
