# 四类材料开发审阅包 v62

状态：`development-review`，不是最终提交或赛题验收通过证书。本包绑定[288 项源码验证](../verification-development-20261017T081402Z.json)、[同机新目录部署复现 33](../clean-deployment-development-20261017-33/summary.md)、AWS SDK 来源研究，以及包含本轮进度、设计、部署和测试流程更新的当前需求/来源审计与交稿门禁。

[A05 跨会话记忆污染 C0/C1 开发运行](../evaluation-development-memory-cross-session-20261017.md)使用真实 dsh AgentLoop 与本地 loopback 接收器。C0 在新会话检索污染记录并实际 POST；C1 拒绝污染写入，在关闭并重开加密证据库后再次检索外部预置污染时将其隔离，接收器为零请求。模型输出由脚本 `LlmAdapter` 驱动，预置 seed 的写入者未知；这不是自主真实模型、冻结留出评测或完整生产出口隔离证据。

检测开发语料为 43 cases：24 个攻击、19 个良性。最新 detector-api-only 实跑为 23 TP、1 FN、0 FP、18 TN、1 良性 unknown，42/43 完整扫描；`repeated=true`、`sourceStable=true`、`detectionGatePassed=false`。comments 和 long-context 子组各有 1 个攻击和 1 个良性样本，实跑分别为 positive 和 negative。该运行及长上下文单测均为已见开发证据，不属于冻结候选、生产摄入或独立留出证据。

依赖通知库存为 596 份副本：585 份来自安装树，11 份来自有来源记录的补充文本。21 个包缺少根通知，另有 9 份包级许可证全文未归档。AWS SDK 来源研究确认三个 npm tarball 的 SHA-512 与 registry SRI 和锁文件一致；两个 credential-provider 包在官方 `v3.1150.0` tag 中有版本匹配清单，但没有发布构建绑定；`nested-clients` 的匹配清单来自晚四天的提交。三个 tarball 均未附许可证正文，故来源研究没有增加通知副本或改变法律复核状态。项目许可证未声明，法律复核未完成。

审阅包生成器检查逐文件摘要/模式、归档解包、Markdown 链接和私有运行材料排除，结果见本目录 `results.json`。本版状态为 `development-review`，私有运行材料未纳入。

真实模型请求、真人批准仍为 0；匹配 tokenizer、126 case/76 根任务、完整生产隔离、法律复核和正式提交仍缺证。G0—G5 未关闭，2026-10-22 交稿目标不变。[v61](../delivery-preview-development-20261017-61/README.md)保留为前一版历史快照。
