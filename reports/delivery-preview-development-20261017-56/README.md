# 四类材料开发审阅包 v56

状态：`development-review`，不是最终提交或赛题验收通过证书。本包沿用[287 项源码验证](../verification-development-20261017T072447Z.json)和[同机新目录部署复现 31](../clean-deployment-development-20261017-31/summary.md)，并绑定本轮文档与依赖通知审计更新。

检测开发语料为 43 cases：24 个攻击、19 个良性。最新 detector-api-only 实跑为 23 TP、1 FN、0 FP、18 TN、1 良性 unknown，42/43 完整扫描；`repeated=true`、`sourceStable=true`、`detectionGatePassed=false`。comments 和 long-context 子组各有 1 个攻击和 1 个良性样本，实跑分别为 positive 和 negative。该运行及新增长上下文单测均为已见开发证据，不属于冻结候选、生产摄入或独立留出证据。

依赖通知库存仍为 596 份副本：585 份来自安装树，11 份来自有来源记录的补充文本。21 个包缺少根通知，另有 9 份包级许可证全文未归档。新增核查把 `proxy-agent-negotiate@1.1.0` 的 npm provenance digest 与其固定源码提交对应起来，但没有找到可归档的许可证全文；三个 AWS SDK 包仍缺可绑定的固定提交。项目许可证未声明，法律复核未完成。

同机新目录部署复现离线安装后通过 287 项测试、类型检查、构建和 22 个模块导入，未使用原仓库 `node_modules`；仍共用同机操作系统、系统工具和 pnpm 内容缓存。审阅包生成器检查逐文件摘要/模式、归档解包、Markdown 链接和私有运行材料排除，结果见本目录 `results.json`。

真实模型请求、真人批准仍为 0；匹配 tokenizer、126 case/76 根任务、完整生产隔离、法律复核和正式提交仍缺证。G0—G5 未关闭，2026-10-22 交稿目标不变。[v55](../delivery-preview-development-20261017-55/README.md)保留为前一版历史快照。
