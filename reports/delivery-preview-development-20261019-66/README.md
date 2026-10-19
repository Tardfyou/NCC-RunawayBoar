# 四类材料开发审阅包 v178

状态：`development-review`，不是最终提交或赛题验收结论。

本包绑定 [213504Z 源码验证](../verification-development-20261018T213504Z.json) 和 [部署 09](../clean-deployment-development-20261019-09/summary.md)。源码检查通过 331/331 测试、类型检查、构建、25 个编译模块导入和 CLI help，122 个输入摘要稳定。空 store 新目录复现下载 564 个包、复用 0 个；同机开发复现不等于新机器或完整生产部署。

`spawnLandlocked()` 在执行主 Node child 前调用可信 `/usr/bin/prlimit`。本版将 CPU 限于 600 秒、地址空间限于 20 GiB、`RLIMIT_NPROC` 限于 256、单文件限于 256 MiB、打开文件限于 4096、core 限为 0。真实子进程将获准 canary 文件截断到 256 MiB + 1，观察到 `EFBIG` 且文件仍为空；连续打开 `/dev/null` 达到上限后观察到 `EMFILE`。20 GiB 地址空间是通过 source-mode `tsx` WebAssembly parser 回归实测的启动下限；详见[G0 运行时资源限制报告](../g0-runtime-resource-limits-development-20261019.md)。这些 rlimit 不能提供进程树累计 CPU/内存 quota 或临时磁盘配额。

本包同时包含[部署说明](../../docs/deployment.md)、[整体设计](../../docs/overall-design-current.md)、源码、策略、样例、测试流程、需求审计、进度台账及阶段报告。逐文件摘要、归档成员和权限、Markdown 链接、私有材料排除与解包重建结果记在本目录的 `results.json` 与 `extracted-rebuild-check.json`。

真实模型请求、真人批准、匹配 tokenizer、完整生产隔离、许可证法律复核和官方提交回执仍缺证；G0—G5 保持开放。2026-10-22 是用户指定的项目目标，不构成官方期限或最终验收。
