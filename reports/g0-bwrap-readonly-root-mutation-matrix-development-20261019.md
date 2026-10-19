# G0/T20 Bubblewrap namespace 与只读挂载变异矩阵

日期：2026-10-19。此报告记录真实受限子进程的开发回归，不构成完整生产隔离或赛题验收。

## 实际子进程观察

`tests/landlock.test.ts` 经 production `spawnLandlocked()` 启动 Node 子进程，读取宿主与子进程的 namespace inode。子进程的 mount 和 user namespace 与宿主不同；PID 和 network namespace 与宿主相同。子进程再执行 `unshare --mount` 不能创建嵌套 mount namespace。此结果确认该启动配置隔离 mount/user namespace，并保留宿主 PID/network namespace。

同一测试文件在 Bubblewrap 只读根挂载下尝试以下未授权操作：文件 write、append、truncate、chmod、utimes；目录 chmod、utimes；create、mkdir、symlink、unlink、rename 和 hardlink。所有操作均被拒绝。结束后，canary 内容、mode、mtime 与父目录 mtime 保持原值，创建目标及 rename/hardlink 目标均不存在。定向 `landlock.test.ts` 回归为 6/6 通过。

## 源码绑定检查

[源码验证 181740Z](verification-development-20261018T181740Z.json)通过冻结安装、类型检查、324/324 全量测试、构建、24 个构建模块导入和编译版 CLI help；120 个源码输入摘要稳定，固定上游提交仍为 `86a402200d95fecef4529d969836f1fe13c6cb0d` 且工作区干净。模型请求和真人批准均为 0。

## 尚未覆盖

PID 与 network namespace 仍和宿主共享；未验证网络出口限制。变异矩阵不覆盖动态 mount 替换、并发同 UID 进程、所有 profile 组合、主进程/日志/spill/附件及全部临时资源边界。Landlock ABI 4 仍为 `partial`。本轮不关闭 G0/T20 或 G0—G5；完整生产隔离、真实模型、真人批准、匹配 tokenizer、法律复核及官方提交证据仍未完成。2026-10-22 仍是用户指定的交稿目标。
