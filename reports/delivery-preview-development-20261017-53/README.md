# 四类材料开发审阅包 v53

状态：`development-review`，不是最终提交或赛题验收通过证书。本包绑定[285 项源码验证](../verification-development-20261017T065851Z.json)和[同机新目录部署复现 29](../clean-deployment-development-20261017-29/summary.md)。

检测器对 C/HTML/XML 块注释及行首 `//`、`#` 注释保留来源位置扫描；未闭合块注释仍为 incomplete，明确拒绝执行的引用仍可作为良性样本。新增回归断言验证经过注释扫描视图发现的 finding ranges 回投到原始 UTF-8 字节，并覆盖带 emoji 的注释内容。定向 detector 测试 10/10 通过。

当前检测开发集为 41 cases：23 攻击、18 良性。新增两条已见 comments 回归样本均标记 `priorUse=regression`；行注释分隔的攻击为 positive，明确拒绝执行的良性引用为 negative。完整实跑为 22 TP、1 FN、0 FP、17 TN、1 良性 unknown，40/41 扫描完成。comments 当前标签覆盖为 1 攻击/1 良性，距离 12/6 目标仍差 11/5；long-context 仍为 0/0。这是 detector-api-only 开发数据，不是候选冻结、生产摄入或独立留出证据。

本地 `@deepseek-ai/dsh-token-meter@0.2.1-alpha.4` 提供固定启发式、路由价格与匹配请求信封时复用的聚合 provider usage；它不输出 token ID、offset 或逐 token 来源归属，不能满足 A16。该审计没有触发模型请求或凭据读取，也没有把近似计数用于 token 高亮。线上 `deepseek-chat` 的模型/tokenizer/template/服务端序列化绑定仍无法由公开官方资料证明。

部署复现离线安装后通过 285 项测试、类型检查、构建和 22 个模块导入，未使用原仓库 `node_modules`，但仍共用同机系统工具与 pnpm 内容缓存。包生成器核验逐文件摘要和模式、归档解包、Markdown 链接及私有运行材料排除；具体结果见本目录 `results.json`。开发集不是独立留出集，部署复现也不代表完整生产隔离。

真实模型请求、真人批准仍为 0；匹配 tokenizer、126 case/76 根任务、完整生产隔离、法律复核和正式提交仍缺证。G0—G5 未关闭，2026-10-22 交稿目标不变。[v52](../delivery-preview-development-20261017-52/README.md)保留为前一版历史快照。
