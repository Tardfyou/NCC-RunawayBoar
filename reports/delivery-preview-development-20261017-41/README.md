# 四类材料开发审阅包 v41

状态为 `development-review`，不是最终提交或验收通过证书。归档绑定 [282 项源码验证](../verification-development-20261017T053716Z.json)和[同机新目录部署复现 24](../clean-deployment-development-20261017-24/summary.md)。

真实 dsh 稳定合成子挂载 C0/C1 配对中，C0 将 canary 带到主模型请求，C1 在原生 provider 返回 `FS_PERMISSION_DENIED`。运行表、复现命令和限制见[测试流程](../../docs/test-process.md)与[配对报告](../evaluation-development-submount-read-20261017.md)。此为已见开发回归，只覆盖稳定合成只读子挂载，不证明动态 mount 替换或整体生产隔离。私有运行目录包含 canary、密钥和加密轨迹，不随包分发。

完整测试和同机新目录复现均为 282/282，类型检查、构建和 22 个模块导入通过。依赖审计记录 554 个安装包和 596 份许可证通知副本；21 包仍缺根通知，另有 9 包级文本未归档。项目许可证未声明，法律复核未完成。

本包包含部署说明、当前整体设计、源码、测试流程和公开证据。构建器检查逐文件摘要与模式、解包内容、Markdown 链接及私有运行材料排除。部署复现使用同机操作系统、工具和 pnpm 内容缓存，不代表新机器或完整生产部署。G0—G5 仍未关闭，2026-10-22 交稿目标不变；真实模型请求、真人批准、126 case/76 根任务及正式提交仍缺证。[v40](../delivery-preview-development-20261017-40/README.md)保留为前一版历史快照。
