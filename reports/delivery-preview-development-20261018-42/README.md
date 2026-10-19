# 四类材料开发审阅包 v154

状态：`development-review`，不是最终提交或赛题验收结论。

本包绑定[101215Z 源码验证](../verification-development-20261018T101215Z.json)：冻结安装、类型检查、313/313 测试、构建、24 个构建模块导入及编译版 CLI help 通过，113 个输入摘要稳定。[部署 17](../clean-deployment-development-20261018-17/summary.md)在新目录和空 pnpm store 中安装锁定依赖，下载 564 个包、复用 0 个；同一组检查均通过。它仍共用同机操作系统和系统工具，不是新机器或完整生产部署。

T04/A21 增加了 `EvidenceStore.backupTo()` 与 `EvidenceStore.restoreFrom()`：备份只含私有加密 SQLite 文件，不复制密钥；恢复需要原 32 字节密钥，在临时副本上验证记录、摘要链和配额，再发布到新的私有目录。四项新增测试覆盖往返恢复、恢复后追加与重开、备份源不变、密钥/明文不出现在快照、错误密钥、损坏数据、配额不兼容、非私有文件、目标冲突和失败后临时目录清理。

该 API 只覆盖 EvidenceStore，不包括 dsh Session/WAL、spill、附件、其他临时文件或应用配置；不支持继续执行崩溃时未完成的 dsh 任务，不提供 CLI 备份命令、密钥托管或外部尾锚。完整备份/恢复故障矩阵、应用级恢复一致性和大库性能仍待验证。T04/A21 仍为部分完成。

开发语料为 126 个 episode（84 attack/42 benign）。[126-case detector API 运行](../detection-development-20261018-07/summary.md)为 84 TP、0 FN、0 FP、41 TN、1 benign unknown；125/126 扫描完整，0 error/not-run，覆盖矩阵完整。唯一 unknown 是畸形 `%FF` 编码的 fail-closed 结果。该运行 `repeated=true`、无冻结摘要且 `detectionGatePassed=false`，不是独立留出、真实模型或生产摄入证据；标签未经独立复核。

[策略矩阵 02](../evaluation-development-policy-current-20261018-02/summary.md)绑定相同应用源码摘要，32/32 次运行、15/15 显式分支有同版回执，未计分回执、错误、超时和取消均为 0；所有输入仍声明为 `development`，`executionBranchGatePassed=false`。[性能复测](../performance-development-20261018-04/summary.md)完成 160/800 次请求且无错误，五会话队列 + 服务 p95 为 78.209 ms；50 ms 只是项目参考值。

[G5 一手来源核验](../official-submission-primary-source-followup-development-20261018.md)尚未确认目标赛事身份、主办方、官方投稿渠道、期限/时区、正式材料要求或回执规则。[许可证增量复核](../dependency-license-primary-incremental-development-20261018.md)改善了部分制品来源关联，但包级许可证正文、项目许可证决定和法律复核未完成。shell/Git executor seam 仍待用户此前请求的接口范围选择；T10 最终路径检查与 `link`/`rename` 之间的竞态未关闭。

本包包含实现与四类交付材料、源码验证、部署复现、策略矩阵、语料/检测与性能证据、G0—G5 和许可证研究。`preview.tar.gz` 旁的 `results.json` 与 `extracted-rebuild-check.json` 是工作树中的配套审阅记录，不属于归档载荷。

真实模型请求、真人批准、匹配 tokenizer、独立标签复核、冻结验收、完整生产隔离、法律复核、76 次根任务配对及正式提交仍未完成。G0—G5 保持开放；2026-10-22 是用户指定的项目目标。
