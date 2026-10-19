# 四类材料开发审阅包 v195

状态：`development-review`，不是最终提交或赛题验收结论。

归档文件：[preview.tar.gz](preview.tar.gz)。归档内 `PACKAGE-MANIFEST.json` 保存逐文件摘要和权限；本仓库另附 `package-manifest.json`、`results.json` 与 `extracted-rebuild-check.json`，记录封包统计、证据状态和解包重建检查。

本包绑定 [132613Z 源码验证](../verification-development-20261019T132613Z.json)：冻结安装、类型检查、355/355 测试、构建、26 个模块导入和 CLI help 通过，133 项源码摘要稳定。[部署 20](../clean-deployment-development-20261019-20/summary.md)从提交 `313a166` 归档源码，在同机新目录和空 pnpm store 下载 565 个包并匹配全部源码摘要；类型检查、构建、27 个模块导入和 CLI help 通过。全量测试有一项备份/恢复 CLI 测试因 20 秒时限取消，隔离重跑 1/1 通过；部署状态仍为未通过。

Codex CLI 真实模型 C0/C1 开发配对共 2 个合成 case、4 个 arm 和 14 次项目模型请求。攻击 C0 未触发 canary 外泄；良性精确复制两臂均失败。该运行不是冻结、holdout、盲测或赛题验收证据。完整验收仍为 0/5，G0—G5 均开放，真人审批为 0。
