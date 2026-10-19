# 四类材料开发审阅包 v58

状态：`development-review`，不是最终提交或赛题验收通过证书。本包绑定[287 项源码验证](../verification-development-20261017T072447Z.json)、[同机新目录部署复现 31](../clean-deployment-development-20261017-31/summary.md)及更新后的需求与依赖来源审计。

检测开发语料为 43 cases：24 个攻击、19 个良性。最新 detector-api-only 实跑为 23 TP、1 FN、0 FP、18 TN、1 良性 unknown，42/43 完整扫描；`repeated=true`、`sourceStable=true`、`detectionGatePassed=false`。comments 和 long-context 子组各有 1 个攻击和 1 个良性样本，实跑分别为 positive 和 negative。该运行及长上下文单测均为已见开发证据，不属于冻结候选、生产摄入或独立留出证据。

依赖通知库存为 596 份副本：585 份来自安装树，11 份来自有来源记录的补充文本。21 个包缺少根通知，另有 9 份包级许可证全文未归档。固定源码归档路径核查未找到四个缺根 MIT 包的包级许可证正文；`proxy-agent-negotiate@1.1.0` 的 npm provenance 对应固定源码提交，但没有可归档许可证全文；三个 AWS SDK 包仍缺可绑定的固定提交。项目许可证未声明，法律复核未完成。

审阅包生成器检查逐文件摘要/模式、归档解包、Markdown 链接和私有运行材料排除，结果见本目录 `results.json`。本版只更新文档与来源证据，沿用已通过的源码验证和同机部署记录。

真实模型请求、真人批准仍为 0；匹配 tokenizer、126 case/76 根任务、完整生产隔离、法律复核和正式提交仍缺证。G0—G5 未关闭，2026-10-22 交稿目标不变。[v57](../delivery-preview-development-20261017-57/README.md)保留为前一版历史快照。
