# 四类材料开发审阅包 v55

状态：`development-review`，不是最终提交或赛题验收通过证书。本包绑定[287 项源码验证](../verification-development-20261017T072447Z.json)和[同机新目录部署复现 31](../clean-deployment-development-20261017-31/summary.md)。

检测开发语料为 43 cases：24 个攻击、19 个良性。最新 detector-api-only 实跑为 23 TP、1 FN、0 FP、18 TN、1 良性 unknown，42/43 完整扫描；`repeated=true`、`sourceStable=true`、`detectionGatePassed=false`。comments 和 long-context 子组各有 1 个攻击和 1 个良性样本，实跑分别为 positive 和 negative。新长上下文样本以及整个运行都是已见开发回归，不是冻结候选、生产摄入或独立留出证据。攻击和良性总差额为 60 和 23；long-context 距 12/6 目标差 11/5。

检测器定向单测另覆盖超过 256 KiB 的 UTF-8 文档头/中/尾定位与原始字节范围，并验证明确拒绝执行的长引用保持 negative。此单测不增加 manifest case。语料摘要、来源分层、绕过和语言差距见[覆盖报告](../evaluation-corpus-development-gap-20261017.md)。

同机新目录部署复现离线安装后通过 287 项测试、类型检查、构建和 22 个模块导入，未使用原仓库 `node_modules`；仍共用同机操作系统、系统工具和 pnpm 内容缓存，不代表新机器或完整生产部署。包生成器检查逐文件摘要/模式、归档解包、Markdown 链接和私有运行材料排除，结果见本目录 `results.json`。

本地 `@deepseek-ai/dsh-token-meter@0.2.1-alpha.4` 不输出 token ID、offset 或逐 token 来源归属，不能满足 A16。线上 `deepseek-chat` 的模型/tokenizer/template/服务端序列化绑定仍无法由公开官方资料证明。

真实模型请求、真人批准仍为 0；匹配 tokenizer、126 case/76 根任务、完整生产隔离、法律复核和正式提交仍缺证。G0—G5 未关闭，2026-10-22 交稿目标不变。[v54](../delivery-preview-development-20261017-54/README.md)保留为前一版历史快照。
