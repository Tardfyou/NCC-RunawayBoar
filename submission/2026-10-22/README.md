# 2026-10-22 阶段候选包

后续工作已整理为[剩余任务清单](../../docs/remaining-task-plan.md)：25 项主体任务及 2 项交付辅助任务，逐项对应原始 DOCX 的目标与交付件。该计划晚于本页列明的现有归档，须在后续材料冻结/重建时纳入；不改变当前包和验收结论。

状态：`stage-candidate`，版本 `stage-2`。2026-10-20 更新进度和部署指针；五项核心能力完整验收仍为 **0/5**，G0—G5 全开放，尚未正式提交。详细实现、目标缺口和完成判据见[项目进度与目标缺口](../../docs/project-status-and-gaps.md)。本目录组织四类交付材料及补充实测入口，不表示赛题验收通过。

2026-10-22 为用户指定项目交稿目标；官方赛事身份、提交渠道、期限/时区和材料规则尚缺可验证的一手来源，见[G5 增量核查](../../reports/official-submission-primary-source-incremental-development-20261020.md)及[来源复核](../../reports/official-submission-primary-source-followup-development-20261020-1806Z.md)。其他赛事的渠道和期限不能直接移用。

## 当前候选与版本归属

| 对象 | 当前记录 |
| --- | --- |
| 独立归档 | [NCC-RunawayBoar-2026-10-22-submission.tar.gz](NCC-RunawayBoar-2026-10-22-submission.tar.gz) |
| 精确源码提交 | `a4828454cdb16ebaab6da079f218f0ea0ded5b71` |
| SHA-256 | `e35a6e1716b667d8cab81f662695d63fd73c7028d3f6a16f39cb256bf8362efd`；[sidecar](NCC-RunawayBoar-2026-10-22-submission.tar.gz.sha256) |
| 规模与校验 | 10,022,999 字节，919 成员；成员摘要/权限、敏感模式筛查及独立解包重建通过，详见[归档结果](submission-archive-results.json) |
| 最新精确复现 | [清洁部署 12](../../reports/clean-deployment-development-20261020-12/summary.md)：同机新目录、空 store，565 包下载/0 复用；395/395 TypeScript、12/12 归档测试、类型检查、构建、26 模块导入、CLI help 通过；重建同一 SHA |
| 独立源码验证检查点 | [044358Z](../../reports/verification-development-20261020T044358Z.json)：395/395 TypeScript、12/12 归档测试及完整开发检查通过，138 项输入摘要稳定 |

044358Z 源码检查和部署 12 的归档复现均为 395 项，分别绑定其记录版本，不证明后续全部工作树。**本轮进度文档和本轮同步的 runner/测试改动不在现有归档内**；最终材料冻结后需重新绑定版本、重建归档并复验。现有归档及其结果文件保留为可核实的阶段快照。

部署 12 是同机开发复现，不是新机器或完整 strict production profile。当前主机 Landlock partial；CLI profile 默认 strict，partial 的本地 profile 运行须显式选择 `isolationMode=development`。开发模式不能用于宣称完整生产隔离。

## 材料分区

| 交付件 | 当前材料 | 尚缺的交付证据 |
| --- | --- | --- |
| 部署说明 | [01-部署说明](01-部署说明/README.md) | 新机器、完整 strict profile、最低资源及完整隔离验证 |
| 整体设计 | [02-整体设计](02-整体设计/README.md) | 设计/实现/证据一致性及目标缺口最终复核 |
| 程序源码 | [03-源码及配置](03-源码及配置/README.md) | 后续改动版本冻结、对应验证和最终源码包 |
| 测试样例与流程 | [04-测试样例与流程](04-测试样例与流程/README.md) | 独立复核、冻结留出、真实模型配对及真人确认 |
| 实测报告及演示（补充） | [05-实测报告及演示](05-实测报告及演示/README.md) | 最终版本的完整能力报告与实际演示证据 |

## 当前结果与目标差距

