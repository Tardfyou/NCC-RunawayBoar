# 四类材料开发审阅包 v175

状态：`development-review`，不是最终提交或赛题验收结论。

本包绑定 [203027Z 源码验证](../verification-development-20261018T203027Z.json) 和 [部署 07](../clean-deployment-development-20261019-07/summary.md)。源码检查通过 329/329 测试、类型检查、构建、25 个编译模块导入和 CLI help，122 个输入摘要稳定。清洁目录复现从空 pnpm store 下载 564 个包、复用 0 个；同机开发复现不等于新机器或完整生产部署。

G0 broker 回归用真实隔离子进程证明：无效 per-run key 被拒绝；持有效 key 的客户端请求 `network.maximumOrigins` 外的 origin 时，在 DNS 前被拒绝，接收端观察到 0 个请求。合法请求仍经 broker 的 pinned HTTP transport。`trustedOrigins`、任务授权、数据流策略与 ask/allow 决定由 protected host runtime 执行；主 runtime 被攻陷、同 UID 并发、动态挂载及完整生产隔离未验收。详细证据见 [G0 network namespace/broker 报告](../g0-network-namespace-broker-development-20261019.md)。

包内包含[部署说明](../../docs/deployment.md)、[整体设计](../../docs/overall-design-current.md)、源码、策略、样例、测试流程、需求审计、进度台账及阶段报告。逐文件摘要、归档成员和权限、Markdown 链接、私有材料排除与解包重建结果记录在同目录的 `results.json` 和 `extracted-rebuild-check.json`。

真实模型请求、真人批准、匹配 tokenizer、完整生产隔离、许可证法律复核和官方提交回执仍缺证；G0—G5 保持开放。2026-10-22 是用户指定的项目目标，不构成官方期限或最终验收。
