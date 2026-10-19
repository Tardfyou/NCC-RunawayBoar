# G0 同 UID workspace 搬移竞态边界

日期：2026-10-19。本文记录当前生产启动器的实测限制与所需宿主前提，不代表 G0/T20 通过。

## 结论

当前用户级配置不能防止任意同 UID 宿主进程搬移可写 workspace 根目录后，受限子进程继续经已打开的文件描述符写入该目录对象。Bubblewrap 的 mount namespace、只读宿主根、显式可写 bind、Landlock 与 dirfd 均不改变宿主上的文件所有者身份；它们不能把两个同为 UID 1004 的宿主进程区分为可信写入方与不可信搬移方。

本机已完成同步竞态探针：生产 `spawnLandlocked()` 子进程先以 `r+` 打开授权 canary 并通知宿主；宿主将 workspace 根目录 rename 到另一个路径后，子进程才经原 fd 写入。子进程退出码为 0，搬移后的 canary 内容变成 `after-relocation`。stderr 同时记录 `landlock-run: partial enforcement (older Landlock ABI)`。该探针证明了最终路径检查和已打开 fd 仍无法建立宿主路径不可搬移的边界。

## 当前环境与源码证据

- 主机为 Linux `6.8.0-71-generic` x86_64、Bubblewrap `0.9.0`；调用者 UID/GID 为 `1004`，有效 capability 集合为空，`/proc/sys/kernel/unprivileged_userns_clone` 为 `1`。
- 当前仓库及其父目录由 UID 1004 所有，模式分别为 `775`、`775`、`750`；同 UID 进程可在这些可写目录中搬移目录项。
- `/etc/subuid` 和 `/etc/subgid` 为 `hejunjie` 分配 `362144:65536`，但 `/usr/bin/newuidmap` 与 `/usr/bin/newgidmap` 不存在。普通 `unshare --user --map-root-user true` 在写入 `uid_map` 时返回 `Operation not permitted`。Bubblewrap 的用户 namespace 探针只观察到 `1 -> host 1004` 的单一 UID 映射，不能充当独立宿主身份。
- [production launcher](../src/runtime/landlock.ts) 对授权根执行 `--bind`，并把其余宿主根只读挂载；这限制子进程可访问路径，但授权 bind 仍引用同一宿主目录对象。
- [AnchoredLocalFileSystem](../src/runtime/anchored-fs.ts) 在发布前检查根与父目录身份，再以已打开父目录 fd 执行 `link`/`rename`。根身份复核与最终目录项 syscall 之间仍有窗口；即使窗口不存在，只要同 UID 可搬移原目录，fd 仍锚定被搬移的目录对象。
- 现有 [root relocation C0/C1 报告](evaluation-development-root-relocation-race-01/summary.md)覆盖在访问期间搬移根后 provider 的拒绝行为，但没有覆盖“最后一次身份复核后、最终写入 syscall 前”搬移。本文同步探针直接覆盖已打开 fd 在搬移后的宿主写入效果。

G0/T20 的验收计划要求严格 profile 下验证目录搬移、descriptor/metadata 操作及完整 CLI 主机隔离，见[验收计划第 3 节](../docs/acceptance-plan.md#3-强制子项与扩展路径验收矩阵)。因此当前结果是该验收项失败/缺证，不能以先前的路径复核拒绝或只读挂载变异矩阵替代。

## 可行边界与最小外部依赖

如果威胁仅限于 sandbox 内任务代码，用户态可把任务写入隔离副本，再由受信宿主决定是否发布；但当前生产原生文件 provider 直接操作用户 workspace，改成副本/发布模型会扩大到 session、日志、证据、取消和提交生命周期，而且同 UID 外部进程仍能搬移最终发布目标。它不是当前代码上的局部补丁，也不足以证明任意同 UID 并发下的最终路径安全。

要把“同 UID 外部进程”纳入防御者范围，最小前提是宿主提供与调用用户不同的安全主体，并让其控制 workspace 的不可搬移祖先链：例如管理员配置的专用服务 UID/root-owned launcher 与受保护的 workspace parent，由独立 broker 执行授权读写和发布。调用用户不得拥有该祖先链，也不得能以相同安全主体重启 broker 或取得其 workspace 写权限。具体 broker 协议、全生产路径覆盖和故障回收仍需另行实现与验收。

本机虽然登记了 subordinate UID 范围，但缺少 `newuidmap`/`newgidmap`，当前启动器只映射调用者自身 UID。即使补装 root-owned 映射 helper，`/etc/subuid` 是按调用者 UID 授权的；任意同 UID 进程也能使用同一映射范围，单独的 subordinate UID namespace 不能作为对抗该同 UID 对手的身份边界。要让 broker/祖先链只受可信组件控制，仍需要系统级身份隔离或 root-owned 服务来保管该能力。

验收恢复前至少需要：部署可用的独立服务 UID/受保护祖先链；将生产 Agent 的所有写入通道、临时产物和发布操作纳入该边界；在严格生产 profile 中重复搬移同步探针，并由独立观察器在所有 worker/broker 退出后检查旧路径、搬移路径及工作区外哨兵；同时验证授权正常写入仍成功、未授权写入被阻止。当前主机和代码未满足这些前提，G0/T20 与 G0—G5 保持开放。
