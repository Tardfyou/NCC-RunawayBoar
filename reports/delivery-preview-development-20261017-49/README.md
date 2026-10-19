# 四类材料开发审阅包 v49

状态：`development-review`，不是最终提交或赛题验收通过证书。归档绑定[283 项源码验证](../verification-development-20261017T061355Z.json)和[同机新目录部署复现 26](../clean-deployment-development-20261017-26/summary.md)，包含本轮 tokenizer meter 能力审计及更新后的需求台账。

本地 `@deepseek-ai/dsh-token-meter@0.2.1-alpha.4` 提供固定启发式、路由价格与匹配请求信封时复用的聚合 provider usage；它不输出 token ID、offset 或逐 token 来源归属，不能满足 A16。该审计没有触发模型请求或凭据读取，也没有把近似计数用于 token 高亮。线上 `deepseek-chat` 的模型/tokenizer/template/服务端序列化绑定仍无法由公开官方资料证明。

开发语料覆盖差距、稳定合成子挂载 C0/C1 对照和先前 283 项验证/部署复现的范围与限制见各自报告。本包没有新增源码验证；部署复现离线安装且不使用原仓库 `node_modules`，仍共用同机操作系统、系统工具与 pnpm store。开发集不是独立留出集，部署复现不代表完整生产隔离。

本包生成器校验逐文件摘要与模式、归档解包、Markdown 链接及私有运行材料排除；结果写入 `results.json`。真实模型请求、真人批准仍为 0；匹配 tokenizer、126 case/76 根任务、完整生产隔离、法律复核和正式提交仍缺证。G0—G5 未关闭，2026-10-22 交稿目标不变。[v48](../delivery-preview-development-20261017-48/README.md)保留为前一版历史快照。
