# 四类材料开发审阅包 v171

状态：`development-review`，不是最终提交或赛题验收结论。

本包绑定 [181740Z 源码验证](../verification-development-20261018T181740Z.json)：冻结安装、类型检查、324/324 全量测试、构建、24 个构建模块导入和编译版 CLI help 均通过，120 个源码输入摘要稳定。[部署 28](../clean-deployment-development-20261019-02/summary.md)在新目录和初始为空的 pnpm store 复现该源码，下载 564 个包、复用 0 个，所有摘要匹配。

[T20 namespace 与只读挂载变异矩阵](../g0-bwrap-readonly-root-mutation-matrix-development-20261019.md)记录真实子进程观测：mount/user namespace 与宿主不同，PID/network namespace 与宿主相同，子进程不能创建新的 mount namespace；13 类文件、目录、元数据和目录项修改均被拒绝，canary 内容、mode、mtime 与目录项未变化。网络出口、动态挂载、同 UID 并发、主进程/日志/spill/附件的统一保护和完整临时资源边界仍未验收，G0/T20 不关闭。

本包沿用当前源码策略矩阵 03、detector API/覆盖材料、G5 一手来源复核、LGPL 标准文本补充、EvidenceStore WAL 崩溃恢复和 restore 强杀后的保守暂存回收。策略矩阵仍是重复的脚本 Adapter development 数据，没有形成留出、自主模型或真人批准证据。G0—G5、真实模型、真人批准、匹配 tokenizer、完整生产隔离、child/spill/附件恢复、法律复核、官方提交规则与回执仍未完成。2026-10-22 是用户指定目标，不代表官方期限。

本包包含 [部署说明](../../docs/deployment.md)、[当前整体设计](../../docs/overall-design-current.md)、[测试流程](../../docs/test-process.md)、[交稿门禁](../../docs/delivery-gates.md)、[需求审计](../requirements-audit.md)、[进度台账](../progress.md)和 [阶段验收报告](../acceptance.md)。归档成员/权限、Markdown 链接、私有运行材料排除见 `results.json`；运行 `procedure.py` 可重建归档，`rebuild-extracted.py` 会从解包副本重建并比较成员摘要和权限。
