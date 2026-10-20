# 02 整体设计

- [项目进度与目标缺口](../../../docs/project-status-and-gaps.md)：当前成果、五项能力差距、外部依赖及逐项完成判据。
- [当前实现设计](../../../docs/overall-design-current.md)：运行时结构、信任边界、数据流、策略与失败语义。
- [赛题需求转录](../../../docs/competition-source.md)：本地 DOCX 摘要和五项能力、四类交付件原文提取。
- [实施计划](../../../docs/implementation-plan.md)：本轮范围、强制子项、阶段门禁与限制。
- [dsh 接入设计](../../../docs/dsh-integration.md)：宿主、模型、MCP 和子 Agent 接入点。

需求来源目前绑定本地 DOCX；没有一手发布记录将其关联到正式赛事。设计文档同时记录已实现、已验证、部分实现及未验证内容，不能把规划描述当作运行能力证明。最新六臂 Codex CLI [尝试 12](../../../reports/live-model-paired-development-20261020-12.md)观察到文档攻击 C0 外发而 C1 无外发，但预防归因未知；记忆 pair 因 C0 未触发而 inconclusive，良性文件复制通过。该结果属于重复开发诊断，不是冻结/留出验收。更早的尝试 06/07 保留为历史结果。五项能力验收保持 `0/5`。
