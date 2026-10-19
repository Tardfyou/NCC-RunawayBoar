# G0 Bubblewrap 只读根挂载接入开发记录

日期：2026-10-19。本记录描述本机开发实现和回归，不是完整生产隔离证明。

## 实现

`src/runtime/landlock.ts` 的 `spawnLandlocked()` 现在由 Bubblewrap 包装启动器：先将宿主 `/` 作为只读根挂载，再将每个经检查的 `readWrite` grant 作为单独可写 bind；`/proc` 和 `/dev` 使用 Bubblewrap 提供的隔离挂载。Landlock 继续按 `readOnly`/`readWrite` grant 收紧进程可读写路径。网络 namespace 明确共享，未增加出口过滤。

`/dev/null` 保留在 Landlock 系统读取 grant 中，但不重复 bind 到 Bubblewrap 的 `/dev`。本机回归发现重复 bind 会使子进程 `exec` 返回 `EACCES`；改用 Bubblewrap 自建的 `/dev/null` 后，真实 shell supervisor 及备份/恢复 CLI 回归通过。

## 回归与验证

`tests/landlock.test.ts` 通过真实 `spawnLandlocked()` 子进程验证：只读 grant 内的 canary 可读，`utimes` 返回 `EROFS`，前后 mtime 与宿主文件内容不变；显式可写 grant 内允许写入并修改 mtime。既有 Landlock 拒绝回归接受只读挂载产生的 `EROFS`。

[源码绑定验证](verification-development-20261018T175837Z.json)通过冻结安装、类型检查、322/322 全量测试、构建、24 个模块导入和 CLI help；120 个输入摘要在检查期间稳定。摘要不覆盖文档或报告文件。真实模型请求与真人批准均为 0。

## 未关闭边界

该改动使生产 CLI 子进程拥有只读宿主根及显式可写目录，但不证明所有 profile、主进程、日志/spill/附件及后台进程都受同一边界保护。网络与宿主共享；Landlock ABI 4 状态仍为 `partial`。动态 mount、同 UID 并发修改、完整元数据操作面、临时资源上限、完整生产部署和真实模型/真人验收仍缺证。G0/T20 与 G0—G5 均保持未关闭。
