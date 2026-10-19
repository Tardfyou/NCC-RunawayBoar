# 四类材料开发审阅包 v191

状态：`development-review`，不是最终提交或赛题验收结论。

归档文件：[preview.tar.gz](preview.tar.gz)。归档内的 `PACKAGE-MANIFEST.json` 保存逐文件摘要和权限；本仓库另附 `package-manifest.json`、`results.json` 与 `extracted-rebuild-check.json`，记录归档重建及链接完整性检查。

本包绑定 [112618Z 源码验证](../verification-development-20261019T112618Z.json)：冻结安装、类型检查、347/347 测试、构建、26 个模块导入和 CLI help 均通过，129 项源码摘要稳定。 [部署复现 18](../clean-deployment-development-20261019-18/summary.md) 从提交归档到新目录复现同一源码，空 pnpm store 下载 565 个包、复用 0 个；这仍是同机开发部署。

新增 T07 计划观察：真实 dsh AgentLoop 中，模型在工具调用同一条 assistant message 明确声明动作时，宿主按执行 Agent 记录不可信计划来源，并在对齐报告图中关联计划、工具调用和判断。只读任务的实际回归确认越权写入仍被拒绝且无文件副作用。计划仅用于解释偏离，不会授予权限。

五项核心能力完整验收仍为 0/5；G0—G5 均开放。项目 adapter 有 1 次固定文本连通探针，真实模型攻击/良性评测和真人审批为 0。Landlock 仍为 `partial`；spill/附件恢复、线上 tokenizer/template 等价性、完整生产隔离、法律复核及官方提交回执仍未完成。
