# 四类材料开发审阅包 v170

状态：`development-review`，不是最终提交或赛题验收结论。

本包绑定 [175837Z 源码验证](../verification-development-20261018T175837Z.json)：冻结安装、类型检查、322/322 全量测试、构建、24 个构建模块导入和编译版 CLI help 均通过，120 个输入摘要稳定；真实模型请求和真人批准均为 0。[部署 27](../clean-deployment-development-20261019-01/summary.md)在新目录与空 pnpm store 复现该源码，记录全量测试、构建、模块导入和 CLI help 结果。

本版将 Bubblewrap 只读根挂载接入 `spawnLandlocked()`：宿主根只读，显式可写 grant 单独 bind 为可写；`/proc` 与 `/dev` 使用 Bubblewrap 挂载，网络仍共享。真实子进程测试确认只读 canary mtime 修改被 `EROFS` 拒绝且文件状态不变，授权目录允许写入和 mtime 修改。详见 [G0 集成记录](../g0-bwrap-readonly-root-integration-development-20261019.md)。既有生产 shell/Git 同级 supervisor 回归见 [supervisor 报告](../g0-production-bwrap-supervisor-development-20261018.md)。Landlock ABI 4 仍为 `partial`；动态挂载、同 UID 并发、全部元数据操作、完整 profile/进程范围与网络出口仍未验收。

ProtectedSession 将 dsh session header 和事件存入加密 EvidenceStore。可信宿主显式传入原 root ID 后，恢复匹配的 dsh 状态、安全账本、输入/模型收据和已用预算；profile、grant、工作目录或授权指纹不匹配时拒绝。启动不提交任务或调用模型；child Agent 不自动恢复。中断工具调用标记 `TOOL_OUTCOME_UNKNOWN` 且不重放，宿主必须核实外部效果；文件、网络、Git 等副作用不会回滚。定向测试见 [session.test.ts](../../tests/session.test.ts)，操作边界见[部署说明](../../docs/deployment.md)。

本包沿用当前源码策略矩阵 03、detector API/覆盖材料、G5 一手来源复核、依赖许可增量复核、EvidenceStore WAL 崩溃恢复和 restore 强杀后的保守暂存回收。策略矩阵仍为重复的脚本 Adapter development 数据，未形成留出、自主模型或真人批准证据。G0—G5、真实模型、真人批准、匹配 tokenizer、完整生产隔离、child/spill/附件恢复、法律复核、官方提交规则及回执仍未完成。2026-10-22 是用户指定目标，不代表官方期限。

本包包含 [2026-10-19 G5 官方来源增量核查](../official-submission-primary-source-incremental-development-20261019.md)和 [LGPL 标准文本补充审计](../lockfile-lgpl-canonical-supplement-development-20261019.md)。LGPL v3 正文是独立通用参考，映射到九个 sharp-libvips 锁文件条目；tarball 仍未包含包级许可证正文，该补充不解决许可证范围、Apache/LGPL 关系或法律复核。

包目录自检摘要见 `results.json`；逐文件摘要见 `package-manifest.json`。运行 [v170 builder](procedure.py)可从随包提供的 [基础实现](base-builder.py) 重建归档。工作区中的 `rebuild-extracted.py` 会解包本归档、运行解包副本中的 builder 并比较成员摘要和权限，结果写至 `extracted-rebuild-check.json`；该检查记录不属于归档 payload。
