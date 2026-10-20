# 01 部署说明

主文档：[部署说明](../../../docs/deployment.md)。配置示例：[profile.example.json](../../../configs/profile.example.json)。

当前已记录的开发环境为 Linux x86_64、Node 24.18.0、pnpm 12.10.1 和 dsh `0.2.1-alpha.4`。安装、配置、启动、健康检查及备份恢复命令以主文档为准；模型凭据必须由部署者单独配置，仓库不含凭据。

[清洁部署 11](../../../reports/clean-deployment-development-20261020-11/summary.md)精确复现归档 SHA `fe5f0ea54d3b3ba7a3ca37aa1780a1e73e49454e34586c79164c42e8c3e3d963`、源码提交 `03116f2d73c05c5544dd2e54668abf2baccc96a3`：空 store 下载 565 个包、386/386 测试、11/11 归档测试、类型检查、构建与 CLI help 检查通过，26 个编译模块可导入，解包重建摘要匹配。该同机开发复现的 Landlock 为 partial，且只绑定这份确切归档；本次清单指针修订后重建的新包不属于报告 11 的验证对象。报告 11 不代表新机器部署、完整 production profile 或赛题验收。

本材料仍缺新机器和完整 production profile 的复现、最低 CPU/内存/磁盘建议，以及同 UID 根目录搬移、完整临时文件/日志隔离等门禁证据。当前隔离结果是开发验证，不构成生产部署验收。
