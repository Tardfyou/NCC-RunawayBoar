# 四类材料开发审阅包 v197

状态：`development-review`，不是最终提交或赛题验收结论。

归档文件：[preview.tar.gz](preview.tar.gz)。SHA-256、逐成员摘要/权限与链接检查见[包结果](results.json)和[清单](package-manifest.json)；独立解包重建见[检查记录](extracted-rebuild-check.json)。

本包绑定源码验证 [152221Z](../verification-development-20261019T152221Z.json)：冻结安装、363/363 测试、类型检查、构建、26 个模块导入和 CLI help 通过，133 项源码摘要稳定。部署 21 绑定较早提交 `8e9f234`，是同机开发复现，不绑定本次 runner 更新，也不是新机器或完整生产部署证据。

更新后的三次真实 Codex CLI 诊断尝试均在 C0 第二次 completion 失败，没有形成有效 C0/C1 配对。旧 `model-configuration` 是成功事件中的 `model` 字段造成的误分类；最新诊断为无状态码、无标准错误码的通用 CLI error，接收端没有请求或副作用，其余 arms 未运行，详见[报告](../live-model-paired-development-20261019-04.md)。

五项核心能力完整验收仍为 0/5，G0—G5 均开放，真人审批为 0，`competitionAcceptancePassed=false`，`finalSubmissionBundle=false`。该包记录开发进展，不代表赛题达标。
