# 四类材料开发审阅包 v159

状态：`development-review`，不是最终提交或赛题验收结论。

本包绑定[112551Z 源码验证](../verification-development-20261018T112551Z.json)：冻结安装、类型检查、314/314 测试、构建、24 个构建模块导入和编译版 CLI help 均通过，113 项输入摘要稳定。[部署 20](../clean-deployment-development-20261018-20/summary.md)从新目录和空 pnpm store 安装锁定依赖，下载 564 个包、复用 0 个，并通过同组开发检查；部署仍共用同机操作系统和系统工具，不是新机器或完整生产部署。

本轮扩充 T04/A21 的独立 CLI 恢复拒绝路径回归：已有恢复目标保持原状、错误密钥和目标冲突失败后没有 `.ncc-restore-*` 残留，宽权限状态数据库/密钥、非私有备份目标父目录、符号链接密钥和非私有快照目录均被拒绝。恢复先在私有同级暂存目录验证数据库与单独提供的密钥，再以目录重命名发布完整 state。Node `renameSync` 不提供 no-replace 标志，最终目标检查与重命名之间仍有同 UID 目标竞争窗口；流程也未验证断电耐久性。EvidenceStore 快照不包括 dsh Session/WAL、spill、附件、应用配置、未完成任务续跑、外部尾锚或工具副作用恢复。

开发语料为 126 个 episode（84 attack/42 benign）。[126-case detector API 运行](../detection-development-20261018-07/summary.md)为 84 TP、0 FN、0 FP、41 TN、1 benign unknown；125/126 扫描完整，0 error/not-run，覆盖矩阵完整。该运行重复、无冻结摘要且 `detectionGatePassed=false`，不是独立留出、真实模型或生产摄入证据；标签未经独立复核。

[策略矩阵 02](../evaluation-development-policy-current-20261018-02/summary.md)绑定独立源码摘要 `d20cfbf2…`，早于 CLI 备份/恢复入口及本轮 A21 回归；该矩阵有 32/32 次运行、15/15 显式分支有同版回执，未计分回执、错误、超时和取消均为 0，但不验证 112551Z 的测试增量。所有输入仍声明为 `development`，`executionBranchGatePassed=false`。[性能复测](../performance-development-20261018-04/summary.md)完成 160/800 次请求且无错误，五会话队列 + 服务 p95 为 78.209 ms；50 ms 只是项目参考值。

[G5 一手来源核验](../official-submission-primary-source-followup-development-20261018.md)尚未确认目标赛事身份、主办方、官方投稿渠道、期限/时区、正式材料要求或回执规则。[许可证增量复核](../dependency-license-primary-incremental-development-20261018.md)改善了部分制品来源关联，但包级许可证正文、项目许可证决定和法律复核未完成。shell/Git executor seam 仍待此前的接口范围选择。T10 的最后祖先链校验与 `link`/`rename` 仍有竞态：同 UID 并发进程若在窗口内搬移父目录，发布可能落在已移出授权根的目录对象中；目录 fd 相对 syscall 不能单独验证祖先链，需 OS 隔离或权限边界阻止并发搬移。T04 CLI 恢复仍用 Node `renameSync` 发布目录；依赖中的 `@deepseek-ai/node-addon-system` 只提供 Landlock 与 advisory `flock`，不提供 `renameat2(RENAME_NOREPLACE)`，现有拒绝测试未覆盖最终检查后插入目标的竞态。

真实模型请求、真人批准、匹配 tokenizer、独立标签复核、冻结验收、完整生产隔离、法律复核、76 次根任务配对及正式提交仍未完成。G0—G5 保持开放；2026-10-22 是用户指定的项目目标。归档和解包后 builder 重建结果见本目录的 `results.json` 与 `extracted-rebuild-check.json`。
