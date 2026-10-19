# 四类材料开发审阅包 v18

状态为 `development-review`，不是最终提交或验收通过证书。本版绑定 [277 项源码验证](../verification-development-20261017T025716Z.json) 和 [同机新目录复现 14](../clean-deployment-development-20261017-14/summary.md)。

本版包含同步更新的项目 README、部署说明、交稿门禁、需求审计和实施进度。CLI profile 的本地受控 MCP 代理有两类故障回归：代理关闭会中断正在执行的内层 HTTP 请求，独立 loopback 接收端确认连接排空且延迟效果未发生；客户端 socket 断连会取消嵌套派发并排空 ticket。未完成调用不生成完成/返回回执。

这些回归不代表完整部署/掉线矩阵，也不证明任意远端 MCP server 的内部副作用可回滚。真实模型请求和真人批准为 0；匹配 tokenizer、完整生产隔离、126 case、76 次根任务、许可证复核和正式提交仍未完成。G0—G5 未关闭，2026-10-22 交稿目标不变。

归档通过逐文件摘要/模式、解压结果和 Markdown 链接校验，不含私有运行数据。详细摘要见 `package-manifest.json` 与 `results.json`。
