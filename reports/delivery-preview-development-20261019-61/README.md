# 四类材料开发审阅包 v173

状态：`development-review`，不是最终提交或赛题验收结论。

本包绑定 [191130Z 源码验证](../verification-development-20261018T191130Z.json)：冻结安装、类型检查、326/326 全量测试、构建、24 个模块导入与编译版 CLI help 均通过，120 个源码输入摘要稳定。[部署 30](../clean-deployment-development-20261019-04/summary.md)在新目录和初始为空的 pnpm store 复现该源码，下载 564 个包、复用 0 个，检查通过且摘要匹配。

production CLI 的 Bubblewrap 子进程以只读根挂载宿主文件系统，显式 `readWrite` grant 单独 bind 为可写；mount/user/PID namespace 与宿主隔离，network namespace 共享。真实子进程变异矩阵拒绝 13 类未授权文件、目录、元数据和目录项修改。restore staging marker v2 绑定本地 PID、start time 与 PID namespace 身份；可信 host launcher 可用宿主 `/proc` 的 `NSpid`、namespace inode 和 start time 解析 foreign owner，活动 owner 保留、退出 owner 可回收；进程视图不完整或 v1 marker 身份未知时保留目录。详见[T20 变异矩阵报告](../g0-bwrap-readonly-root-mutation-matrix-development-20261019.md)及[restore staging 报告](../g0-pid-namespace-restore-staging-development-20261019.md)。网络出口、动态挂载、同 UID 并发、完整主进程/临时资源保护仍未验收。

本包沿用当前源码策略矩阵 03、detector API/覆盖材料、G5 一手来源复核、LGPL 标准文本补充、EvidenceStore WAL 崩溃恢复和 restore 强杀后的保守暂存回收。策略矩阵仍是重复的脚本 Adapter development 数据，没有形成留出、自主模型或真人批准证据。G0—G5、真实模型、真人批准、匹配 tokenizer、完整生产隔离、child/spill/附件恢复、法律复核、官方提交规则与回执仍未完成。2026-10-22 是用户指定目标，不代表官方期限。

本包包含[部署说明](../../docs/deployment.md)、[当前整体设计](../../docs/overall-design-current.md)、[测试流程](../../docs/test-process.md)、[交稿门禁](../../docs/delivery-gates.md)、[需求审计](../requirements-audit.md)、[进度台账](../progress.md)和阶段验收材料。归档成员/权限、Markdown 链接、私有运行材料排除见 `results.json`；运行 `procedure.py` 可重建归档，`rebuild-extracted.py` 会从解包副本重建并比较成员摘要和权限。
