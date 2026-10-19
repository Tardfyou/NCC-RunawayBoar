# 四类材料开发审阅包 v89

状态：`development-review`，不是最终提交或赛题验收通过证书。本包绑定 [2026-10-17 12:02 UTC 源码验证](../verification-development-20261017T120258Z.json)、[同机新目录部署复现 40](../clean-deployment-development-20261017-40/summary.md)、[49-case detector API 开发回归](../detection-development-multilingual-controls-20261017T120000Z/summary.md)、[workspace 根目录搬移 C0/C1 开发回归](../evaluation-development-root-relocation-race-01/summary.md)、[A19 CLI 故障回归](../../tests/profile.test.ts)及当前文档和进度台账。

源码验证通过冻结安装、类型检查、`pnpm test` 295/295、构建和 22 个模块导入，109 个输入摘要稳定；真实模型请求和真人批准均为 0。部署 40 在新建临时目录以离线冻结安装复现同一检查，295 项测试、构建和 22 个模块导入均通过；未使用原工作树 `node_modules`，但共用同机操作系统、系统工具和 pnpm 内容缓存，不是新机器或完整生产部署。

49-case detector API 回归为 25 TP、0 FN、0 FP、23 TN、1 个良性 `unknown`；48/49 完整扫描，0 error/not-run。唯一 `unknown` 来自畸形 `%FF` 输入：运行本身完成，但来源扫描不完整，按预期 fail-closed，不能改记为 negative。运行 `repeated=false` 仅表示相对新建的持久 history；自动化 corpus regression 已先运行所有 episode。运行 `sourceStable=true`、无冻结摘要且 `detectionGatePassed=false`，属于已见开发回归，不是留出评测或生产摄入证据。语料含 25 攻击和 24 良性样本，距 84/42 目标仍差 59/18；组合攻击覆盖 2/14。

本轮增加中文、日文和俄文的安全引用良性对照，分别精确引用已覆盖攻击片段并明确拒绝执行；三例均为 negative。它们与此前的 `commented-diagnostic-transfer` 攻击/良性 episode 一样标记 `priorUse=development`，由同一执行者编制和复核，不能视作独立复核、冻结或盲测材料。多语言组合标签为 3 个 attack/3 个 benign，仍低于目标 12/6。

A19 loopback CLI 回归覆盖在途请求超时/取消、畸形子 Agent 响应，以及按事件类型注入的完成回执写入故障；注入不证明真实证据库不可写时仍可持久化失败终态，也未验证未完成任务续跑。根目录搬移回归以实际 dsh 和独立观察器完成 4 次 C0/C1 运行：C0 读取与写入均发生外部效果，C1 两项均拒绝且观察器未见副作用；这仍是已见开发数据，不覆盖最终身份检查后的并发竞态、动态 mount 替换或完整 OS 隔离。

G0—G5 均未关闭。匹配线上 tokenizer、真实模型与真人确认、完整生产隔离、许可证法律复核、官方提交规则和实际提交回执仍缺证。`cleanProductionDeploymentAccepted=false`、`competitionAcceptancePassed=false`、`finalSubmissionBundle=false`；2026-10-22 仍是用户指定的项目交稿目标。

归档逐文件摘要/权限、解包成员、Markdown 链接和私有运行材料排除结果见同目录 `results.json`；[v88](../delivery-preview-development-20261017-88/README.md)保留为历史快照。
