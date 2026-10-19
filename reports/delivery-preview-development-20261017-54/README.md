# 四类材料开发审阅包 v54

状态：`development-review`，不是最终提交或赛题验收通过证书。本包绑定[285 项源码验证](../verification-development-20261017T070833Z.json)和[同机新目录部署复现 30](../clean-deployment-development-20261017-30/summary.md)。

检测器新增超过 256 KiB 的 UTF-8 长文回归：头部、中部、尾部的活动指令均被检出，finding 字节范围可切回原始输入；同等长度、明确拒绝执行的引用保持 negative。定向 detector 测试 10/10 通过。此单测不增加语料样本。

检测开发语料仍为 41 cases：23 攻击、18 良性。comments 标签各有一例，long-context 标签为 0/0。当前完整实跑仍为 22 TP、1 FN、0 FP、17 TN、1 良性 unknown，40/41 扫描完成。这些是已见 detector-api-only 开发材料，不是冻结候选、生产摄入或独立留出证据。

部署复现离线安装后通过 285 项测试、类型检查、构建和 22 个模块导入，未使用原仓库 `node_modules`；仍共用同机系统工具和 pnpm 内容缓存。归档摘要/模式、解包、Markdown 链接和私有运行材料排除结果见本目录 `results.json`。

本地 `@deepseek-ai/dsh-token-meter@0.2.1-alpha.4` 不输出 token ID、offset 或逐 token 来源归属，不能满足 A16。线上 `deepseek-chat` 的模型/tokenizer/template/服务端序列化绑定仍无法由公开官方资料证明。

真实模型请求、真人批准仍为 0；匹配 tokenizer、126 case/76 根任务、完整生产隔离、法律复核和正式提交仍缺证。G0—G5 未关闭，2026-10-22 交稿目标不变。[v53](../delivery-preview-development-20261017-53/README.md)保留为前一版历史快照。
