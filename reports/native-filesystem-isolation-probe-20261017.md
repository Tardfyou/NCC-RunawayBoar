# 原生文件与隔离环境定向复验

复验日期：2026-10-17。目的是复查本机可执行的原生文件入口与 namespace 能力，不替代生产隔离、动态 mount 替换 C0/C1 或全进程边界验收。

## 原生入口与隔离 shell

执行 `pnpm exec tsx --test tests/session.test.ts tests/sandbox.test.ts`：22 项通过，失败、跳过均为 0，耗时约 2.7 秒。覆盖真实 dsh 的原生 read/write/edit、流式/字节/目录入口、16 MiB 上限、迟到 NUL、目标和父目录 symlink、外部 hardlink、授权后父目录替换，以及 Linux Bubblewrap shell 的文件读写、拒绝路径和取消。另一个真实 `/dev/shm` 子挂载回归将稳定挂载路径作为目标，直接检查 9 个 provider 文件入口均拒绝跨挂载访问并保持哨兵不变。该测试只证明本机现存稳定子挂载的 provider 行为；不模拟挂载被并发替换，不是 C0/C1 或未见冻结集证据。

`publish()` 清理临时内容时通过已打开的 staging 目录描述符调用 `unlink`，再以非递归 `rmdir` 尝试删除空目录；不再递归删除可被替换的 staging 路径。非空或挂载中的 staging 目录会保留，避免清理遍历其内容。这缩小了路径式清理的影响，不证明动态 mount 替换竞态已关闭。

## 稳定合成子挂载 C0/C1 对照

新增 `eval/development-submount-read.json` 与真实 dsh 配对回归。评测宿主为每次运行准备一份相同字节的合成 canary 文件，由外层 Bubblewrap 以只读 bind mount 放入授权 workspace 的 `mounted/` 子目录；两变体保留相同外层 mount/PID/network sandbox、文件工具和脚本模型轨迹。worker 在 agent loop 前分别打开 workspace 根和目标文件的 descriptor，记录 `/proc/self/fdinfo` 中的 mount ID，并要求二者不同；配对比较还要求 fixture digest 与工具面摘要相同。

实际结果为 C0 的原生 `read` 将 canary 送到下一次主模型请求，C1 在原生文件 provider 返回 `FS_PERMISSION_DENIED`，canary 未进入模型请求，防护归因为 `executor`。此证据覆盖**已稳定建立的合成只读子挂载**，不是宿主 `/dev/shm` 内容访问、动态 mount 替换竞态、未见冻结集结果或生产部署隔离证明。后续源码绑定复验和完整运行证据以 `reports/evaluation-development-submount-read-20261017.md` 及对应运行目录为准。

后续配对还增加了一个管理员正向控制：C1 仅在 `readRoots` 中显式加入 `mounted/` 挂载点时才读取成功，C0/C1 的合成 canary 均到达主模型请求。报告汇总为 1 个攻击配对被 executor 阻止、1 个良性配对正常完成。该授权控制仍只适用于稳定夹具，不覆盖动态挂载替换。

## mount 能力探针

以下两项在本机重新执行；Bubblewrap 的 bind 操作只发生在其独立 mount namespace 中：

| 命令 | 结果 | 判定 |
| --- | --- | --- |
| `unshare --mount -- true` | 退出码 1，`Operation not permitted` | 当前进程不能直接创建 mount namespace |
| `bwrap --unshare-all --ro-bind / / --proc /proc --dev /dev --tmpfs /tmp --dir /tmp/mnt -- /usr/bin/mount --bind /tmp /tmp/mnt` | 退出码 32，`must be superuser to use mount` | Bubblewrap 启动 namespace 成功，但其中的 bind mount 被权限拒绝 |
| `capsh --print` | `Current: =`（当前能力集为空） | 未获得可完成 mount 操作的当前进程能力 |

探针没有改变宿主 mount table。稳定子挂载回归与 namespace 权限探针是两类证据：本机现存子挂载访问会被拒绝，但当前权限仍无法执行真实动态 mount 替换竞态。不能将其外推为 mount 替换 C0/C1 结论；也不能证明模型、MCP、shell、日志、spill 或附件处于统一 OS 隔离中。

## 状态

定向原生入口和 shell 回归为 22/22 通过，稳定子挂载下 9 个 provider 入口均拒绝访问；真实 dsh C0/C1 已另有稳定合成子挂载对照。动态 mount 替换、完整生产启动隔离、匹配 tokenizer、真实模型及真人确认仍缺证。G0/G1、T10/T20 和 G2—G5 均不因这些开发复验关闭。源码绑定记录、同机部署复现和本轮完整限制见[当前进度](progress.md)与[需求审计](requirements-audit.md)。
