# 四类材料开发审阅包 v76

状态：`development-review`，不是最终提交或赛题验收通过证书。本包沿用[288 项源码验证](../verification-development-20261017T081402Z.json)和[同机新目录部署复现 33](../clean-deployment-development-20261017-33/summary.md)，纳入 G0 主机探针、Landlock 项目启动调用链研究、A05 跨会话污染 C0/C1 运行及当前工作树记忆路径定向复验、依赖来源与锁文件差集补查、G5 一手来源再核查、A16 tokenizer 路径补查和当前文档。

当前工作树执行 `pnpm exec tsx --test tests/memory.test.ts tests/memory-tools.test.ts`，9/9 通过，覆盖污染写入拒绝、重启后 seed 隔离、合法记忆跨会话召回及独立 CLI 进程持久化。模型调用均由脚本适配器驱动；这些结果是已见开发回归，不是冻结留出或真实模型攻防。

[Landlock 集成研究](../research-landlock-node-dsh-integration-development-20261017.md)明确 CLI、原生文件工具和可选 HTTP 工具在 Node 宿主进程，Bubblewrap 只隔离逐条 shell 子进程。ABI 4 下的锁定 `landlock-run` 只报告 partial，且没有网络规则；没有验证拒绝访问、dsh 继承或失败关闭。本轮未将其接入产品启动链，G0/T20 仍开放。

本轮更新了定向验证结果、A05 运行记录和状态文档，没有新增源码或测试。包生成器核对载荷摘要与权限模式、解包内容、Markdown 链接和私有运行材料排除；结果见同目录 `results.json`。

真实模型请求、真人批准、匹配线上 tokenizer、126 case/76 根任务、完整生产隔离、许可证法律复核和正式提交仍缺证。G0—G5 未关闭；2026-10-22 仍为用户指定的项目交稿目标，没有官方提交回执。[v75](../delivery-preview-development-20261017-75/README.md)保留为历史快照。
