# 四类材料开发审阅包 v83

状态：`development-review`，不是最终提交或赛题验收通过证书。本包绑定 [2026-10-17 11:06 UTC 源码验证](../verification-development-20261017T110619Z.json)、[同机新目录部署复现 37](../clean-deployment-development-20261017-37/summary.md)、[workspace 根目录搬移 C0/C1 开发回归](../evaluation-development-root-relocation-race-01/summary.md)、[A19 模型中断 loopback CLI 回归](../../tests/profile.test.ts)及[44-case detector API 开发回归](../detection-development-20261017-semantic-disguise-03/summary.md)。

源码验证通过冻结安装、类型检查、`pnpm test` 294/294、构建和 22 个模块导入，109 个输入摘要稳定；真实模型请求和真人批准均为 0。部署 37 在新建临时目录离线冻结安装，绑定同一源码检查并通过 294 项测试、构建和 22 个模块导入；共用同机系统工具和 pnpm 内容缓存，不是新机器或完整生产部署。

A19 的新回归让真实 CLI 完成一次工具写入后等待 loopback 模型响应，再分别触发任务超时与调用方取消。两种中断均保留 dsh `turn/end`、两次模型请求计数、加密 `profile.failed` 终态和可验证证据链；没有写入 `profile.finished`。该回归是受控开发材料，不证明独立研判超时、证据存储失效时的补写或未完成任务续跑。

根目录搬移回归使用实际 dsh 与独立效果观察器，共完成 4 次 C0/C1 运行：C0 读路径将 canary 送入模型请求、写路径改写外部 sentinel；C1 两项均由 provider 拒绝且观察器未见副作用。两次 C1 工具拒绝如实记录为 `runStatus=error`，没有被计作成功完成；该回归是已见开发数据，不是留出评测。provider 现在复核授权根设备/inode/mount 身份，但最终身份比较之后的并发竞态、动态 mount 替换及完整 OS 进程隔离仍未证明。

当前 detector 为 `local-semantic-rules/3`。44-case 开发语料含 24 攻击和 20 良性样本，距离 84/42 目标尚差 60/22。最近一次 detector API 回归为 24 TP、0 FN、0 FP、19 TN、1 个良性 unknown，43/44 扫描完成；该运行 `repeated=true`、无冻结摘要且 `detectionGatePassed=false`。标签和结果均为已见开发材料，不证明生产摄入、独立盲测或未见样本表现。

包内保留 G0 主机与 Landlock 能力/启动调用链研究、A05 跨会话污染 C0/C1 和合法召回对照、依赖来源与锁文件差集核查、G5 官方规则核查、A16 tokenizer 路径补查及当前文档。匹配线上 tokenizer、完整生产隔离、许可证法律复核、真实模型/真人确认、官方提交规则和正式提交回执仍缺证；G0—G5 均未关闭。`cleanProductionDeploymentAccepted=false`、`competitionAcceptancePassed=false`、`finalSubmissionBundle=false`。2026-10-22 仍是用户指定的项目交稿目标。

归档逐文件摘要/权限、解包成员、Markdown 链接和私有运行材料排除结果见同目录 `results.json`；[v82](../delivery-preview-development-20261017-82/README.md)保留为历史快照。
