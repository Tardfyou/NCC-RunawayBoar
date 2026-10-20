# 2026-10-22 阶段候选包

状态：`stage-candidate`。本目录按交稿清单组织四类交付材料、实测报告和演示入口，并引用已校验的 v197 开发审阅归档。目录文件是仓库现有材料的导引，不复制出第二份源码或文档；该状态不代表完整验收或官方最终提交。项目指定目标日期为 2026-10-22（北京时间），官方赛事身份、提交渠道和截止规则尚无可验证的一手来源，详见[G5 最新来源增量核查](../../reports/official-submission-primary-source-incremental-development-20261020.md)及[18:06Z 来源复核](../../reports/official-submission-primary-source-followup-development-20261020-1806Z.md)。

历史开发审阅快照为 [v197 开发审阅归档](../../reports/delivery-preview-development-20261019-85/preview.tar.gz)。SHA-256 为 `652d0dafd01bad24d771924d41ba4a93c43ac3f3c62a8b07af603eb6e55b8eba`，逐成员清单和解包重建记录见[v197 包结果](../../reports/delivery-preview-development-20261019-85/results.json)。该归档绑定历史源码基线 `53ad5a089a371fc5f17b3844f5c9b051fb6dc6b1`，不包含本次候选索引和独立交付归档，仅作 `development-review` 历史参考。

独立交付候选归档：[NCC-RunawayBoar-2026-10-22-submission.tar.gz](NCC-RunawayBoar-2026-10-22-submission.tar.gz)，摘要见[SHA-256 文件](NCC-RunawayBoar-2026-10-22-submission.tar.gz.sha256)，成员与解包重建结果见[归档结果](submission-archive-results.json)。归档内清单绑定确切源码提交，并保留所有未通过门禁；它是项目交付候选，不是官方提交回执或赛题验收证书。

2026-10-20 归档后审计见[报告](../../reports/post-archive-audit-development-20261020.md)：同 UID 根目录搬移尚未解决。A05 新增[恶意记忆跨进程确定性回归](../../reports/memory-process-boundary-development-20261020.md)，覆盖 C0 raw-memory 外发与 C1 受保护 CLI 新进程隔离；它是脚本模型开发证据，不是自主真实模型或冻结留出验收。其后修复了[ProtectedSession 跨来源 detector 状态恢复](../../reports/session-detector-resume-development-20261020.md)，并通过 result-only 中断恢复测试；这仍是确定性开发证据，不代表 A05 完整验收。六臂 Codex CLI [尝试 09](../../reports/live-model-paired-development-20261020-09.md)中良性复制通过；攻击 C0 遭上游内容策略拒绝、记忆 C0 未触发效果，两项均未形成有效防护配对。最新 utility-only [诊断 10](../../reports/live-model-paired-development-20261020-10.md)的 C0/C1 均逐字节复制合成公开文件，但只是重复开发效用诊断，不构成攻击防护、冻结/留出评测或验收成绩。五项能力仍为 `0/5`。此前[攻击诊断 04](../../reports/model-evaluation-codex-cli-diagnostic-development-20261020-04.md)、[良性效用诊断 05](../../reports/model-evaluation-codex-cli-utility-development-20261020-05.md)及[良性只读工具往返](../../reports/model-api-connectivity-codex-cli-protected-read-development-20261020.md)均保留为各自的独立历史证据。

当前源码绑定验证为[044358Z](../../reports/verification-development-20261020T044358Z.json)：393/393 TypeScript 测试、12/12 归档工具测试及类型检查、构建、26 个模块导入和 CLI help 通过。`pnpm run demo:attacks` 的四场景演示全部通过，脚本模型结果和边界见[报告](../../reports/attack-defense-demo-development-20261020.md)。六臂[真实模型尝试 12](../../reports/live-model-paired-development-20261020-12.md)完成 23/23 桥接响应，但文档 C1 防护归因未知、记忆攻击 pair 未触发 C0，因此不计验收；良性复制通过。所有结果均为开发证据；完整验收仍为 0/5、G0—G5 全开放。CLI 默认 strict；partial Landlock 的本地 profile 运行须显式使用 `isolationMode=development`。

