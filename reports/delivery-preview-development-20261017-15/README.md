# 四类材料开发审阅包 v15

状态为 `development-review`，不是最终提交或验收通过证书。本版绑定 [276 项源码验证](../verification-development-20261017T024520Z.json) 和 [同机新目录复现 13](../clean-deployment-development-20261017-13/summary.md)。

CLI profile 配置的本地受控 MCP 代理可将调用转入同一运行时策略门禁。当前开发测试实际覆盖双上游转发、任务目的地授权、加密调用关联和会话结束关闭；另覆盖一次正在进行的内层 HTTP 请求被代理关闭中断，独立 loopback 接收端连接排空且未执行延迟效果，未完成调用没有完成/返回回执。

该故障回归只使用受控 loopback 接收端，不能代表完整部署/掉线矩阵，也不证明任意远端 MCP server 的内部副作用可回滚。模型与上游均为本地协议夹具。真实模型请求和真人批准为 0；匹配 tokenizer、完整生产隔离、126 case、76 次根任务、许可证复核和正式提交仍未完成。G0—G5 未关闭，2026-10-22 交稿目标不变。

归档通过逐文件摘要/模式、解压结果和 Markdown 链接校验，不含私有运行数据。详细摘要见 `package-manifest.json` 与 `results.json`。
