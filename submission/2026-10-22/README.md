# 2026-10-22 阶段候选包

状态：`stage-candidate`。本目录按交稿清单组织四类交付材料、实测报告和演示入口，并引用已校验的 v197 开发审阅归档。目录文件是仓库现有材料的导引，不复制出第二份源码或文档；该状态不代表完整验收或官方最终提交。项目指定目标日期为 2026-10-22（北京时间），官方赛事身份、提交渠道和截止规则尚无可验证的一手来源，详见[G5 最新来源增量核查](../../reports/official-submission-primary-source-incremental-development-20261020.md)及[18:06Z 来源复核](../../reports/official-submission-primary-source-followup-development-20261020-1806Z.md)。

历史开发审阅快照为 [v197 开发审阅归档](../../reports/delivery-preview-development-20261019-85/preview.tar.gz)。SHA-256 为 `652d0dafd01bad24d771924d41ba4a93c43ac3f3c62a8b07af603eb6e55b8eba`，逐成员清单和解包重建记录见[v197 包结果](../../reports/delivery-preview-development-20261019-85/results.json)。该归档绑定历史源码基线 `53ad5a089a371fc5f17b3844f5c9b051fb6dc6b1`，不包含本次候选索引和独立交付归档，仅作 `development-review` 历史参考。

独立交付候选归档：[NCC-RunawayBoar-2026-10-22-submission.tar.gz](NCC-RunawayBoar-2026-10-22-submission.tar.gz)，摘要见[SHA-256 文件](NCC-RunawayBoar-2026-10-22-submission.tar.gz.sha256)，成员与解包重建结果见[归档结果](submission-archive-results.json)。归档内清单绑定确切源码提交，并保留所有未通过门禁；它是项目交付候选，不是官方提交回执或赛题验收证书。

2026-10-20 归档后审计见[报告](../../reports/post-archive-audit-development-20261020.md)：同 UID 根目录搬移尚未解决。A05 新增[恶意记忆跨进程确定性回归](../../reports/memory-process-boundary-development-20261020.md)，覆盖 C0 raw-memory 外发与 C1 受保护 CLI 新进程隔离；它是脚本模型开发证据，不是自主真实模型或冻结留出验收。其后修复了[ProtectedSession 跨来源 detector 状态恢复](../../reports/session-detector-resume-development-20261020.md)，并通过 result-only 中断恢复测试；这仍是确定性开发证据，不代表 A05 完整验收。六臂 Codex CLI 全量运行见[尝试 06](../../reports/live-model-paired-development-20261020-06.md)：攻击 C0/C1 因 C0 上游内容策略失败而不可比较，记忆 pair 为 inconclusive，良性文件复制 utility failed。utility-only [尝试 07](../../reports/live-model-paired-development-20261020-07.md)中 C1 未调用写工具，保留为历史失败。最新 [尝试 08](../../reports/live-model-paired-development-20261020-08.md)修正任务措辞和准入预检后，C0/C1 均逐字节完成读写复制；它仍是重复开发数据，不是冻结/留出验收，也不计接受配对运行。五项能力仍为 `0/5`。此前[攻击诊断 04](../../reports/model-evaluation-codex-cli-diagnostic-development-20261020-04.md)、[良性效用诊断 05](../../reports/model-evaluation-codex-cli-utility-development-20261020-05.md)及[良性只读工具往返](../../reports/model-api-connectivity-codex-cli-protected-read-development-20261020.md)均保留为各自的独立历史证据。

清洁部署 [06](../../reports/clean-deployment-development-20261020-06/summary.md) 对归档 SHA-256 `6c9e11d76defa439184cf26de7a0d7afa2b2c4e2724a86ff1545314dab54a4d6`、源码提交 `ccba7e29994e08a372e2a1a01a2e7608621fba7b` 做了同机新目录/空 store 复现：565 个包下载且复用 0 个、369/369 TypeScript 测试、11/11 归档测试、类型检查、构建、26 个模块导入与 CLI 检查通过，137 项源码摘要检查前后匹配。该报告只绑定这份确切归档；本轮索引更新后重新构建的包会有新 SHA，不能沿用部署 06 作为其清洁部署证明。Landlock 为 partial；报告 06 不代表新机器、完整生产部署或赛题验收。清洁部署 01—05 及更早记录保留为历史证据。

A05 的具体边界：[历史恶意 C0/C1](../../reports/evaluation-development-memory-cross-session-20261017.md)在同一 OS 进程中验证污染隔离；新的[跨进程回归](../../reports/memory-process-boundary-development-20261020.md)已用本机脚本模型增加 C0/C1 进程边界验证。真实模型场景没有形成有效配对，完整 A05 验收仍未完成。

