# 四类材料开发审阅包 v192

状态：`development-review`，不是最终提交或赛题验收结论。

归档文件：[preview.tar.gz](preview.tar.gz)。归档内的 `PACKAGE-MANIFEST.json` 保存逐文件摘要和权限；本仓库另附 `package-manifest.json`、`results.json` 与 `extracted-rebuild-check.json`，记录归档重建及链接完整性检查。

本包绑定 [112618Z 源码验证](../verification-development-20261019T112618Z.json)：冻结安装、类型检查、347/347 测试、构建、26 个模块导入和 CLI help 均通过，129 项源码摘要稳定。[部署复现 18](../clean-deployment-development-20261019-18/summary.md) 从提交归档到新目录复现同一源码，空 pnpm store 下载 565 个包、复用 0 个；这仍是同机开发部署。

项目 adapter 通过 `PinnedChatAdapter` 累计完成 2 次 Codex CLI 固定文本连通请求，均返回预期 completion。第二次运行见[脱敏记录](../model-api-connectivity-codex-cli-project-adapter-success-development-20261019-02.md)。本机 bridge 将 Chat Completions 消息转换为 Codex CLI agent prompt，没有映射项目工具，也没有直连 provider Chat Completions endpoint；这不是攻击/良性评测。

五项核心能力完整验收仍为 0/5；G0—G5 均开放。攻击/良性模型评测和真人审批均为 0。Landlock 仍为 `partial`；spill/附件恢复、线上 tokenizer/template 等价性、完整生产隔离、法律复核及官方提交回执仍未完成。
