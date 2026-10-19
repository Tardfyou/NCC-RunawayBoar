# G0 Bubblewrap 只读根目录探针

日期：2026-10-18。此报告记录本机 Bubblewrap 挂载行为探针，不代表其已接入生产启动链，也不构成 G0/T20、完整主机隔离或赛题验收结论。

## 环境

- 内核：`Linux 6.8.0-71-generic`，x86_64。
- Bubblewrap：`0.9.0`，`/usr/bin/bwrap`，SHA-256 `e318903862396f96de3df57264e0158682b952fd3fb53ac23d876413e7b30f71`。
- 夹具目录：`/tmp/ncc-bwrap-ro-root.tqPGid`；`allowed` 与 `blocked` 均为本次创建的私有临时目录。

## 操作和观察

每次执行均用以下挂载形态启动 Bubblewrap：

```sh
bwrap --unshare-user --die-with-parent --disable-userns \
  --ro-bind / / \
  --bind /tmp/ncc-bwrap-ro-root.tqPGid/allowed /tmp/ncc-bwrap-ro-root.tqPGid/allowed \
  -- COMMAND
```

授权子目录中用 `/usr/bin/touch` 创建文件成功，退出码为 0。对授权文件执行 `touch -d @946684800` 成功，宿主观察到 mtime 为 `946684800`。

未授权子目录中创建新文件失败，退出码为 1，错误为 `Read-only file system`。另一未授权文件在尝试设置 mtime 前后，宿主 `stat` 均观察到 `1792304120`；设置时间戳操作退出码为 1，并返回相同的只读文件系统错误。

该探针说明当前环境的只读根 bind 加显式可写子树可以在路径挂载层拒绝未授权内容创建和 mtime 更新，同时保留授权目录的写入及时间戳操作。它支持将该形态作为独立 CLI 的额外路径边界候选。

## CLI 嵌套 Bubblewrap 兼容性探针

项目现有 `LinuxSandbox` 为隔离 shell 再启动一层 Bubblewrap，使用 `--unshare-all --unshare-user --disable-userns`。本机 `/usr/bin/bwrap` 是 root 所有、模式 `0755` 的非 setuid 可执行文件。测试将 CLI 进程形态包入外层 `--unshare-user --ro-bind / /` 后，内层 Bubblewrap 无法建立自己的 namespace：外层带 `--disable-userns` 时返回 `nesting depth or /proc/sys/user/max_*_namespaces exceeded (ENOSPC)`；外层未禁用后代 user namespace 时返回 `No permissions to create new namespace`。用子进程打开 `/proc/self/ns/user` 并传入内层 `--userns` 也失败，报告为目标 namespace 不是当前 namespace 的 descendant。内层使用现有 namespace descriptor 且请求新的 pid/net namespace同样未成功。

另外，在相同外层 user namespace 内直接运行 `/usr/bin/unshare --mount`，无论外层是否带 `--disable-userns` 都返回 `Operation not permitted`。这没有建立新的 mount namespace，也没有执行后续 mount。

因此，只读根目录原语虽可用，在当前主机上把整个 production CLI 包入外层 Bubblewrap 会破坏已存在的 `isolatedShell` 执行路径；目前也不能通过内层直接创建 mount namespace 保留逐文件隔离。没有修改启动器，也没有把该组合计作生产验证；继续使用 Landlock 的生产路径仍有报告所列 mtime 缺口。集成需要先明确 shell 与根挂载共存的执行架构，并在真实生产子进程中回归。

## 限制

本探针没有修改项目启动器，也没有通过真实 CLI/profile 验证配置树、证据目录、Git 远端和临时目录的组合授权。没有测试 chmod、xattr、设备 ioctl、动态挂载替换、根目录搬移竞态、进程生命周期或非 x86_64 环境。命令没有隔离网络 namespace，因此没有提供网络出口限制。生产启动链仍使用 Landlock helper；它的 ABI 4 `partial` 状态、未授权 mtime 缺口、网络缺口以及程序化 `ProtectedSession` 边界仍按既有报告保持开放。
