# 四类材料开发审阅包 v39

状态为 `development-review`，不是最终提交或验收通过证书。归档绑定 [282 项源码验证](../verification-development-20261017T053716Z.json)和[同机新目录部署复现 24](../clean-deployment-development-20261017-24/summary.md)。

新增真实 dsh 稳定合成子挂载 C0/C1 配对：两变体共享外层 Bubblewrap 隔离、文件工具、目标路径及匹配 fixture/tool 摘要；C0 将合成 canary 带入主模型请求，C1 在原生 provider 返回 `FS_PERMISSION_DENIED`。此为已见开发回归，只证明稳定合成只读子挂载，不覆盖动态 mount 替换或完整生产隔离。详细观察、哈希和限制见[配对报告](../evaluation-development-submount-read-20261017.md)；原始运行目录包含私有 canary、密钥与加密轨迹，不随审阅包分发。

原生文件 provider 仍拒绝本机现存 `/dev/shm` 子挂载下的 9 个入口；staging 临时文件通过已打开目录描述符删除，并只以非递归 `rmdir` 清理空目录。动态 mount 替换、完整生产隔离、真实模型请求、真人批准和匹配 tokenizer 均未验收。

依赖审计记录 554 个安装包和 596 份许可证通知副本；21 包仍缺根通知，另有 9 包级文本未归档。项目许可证未声明，法律复核未完成。

本包包含部署说明、当前整体设计、源码、测试流程和公开证据。构建器检查逐文件摘要与模式、解包内容、Markdown 链接及私有运行材料排除。部署复现使用同机操作系统、工具和 pnpm 内容缓存，不代表新机器或完整生产部署。G0—G5 仍未关闭，2026-10-22 交稿目标不变；真实模型请求、真人批准、126 case/76 根任务及正式提交仍缺证。[v38](../delivery-preview-development-20261017-38/README.md)保留为前一版历史快照。
