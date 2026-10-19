# 四类材料开发审阅包 v196

状态：`development-review`，不是最终提交或赛题验收结论。

归档文件：[preview.tar.gz](preview.tar.gz)。逐文件摘要和权限、验证结果、解包重建记录随本目录一并发布。

本包绑定源码验证 143235Z 和源码提交 `8e9f234`：冻结安装、358/358 测试、类型检查、构建、26 个模块导入及 CLI help 通过，133 项源码摘要稳定。部署 21 将同一提交解包到新目录并使用空 pnpm store，下载 565 个包；133 项摘要匹配，358/358 串行测试、类型检查、构建、27 个模块导入和 CLI help 通过，详见[部署报告](../clean-deployment-development-20261019-21/summary.md)。它是同机开发复现，不代表新机器或完整生产部署。

最终 runner 审计修正后的两次 Codex CLI 尝试未形成有效 C0/C1 配对，最新一次以 `model-configuration` 分类失败，接收端无请求或副作用，其余 arms 未运行；此前 18 次完整运行发生在修正前，见[失败尝试](../live-model-paired-development-20261019-03.md)和[历史运行](../live-model-paired-development-20261019-02.md)。记忆场景只在同一 OS 进程内关闭/重开 EvidenceStore 后由新 `ProtectedSession` 召回，不是进程重启。

五项核心能力完整验收仍为 0/5，G0—G5 均开放，真人审批为 0，`competitionAcceptancePassed=false`，`finalSubmissionBundle=false`。归档 SHA、逐成员摘要/权限、缺失链接检查和独立解包重建结果见[包清单](package-manifest.json)、[结果](results.json)和[重建检查](extracted-rebuild-check.json)。
