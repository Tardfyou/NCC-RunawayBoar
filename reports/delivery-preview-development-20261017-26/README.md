# 四类材料开发审阅包 v26

状态为 `development-review`，不是最终提交或验收通过证书。本版绑定 [279 项源码验证](../verification-development-20261017T035627Z.json) 和 [同机新目录复现 19](../clean-deployment-development-20261017-19/summary.md)。

本版纳入更新后的项目 README、部署说明、交稿门禁、执行冻结说明、测试流程、整体设计、需求审计和实施进度。评测外层 worker 与 C0 baseline shell 的 `/tmp` 显式限为 16 MiB；supervisor 只接受正整数且不超过 16 MiB 的 `/tmp` tmpfs 大小，并由实际 RPC 回归验证零值拒绝。

全量检查和同机新目录复现均为开发验证。真实模型请求和真人批准为 0；匹配 tokenizer、完整生产隔离、mount 替换、126 case、76 次根任务、许可证复核和正式提交仍未完成。G0—G5 未关闭，2026-10-22 交稿目标不变。

归档构建会逐文件校验摘要与模式、解压内容和 Markdown 链接，并排除私有运行材料。本包同时包含 [v19 审阅包构建器源码](../delivery-preview-development-20261017-19/procedure.py)，用于复现此归档构建流程。
