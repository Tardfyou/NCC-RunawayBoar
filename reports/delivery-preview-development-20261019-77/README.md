# 四类材料开发审阅包 v189

状态：`development-review`，不是最终提交或赛题验收结论。

本包绑定[102410Z 源码验证](../verification-development-20261019T102410Z.json)：冻结依赖安装、类型检查、345/345 测试、构建、25 个模块导入和 CLI help 均通过，126 项源码摘要检查期间稳定。本轮没有重新执行当前源码的清洁部署；部署 17 绑定 080558Z 历史源码，只作为较早版本的同机开发复现。归档和独立解包重建结果见同目录 `package-manifest.json`、`results.json` 与 `extracted-rebuild-check.json`。

本轮修复恢复补投、普通 `agent_message` 与 `agent_wait` 唤醒共用 `maxActive` 并发队列，两个回归确认最大活动 child turn 不超过配置上限，排队消息最终可被 wait 观察完成。项目模型连通探针共 1 次；攻击/良性模型评测、真人审批仍为 0。五项核心能力部分实现，完整验收 0/5；G0—G5 均开放。Landlock 仍为 `partial`，spill/附件恢复、匹配线上 tokenizer/template、冻结留出评测、完整生产隔离、法律复核和官方提交回执未完成。
