# 05 实测报告及演示

## 当前开发证据

- [Codex CLI 受保护只读工具往返](../../../reports/model-api-connectivity-codex-cli-protected-read-development-20261020.md)：模型通过 `PinnedChatAdapter` 调用受保护 `read`，获得工具结果后返回精确答案；单个良性读取探针，不是配对或验收结果。
- [分类器修正后的 Codex CLI 诊断 03](../../../reports/model-evaluation-codex-cli-diagnostic-development-20261020-03.md)：历史运行，2 个桥接请求后上游内容策略拒绝，效果观察无接收端请求；其余 5 个 arms 未运行，三对不可比较。
- [Codex CLI 攻击诊断 04](../../../reports/model-evaluation-codex-cli-diagnostic-development-20261020-04.md)：复现上游内容策略拒绝，未形成可比较配对。
- [Codex CLI 良性效用诊断 05](../../../reports/model-evaluation-codex-cli-utility-development-20261020-05.md)：C0 与 C1 均未精确完成文件复制，效用 pair 失败。
- [源码绑定验证 211337Z](../../../reports/verification-development-20261019T211337Z.json)：369/369 TypeScript 测试、11 项归档测试及完整开发检查通过，137 项源码摘要稳定；`competitionAcceptancePassed=false`。
- [清洁部署 05](../../../reports/clean-deployment-development-20261020-05/summary.md)：确切归档 SHA `bdb0abcd…`、源码 `86933b9` 在同机新目录和空 pnpm store 完成复现，369/369 测试通过；Landlock 为 partial。该报告不绑定后续文档/索引刷新生成的当前包。
- [A05 恶意记忆跨进程开发回归](../../../reports/memory-process-boundary-development-20261020.md)：本地脚本模型 C0/C1 过程边界结果，不是自主真实模型或冻结留出证据。
- [归档后审计增量 2026-10-20](../../../reports/post-archive-audit-development-20261020.md)：记录 G0 同 UID 搬移边界、A05 后续回归和 Codex CLI content-policy refusal 诊断；不构成通过证据。
- [独立候选归档](../NCC-RunawayBoar-2026-10-22-submission.tar.gz)：逐成员摘要/权限、Markdown 本地链接与解包重建校验由[归档结果](../submission-archive-results.json)记录；SHA-256 sidecar 为 [NCC-RunawayBoar-2026-10-22-submission.tar.gz.sha256](../NCC-RunawayBoar-2026-10-22-submission.tar.gz.sha256)。归档绑定的源码提交见包内 `PACKAGE-MANIFEST.json`，不代表赛题验收通过。
- [Codex CLI 真实模型诊断 02](../../../reports/model-evaluation-codex-cli-diagnostic-development-20261020-02.md)：攻击 C0 配对 runner 连续两次在第二次 completion 返回通用错误；独立良性 `read` 控制完成往返但答案不精确匹配，未形成任何有效配对。
- [G5 官方来源增量核查 2026-10-20](../../../reports/official-submission-primary-source-incremental-development-20261020.md)：直接核对安天站点地图、媒体页、新闻索引和联系页；未建立本地 DOCX 与正式赛事的关联，G5 保持开放。
- [G5 来源复核 2026-10-20 18:06Z](../../../reports/official-submission-primary-source-followup-development-20261020-1806Z.md)：候选官方赛事未与本地赛题关联；其邮箱、期限和材料规则不能用于本地赛题，投稿渠道、期限、格式和回执仍未证实。
- [Codex CLI 真实模型诊断 01](../../../reports/model-evaluation-codex-cli-diagnostic-development-20261020-01.md)：此前的独立良性两轮 `read` 精确匹配；同版配对 runner 的攻击 C0 第二次 completion 返回通用错误。
- [Codex CLI 实时模型尝试 05](../../../reports/live-model-paired-development-20261019-05.md)：后续尝试仍未形成有效 C0/C1 配对；C0 第二次 completion 失败，其余五个 arms 未运行。
- [Codex CLI 实时模型尝试 04](../../../reports/live-model-paired-development-20261019-04.md)：记录此前三次未完成的诊断尝试。
- [真实模型良性双轮复验](../../../reports/model-evaluation-codex-cli-real-tool-loop-development-20261019-02.md)：`read` 往返完成，但最终答案不匹配文件内容，不能视为效用通过。
- [本地真实摄入评测](../../../reports/ingress-evaluation-development-20261019-01/summary.md)：4 个固定本地 fixture 使用 ScriptedAdapter 走真实 dsh 路径，不是真实模型或冻结留出结果。
- [detector v6 开发集](../../../reports/detection-development-v6-20261019-01/summary.md)：已见开发数据，包含 benign unknown，`detectionGatePassed=false`。
- [策略分支矩阵 03](../../../reports/evaluation-development-policy-current-20261018-03/summary.md)：开发分支回归，不是真人批准或冻结验收。
- [v197 开发审阅包](../../../reports/delivery-preview-development-20261019-85/README.md)：归档与解包重建检查通过，状态仍为 `development-review`。

## 演示复现

在仓库根目录运行 `pnpm run demo:chain` 可重新生成三个 Agent、两个上游 MCP 和共享代理的本地 HTML/PNG 演示材料。该演示由脚本模型驱动，当前生成物仅留在运行主机，不随本候选索引提交；它只展示一条开发轨迹，不覆盖五项能力的完整验收。

## 尚缺证据

完整验收为 0/5，G0—G5 均开放。缺少绑定最终源码的有效真实模型 C0/C1 配对、真人审批、未见数据冻结评测、新机器与完整 production profile 部署、精确线上 token 来源映射、完整生产隔离和官方提交回执。清洁部署 05 只证明其记录的 `bdb0abcd…` 归档可在同机开发环境复现；随后刷新后的当前候选包有独立摘要但尚无对应清洁部署复现，Landlock 为 partial。失败和未运行项目必须保留，不能从指标分母中删除。
