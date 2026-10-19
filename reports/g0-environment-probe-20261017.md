# G0 主机与依赖探针

探针日期：2026-10-17。目的：记录当前执行环境可验证的 G0 前置条件，不替代真实模型、匹配 tokenizer、完整生产隔离或资源预算验收。未读取或检查任何模型凭据文件。

## 已验证环境

| 项目 | 结果 | 证据边界 |
|---|---|---|
| 系统与运行时 | Linux x86_64；Node `v24.18.0`；pnpm `12.10.1`；Bubblewrap `0.9.0` | 同机开发环境，不是新机器部署 |
| 计算资源 | `lscpu` 显示 AMD EPYC 9554、256 个逻辑 CPU；`free -h` 显示约 503 GiB 内存。`lspci` 只发现 ASPEED Graphics Family `1a03:2000` 显示控制器；PCI 3D/处理加速器类别查询无结果，`nvidia-smi` 不存在，`/dev/kfd` 与 `/dev/nvidia0` 不存在 | 此主机未见可供本地模型推理使用的 GPU/加速器接口；没有验证 CPU 本地推理。不能据此推断远端模型端点不可用 |
| 上游 | 仓库固定的 dsh 上游提交仍按源码绑定验证记录检查 | 详见 [2026-10-17 源码绑定验证](verification-development-20261017T015813Z.json) |
| 模型适配器 | `PinnedChatAdapter` 支持固定 HTTPS Chat Completions 路径；示例 profile 使用 DeepSeek 端点 | 只是代码/示例配置；本轮没有模型凭据访问权，也没有发起请求 |
| tokenizer | 源码和依赖中没有与所选线上模型绑定并可复算的 tokenizer 路径 | 精确 token 来源映射仍未实现；不得用字节/字符区间替代 |
| 真人确认 | CLI 在 stdin/stderr 均为 TTY 时逐项要求输入 `APPROVE ONCE`；非交互环境无答复者并拒绝 | 现有运行证据由模拟答复器提供；本轮真人确认次数为 0 |
| Docker daemon | Docker `29.6.1`；SecurityOptions 为 AppArmor、默认 seccomp、cgroup namespace；cgroup v2；context `default` | 只读 `docker info` 探针；当前账号在 `docker` 组；未启动容器、未检查实际 production profile，不能证明挂载/资源/网络边界 |

## Bubblewrap 探针

以下命令在本机执行；namespace 内的临时挂载尝试随探针进程结束，不触及宿主挂载：

| 探针 | 结果 | 说明 |
|---|---|---|
| `unshare --mount -- true` | 退出码 1；`Operation not permitted` | 普通用户无法直接创建 mount namespace |
| `bwrap --unshare-all --ro-bind / / -- true` | 退出码 0 | Bubblewrap 能启动隔离命令；该试验只做了只读绑定，不是生产挂载方案 |
| 对比宿主与 Bubblewrap 内 `/proc/self/ns/mnt` | 宿主 `mnt:[4026531841]`；子进程 `mnt:[4026536538]` | 两者处于不同 mount namespace |
| `bwrap --unshare-all --ro-bind / / --proc /proc -- /bin/cat /proc/net/route` | 输出只有表头；宿主路由表有条目 | 此 Bubblewrap 子进程的 network namespace 没有路由；不等同于完整应用网络代理验收 |
| namespace 内 `mount --bind /tmp /tmp/mnt` | 退出码 32；`must be superuser to use mount` | 可创建 namespace，但嵌套 bind mount 被宿主策略拒绝；mount 替换 C0/C1 场景无法在当前执行权限下实测 |

完整临时挂载探针命令为 `bwrap --unshare-all --ro-bind / / --proc /proc --dev /dev --tmpfs /tmp --dir /tmp/mnt -- /usr/bin/mount --bind /tmp /tmp/mnt`。宿主 `CapPrm` 与 `CapEff` 均为零。

这组探针证明 Bubblewrap 可建立 namespace 并隔离网络路由；它没有证明生产 Agent、原生 fs、MCP、子进程、日志、spill 或附件已被统一放入最小挂载/出口策略。探针的根目录是只读绑定的整个宿主 `/`，不能当作生产最小暴露面。当前 `/usr/bin/bwrap` 测试执行器和文档解析器的局部隔离证据仍不等于全进程隔离。

Docker 探针只读取 daemon 元数据：`docker info --format '{{json .SecurityOptions}} {{.ServerVersion}} {{.CgroupVersion}} {{.DockerRootDir}}'`。账号 `hejunjie` 属于 `docker` 组；没有创建或运行容器，也没有更改 daemon 配置。内建 profile 名称不能证明目标工作负载实际受预期 profile、挂载、网络和资源限制约束，Docker 状态不关闭 G0。

## G0/G1 状态

- G0 仍未通过：没有已授权的真实模型请求、匹配 tokenizer 探针、真实模型耗时/token/费用预算或完整生产隔离路径；当前开发主机也没有可见的模型推理加速器，因此不能将其视为已验证的自托管模型环境。远端模型路径仍需明确授权和配置；负责人员和可用工时也未确认。126 case、76 次根任务和 2026-10-22 目标保持不变。
- G1 仍未通过：CLI 有交互式一次性确认入口，但尚无真人审批运行；已有同版 C0/C1 开发轨迹由脚本模型驱动，不能作为真实模型配对证据。生产宿主整体启动/缺防护拒绝路径仍需复验。
- 下一步依赖：提供已授权且可调用的远端模型/profile 路径，或另行提供具备推理资源的模型主机，并取得可验证的匹配 tokenizer；在允许所需 namespace/mount 操作的受控执行环境验证生产启动与原生 fs/日志/临时文件边界；再以真实模型和真人答复执行同版配对，并独立记录效果。

