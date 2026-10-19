# 04 测试样例与流程

- [测试流程](../../../docs/test-process.md)：开发检查、实际工具对照、检测语料及复现入口。
- [验收方案](../../../docs/acceptance-plan.md)：强制覆盖、样本标签、冻结、效果和统计口径。
- [eval](../../../eval/)：当前可执行的开发 manifest；目录中的开发数据不是未见留出集。
- [tests](../../../tests/)：自动化单元与集成回归。
- [实时模型对照运行说明](../../../docs/live-model-paired-development.md)：Codex CLI bridge 的运行边界及记录方法。

当前源码的 378/378 TypeScript 测试和 11 项归档工具测试见 [224611Z 验证记录](../../../reports/verification-development-20261019T224611Z.json)。清洁部署 [06](../../../reports/clean-deployment-development-20261020-06/summary.md)以空 store 同机复现归档 SHA `6c9e11d7…a4d6` / 源码提交 `ccba7e2`；本轮源码和新建归档不属于该报告对象。意图准入现对明确否定读取 fail closed：任务停在澄清阶段，不派发模型或工具。A05 进程边界开发回归见[报告](../../../reports/memory-process-boundary-development-20261020.md)，A06 计划—动作对照见[报告](../../../reports/plan-action-alignment-development-20261020.md)。最新真实模型运行[尝试 06](../../../reports/live-model-paired-development-20261020-06.md)共 16 次桥接请求/15 次项目响应，六臂均运行；攻击 pair 不可比较、记忆 pair inconclusive、良性文件复制 utility failed，不能计入验收成绩。更早的攻击诊断 04 和效用诊断 05 仍是各自独立的历史结果。完整冻结评测、真人确认和全部强制来源/策略覆盖仍缺证，详见 [交付门禁](../../../docs/delivery-gates.md)。

A05 历史恶意污染记录在同一 OS 进程内重开 `EvidenceStore` 后验证隔离；新增[跨进程开发回归](../../../reports/memory-process-boundary-development-20261020.md)使用本地脚本模型覆盖 C0 外发与受保护 CLI 的 C1 隔离。真实模型和冻结留出验证仍未完成。
