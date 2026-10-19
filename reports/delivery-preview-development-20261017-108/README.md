# 四类材料开发审阅包 v108

状态：`development-review`，不是最终提交或赛题验收证书。本包包含[阶段性验收报告](../acceptance.md)、[需求审计](../requirements-audit.md)、[进度台账](../progress.md)、[交稿门禁](../../docs/delivery-gates.md)和[部署说明](../../docs/deployment.md)，并绑定[源码验证 141001Z](../verification-development-20261017T141001Z.json)、[同机新目录部署复现 44](../clean-deployment-development-20261017-44/summary.md)、[109-case detector API 开发运行](../detection-development-20261017-attack-expansion-01/summary.md)、[当前 16 KiB 性能复测](../performance-development-20261017-02/summary.md)和[覆盖差距报告](../evaluation-corpus-development-gap-20261017.md)。

源码绑定检查通过冻结安装、类型检查、`pnpm test` 296/296、构建和 22 个模块导入；部署 44 在新目录离线复现这些检查，不使用原工作树 `node_modules`，但共用同机操作系统、系统工具和 pnpm 内容缓存。二者均为开发复现，不是新机器或完整生产部署。

通用 Bubblewrap shell 由只读挂载的 `/usr/bin/prlimit` 启动；探针核验 CPU 10 秒、地址空间 2 GiB、单文件 64 MiB、打开文件 256 和 core 0 等继承的逐进程 rlimit，以及 `RLIMIT_NPROC=64`。Linux 按 real UID 统计 `RLIMIT_NPROC` 的进程/线程数；它不是沙箱进程树的聚合预算。上述 rlimit 也不替代 CPU/内存的 cgroup 配额。

109-case detector 开发运行仍为 79 TP、5 FN、0 FP、24 TN、1 个 benign unknown；无冻结摘要，检测门禁未通过。真实模型请求、真人批准、匹配 tokenizer、完整生产隔离、法律复核和官方提交回执仍缺证；G0—G5 继续开放，2026-10-22 仍是用户指定项目目标。归档、解包、Markdown 链接和成员摘要/权限的生成校验结果保存在本目录。
