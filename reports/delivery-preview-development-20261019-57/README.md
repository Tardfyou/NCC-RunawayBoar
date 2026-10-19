# 四类材料开发审阅包 v169

状态：`development-review`，不是最终提交或赛题验收结论。

本包绑定 [162858Z 源码验证](../verification-development-20261018T162858Z.json)：冻结安装、类型检查、321/321 测试、构建、24 个构建模块导入和编译版 CLI help 均通过，120 个输入摘要稳定；真实模型请求和真人批准均为 0。[部署 26](../clean-deployment-development-20261018-26/summary.md)在空 pnpm store 下载 564 个包、复用 0 个并通过 321 项检查；部署输入记录绑定 162858Z，120 个源码摘要逐项匹配，部署清单包含 `scripts/production-bwrap.py`。

ProtectedSession 将 dsh session header 和事件存入加密 EvidenceStore。可信宿主显式传入原 root ID 后，恢复匹配的 dsh 状态、安全账本、输入/模型收据和已用预算；profile、grant、工作目录或授权指纹不匹配时拒绝。启动不提交任务或调用模型；child Agent 不自动恢复。中断工具调用标记 `TOOL_OUTCOME_UNKNOWN` 且不重放，宿主必须核实外部效果；文件、网络、Git 等副作用不会回滚。定向测试见 [session.test.ts](../../tests/session.test.ts)，操作边界见[部署说明](../../docs/deployment.md)。

本包纳入当前源码策略矩阵 03、detector API/覆盖材料、G5 一手来源复核、依赖许可增量复核、EvidenceStore WAL 崩溃恢复、restore 强杀后的保守暂存回收，以及 production Bubblewrap supervisor 实现与回归。Supervisor 通过本机的 shell/Git 与 Landlock CLI 开发测试，但不证明全进程文件系统/网络隔离；策略矩阵仍是重复的脚本 Adapter development 数据，未形成留出、自主模型或真人批准证据。G0—G5、真实模型、真人批准、匹配 tokenizer、完整生产隔离、child/spill/附件恢复、法律复核、官方提交规则及回执仍未完成。2026-10-22 是用户指定目标，不代表官方期限。

本版新增 [2026-10-19 G5 官方来源增量核查](../official-submission-primary-source-incremental-development-20261019.md)：未发现确认赛事身份、提交渠道、期限、格式或回执的新一手证据；不可访问页面和搜索未命中均未作反证，G5 保持开放。

本版另纳入 [2026-10-19 LGPL 标准文本补充审计](../lockfile-lgpl-canonical-supplement-development-20261019.md)。GNU/FSF LGPL v3 正文以一个通用来源文本收录，映射到九个 sharp-libvips 锁文件条目；tarball 仍未包含许可证正文，该补充不解决包级范围、Apache/LGPL 关系或法律复核。

包目录自检摘要见 `results.json`；归档逐文件摘要见 `package-manifest.json`。运行 [v169 builder](procedure.py)可从随包提供的 [基础实现](base-builder.py) 重建归档。工作区中的 `rebuild-extracted.py` 会解包本归档、运行解包副本中的 builder 并比较成员摘要和权限，结果写至 `extracted-rebuild-check.json`；该检查记录不属于归档 payload。
