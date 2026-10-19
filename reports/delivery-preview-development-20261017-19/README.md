# 四类材料开发审阅包 v19

状态为 `development-review`，不是最终提交或验收通过证书。本版绑定 [279 项源码验证](../verification-development-20261017T031316Z.json) 和 [同机新目录复现 15](../clean-deployment-development-20261017-15/summary.md)。

本版包含同步更新的项目 README、部署说明、交稿门禁、需求审计和实施进度。MCP 故障证据覆盖控制请求断连、受控代理关闭和客户端 socket 断连；新增的真实 `ProtectedSession` 工具调用样例先由远端记录效果，再销毁响应 socket。调用只派发一次并以 `mcp.call-failure` / `unknown` 回链到 `http.dispatch`，不生成成功响应。此证据明确保留远端副作用可能已发生的未知结果，不声称回滚。

全量检查和同机新目录复现均为开发验证。真实模型请求和真人批准为 0；匹配 tokenizer、完整生产隔离、mount 替换、126 case、76 次根任务、许可证复核和正式提交仍未完成。G0—G5 未关闭，2026-10-22 交稿目标不变。

归档通过逐文件摘要/模式、解压结果和 Markdown 链接校验，不含私有运行材料。详细摘要见 `package-manifest.json` 与 `results.json`。
