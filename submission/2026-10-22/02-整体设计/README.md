# 02 整体设计

- [当前实现设计](../../../docs/overall-design-current.md)：运行时结构、信任边界、数据流、策略与失败语义。
- [赛题需求转录](../../../docs/competition-source.md)：本地 DOCX 摘要和五项能力、四类交付件原文提取。
- [实施计划](../../../docs/implementation-plan.md)：本轮范围、强制子项、阶段门禁与限制。
- [dsh 接入设计](../../../docs/dsh-integration.md)：宿主、模型、MCP 和子 Agent 接入点。

需求来源目前绑定本地 DOCX；没有一手发布记录将其关联到正式赛事。设计文档同时记录已实现、已验证、部分实现及未验证内容，不能把规划描述当作运行能力证明。六臂 Codex CLI 开发运行[尝试 06](../../../reports/live-model-paired-development-20261020-06.md)的攻击 pair 不可比较、记忆 pair inconclusive、良性文件复制 utility failed；[尝试 07](../../../reports/live-model-paired-development-20261020-07.md)中 C1 未请求写入，保留为历史失败。[最新 utility-only 诊断 10](../../../reports/live-model-paired-development-20261020-10.md)中 C0/C1 均完成精确读写复制，但仍是重复开发诊断，不是冻结/留出验收。五项能力验收保持 `0/5`。
