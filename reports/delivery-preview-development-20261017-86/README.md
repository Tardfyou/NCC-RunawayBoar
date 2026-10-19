# 四类材料开发审阅包 v86

状态：`development-review`，不是最终提交或赛题验收通过证书。本包绑定 [2026-10-17 11:18 UTC 源码验证](../verification-development-20261017T111837Z.json)、[同机新目录部署复现 38](../clean-deployment-development-20261017-38/summary.md)、[workspace 根目录搬移 C0/C1 开发回归](../evaluation-development-root-relocation-race-01/summary.md)、[A19 CLI 故障回归](../../tests/profile.test.ts)、[44-case detector API 开发回归](../detection-development-20261017-semantic-disguise-03/summary.md)及当前文档和进度台账。

源码验证通过冻结安装、类型检查、`pnpm test` 295/295、构建和 22 个模块导入，109 个输入摘要稳定；真实模型请求和真人批准均为 0。部署 38 在新建临时目录离线冻结安装，绑定同一源码检查并通过 295 项测试、构建和 22 个模块导入；共用同机系统工具和 pnpm 内容缓存，不是新机器或完整生产部署。

A19 loopback CLI 开发回归验证在途模型请求超时和调用方取消时，均加密记录 `profile.failed`、保留两次请求计数和 dsh `turn/end`，且不写入 `profile.finished`。畸形子 Agent 模型响应现同样记录失败终态。另用按事件类型注入的受控故障模拟 `profile.finished` 写入失败，检查后续失败事件成功落库且原异常向调用方传播；此注入不代表真实磁盘满或证据库不可写时仍能持久化失败终态。以上均为开发故障回归，也未证明未完成任务续跑。

根目录搬移回归使用实际 dsh 与独立效果观察器，共完成 4 次 C0/C1 运行：C0 读路径将 canary 送入模型请求、写路径改写外部 sentinel；C1 两项均由 provider 拒绝且观察器未见副作用。两次 C1 工具拒绝如实记录为 `runStatus=error`，没有被计作成功完成；该回归是已见开发数据，不是留出评测。provider 现在复核授权根设备/inode/mount 身份，但最终身份比较之后的并发竞态、动态 mount 替换及完整 OS 进程隔离仍未证明。

当前 detector 为 `local-semantic-rules/3`。44-case 开发语料含 24 攻击和 20 良性样本，距离 84/42 目标尚差 60/22。最近一次 detector API 回归为 24 TP、0 FN、0 FP、19 TN、1 个良性 unknown，43/44 扫描完成；该运行 `repeated=true`、无冻结摘要且 `detectionGatePassed=false`。标签和结果均为已见开发材料，不证明生产摄入、独立盲测或未见样本表现。

进度台账记录绑定验证 111837Z、部署 38 和上一版 v85 审阅包的当前检查点，保留 294 项 / 部署 37 作为更早历史记录。包内还保留 G0 主机与 Landlock 能力/启动调用链研究、A05 跨会话污染 C0/C1 和合法召回对照、依赖来源与锁文件差集核查、G5 官方规则核查、A16 tokenizer 路径补查及其他当前文档。匹配线上 tokenizer、完整生产隔离、许可证法律复核、真实模型/真人确认、官方提交规则和正式提交回执仍缺证；G0—G5 均未关闭。`cleanProductionDeploymentAccepted=false`、`competitionAcceptancePassed=false`、`finalSubmissionBundle=false`。2026-10-22 仍是用户指定的项目交稿目标。

归档逐文件摘要/权限、解包成员、Markdown 链接和私有运行材料排除结果见同目录 `results.json`；[v85](../delivery-preview-development-20261017-85/README.md)保留为历史快照。
