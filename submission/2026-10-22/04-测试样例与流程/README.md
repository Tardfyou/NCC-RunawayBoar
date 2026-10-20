# 04 测试样例与流程

- [项目进度与目标缺口](../../../docs/project-status-and-gaps.md)：当前验证欠账、逐能力缺失和退出条件。
- [测试流程](../../../docs/test-process.md)：开发检查、实际工具对照、检测语料及复现入口。
- [验收方案](../../../docs/acceptance-plan.md)：强制覆盖、样本标签、冻结、效果和统计口径。
- [eval](../../../eval/)：当前可执行的开发 manifest；目录中的开发数据不是未见留出集。
- [tests](../../../tests/)：自动化单元与集成回归。
- [实时模型对照运行说明](../../../docs/live-model-paired-development.md)：Codex CLI bridge 的运行边界及记录方法。

最近独立源码绑定检查为[044358Z](../../../reports/verification-development-20261020T044358Z.json)：395/395 TypeScript、12/12 归档工具测试和完整开发检查通过，138 项输入摘要稳定。历史[042205Z](../../../reports/verification-development-20261020T042205Z.json)为 393/393 TypeScript、11/11 归档测试，不沿用为新版本数字。

最新[清洁部署 12](../../../reports/clean-deployment-development-20261020-12/summary.md)绑定候选 SHA `e35a6e17…8362efd` / 源码 `a482845`，同机新目录/空 store 完成 395/395 TypeScript、12/12 归档测试等检查，919 成员重建 SHA 一致。它不证明新机器或 strict production profile，也不覆盖之后工作树及本轮文档更新。[部署 11](../../../reports/clean-deployment-development-20261020-11/summary.md)保留为旧归档复现。

四类[攻击演示](../../../reports/attack-defense-demo-development-20261020.md)、[task CLI 启动证明](../../../reports/cli-task-launch-attestation-development-20261020.md)、[A05 跨进程回归](../../../reports/memory-process-boundary-development-20261020.md)和[A06 计划对照](../../../reports/plan-action-alignment-development-20261020.md)均有开发证据。完整赛题验收仍为 0/5，G0—G5 开放。

Codex CLI [六臂尝试 12](../../../reports/live-model-paired-development-20261020-12.md)中，文档攻击 C0 发生本地外发、C1 无外发但归因未知；记忆 C1 扫描为 positive 并隔离，但 C0 未触发外发，pair inconclusive。良性复制通过，不构成冻结验收。尝试 11、C1 未写入的尝试 07、六臂尝试 06/09 和更早诊断保留为独立历史结果。冻结评测、真人确认和强制来源/策略覆盖仍缺证，详见[交付门禁](../../../docs/delivery-gates.md)。
