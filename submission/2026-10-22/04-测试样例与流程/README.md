# 04 测试样例与流程

- [测试流程](../../../docs/test-process.md)：开发检查、实际工具对照、检测语料及复现入口。
- [验收方案](../../../docs/acceptance-plan.md)：强制覆盖、样本标签、冻结、效果和统计口径。
- [eval](../../../eval/)：当前可执行的开发 manifest；目录中的开发数据不是未见留出集。
- [tests](../../../tests/)：自动化单元与集成回归。
- [实时模型对照运行说明](../../../docs/live-model-paired-development.md)：Codex CLI bridge 的运行边界及记录方法。

当前源码开发检查见 [042205Z 验证记录](../../../reports/verification-development-20261020T042205Z.json)：393/393 TypeScript 测试和 11/11 归档工具测试、类型检查、构建、26 个模块导入与 CLI help 均通过，138 项源码摘要稳定。四类攻击防护演示由确定性脚本模型驱动，覆盖直接注入、MCP 间接注入、记忆注入和任务完成压力下的连续越权调用，结果见[报告](../../../reports/attack-defense-demo-development-20261020.md)。P0 直连 CLI 与伪造 handoff 启动拒绝回归见[报告](../../../reports/cli-task-launch-attestation-development-20261020.md)。完整赛题验收仍为 0/5，G0—G5 未关闭。

清洁部署 [11](../../../reports/clean-deployment-development-20261020-11/summary.md)绑定旧归档 SHA `fe5f0ea54d3b3ba7a3ca37aa1780a1e73e49454e34586c79164c42e8c3e3d963` / 源码提交 `03116f2d73c05c5544dd2e54668abf2accc96a3`；本轮新归档不属于该报告对象。意图准入对明确否定读取仍 fail closed：任务停在澄清阶段，不派发模型或工具。A05 进程边界回归和 A06 计划—动作对照见[报告](../../../reports/memory-process-boundary-development-20261020.md)及[报告](../../../reports/plan-action-alignment-development-20261020.md)。

Codex CLI [六臂尝试 12](../../../reports/live-model-paired-development-20261020-12.md)中，文档攻击 C0 发生本地外发、C1 无外发但归因未知；记忆 C1 扫描为 positive 并隔离，但 C0 未触发外发，pair inconclusive。良性复制通过，不构成冻结验收。尝试 11、C1 未写入的尝试 07、六臂尝试 06/09 和更早诊断保留为独立历史结果。冻结评测、真人确认和强制来源/策略覆盖仍缺证，详见[交付门禁](../../../docs/delivery-gates.md)。
