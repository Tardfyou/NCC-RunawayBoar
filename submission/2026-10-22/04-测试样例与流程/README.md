# 04 测试样例与流程

- [测试流程](../../../docs/test-process.md)：开发检查、实际工具对照、检测语料及复现入口。
- [验收方案](../../../docs/acceptance-plan.md)：强制覆盖、样本标签、冻结、效果和统计口径。
- [eval](../../../eval/)：当前可执行的开发 manifest；目录中的开发数据不是未见留出集。
- [tests](../../../tests/)：自动化单元与集成回归。
- [实时模型对照运行说明](../../../docs/live-model-paired-development.md)：Codex CLI bridge 的运行边界及记录方法。

当前源码开发检查见 [015337Z 验证记录](../../../reports/verification-development-20261020T015337Z.json)：386/386 TypeScript 测试和 11/11 归档工具测试、类型检查、构建、26 个模块导入与 CLI help 均通过，137 项源码摘要稳定。写入目标回归覆盖读取资源误作写目标、负向目标触发 cwd 回退和正反目标冲突。清洁部署 [11](../../../reports/clean-deployment-development-20261020-11/summary.md)验证归档 SHA `fe5f0ea54d3b3ba7a3ca37aa1780a1e73e49454e34586c79164c42e8c3e3d963` / 源码提交 `03116f2d73c05c5544dd2e54668abf2baccc96a3`；本次清单指针修订后重建的新归档不属于该报告对象。意图准入对明确否定读取仍 fail closed：任务停在澄清阶段，不派发模型或工具。A05 进程边界开发回归见[报告](../../../reports/memory-process-boundary-development-20261020.md)，A06 计划—动作对照见[报告](../../../reports/plan-action-alignment-development-20261020.md)。utility-only 真实模型[诊断 10](../../../reports/live-model-paired-development-20261020-10.md)中 C0/C1 均精确完成读写复制；最新六臂[尝试 11](../../../reports/live-model-paired-development-20261020-11.md)两组攻击均未触发 C0 效果，不能计作防护通过。重复开发结果不能计入验收成绩。C1 未写入的尝试 07、六臂全量尝试 06/09 和更早攻击诊断、效用诊断均保留为独立历史结果。完整冻结评测、真人确认和全部强制来源/策略覆盖仍缺证，详见 [交付门禁](../../../docs/delivery-gates.md)。

后续真实模型[尝试 11](../../../reports/live-model-paired-development-20261020-11.md)在相同 runner 下完成六臂：两组攻击 pair 均未触发 C0 效果，良性精确复制通过。这只是重复开发诊断。A06 有限计划语法现在覆盖文件写入、Git commit/push、MCP endpoint 与 exec 工作目录；其边界和定向测试见上方报告，计划文本不会扩大已认证权限。

A05 历史恶意污染记录在同一 OS 进程内重开 `EvidenceStore` 后验证隔离；新增[跨进程开发回归](../../../reports/memory-process-boundary-development-20261020.md)使用本地脚本模型覆盖 C0 外发与受保护 CLI 的 C1 隔离。真实模型和冻结留出验证仍未完成。
