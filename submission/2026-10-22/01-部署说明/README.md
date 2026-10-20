# 01 部署说明

主文档：[部署说明](../../../docs/deployment.md)。配置示例：[profile.example.json](../../../configs/profile.example.json)。当前进度、部署缺口和完成判据见[项目进度与目标缺口](../../../docs/project-status-and-gaps.md)。

已记录开发环境为 Linux x86_64、Node 24.18.0、pnpm 12.10.1 和 dsh `0.2.1-alpha.4`。安装、配置、启动、健康检查和备份恢复命令以主文档为准；模型凭据由部署者单独配置，仓库不含凭据。

最新[清洁部署 12](../../../reports/clean-deployment-development-20261020-12/summary.md)精确复现归档 SHA `e35a6e1716b667d8cab81f662695d63fd73c7028d3f6a16f39cb256bf8362efd`、源码提交 `a4828454cdb16ebaab6da079f218f0ea0ded5b71`：同机新目录、空 store 下载 565 个包且复用 0 个，395/395 TypeScript、12/12 归档测试、类型检查、构建、26 模块导入与 CLI help 通过，919 成员重建 SHA 相同。报告仅绑定该归档，不覆盖之后的工作树和本轮文档更新。

CLI profile 默认 `isolationMode=strict`；当前主机 Landlock partial，strict 在状态创建/模型派发前拒绝。partial 的本地 profile 演示需显式选择 `development`，不代表生产隔离。无需 profile/API 凭据的确定性四场景入口为 `pnpm run demo:attacks`。

仍缺独立目标主机和完整 strict profile 复现、最低 CPU/内存/磁盘配置、专用服务身份和受保护祖先链、同 UID 搬移竞态关闭，以及 state/日志/spill/附件等完整保护和恢复。当前 20 GiB MemoryMax 是配置上限，不是最低硬件要求。完整验收仍为 0/5，G0—G5 开放。

[部署 11](../../../reports/clean-deployment-development-20261020-11/summary.md)及更早报告继续仅证明各自列明的历史归档和源码。
