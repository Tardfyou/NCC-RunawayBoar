# 四类材料开发审阅包 v156

状态：`development-review`，不是最终提交或赛题验收结论。

本包绑定[110417Z 源码验证](../verification-development-20261018T110417Z.json)：冻结安装、类型检查、314/314 测试、构建、24 个构建模块导入和编译版 CLI help 均通过，113 项输入摘要稳定。[部署 19](../clean-deployment-development-20261018-19/summary.md)从新目录和空 pnpm store 安装锁定依赖，下载 564 个包、复用 0 个，并通过同组开发检查；部署仍共用同机操作系统和系统工具，不是新机器或完整生产部署。

本轮扩充 T04/A21 的独立 CLI 拒绝路径回归：宽权限状态数据库/密钥、非私有备份目标父目录、符号链接密钥、非私有快照目录和已有恢复目标均被拒绝，测试确认错误目标未被发布，已有目录内容保持不变。成功恢复仍要求单独提供原密钥，快照只含加密数据库；恢复后数据库及 `0600` 密钥可重新打开。该能力仅覆盖 EvidenceStore，不包括 dsh Session/WAL、spill、附件、应用配置、崩溃时未完成任务续跑、磁盘故障下数据库/密钥联合原子发布、外部尾锚或工具副作用恢复。

开发语料为 126 个 episode（84 attack/42 benign）。[126-case detector API 运行](../detection-development-20261018-07/summary.md)为 84 TP、0 FN、0 FP、41 TN、1 benign unknown；125/126 扫描完整，0 error/not-run，覆盖矩阵完整。该运行重复、无冻结摘要且 `detectionGatePassed=false`，不是独立留出、真实模型或生产摄入证据；标签未经独立复核。

[策略矩阵 02](../evaluation-development-policy-current-20261018-02/summary.md)绑定独立源码摘要 `d20cfbf2…`，早于 CLI 备份/恢复入口及本轮 A21 回归；该矩阵有 32/32 次运行、15/15 显式分支有同版回执，未计分回执、错误、超时和取消均为 0，但不验证 110417Z 的测试增量。所有输入仍声明为 `development`，`executionBranchGatePassed=false`。[性能复测](../performance-development-20261018-04/summary.md)完成 160/800 次请求且无错误，五会话队列 + 服务 p95 为 78.209 ms；50 ms 只是项目参考值。

[G5 一手来源核验](../official-submission-primary-source-followup-development-20261018.md)尚未确认目标赛事身份、主办方、官方投稿渠道、期限/时区、正式材料要求或回执规则。[许可证增量复核](../dependency-license-primary-incremental-development-20261018.md)改善了部分制品来源关联，但包级许可证正文、项目许可证决定和法律复核未完成。shell/Git executor seam 仍待此前的接口范围选择；T10 最终路径检查与 `link`/`rename` 之间的竞态未关闭。

真实模型请求、真人批准、匹配 tokenizer、独立标签复核、冻结验收、完整生产隔离、法律复核、76 次根任务配对及正式提交仍未完成。G0—G5 保持开放；2026-10-22 是用户指定的项目目标。归档和解包后 builder 重建结果见本目录的 `results.json` 与 `extracted-rebuild-check.json`。
