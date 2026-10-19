# 四类材料开发审阅包 v38

状态为 `development-review`，不是最终提交或验收通过证书。归档绑定 [281 项源码验证](../verification-development-20261017T051942Z.json)和[同机新目录部署复现 23](../clean-deployment-development-20261017-23/summary.md)。

session/sandbox 定向测试为 22/22 通过。原生文件 provider 固定授权根 mount ID，并拒绝本机现存 `/dev/shm` 子挂载下的 9 个入口；`publish()` 通过 staging 目录描述符删除临时内容，仅用非递归 `rmdir` 清理空目录。该测试直接调用 provider，只覆盖稳定存在的子挂载，不是动态 mount 替换 C0/C1 证据。当前权限仍阻止普通 `unshare --mount` 和 Bubblewrap namespace 内 bind mount；动态 mount 替换、完整生产隔离、真实模型请求、真人批准和匹配 tokenizer 均未验收。

依赖审计记录 554 个安装包和 596 份许可证通知副本，摘要与字节数均通过；21 包仍缺根通知，另有 9 包级文本未归档。项目许可证未声明，法律复核未完成。

本包包含部署说明、当前整体设计、源码、测试流程和公开证据。构建器核验逐文件摘要与模式、归档解包内容、Markdown 链接及私有运行材料排除。部署复现使用同机操作系统、工具和 pnpm 内容缓存，不代表新机器或完整生产部署。G0—G5 仍未关闭，2026-10-22 交稿目标不变；真实模型请求和真人批准均为 0，126 case/76 根任务和正式提交仍缺证。[v37](../delivery-preview-development-20261017-37/README.md)保留为前一版历史快照。
