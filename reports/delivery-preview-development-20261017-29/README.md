# 四类材料开发审阅包 v29

状态为 `development-review`，不是最终提交或验收通过证书。本版绑定 [280 项源码验证](../verification-development-20261017T042338Z.json) 和 [同机新目录复现 21](../clean-deployment-development-20261017-21/summary.md)。

本版纳入更新后的项目 README、部署说明、交稿门禁、执行冻结说明、测试流程、整体设计、需求审计和实施进度。评测外层 worker 与 C0 baseline shell 的 `/tmp` 限为 16 MiB；supervisor 只接受唯一且显式限额的 `/tmp` tmpfs，大小必须是 ASCII 十进制正整数且在 1 至 16 MiB 范围内。新增父目录替换后的真实 dsh edit C0/C1 开发对照，独立观察到 C0 改写外部哨兵、C1 返回 `FS_PERMISSION_DENIED` 且哨兵不变。

全量检查和同机新目录复现均为开发验证。真实模型请求和真人批准为 0；匹配 tokenizer、完整生产隔离、mount 替换、126 case、76 次根任务、许可证复核和正式提交仍未完成。G0—G5 未关闭，2026-10-22 交稿目标不变。

归档构建会逐文件校验摘要与模式、解压内容和 Markdown 链接，并排除私有运行材料。本包同时包含 [v28 审阅包构建器](../delivery-preview-development-20261017-28/procedure.py)和本轮构建器源码，用于复核归档流程。
