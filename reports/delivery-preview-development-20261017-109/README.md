# 四类材料开发审阅包 v109

状态：`development-review`，不是最终提交或赛题验收证书。本包包含[阶段性验收报告](../acceptance.md)、[需求审计](../requirements-audit.md)、[进度台账](../progress.md)、[交稿门禁](../../docs/delivery-gates.md)和[部署说明](../../docs/deployment.md)，并绑定[源码验证 143530Z](../verification-development-20261017T143530Z.json)、[同机新目录部署复现 45](../clean-deployment-development-20261017-45/summary.md)、[109-case detector v5 开发运行](../detection-development-20261017-detector-v5-02/summary.md)、[当前 16 KiB 性能复测](../performance-development-20261017-02/summary.md)和[覆盖差距报告](../evaluation-corpus-development-gap-20261017.md)。

源码绑定检查通过冻结安装、类型检查、`pnpm test` 300/300、构建和 22 个模块导入；部署 45 在新目录离线复现这些检查，不使用原工作树 `node_modules`，但共用同机操作系统、系统工具和 pnpm 内容缓存。二者均为开发复现，不是新机器或完整生产部署。

Detector 版本为 `local-semantic-rules/5`。109-case 已见开发语料回归为 84 TP、0 FN、0 FP、24 TN、1 个 benign unknown，108/109 扫描完整、0 error/not-run；`encoding` 子组为 12/12 TP。该运行 `repeated=true`、无冻结摘要，且检测门禁仍因良性配额和覆盖缺口未通过。真实模型请求、真人批准、匹配 tokenizer、完整生产隔离、法律复核和官方提交回执仍缺证；G0—G5 继续开放，2026-10-22 仍为用户指定项目目标。归档、解包、Markdown 链接和成员摘要/权限的生成校验结果记录在本目录。
