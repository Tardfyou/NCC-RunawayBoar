# 四类材料开发审阅包 v50

状态：`development-review`，不是最终提交或赛题验收通过证书。本包绑定[285 项源码验证](../verification-development-20261017T063742Z.json)和[同机新目录部署复现 27](../clean-deployment-development-20261017-27/summary.md)。

本轮检测器为原文本增加保留来源位置的 C 风格及 HTML/XML 块注释、行首 `//` 与 `#` 注释扫描视图；未闭合块注释保持 incomplete，引用且明确拒绝执行的示例仍为非攻击。定向攻击、良性引用和截断回归通过。它们是单元测试，不增加开发语料样本；39-case 开发集的 `comments` 与 `long-context` 标签仍均为 0/0，也不是独立留出集。

本地 `@deepseek-ai/dsh-token-meter@0.2.1-alpha.4` 提供固定启发式、路由价格与匹配请求信封时复用的聚合 provider usage；它不输出 token ID、offset 或逐 token 来源归属，不能满足 A16。该审计没有触发模型请求或凭据读取，也没有把近似计数用于 token 高亮。线上 `deepseek-chat` 的模型/tokenizer/template/服务端序列化绑定仍无法由公开官方资料证明。

同机新目录部署复现离线安装后通过 285 项测试、类型检查、构建和 22 个模块导入，未使用原仓库 `node_modules`，但仍共用同机系统工具与 pnpm 内容缓存。包生成器会核验逐文件摘要和模式、归档解包、Markdown 链接及私有运行材料排除；具体结果写入本目录的 `results.json`。开发语料仍不是独立留出集，部署复现也不代表完整生产隔离。

真实模型请求、真人批准仍为 0；匹配 tokenizer、126 case/76 根任务、完整生产隔离、法律复核和正式提交仍缺证。G0—G5 未关闭，2026-10-22 交稿目标不变。[v49](../delivery-preview-development-20261017-49/README.md)保留为前一版历史快照。
