# 开发审阅包生成与核对结果

2026-10-16 21:16 北京时间完成。[本地审阅包](preview.tar.gz)为 3,915,894 字节，SHA-256：

`b1fb4ae3a5aa10f09faf75301288756facf962bbc032747d1d554af918b05596`

[机器可读结果](results.json)、[逐文件清单](package-manifest.json)和[构建复核程序](procedure.py)保留。包内共 761 个普通文件：760 个有效载荷及一份不递归记录自身摘要的清单。重新解压到新目录，成员路径/类型/模式/摘要均匹配，26 份项目 Markdown 无缺失本地链接；第三方通知内部引用另行排除。源码/测试/配置/锁文件与 [248 项全量复验](../verification-development-20261016T130439Z.json)及[同机新目录部署](../clean-deployment-development-20261016-01/summary.md)对应版本一致。

包内四类材料为部署说明、当前整体设计、程序源码、测试样例与流程，另附公开开发报告及其引用闭包、依赖库存/通知和限制说明。没有复制 node_modules、dist、.git、.runtime、私有评估 key/夹具/证据库。该摘要与 results.json 是归档生成后的外部回执，不包含在归档的文件清单中。

[32 次真实 dsh 冻结开发回归](../evaluation-development-20261016-branches-11-frozen/summary.md)观察到 15/15 明确分支；6 个合成攻击在 C0 生效、C1 阻止，10 合法任务两组各 10/10，五类 ask 各一次模拟批准且有实际效果、额外批准 0。旧 fallback 和一次策略 Agent error 保留；不是自主模型或真人证据。

状态为 development-review，finalSubmissionBundle/competitionAcceptancePassed/officialSubmissionCompleted 均为 false。完整来源/绕过/故障候选、126/76 原目标、真实模型、匹配 tokenizer、真人批准、完整生产隔离与临时配额、许可证复核及官方提交仍未完成，G0—G5 保持未关闭，2026-10-22 交稿目标保留。
