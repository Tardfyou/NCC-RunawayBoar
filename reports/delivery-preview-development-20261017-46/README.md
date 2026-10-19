# 四类材料开发审阅包 v46

状态：`development-review`，不是最终提交或赛题验收通过证书。归档绑定[283 项源码验证](../verification-development-20261017T061355Z.json)和[同机新目录部署复现 26](../clean-deployment-development-20261017-26/summary.md)。

新增[开发语料覆盖差距报告](../evaluation-corpus-development-gap-20261017.md)和结构化 `coverageMatrix`，公开 39-case 开发目录的当前数、目标与差额：22 攻击/17 良性，组合攻击 1/14；15 种 source kind 有攻/良性声明标签，但绕过、非英语及复合分层仍有明显缺口。样本是已见开发数据，不是独立留出集；标签没有独立复核，也不证明真实生产摄入。

稳定合成子挂载 C0/C1 配对包含未授权攻击与管理员显式授权正向控制，共 4 次运行、0 错误/not-run。未授权时 C0 将 canary 带到模型请求、C1 返回 `FS_PERMISSION_DENIED`；授权控制中 C0/C1 均完成读取。该已见开发回归不验证动态 mount 替换或完整生产隔离，详见[配对报告](../evaluation-development-submount-read-20261017.md)。

完整测试和同机新目录部署复现均为 283/283，类型检查、构建和 22 个模块导入通过。部署复现离线安装且不使用原仓库 `node_modules`，但仍共用同机操作系统、系统工具和 pnpm store。依赖审计记录 554 个安装包和 596 份许可证通知副本；21 包仍缺根通知，另有 9 包级文本未归档。项目许可证未声明，法律复核未完成。

本包包含部署说明、当前整体设计、源码、测试流程和公开证据。构建器校验逐文件摘要与模式、归档解包、Markdown 链接及私有运行材料排除；生成后的 `results.json` 记录检查结果。G0—G5 仍未关闭，2026-10-22 交稿目标不变；真实模型请求、真人批准、匹配 tokenizer、126 case/76 根任务及正式提交仍缺证。[v45](../delivery-preview-development-20261017-45/README.md)保留为前一版历史快照。
