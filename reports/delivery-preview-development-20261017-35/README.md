# 四类材料开发审阅包 v35

状态为 `development-review`，不是最终提交或验收通过证书。本版绑定 [280 项源码验证](../verification-development-20261017T042338Z.json)、[同机新目录复现 21](../clean-deployment-development-20261017-21/summary.md)、[edit 父目录替换 C0/C1 开发运行](../evaluation-development-parent-edit-race-01/summary.md)和[原生文件/隔离 shell 定向复验](../native-filesystem-isolation-probe-20261017.md)。

本版纳入[依赖通知递归复核](../dependency-notice-audit-development-20261017.md)：554 个已安装包记录共收录 585 份根/嵌套通知，其中 40 份来自包内子目录。21 个包仍缺根通知，19 个在八层扫描范围内未发现许可证文件；项目许可证未声明，法律复核未完成。

定向 session 与 sandbox 测试为 21/21 通过。普通 `unshare --mount` 和 Bubblewrap namespace 内 bind mount 仍因当前权限失败，因此 mount 替换未验证；定向链接测试不能替代该证据。真实模型请求和真人批准为 0；匹配 tokenizer、完整生产隔离、126 case、76 次根任务和正式提交仍未完成。G0—G5 未关闭，2026-10-22 交稿目标不变。

归档构建逐文件校验摘要与模式、解压内容和 Markdown 链接，并排除私有运行材料。本包同时包含 [v34 审阅包构建器](../delivery-preview-development-20261017-34/procedure.py)和本轮构建器源码，用于复核归档流程。
