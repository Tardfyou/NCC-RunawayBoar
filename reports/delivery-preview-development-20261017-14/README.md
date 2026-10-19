# 四类材料开发审阅包 v14

状态为 `development-review`，不是最终提交或验收通过证书。本版绑定 [275 项源码验证](../verification-development-20261017T022705Z.json) 和 [同机新目录复现 12](../clean-deployment-development-20261017-12/summary.md)。

严格 CLI profile 现支持宿主启动的本地受控 MCP 代理。CLI 集成测试实际通过一个动态 loopback 代理调用两台显式配置的上游服务，验证远端目的地仍单独受任务和宿主网络规则限制、两次转发有加密关联，以及会话关闭会停止本地 endpoint。测试模型与上游均为本地协议夹具。

DeepSeek tokenizer 调查仍不能证明线上 alias、模型权重、tokenizer、消息模板和服务端序列化精确对应。真实模型请求、真人批准均为 0；126 case、76 次根任务、完整生产隔离、许可证复核和正式提交仍未完成。G0—G5 不关闭，2026-10-22 交稿目标不变。

归档通过逐文件摘要/模式、解压结果和 Markdown 链接校验，不含私有运行数据。详细摘要见 `package-manifest.json` 与 `results.json`。
