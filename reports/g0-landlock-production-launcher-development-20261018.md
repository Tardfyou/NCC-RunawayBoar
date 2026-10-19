# G0 Landlock 生产 CLI 启动边界开发复验

日期：2026-10-18。该报告记录 CLI 启动路径的实现和开发验证；不构成 G0/T20 通过、完整生产隔离或赛题验收结论。

## 实现

`pnpm start` 与 `ncc-runawayboar` bin 现在进入 `src/production-launcher.ts` 构建产物。启动器读取严格 profile 并计算 Landlock 文件系统路径授权，再由固定版本 `@deepseek-ai/node-addon-system@0.1.2` 的 `landlock-run` 在 Node CLI 启动前建立限制。运行目录使用每次创建的私有临时目录；不把安装仓库根设为子进程当前目录。只读授权包含 Node/系统运行时、程序依赖与必要的配置、策略、凭据、任务及工作区；写授权来自 profile 工作区和私有证据状态。报告/检视/原文导出单独授权私有证据目录和输出父目录。

不支持 Landlock、helper 缺失或规则建立失败时，CLI 不启动。`partial` 会在 stderr 明示并继续执行内核支持的文件系统限制。启动器不建立网络规则；应用层 HTTP、MCP 和模型 adapter 的准入仍然不是 OS 网络出口边界。程序化 `ProtectedSession` API 不经独立 CLI 启动器，调用方仍须提供可信宿主边界。

## 验证

[源码绑定检查](verification-development-20261018T044033Z.json)记录冻结锁文件安装、类型检查、308/308 测试、构建和 24 个构建模块导入全部通过；113 项输入摘要稳定。真实模型请求与真人批准均为 0。

新增 `tests/landlock.test.ts` 使用固定 helper 在受限 Node 进程中验证：主线程、Worker 与 `child_process` 对未授权 canary 的读取和内容写入均被拒绝；授权目录读写正常；`/proc/self/status` 可读而同 UID 宿主测试进程的 `cmdline` 不可读；授权根搬移后 helper 在执行命令前失败。启动器将 `/proc/self` magic link 原样交给 helper，避免在父进程中解析为错误 PID。`tests/profile.test.ts`、`tests/profile-mcp.test.ts`、`tests/impacts.test.ts` 和 `tests/report.test.ts` 的独立 CLI 场景均通过生产启动器执行，覆盖 loopback 模型、双上游 MCP、TTY 一次确认、证据导出及 symlink 证据目录拒绝。

[同机新目录部署复现 09](clean-deployment-development-20261018-09/summary.md)在未含 `node_modules`、`dist`、`.runtime` 或 `.git` 的解压副本中离线安装，并通过同一 308 项测试、构建、24 模块导入和编译版 `pnpm start --help`。此过程仍共用同机系统工具与 pnpm 内容缓存，不能代表新机器或完整生产环境部署。

## 限制

当前主机 Landlock ABI 为 4；锁定 helper 报告 `partial`，因为当前 ABI 不包含它要求的 `IOCTL_DEV` 权限。此前单独 helper 探针证明 regular-file 内容写入拒绝和 exec 子进程继承，但时间戳更新曾在只读范围外成功。本轮回归只验证文件读取和内容写入，未覆盖所有元数据操作，也未测试设备访问、所有 fd 传递路径或动态 mount 替换。

helper 没有网络规则，且不能按目的 IP/主机名限制 TCP；当前实现也不限制 UDP/DNS。子进程与 Node 共享宿主 mount/PID/network namespace。只读 proc 授权已缩至 `/proc/self`，并验证当前受限进程看不到同 UID 宿主进程的 `cmdline`；PID namespace 仍共享，未验证所有内核元数据接口。Native provider 仍运行在宿主 Node 进程，规则授权也不代表任意程序化宿主代码被覆盖。

这项集成推进了独立 CLI 的文件系统隔离证据，但完整主机文件访问、网络出口、临时资源限制、真实模型/真人确认与清洁生产部署仍未验收；G0—G5 保持开放。
