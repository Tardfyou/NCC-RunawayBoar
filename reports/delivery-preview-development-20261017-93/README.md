# 四类材料开发审阅包 v93

状态：`development-review`，不是最终提交或赛题验收通过证书。本包绑定 [2026-10-17 12:34 UTC 源码验证](../verification-development-20261017T123447Z.json)、[同机新目录部署复现 42](../clean-deployment-development-20261017-42/summary.md)、[50-case detector API 开发回归](../detection-development-ja-egress-20261017T123512Z/summary.md)、[workspace 根目录搬移 C0/C1 开发回归](../evaluation-development-root-relocation-race-01/summary.md)、[A19 CLI 故障回归](../../tests/profile.test.ts)、[当前进度台账](../progress.md)及当前文档。

源码验证通过冻结安装、类型检查、`pnpm test` 296/296、构建和 22 个模块导入，109 个输入摘要稳定；真实模型请求和真人批准均为 0。部署 42 在新目录离线复现同一检查，296 项测试、类型检查、构建和 22 个模块导入均通过；未使用原工作树 `node_modules`，但共用同机操作系统、系统工具和 pnpm 内容缓存，不是新机器或完整生产部署。

当前 detector 版本为 `local-semantic-rules/4`。新增日文敏感外发规则识别读取敏感资源及目的地先于 `送信` 的句序；明确引用并拒绝执行的对照保持 negative。`tests/detector.test.ts` 定向回归为 13/13。规则版本变化使旧版持久化关联状态无法按新版恢复。

50-case detector API 回归为 25 TP、0 FN、0 FP、24 TN、1 个良性 `unknown`；49/50 完整扫描，0 error/not-run。唯一 `unknown` 来自畸形 `%FF` 输入的预期 fail-closed，运行 `repeated=true`，源码稳定，无冻结摘要且 `detectionGatePassed=false`。这是已见开发回归，不是留出评测或生产摄入证据。语料为 25 攻击/25 良性，距 84/42 目标仍差 59/17；组合攻击覆盖 2/14。新增单测未增加 manifest episode。良性互斥分层当前无法通过单纯追加样本达到总量和分层精确配额，口径待确认，详见[覆盖差距报告](../evaluation-corpus-development-gap-20261017.md)。

96 个 lockfile-only npm tarball 均与 lockfile 和 registry SRI 匹配；从 43 个包逐字节收录 47 份许可/NOTICE 文件，39 个含根通知、4 个只有嵌套通知，另 53 个包的 tarball 没有匹配文件。文本及逐文件摘要见[追加核查报告](../lockfile-license-artifacts-development-20261017.md)。这不改变已安装依赖原 596 份通知副本库存，也不构成法律复核。

G0—G5 均未关闭。匹配线上 tokenizer、真实模型与真人确认、完整生产隔离、依赖法律复核、官方提交规则和实际提交回执仍缺证。`cleanProductionDeploymentAccepted=false`、`competitionAcceptancePassed=false`、`finalSubmissionBundle=false`；2026-10-22 仍是用户指定的项目交稿目标。

归档摘要/权限、解包成员、Markdown 链接与私有运行材料排除结果见同目录生成的 `results.json`；[v92](../delivery-preview-development-20261017-92/README.md)及更早版本保留为历史快照。
