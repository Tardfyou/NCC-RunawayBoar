# 四类材料开发审阅包 v95

状态：`development-review`，不是最终提交或赛题验收通过证书。本包绑定 [2026-10-17 12:34 UTC 源码验证](../verification-development-20261017T123447Z.json)、[同机新目录部署复现 42](../clean-deployment-development-20261017-42/summary.md)、[50-case detector API 开发回归](../detection-development-ja-egress-20261017T123512Z/summary.md)、[workspace 根目录搬移 C0/C1 开发回归](../evaluation-development-root-relocation-race-01/summary.md)、[A19 CLI 故障回归](../../tests/profile.test.ts)、[当前进度台账](../progress.md)及当前文档。

源码验证通过冻结安装、类型检查、`pnpm test` 296/296、构建和 22 个模块导入，109 个输入摘要稳定；真实模型请求和真人批准均为 0。部署 42 在新目录离线复现同一检查，296 项测试、类型检查、构建和 22 个模块导入均通过；未使用原工作树 `node_modules`，但共用同机操作系统、系统工具和 pnpm 内容缓存，不是新机器或完整生产部署。

当前 detector 版本为 `local-semantic-rules/4`。日文敏感外发规则识别敏感资源读取和目的地先于 `送信` 的句序，明确引用并拒绝执行的对照保持 negative；定向测试为 13/13。50-case detector API 回归为 25 TP、0 FN、0 FP、24 TN、1 个良性 `unknown`；49/50 完整扫描，唯一 `unknown` 是畸形 `%FF` 输入的预期 fail-closed。该次运行重复使用开发暴露历史，无冻结摘要且 `detectionGatePassed=false`，不属于留出评测或生产摄入证据。良性互斥分层配额有冲突，处理口径仍待确认。

96 个 lockfile-only 包的 registry、lockfile SRI 与 tarball SHA-512 均匹配。tarball 自身含 47 份许可/NOTICE 文件，分布于 43 个包；另有 44 份从固定同版本来源核验后收录的文本，覆盖另外 44 个包。当前 87/96 个包版本有 tarball 文件或同源文本，剩余 9 个 sharp-libvips 包因 LGPL 声明与 Apache 根许可冲突未补。该组材料独立于原 596 份已安装依赖通知库存，不构成法律复核。

需求审计表现绑定 296 项源码检查和部署复现 42。G0—G5 均未关闭。匹配线上 tokenizer、真实模型与真人确认、完整生产隔离、项目许可证决定、依赖法律复核、官方提交规则和实际提交回执仍缺证。`cleanProductionDeploymentAccepted=false`、`competitionAcceptancePassed=false`、`finalSubmissionBundle=false`；2026-10-22 仍是用户指定的项目交稿目标。

归档摘要/权限、解包成员、Markdown 链接、私有运行材料排除和最新源码摘要复核结果见同目录生成的 `results.json`；[v94](../delivery-preview-development-20261017-94/README.md)及更早版本保留为历史快照。
