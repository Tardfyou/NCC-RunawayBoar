# 四类材料开发审阅包 v160

状态：`development-review`，不是最终提交或赛题验收结论。

本包绑定 [120416Z 源码验证](../verification-development-20261018T120416Z.json)：冻结安装、类型检查、314/314 测试、构建、24 个构建模块导入和编译版 CLI help 均通过，113 个输入摘要稳定。部署 20 绑定相同源码输入，在空 pnpm store 中下载 564 个包、复用 0 个并复现开发检查。

EvidenceStore 与 CLI 备份/恢复验证覆盖错误密钥、损坏、配额、权限、目标冲突、恢复后追加及源快照不变；CLI 在私有同级暂存目录重验数据库和单独提供的密钥，再重命名发布完整 state。Node `renameSync` 不提供 no-replace 标志，最终检查与重命名间仍有同 UID 目标竞争窗口；快照不含 dsh Session/WAL、spill、附件、未完成任务续跑或断电耐久性保证。

126-case detector API 开发运行为 84 TP、0 FN、0 FP、41 TN、1 benign unknown；125/126 扫描完整且无 error/not-run。该运行重复、无冻结摘要、标签未经独立复核，`detectionGatePassed=false`。策略矩阵 02 有 32/32 次运行和 15/15 分支回执，但绑定较早源码且输入均为 development，`executionBranchGatePassed=false`。两者均不代表候选留出或真实模型验收。

Landlock ABI 4 在当前主机仅 `partial`，不约束网络且未消除 mtime 缺口。production CLI 尚未接入受监督 Bubblewrap executor；其 shell/Git 启动探针在此主机 fail closed，结构化 executor seam 仍待用户明确确认。匹配线上 tokenizer/token offsets、真实模型请求、真人批准、冻结留出、完整生产隔离、法律复核、官方提交规则及回执均未完成。G0—G5 保持开放，2026-10-22 是用户指定的项目目标。

归档清单、自检和解包后 builder 重建结果见本目录的 `results.json` 与 `extracted-rebuild-check.json`。
