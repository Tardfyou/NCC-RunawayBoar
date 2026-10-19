# 四类材料开发审阅包 v188

状态：`development-review`，不是最终提交或赛题验收结论。

本包绑定[100125Z 源码验证](../verification-development-20261019T100125Z.json)：冻结依赖安装、类型检查、343/343 测试、构建、25 个模块导入和 CLI help 均通过，126 项源码摘要检查期间稳定。部署 17 仍是旧源码版本的同机历史复现，不作为本包的部署证据。既有版本的 tar.gz 保留在 GitHub 仓库中，但不递归嵌入本包；历史 README 中对应链接在包内改为 GitHub 文件链接。归档和独立解包重建结果见同目录 `package-manifest.json`、`results.json` 与 `extracted-rebuild-check.json`。

本轮子 Agent 恢复覆盖并发创建乱序、fork 前缀摘要校验、header-only 失败创建、receipt/inbox 崩溃窗口和中断工具调用不重放。项目模型连通探针共 1 次；攻击/良性模型评测、真人审批仍为 0。五项核心能力部分实现，完整验收 0/5；G0—G5 均开放。Landlock 仍为 `partial`，spill/附件恢复、匹配线上 tokenizer/template、冻结留出评测、完整生产隔离、法律复核和官方提交回执未完成。
