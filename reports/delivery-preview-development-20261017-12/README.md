# 四类材料开发审阅包 v12

该版按明确白名单收集源码、策略/配置、部署说明、整体设计、测试流程、公开证据引用闭包与依赖通知，并对归档执行逐文件摘要/模式、解压结果和 Markdown 链接校验。v11 保留为绑定 272 项源码检查和部署 09 的历史包。

本版新增 [G0 主机与依赖探针](../g0-environment-probe-20261017.md)：Bubblewrap 已能创建隔离 mount/network namespace，隔离网络路由表为空；当前宿主拒绝普通 `unshare --mount` 和 namespace 内 bind mount。模型端点和 TTY 一次确认只证明实现路径存在，本轮真实模型请求、真人批准均为 0，未读取凭据。完整生产隔离、匹配 tokenizer、真实模型评测、126/76 目标、许可证复核和提交回执仍未完成。

本审阅包状态为 `development-review`，不是最终提交包或验收通过证书；G0—G5 保持未关闭，126 case、76 次根任务和 2026-10-22 交稿目标不变。源码依据仍为 [272 项源码绑定全量复验](../verification-development-20261017T014103Z.json)和[同机新目录部署复现 09](../clean-deployment-development-20261017-09/summary.md)，本轮只新增环境/文档证据，没有新的源码验证记录。
