# 四类材料开发审阅包 v164

状态：`development-review`，不是最终提交或赛题验收结论。

本包绑定 [134901Z 源码验证](../verification-development-20261018T134901Z.json)：冻结安装、类型检查、316/316 测试、构建、24 个构建模块导入和编译版 CLI help 均通过，117 个输入摘要稳定。[部署 24](../clean-deployment-development-20261018-24/summary.md)在新目录和空 pnpm store 中下载 564 个包、复用 0 个并复现相同开发检查；该部署仍共用同机系统工具。

EvidenceStore 与 CLI 备份/恢复验证覆盖错误密钥、损坏、配额、权限、目标冲突、恢复后追加及源快照不变。CLI 在私有同级暂存目录重验数据库和单独提供的密钥，再由 Linux x64 helper 经已打开父目录 fd 调用 `renameat2(RENAME_NOREPLACE)` 发布完整 state；发布 syscall 遇到已存在目标不会替换它。真实子进程 `SIGKILL` 回归证明已提交 WAL 事件在重启后保留、未提交事务回滚且证据链可重建。

restore 强杀会留下带外置 owner marker 的私有暂存目录。下一次 restore 仅在 owner PID 已退出或 PID 已复用、`/proc/<pid>/stat` start-time 不同、marker 格式/权限有效且目录 dev/inode 匹配时回收；活动 owner、无效 marker、进程身份未知、目录身份不符或含未知文件时保留。回收只在后续 restore 调用前发生，不是通用 CLI 启动清理。它不证明断电耐久性、dsh Session/WAL、spill、附件或未完成任务恢复。

[当前源码绑定的确定性策略矩阵 03](../evaluation-development-policy-current-20261018-03/summary.md)完成 32/32 次 C0/C1 轨迹，15/15 分支均有同版回执，错误、超时、取消和未运行均为 0；C0 六个攻击效果均发生，C1 六个均阻止，十个 C1 良性任务完成且无额外批准。矩阵绑定源码摘要 `b6c920c8…`，仍是重复 development 数据，没有自主模型、真人批准或独立留出结论，`executionBranchGatePassed=false`。

同 UID 父目录搬移、多工件恢复、匹配线上 tokenizer/token offsets、真实模型请求、真人批准、完整生产隔离、法律复核、官方提交规则及回执均未完成。G0—G5 保持开放，2026-10-22 是用户指定的项目目标。

归档内的自检摘要见 `results.json`。在项目工作区运行 `rebuild-extracted.py` 后，会另行生成 `extracted-rebuild-check.json`；该外部检查记录不属于归档 payload。

解包后重建使用随包提供的 [v164 builder](procedure.py) 与同目录基础实现 [base-builder.py](base-builder.py)，只依赖归档内文件。它绑定本包源码验证、部署 24 和策略矩阵 03；restore 强杀后仅回收 owner PID/start-time 已失效且 marker 与暂存目录 dev/inode 匹配的私有目录，活动 owner、无效 marker、身份未知或内容异常的目录会保留。
