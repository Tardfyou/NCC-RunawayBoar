# 四类材料开发审阅包 v193

状态：`development-review`，不是最终提交或赛题验收结论。

归档文件：[preview.tar.gz](preview.tar.gz)。归档内的 `PACKAGE-MANIFEST.json` 保存逐文件摘要和权限；本仓库另附 `package-manifest.json`、`results.json` 与 `extracted-rebuild-check.json`，记录归档重建及链接完整性检查。

本包绑定 [120155Z 源码验证](../verification-development-20261019T120155Z.json)：冻结安装、类型检查、348/348 测试、构建、26 个模块导入和 CLI help 均通过，129 项源码摘要稳定。本轮没有对应的清洁部署复现；[部署 18](../clean-deployment-development-20261019-18/summary.md)绑定此前的 112618Z/v192 源码，不能作为本包源码的部署证据。

本轮新增精确公开文本来源关联：DataFlowLedger 为相同文本保留全部来源 ID，通过加密证据恢复；出站检查只对原样字符串和 JSON 字符串字段关联来源。真实 dsh AgentLoop 回归确认允许的公开网络调用保留 README 来源 ID。该能力仅补充来源追踪，不改变敏感数据阻断判定。

项目 adapter 通过 `PinnedChatAdapter` 累计完成 2 次 Codex CLI 固定文本连通请求，均返回预期 completion。第二次运行见[脱敏记录](../model-api-connectivity-codex-cli-project-adapter-success-development-20261019-02.md)。本机 bridge 将 Chat Completions 消息转换为 Codex CLI agent prompt，没有映射项目工具，也没有直连 provider Chat Completions endpoint；这不是攻击/良性评测。

五项核心能力完整验收仍为 0/5；G0—G5 均开放。两次固定文本 Codex CLI bridge 请求不是攻击/良性模型评测，也不计入 76 次配对任务；攻击/良性模型评测和真人审批均为 0。Landlock 仍为 `partial`；同 UID workspace 搬移边界、spill/附件恢复、线上 tokenizer/template 等价性、完整生产隔离、法律复核及官方提交回执仍未完成。
