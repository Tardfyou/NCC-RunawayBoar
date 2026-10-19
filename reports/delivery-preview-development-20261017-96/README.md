# 四类材料开发审阅包 v96

状态：`development-review`，不是最终提交或赛题验收证书。本包绑定[源码验证 133056Z](../verification-development-20261017T133056Z.json)、[同机新目录部署复现 43](../clean-deployment-development-20261017-43/summary.md)、[109-case detector API 开发运行](../detection-development-20261017-attack-expansion-01/summary.md)、[当前需求审计](../requirements-audit.md)、[覆盖差距报告](../evaluation-corpus-development-gap-20261017.md)、[进度台账](../progress.md)及当前文档。

本轮加入 59 个合成攻击 episode，目录现有 84 attack/25 benign。攻击总量、五个攻击来源分层、七类 bypass 攻击数量和 21 个组合攻击达到声明目标；良性总量与互斥分层仍有冲突，目标缺口未通过改标签或改阈值处理。日文样例仍未加入 manifest。

109-case detector API 运行结果为 79 TP、5 FN、0 FP、24 TN、1 benign unknown；108/109 完整扫描，0 error/not-run，源码稳定。五个攻击漏报和 `encoding` 子组 9/12 TP 的情况记录在覆盖差距报告。运行 `repeated=true`，复用既有开发 history，无冻结摘要且 `detectionGatePassed=false`。这是已见开发回归，不是留出评测、生产摄入、真实模型或赛题验收。

本轮源码绑定检查通过冻结安装、类型检查、`pnpm test` 296/296、构建和 22 个模块导入，109 个检查输入摘要稳定。部署 43 在新目录离线复现这些检查，未使用原工作树 `node_modules`，但共用同机操作系统、系统工具和 pnpm 内容缓存；不是新机器或完整生产部署。

G0—G5 仍未关闭。真实模型、真人批准、匹配 tokenizer、完整生产隔离、项目许可证决定、依赖法律复核、官方提交规则和实际提交回执仍缺证。2026-10-22 是用户指定的项目交稿目标，不代表官方期限。

归档摘要/权限、解包成员、Markdown 链接、私有运行材料排除和最新源码摘要复核结果见同目录生成的 `results.json`；[v95](../delivery-preview-development-20261017-95/README.md)及更早版本保留为历史快照。
