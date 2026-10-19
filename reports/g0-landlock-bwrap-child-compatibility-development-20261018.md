# G0 Landlock 与 Bubblewrap 子进程兼容性补充探针

日期：2026-10-18。此报告补充生产启动器和 `isolatedShell` 的进程边界分析。它记录固定命令的手动启动探针和静态调用链核对，不构成完整 production profile、G0/T20 或赛题验收。

## 调用链

独立 CLI 由 `production-launcher` 调用 `spawnLandlocked()`；`landlock-run` 在当前进程设置 `PR_SET_NO_NEW_PRIVS`、施加 Landlock 文件路径规则，再 `exec` Node。启用 `isolatedShell` 时，`ProtectedSession.create()` 在注册 shell 工具前执行 `LinuxSandbox.probe()`；该沙箱随后直接启动 `/usr/bin/bwrap`。相关实现见 [production launcher](../src/production-launcher.ts)、[Landlock adapter](../src/runtime/landlock.ts)、[session 初始化](../src/runtime/session.ts#L275) 和 [shell sandbox](../src/runtime/sandbox.ts#L52)。

## 手动对照

环境为 Linux `6.8.0-71-generic`、Bubblewrap `0.9.0`（SHA-256 `e318903862396f96de3df57264e0158682b952fd3fb53ac23d876413e7b30f71`），Landlock helper 为锁定的 `@deepseek-ai/node-addon-system@0.1.2`。探针只运行固定的 `/usr/bin/true`；没有写宿主文件。

| 启动形态 | 结果 | 观察 |
| --- | --- | --- |
| 宿主直接启动 Bubblewrap；`setpriv --no-new-privs`；`--unshare-all --unshare-user --disable-userns --ro-bind / /`，并建立 `/proc`、`/dev`、限额 `/tmp` | 退出码 0 | Bubblewrap 只读根挂载能在此 host 进程中完成；`no_new_privs` 单独存在时不阻止它 |
| `landlock-run --rw / --` 启动与 `LinuxSandbox` 相同的 Bubblewrap 基础参数（`/usr` 只读、merged-usr symlink、`/proc`、`/dev`、限额 `/tmp`） | 退出码 1 | `strace` 捕获 `mount(NULL, "/", NULL, MS_REC|MS_SILENT|MS_SLAVE, NULL) = -1 EPERM`，Bubblewrap 报 `Failed to make / slave: Operation not permitted` |
| Landlock 仅授予生产式 runtime/proc 路径，尝试 root bind；再将 `/proc/self` 扩为读写 | 退出码 1 | Bubblewrap 在 UID map 设置阶段报告 `Permission denied`；继续扩大到 `/rw /` 后仍在 mount propagation 阶段得到 `EPERM` |

`--rw /` 仅用于固定可信探针，以排除某个路径 grant 不足；它不是生产策略。将 helper 放宽到 `/` 后仍在同一挂载 syscall 失败，说明当前启动链的障碍不是某个遗漏的文件路径。`setpriv --no-new-privs` 对照退出为 0，说明单独的 `no_new_privs` 不是该差异的解释。探针未进一步归因到内核或 LSM 的内部拒绝原因。

这与“外层 Bubblewrap 内再创建 user namespace”的失败是不同的阻碍：本次 Landlock 子进程探针没有外层 Bubblewrap，但它仍不能完成 Bubblewrap mount 初始化。由此，直接在当前 production-launcher 派生的 Landlock 进程下运行 `LinuxSandbox.probe()` 或 shell Bubblewrap，在本机不能建立所需隔离。静态调用链显示 `isolatedShell` 会在会话创建时先执行该 probe 并失败关闭；此处没有用真实 profile 执行完整 CLI，故该结论是调用链与低层探针的组合证据。

## 架构影响

当前主机上不能把 `ro-bind / /` 直接嵌入 Landlock 管理的 `LinuxSandbox`：子进程在挂载初始化处被拒。外层 Bubblewrap 也会引入 namespace 嵌套问题。由未受该 Landlock domain 约束的可信同级监督器启动 Bubblewrap，是可继续评估的执行模型；[评测 broker](../scripts/eval-bwrap.py) 展示了同级启动和有界 RPC 的机制，但它只接受评测夹具路径，不能直接复用作生产 broker。生产实现必须独立校验授权目录、文件描述符/inode、命令和资源预算，并证明客户端不能把 broker 当作通用宿主进程启动接口。

只读绑定整个宿主 `/` 仅证明写入/mtime 的挂载语义，不限制读取，因此会扩大 Agent 可读内容；该探针不是可接受的生产 mount tree。新架构还须保留精确读取范围、授权写入范围、网络出口和应用正常工作路径。即使 broker 恢复 shell 执行，它也不会单独消除 Node/dsh 主进程的 Landlock mtime 缺口。TDD 测试 seam 的用户确认仍待回复；本轮没有改源码或新增测试。

## 限制

没有通过完整 CLI/profile 执行 `isolatedShell`，没有验证生产 broker、workspace/state/Git 多路径授权、网络或读保密性；没有检查所有元数据权限、动态挂载或进程树资源聚合。Bubblewrap 的只读根探针与本报告均为本机开发探针，不能关闭 G0/T20。Landlock ABI 4 的 `partial`、网络限制、真实模型、真人批准、匹配 tokenizer 和 G0—G5 的其他缺项维持原状态。
