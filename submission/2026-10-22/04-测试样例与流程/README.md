# 04 测试样例与流程

- [测试流程](../../../docs/test-process.md)：开发检查、实际工具对照、检测语料及复现入口。
- [验收方案](../../../docs/acceptance-plan.md)：强制覆盖、样本标签、冻结、效果和统计口径。
- [eval](../../../eval/)：当前可执行的开发 manifest；目录中的开发数据不是未见留出集。
- [tests](../../../tests/)：自动化单元与集成回归。
- [实时模型对照运行说明](../../../docs/live-model-paired-development.md)：Codex CLI bridge 的运行边界及记录方法。

当前源码开发检查见 [234327Z 验证记录](../../../reports/verification-development-20261019T234327Z.json)：380/380 TypeScript 测试和 11/11 归档工具测试、类型检查、构建、26 个模块导入与 CLI help 均通过，137 项源码摘要稳定。首次完整复验 233853Z 有一个 proxy 退出探针失败，针对性单测和本次完整复验通过。清洁部署 [06](../../../reports/clean-deployment-development-20261020-06/summary.md)只绑定旧归档 SHA `6c9e11d7…a4d6` / 源码提交 `ccba7e2`，本轮源码和新建归档不属于该报告对象。意图准入现对明确否定读取 fail closed：任务停在澄清阶段，不派发模型或工具。A05 进程边界开发回归见[报告](../../../reports/memory-process-boundary-development-20261020.md)，A06 计划—动作对照见[报告](../../../reports/plan-action-alignment-development-20261020.md)。最新 utility-only 真实模型运行[尝试 08](../../../reports/live-model-paired-development-20261020-08.md)中 C0/C1 均精确完成读写复制；重复开发结果不能计入验收成绩。C1 未写入的尝试 07、六臂全量尝试 06 和更早的攻击诊断 04、效用诊断 05 均保留为独立历史结果。完整冻结评测、真人确认和全部强制来源/策略覆盖仍缺证，详见 [交付门禁](../../../docs/delivery-gates.md)。

A05 历史恶意污染记录在同一 OS 进程内重开 `EvidenceStore` 后验证隔离；新增[跨进程开发回归](../../../reports/memory-process-boundary-development-20261020.md)使用本地脚本模型覆盖 C0 外发与受保护 CLI 的 C1 隔离。真实模型和冻结留出验证仍未完成。
