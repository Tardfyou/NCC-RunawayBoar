# 四类材料开发审阅包 v162

状态：`development-review`，不是最终提交或赛题验收结论。

本包绑定 [130307Z 源码验证](../verification-development-20261018T130307Z.json)：冻结安装、类型检查、316/316 测试、构建、24 个构建模块导入和编译版 CLI help 均通过，116 个输入摘要稳定。[部署 23](../clean-deployment-development-20261018-23/summary.md)在新目录和空 pnpm store 中下载 564 个包、复用 0 个并复现相同开发检查；该部署仍共用同机系统工具。

EvidenceStore 与 CLI 备份/恢复验证覆盖错误密钥、损坏、配额、权限、目标冲突、恢复后追加及源快照不变。CLI 在私有同级暂存目录重验数据库和单独提供的密钥，再由 Linux x64 helper 经已打开父目录 fd 调用 `renameat2(RENAME_NOREPLACE)` 发布完整 state；发布 syscall 遇到已存在目标不会替换它。新增真实子进程 `SIGKILL` 回归证明已提交 WAL 事件在重启后保留、未提交事务回滚且证据链可重建。构建及 `pnpm test` 的 `pretest` 需要 `CC` 指定的编译器或 `cc`。

CLI restore 在 `SIGKILL` 后仍可能遗留私有 `.ncc-restore-*` 暂存目录，当前没有启动回收流程。同 UID 父目录搬移、断电耐久性、多工件恢复，以及 dsh Session/WAL、spill、附件或未完成任务的完整会话恢复仍未验收。策略矩阵 02 有 32/32 次运行和 15/15 分支回执，但绑定较早源码，输入均为 development，`executionBranchGatePassed=false`；它不是留出或真实模型验收。

Landlock ABI 4 在当前主机仅 `partial`，不约束网络且未消除 mtime 缺口。production CLI 尚未接入受监督 Bubblewrap executor；shell/Git 启动探针在此主机 fail closed，结构化 executor seam 仍待用户此前提出的范围选择。匹配线上 tokenizer/token offsets、真实模型请求、真人批准、冻结留出、完整生产隔离、法律复核、官方提交规则及回执均未完成。G0—G5 保持开放，2026-10-22 是用户指定的项目目标。

归档清单、自检和解包后 builder 重建结果见本目录的 `results.json` 与 `extracted-rebuild-check.json`。

解包后重建使用随包提供的 [v161 builder](../delivery-preview-development-20261018-49/procedure.py) 和[基础归档 builder](../delivery-preview-development-20261017-19/procedure.py)。
