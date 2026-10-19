# G0 Production Bubblewrap Adapter 路径审计

日期：2026-10-18。此报告补充 `isolatedShell`、受控 Git 与 production launcher 的调用链审计。证据由当前源码静态路径和[Landlock/Bubblewrap 手动探针](g0-landlock-bwrap-child-compatibility-development-20261018.md)组成；没有执行完整 profile，也没有修改源码或测试。

## 生产调用路径

`production-launcher` 以 Landlock helper 启动 Node CLI。`runProfile()` 创建 `ProtectedSession` 时没有传入 `executorLauncher`；CLI 只向 `runProfile()` 提供取消信号和可选的终端批准器。虽然 `ProtectedSessionOptions` 支持可信 `executorLauncher`，该注入点目前只对直接调用 `ProtectedSession.create()` 的宿主开放，未贯通独立 CLI。

| Profile 能力 | 会话初始化调用 | 结果 |
| --- | --- | --- |
| `isolatedShell: true` | 创建 `LinuxSandbox`，执行 `LinuxSandbox.probe()`，再注册 `exec` 工具 | 在本机 Landlock 子进程挂载探针处收到 `EPERM`，工具不会注册 |
| `git` 已配置 | 创建 `GitExecutor`，执行 `GitExecutor.probe()`，再注册 Git 工具 | 复用相同的 `LinuxSandbox.probe()`，因此遇到相同的 fail-closed 结果 |

当 profile 同时启用 Git 与 shell 时，Git probe 先运行并会先失败。两种能力均在 `session.submit()` 前探测；本报告没有运行真实 profile 来确认所有启动副作用。

Git 命令使用 `execFileSync(bwrapExecutable(...))`，Bubblewrap 以只读 `/usr`、限额 tmpfs 和隔离 namespace 运行可信 `/usr/bin/git`，仅把每次生成的快照 bind 到 `/git`。生产 launcher 把 `TMPDIR` 指向本次私有 scratch，所以候选 supervisor 还必须验证 Git 快照属于该次运行的 scratch，并将它限制为只读/写入快照所需的挂载。shell 则通过已打开文件描述符执行精确普通文件 bind；两条路径共用 Bubblewrap 启动机制，但挂载源授权不同。

## Interface 与候选模块

当前 `BwrapLauncher` 只有可执行文件路径和 SHA-256；`LinuxSandbox` 与 `GitExecutor` 都可接收它，但 `runProfile()` 和 CLI 没有将 launcher 传入 `ProtectedSession.create()`。仅有路径/hash 校验不能启动或监督外部 broker，也不能配置每次运行的本地 IPC 端点。

候选深模块是一个由 production launcher 拥有生命周期的同级 Bubblewrap supervisor。它在 Landlock CLI 子进程启动前就绪，CLI 侧通过受信 transport adapter 发起一次有界执行；supervisor 负责解析和拒绝未知挂载参数、校验传入 FD 的身份/访问模式、只接受 shell 精确文件或当前运行 Git 快照、固定 `/usr/bin/bwrap`、限制输出/时长/并发、处理取消并回收子进程。通道丢失、broker 缺失或校验错误必须 fail closed，不回退为宿主 shell 或 Git。

该模块需从外部 interface 隐藏 RPC 帧、FD handoff、启动器参数与清理细节；一个直接 Bubblewrap adapter 和一个同级 broker adapter 是实际存在的两种 transport。评测用 [eval-bwrap.py](../scripts/eval-bwrap.py) 证明本机可用同级启动机制，但其 fixture 根与可接受挂载范围不满足 production 授权，不能复用作生产服务。

supervisor 只恢复 Bubblewrap 子进程执行能力。它不会修复 Node/dsh 主进程的 Landlock mtime 缺口或建立模型/MCP 网络出口。把宿主 `/` 整体只读挂入沙箱只限制写入，不限制读取，会扩大 Agent 可见的宿主内容；生产挂载仍须保留精确读取和写入范围。模型 HTTP 目前在受 Landlock 的 Node 进程内运行，若未来把整个 CLI 移入无网络 namespace，还需单独设计受限网络代理。

## Proposed test seam pending confirmation

The proposed public seam is a host-injected structured executor used by both `LinuxSandbox` and `GitExecutor`, passed from `production-launcher` through `runProfile()` into `ProtectedSession.create()`. Its request should identify a shell operation or Git snapshot/publication operation, the exact authorized mounts or file descriptors, and explicit time, output, cancellation, and concurrency budgets. It must not expose raw Bubblewrap argv or the broker's RPC/SCM_RIGHTS protocol to either consumer. This is a proposed interface name and boundary, not an existing implementation decision.

Tests at that seam should exercise the real same-level supervisor through the production launcher. Shell cases should prove an authorized exact-file write succeeds while an unapproved file and mtime write are denied. Git cases should prove status, commit, and configured local publication work while repository config, hooks, alternates, and non-run-owned snapshot paths are never exposed to Git. Failure cases should prove a missing supervisor, malformed request, mismatched descriptor/inode, cancellation, timeout, output overflow, and process exit fail closed and leave no broker, socket, child, or scratch resource behind. One positive model HTTP and MCP path should remain usable through the existing Node process.

This seam does not cover the Node/dsh process's mtime or network egress; those remain separate production gates. Confirmation is still required before adding these tests or changing the launcher/executor implementation. An alternative is to make the complete CLI invocation the only test seam; that tests more wiring in one step but gives less direct contract coverage for the two executor consumers.

## 需要的验证

实现前需要确定生产 broker 的测试 seam，并覆盖两种现有消费者： shell profile 的授权写入成功、未授权内容/mtime 写入拒绝、取消/超时/输出上限；Git profile 的状态/提交/本地发布功能及对配置、hooks、快照路径的拒绝；无 broker、坏帧、FD 与 inode 不匹配时的 fail-closed；进程退出后 broker、socket 和 scratch 清理；真实模型 HTTP 与 MCP 正常路径仍可用。主进程未授权 mtime 与网络出口必须另设验收，不应由子进程测试代替。

先前 `spawnLandlocked` 真实子进程测试 seam 的用户确认仍未收到。本轮没有写测试；该报告是生产路径审计和候选模块设计，不是对 broker 的批准或 G0/T20 通过结论。
