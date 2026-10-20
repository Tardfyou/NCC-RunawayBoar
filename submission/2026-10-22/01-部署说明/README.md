# 01 部署说明

主文档：[部署说明](../../../docs/deployment.md)。配置示例：[profile.example.json](../../../configs/profile.example.json)。

当前已记录的开发环境为 Linux x86_64、Node 24.18.0、pnpm 12.10.1 和 dsh `0.2.1-alpha.4`。安装、配置、启动、健康检查及备份恢复命令以主文档为准；模型凭据必须由部署者单独配置，仓库不含凭据。

[清洁部署 08](../../../reports/clean-deployment-development-20261020-08/summary.md)精确复现归档 SHA `57da1f08…059462`、源码提交 `98bc36c`：空 store 下载 565 个包、380/380 测试、11/11 归档测试、构建与 CLI help 检查通过，26 个编译模块可导入，解包重建摘要匹配。该同机开发复现的 Landlock 为 partial，且只绑定这份确切归档；加入报告和索引更新后重建的新包尚未复现。报告 08 不代表新机器部署、完整 production profile 或赛题验收。

本材料仍缺新机器和完整 production profile 的复现、最低 CPU/内存/磁盘建议，以及同 UID 根目录搬移、完整临时文件/日志隔离等门禁证据。当前隔离结果是开发验证，不构成生产部署验收。
