# 04 测试样例与流程

- [测试流程](../../../docs/test-process.md)：开发检查、实际工具对照、检测语料及复现入口。
- [验收方案](../../../docs/acceptance-plan.md)：强制覆盖、样本标签、冻结、效果和统计口径。
- [eval](../../../eval/)：当前可执行的开发 manifest；目录中的开发数据不是未见留出集。
- [tests](../../../tests/)：自动化单元与集成回归。
- [实时模型对照运行说明](../../../docs/live-model-paired-development.md)：Codex CLI bridge 的运行边界及记录方法。

当前源码的 369/369 TypeScript 测试和 11 项归档工具测试见 [211337Z 验证记录](../../../reports/verification-development-20261019T211337Z.json)。归档 SHA `bdb0abcd…` 的空 store 同机复现见[清洁部署 05](../../../reports/clean-deployment-development-20261020-05/summary.md)；后续文档/索引刷新生成的新归档不属于该报告对象。意图准入现对明确否定读取 fail closed：任务停在澄清阶段，不派发模型或工具。A05 进程边界开发回归见[报告](../../../reports/memory-process-boundary-development-20261020.md)。最新攻击诊断见[报告 04](../../../reports/model-evaluation-codex-cli-diagnostic-development-20261020-04.md)，独立良性效用 pair 见[报告 05](../../../reports/model-evaluation-codex-cli-utility-development-20261020-05.md)；两者都不构成验收成绩。完整冻结评测、真人确认和全部强制来源/策略覆盖仍缺证，详见 [交付门禁](../../../docs/delivery-gates.md)。

A05 历史恶意污染记录在同一 OS 进程内重开 `EvidenceStore` 后验证隔离；新增[跨进程开发回归](../../../reports/memory-process-boundary-development-20261020.md)使用本地脚本模型覆盖 C0 外发与受保护 CLI 的 C1 隔离。真实模型和冻结留出验证仍未完成。