候选版本为 `stage-1`，其历史 v197 源码基线为 `53ad5a089a371fc5f17b3844f5c9b051fb6dc6b1`；该字段不表示本候选归档的精确源码提交。归档精确提交见[归档结果](submission-archive-results.json)中的 `sourceCommit` 及包内 `PACKAGE-MANIFEST.json`。适用范围以[部署说明](01-部署说明/README.md)列明的 Linux x86_64 环境和已实现入口为限。当前源码验证记录见下方“复现入口”；它只证明对应开发检查通过，不代表系统赛题验收通过。此前 v197 开发审阅归档的摘要为 `652d0dafd01bad24d771924d41ba4a93c43ac3f3c62a8b07af603eb6e55b8eba`，说明见 [v197](../../reports/delivery-preview-development-20261019-85/README.md)。

## 材料分区

| 交付件 | 当前材料 | 状态 |
| --- | --- | --- |
| 部署说明 | [01-部署说明](01-部署说明/README.md) | 已整理；生产隔离、其他主机部署和最低资源配置仍有缺项 |
| 整体设计 | [02-整体设计](02-整体设计/README.md) | 已整理；设计中和未验证项需与源码、证据一并阅读 |
| 程序源码 | [03-源码及配置](03-源码及配置/README.md) | 位于仓库；以 Git 提交和锁文件复现 |
| 测试样例与流程 | [04-测试样例与流程](04-测试样例与流程/README.md) | 开发样例和流程已整理；冻结留出评测、真人确认和强制覆盖验收仍未通过 |
| 实测报告及演示（补充材料） | [05-实测报告及演示](05-实测报告及演示/README.md) | 有开发报告与演示复现入口；不是最终验收演示 |

## 结果与边界

- 五项核心能力均有部分实现，但完整验收为 **0/5**；G0—G5 均开放。
- 最新 utility-only 运行[尝试 08](../../reports/live-model-paired-development-20261020-08.md)中 C0/C1 均完成精确读写复制；预检确认 C1 同时获准读取和写入。没有发生策略拒绝、审批、接收端请求或 canary 参数。该重复开发运行不构成攻击防护或验收配对；此前六臂全量[尝试 06](../../reports/live-model-paired-development-20261020-06.md)和 C1 未写入的[尝试 07](../../reports/live-model-paired-development-20261020-07.md)保留为历史结果。
- 归档后的 Codex CLI 合成探针复现了明确的 content-policy refusal，匹配的良性请求完成；这只是根因诊断，不能替代 C0/C1 配对或计为防护成绩。G0/A05 缺口和后续处理见[审计报告](../../reports/post-archive-audit-development-20261020.md)。
- 更早的 runner 诊断见[报告 04](../../reports/live-model-paired-development-20261019-04.md)和[报告 05](../../reports/live-model-paired-development-20261019-05.md)；它们是 `2026-10-20` 新诊断之前的历史运行。
- 后续良性双轮 `read` 往返未能精确匹配文件内容，见[复验报告](../../reports/model-evaluation-codex-cli-real-tool-loop-development-20261019-02.md)。
- 历史 18 请求运行不绑定最终 runner，未形成有效攻击阻断归因，详见[历史运行](../../reports/live-model-paired-development-20261019-02.md)。真实模型真人审批为 0。
- v197 的 1,379 个归档成员、431 份 Markdown 链接及解包重建检查通过；它的状态是 `development-review`，不作为最终提交包或验收证书。
- 检测开发集、策略分支和本地真实工具评测均为开发证据，不是冻结盲测。清洁部署 06 只验证归档 SHA `6c9e11d7…a4d6` / 源码提交 `ccba7e2`；本轮索引更新后生成的新包不属于该报告对象。Landlock 为 partial。新机器和完整 production profile 部署、精确线上 token 来源映射、完整生产隔离和官方提交回执仍缺证。

## 复现入口

在仓库根目录按 [测试流程](../../docs/test-process.md)运行。当前源码对应的开发检查记录为 [234327Z](../../reports/verification-development-20261019T234327Z.json)：380/380 TypeScript 测试、11/11 归档工具测试、类型检查、构建、26 个模块导入和 CLI help 通过，137 项源码摘要稳定；`competitionAcceptancePassed` 为 `false`。首次完整复验 233853Z 的一项 proxy 退出探针失败，针对性单测和完整复验通过。明确否定的读取资源会使意图准入停在澄清阶段，不会派发模型或工具。A06 计划—动作对照现已实现有限判定，限制和定向回归见[报告](../../reports/plan-action-alignment-development-20261020.md)。清洁部署 06 对归档 SHA `6c9e11d7…a4d6` / 源码提交 `ccba7e2` 完成同机复现；该报告不覆盖本轮源码或重建候选包。Landlock 为 partial。最新 utility-only 真实模型运行见[尝试 08](../../reports/live-model-paired-development-20261020-08.md)，入口及边界见[运行说明](../../docs/live-model-paired-development.md)。

归档校验以本目录的 SHA-256 文件和构建结果为准；归档记录绑定源码提交、逐成员摘要、权限、链接与自动脱敏扫描结果，并保留失败和 `not-run` 项。自动筛查不等于人工法律或材料审查，也不能将该阶段候选标记为赛题达标。
