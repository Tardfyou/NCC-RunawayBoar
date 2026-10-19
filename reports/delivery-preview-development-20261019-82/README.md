# 四类材料开发审阅包 v194

状态：`development-review`，不是最终提交或赛题验收结论。

归档文件：[preview.tar.gz](preview.tar.gz)。归档内的 `PACKAGE-MANIFEST.json` 保存逐文件摘要和权限；本仓库另附 `package-manifest.json`、`results.json` 与 `extracted-rebuild-check.json`，记录归档重建及链接完整性检查。

本包绑定 [123058Z 源码验证](../verification-development-20261019T123058Z.json)：冻结安装、类型检查、348/348 测试、构建、26 个模块导入和 CLI help 均通过，129 项源码摘要稳定。[部署 19](../clean-deployment-development-20261019-19/summary.md)在同机新目录和空 pnpm store 复现同一源码，565 包下载、0 复用，129 项摘要匹配；这不是新机器或完整生产部署，Landlock 仍为 `partial`。

本轮 Codex CLI bridge 经 `PinnedChatAdapter` 完成 1 个良性只读开发任务、2 次模型 completion：实际 `read` 工具调用返回给 ProtectedSession 执行，第二轮收到工具结果后完成任务，答案与合成公开文件一致且工作区未改变。详见[运行报告](../model-evaluation-codex-cli-real-tool-loop-development-20261019.md)。此前 2 次固定文本连通 completion 单独计数。该 bridge 是本机 Codex CLI 转接，不是 provider Chat Completions 直连。

完整验收仍为 0/5；G0—G5 均开放。固定文本探针和本次单个良性开发任务均不是 C0/C1 配对、冻结留出或盲测；正式攻击/良性评测和真人审批均为 0。Landlock 仍为 `partial`；同 UID workspace 搬移边界、spill/附件恢复、线上 tokenizer/template 等价性、完整生产隔离、法律复核及官方提交回执仍未完成。