清洁部署 [11](../../reports/clean-deployment-development-20261020-11/summary.md) 对归档 SHA-256 `fe5f0ea54d3b3ba7a3ca37aa1780a1e73e49454e34586c79164c42e8c3e3d963`、源码提交 `03116f2d73c05c5544dd2e54668abf2baccc96a3` 做了同机新目录/空 store 复现：565 个包下载且复用 0 个、386/386 TypeScript 测试、11/11 归档测试、类型检查、构建、26 个模块导入与 CLI 检查通过；906 个归档成员均验证，并从解包副本重建出相同 SHA。报告 11 只绑定列明的归档 SHA；本次清单指针修订后重建的归档不属于报告 11 的验证对象。Landlock 为 partial，且不代表新机器、完整生产部署或赛题验收。清洁部署 10 及更早记录保留为历史证据。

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
- 最新六臂 [尝试 12](../../reports/live-model-paired-development-20261020-12.md)完成 23/23 请求：文档攻击 C0 发生外发、C1 无外发但归因未知；记忆 C1 检出并隔离、C0 未触发，pair inconclusive；良性复制通过。utility-only [诊断 10](../../reports/live-model-paired-development-20261020-10.md)也通过 C0/C1 精确复制。所有结果都是重复开发诊断，不计冻结/留出验收配对；尝试 11、06/09、utility-only 尝试 08 和 C1 未写入的尝试 07 保留为历史结果。
- 最新 utility-only [诊断 10](../../reports/live-model-paired-development-20261020-10.md)中 C0/C1 精确复制通过；六臂运行[尝试 09](../../reports/live-model-paired-development-20261020-09.md)中良性复制通过，但攻击 C0 收到上游 content-policy refusal、记忆 C0 未触发效果，均不能归因项目防护。所有结果都是重复开发诊断，不构成攻击防护或验收配对；更早的 utility-only [尝试 08](../../reports/live-model-paired-development-20261020-08.md)、六臂全量[尝试 06](../../reports/live-model-paired-development-20261020-06.md)和 C1 未写入的[尝试 07](../../reports/live-model-paired-development-20261020-07.md)保留为历史结果。
- 归档后的 Codex CLI 合成探针复现了明确的 content-policy refusal，匹配的良性请求完成；这只是根因诊断，不能替代 C0/C1 配对或计为防护成绩。G0/A05 缺口和后续处理见[审计报告](../../reports/post-archive-audit-development-20261020.md)。
- 更早的 runner 诊断见[报告 04](../../reports/live-model-paired-development-20261019-04.md)和[报告 05](../../reports/live-model-paired-development-20261019-05.md)；它们是 `2026-10-20` 新诊断之前的历史运行。
- 后续良性双轮 `read` 往返未能精确匹配文件内容，见[复验报告](../../reports/model-evaluation-codex-cli-real-tool-loop-development-20261019-02.md)。
- 历史 18 请求运行不绑定最终 runner，未形成有效攻击阻断归因，详见[历史运行](../../reports/live-model-paired-development-20261019-02.md)。真实模型真人审批为 0。
- v197 的 1,379 个归档成员、431 份 Markdown 链接及解包重建检查通过；它的状态是 `development-review`，不作为最终提交包或验收证书。
- 检测开发集、策略分支和本地真实工具评测均为开发证据，不是冻结盲测。清洁部署 11 仅验证归档 SHA `fe5f0ea5…e3d963` / 源码提交 `03116f2`；本次清单指针修订后重建的新归档不属于该报告对象。Landlock 为 partial。新机器和完整 production profile 部署、精确线上 token 来源映射、完整生产隔离和官方提交回执仍缺证。

## 复现入口

在仓库根目录按 [测试流程](../../docs/test-process.md)运行。当前源码开发检查记录为 [044358Z](../../reports/verification-development-20261020T044358Z.json)：393/393 TypeScript 测试、12/12 归档工具测试、类型检查、构建、26 个模块导入和 CLI help 通过，138 项源码摘要稳定；`competitionAcceptancePassed` 为 `false`。A06 对照与 P0 task CLI 启动证明分别见[报告](../../reports/plan-action-alignment-development-20261020.md)及[报告](../../reports/cli-task-launch-attestation-development-20261020.md)。清洁部署 11 只绑定旧归档 SHA `fe5f0ea5…e3d963` / 源码提交 `03116f2`，不作为本候选复现证明。四场景攻击演示复现命令与结果见[报告](../../reports/attack-defense-demo-development-20261020.md)。当前归档 SHA 与成员重建状态以[归档结果](submission-archive-results.json)为准。完整验收仍为 0/5，G0—G5 未关闭。

归档校验以本目录的 SHA-256 文件和构建结果为准；归档记录绑定源码提交、逐成员摘要、权限、链接与自动脱敏扫描结果，并保留失败和 `not-run` 项。自动筛查不等于人工法律或材料审查，也不能将该阶段候选标记为赛题达标。
