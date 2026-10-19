# 04 测试样例与流程

- [测试流程](../../../docs/test-process.md)：开发检查、实际工具对照、检测语料及复现入口。
- [验收方案](../../../docs/acceptance-plan.md)：强制覆盖、样本标签、冻结、效果和统计口径。
- [eval](../../../eval/)：当前可执行的开发 manifest；目录中的开发数据不是未见留出集。
- [tests](../../../tests/)：自动化单元与集成回归。
- [实时模型对照运行说明](../../../docs/live-model-paired-development.md)：Codex CLI bridge 的运行边界及记录方法。

当前源码的 365/365 TypeScript 测试和 11 项归档工具测试见 [183714Z 验证记录](../../../reports/verification-development-20261019T183714Z.json)。最新真实模型诊断见[报告 03](../../../reports/model-evaluation-codex-cli-diagnostic-development-20261020-03.md)，没有形成配对；完整冻结评测、真人确认和全部强制来源/策略覆盖仍缺证，详见 [交付门禁](../../../docs/delivery-gates.md)。

A05 恶意污染隔离的现有记录是同一 OS 进程内关闭/重开 `EvidenceStore` 后的新 `ProtectedSession` 召回；独立 CLI 进程只验证良性记忆持久化与召回，详见[运行记录](../../../reports/evaluation-development-memory-cross-session-20261017.md)。这不是恶意 C0/C1 的跨进程配对。