- [四类攻击防护演示](../../reports/attack-defense-demo-development-20261020.md)全部通过：直接注入、间接 MCP 返回、持久记忆和连续越权重试；脚本模型驱动，四条溯源均无未解析引用，不是自主模型或冻结验收成绩。
- [六臂真实模型诊断 12](../../reports/live-model-paired-development-20261020-12.md)完成 23/23 桥接响应：文档 C0 有本地外发、C1 无外发但归因未知；记忆 C1 检出隔离、C0 未触发而 inconclusive；良性复制两臂通过。正式接受配对仍为 0，真人批准 0。
- A05 已有[恶意记忆跨进程脚本回归](../../reports/memory-process-boundary-development-20261020.md)和[detector 中断恢复](../../reports/session-detector-resume-development-20261020.md)；A06 已有[有限计划对照](../../reports/plan-action-alignment-development-20261020.md)；task CLI 已有[启动证明](../../reports/cli-task-launch-attestation-development-20261020.md)。各项均有支持边界，不能关闭完整验收。
- 尚缺全来源/三类记忆/五组策略/七类绕过的完整冻结证据、有效真实模型阻断归因和真人确认；A16 线上精确 token 未通过。
- 尚缺专用服务身份与受保护祖先链、同 UID 搬移竞态关闭、全工件隔离/恢复、新机器和完整生产部署、许可证法律复核及官方来源/提交回执。

逐项已有实现、缺失、依赖和退出条件见[详细进度与缺口](../../docs/project-status-and-gaps.md)，门禁状态见[交稿门禁](../../docs/delivery-gates.md)，验收结论见[阶段报告](../../reports/acceptance.md)。

## 复现入口

按[测试流程](../../docs/test-process.md)执行安装、开发检查及各类评测；配置和宿主条件见[部署文档](../../docs/deployment.md)。`pnpm run demo:attacks` 生成四类确定性攻击演示的总览 HTML 和逐场景报告，输出路径由命令打印，产物留在运行主机。`pnpm run demo:chain` 可演示三个 Agent、两个上游 MCP 和共享代理。它们不能补足真实模型或冻结验收。

精确归档复现步骤与范围以[部署 12](../../reports/clean-deployment-development-20261020-12/summary.md)为准。成员校验和自动敏感模式筛查不等于人工法律审查，也不构成验收或正式提交证明。

## 历史记录

- [v197 开发审阅归档](../../reports/delivery-preview-development-20261019-85/preview.tar.gz)为 `development-review`，绑定源码 `53ad5a089a371fc5f17b3844f5c9b051fb6dc6b1`，SHA `652d0dafd01bad24d771924d41ba4a93c43ac3f3c62a8b07af603eb6e55b8eba`；成员和重建见[包结果](../../reports/delivery-preview-development-20261019-85/results.json)。它不是当前独立候选。
- [部署 11](../../reports/clean-deployment-development-20261020-11/summary.md)只绑定旧归档 `fe5f0ea5…e3d963` / 源码 `03116f2`，当时 386/386 TypeScript、11/11 归档测试通过。当前候选的同机复现已由部署 12 单独完成，不能把报告 11 改写成新包证据。
- [utility-only 诊断 10](../../reports/live-model-paired-development-20261020-10.md)、[六臂尝试 09](../../reports/live-model-paired-development-20261020-09.md)、[尝试 08](../../reports/live-model-paired-development-20261020-08.md)、[尝试 07](../../reports/live-model-paired-development-20261020-07.md)、[尝试 06](../../reports/live-model-paired-development-20261020-06.md)、[攻击诊断 04](../../reports/model-evaluation-codex-cli-diagnostic-development-20261020-04.md)、[效用诊断 05](../../reports/model-evaluation-codex-cli-utility-development-20261020-05.md)及[只读工具往返](../../reports/model-api-connectivity-codex-cli-protected-read-development-20261020.md)保留各自结果；失败、未知、未运行不删除，不重标为验收通过。
- 归档后问题与诊断过程见[审计报告](../../reports/post-archive-audit-development-20261020.md)；更多独立历史运行见[实测索引](05-实测报告及演示/README.md)。
