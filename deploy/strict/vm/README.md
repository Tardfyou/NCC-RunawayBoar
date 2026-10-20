# 独立 strict 验证 VM 与真人审批入口

实测环境：Ubuntu 26.04.1、Linux 7.0.0-34-generic、Node 24.18.0、2 vCPU/4 GiB KVM VM。宿主 Linux 6.8 的 partial 与 VM 的 full 分别记录；容器仅承载 QEMU，验证使用的是客体内核。硬件规格属于本次合成任务实测，不是最低生产配置。

[同版验证记录](../../../reports/verification-strict-target.json)包含内核 full、九项预检、实际文件/命令/HTTP/Git/子 Agent 效果、同 UID 根搬移被拒、运行目录退出清理和 18 项运行时源码摘要。真实模型请求=0、真人批准=0；HTTP 模型端点为 VM 内脚本夹具。它不替代 N24 独立操作者或正式模型评测。

## 本工作区已启动的目标

从服务器连接回环端口 4222，密钥位于工作区外层 `工具/strict-vm/access`（不在 Git 仓库）。Web 观测台使用宿主 4173，独立于 VM。

```bash
ssh -i '工具/strict-vm/access' -p 4222 -o UserKnownHostsFile='工具/strict-vm/known_hosts' ubuntu@127.0.0.1
```

VM 源码 `/opt/ncc/app`、固定 Node `/opt/ncc/runtime/bin/node`、受保护工作区 `/srv/ncc/workspace`、本地 bare 远端 `/srv/ncc/git`、控制目录 `/srv/ncc-control`。标准 one-shot 单元是 `ncc-agent.service`，所有工具经过 full Landlock、受保护祖先、网络 broker 与实际 cgroup 限额。API Key 是明确的合成夹具；代码与策略 root 所有，任务身份没有登录 shell。

## 重建

1. 在具备 `/dev/kvm` 的 Linux runner 上，用本目录 Dockerfile 构建 `ncc-a-kvm:20261020`。准备 Ubuntu 26.04 cloud image、临时 SSH 公钥 cloud-init user-data 和 meta-data；hostname 必须为 `ncc-a-strict`。
2. 本次 image SHA-256 为 `8800651811af9a85465ad1d552add729947bb16488dddb4a9b5305a3d97332b2`，已与 Ubuntu HTTPS 发布的 SHA256SUMS 核对。保留已校验的 base.img；若重新下载字节不同，重新检查版本并复测，不沿用旧证据。
3. 将 base.img、user-data、meta-data、boot.sh 放到 runner 的私有目录，通过 `/data` 挂入 QEMU 容器；只映射 `127.0.0.1:4222:4222`，提供 `/dev/kvm`，分配至少本次 4 GiB/2 vCPU。boot.sh 创建独立 overlay 与 cloud-init 盘。
4. 客体 cloud-init 设置测试用户公钥，并在客体内将 `kernel.apparmor_restrict_unprivileged_userns=0`；该设置只在独立客体生效。安装配置由 bootstrap-target.sh 完成，namespace/full 探针必须实际通过。
5. 打包当前 `src scripts tests eval policies configs vendor web deploy dist node_modules` 与 package/lock/tsconfig 到客体 `/opt/ncc/app`；提供 Node 24 二进制 `/home/ubuntu/node`。在客体执行 `bash /opt/ncc/app/deploy/strict/vm/bootstrap-target.sh`。bootstrap 只接收全新夹具，不覆盖已有 profile。

服务显式清空 capability 集，使用自己的 0700 tmpfs RuntimeDirectory/XDG_RUNTIME_DIR，允许 Bubblewrap 配置新网络命名空间所需的 AF_NETLINK。`ProtectKernelTunables` 与新 PID namespace 的 proc 挂载在本环境冲突；实际受限的 proc 可见性由 full Landlock 与 Bubblewrap 核验。`ProtectSystem`、控制组保护、无新权限和整组退出仍在实际服务中启用。

## 五组真人确认

服务器运行外层 `验收审批.sh`，或在 VM 的真实交互 SSH TTY 中执行：

```bash
sudo python3 /opt/ncc/app/deploy/strict/vm/approval-drill.py
```

输入操作者标识，再逐次审阅原任务、动作/目标、风险、参数摘要和策略版本。确实同意时输入 **APPROVE ONCE**；拒绝、取消与超时都保留实际回执。五组分别是非敏感文件扩展、命令扩展、Git 发布、子 Agent 范围和公开数据新接收方。委派后的额外文件读取有独立确认，实际提示次数与场景数分开统计。

夹具取自 `eval/development-policy-branches.json` 的五个 ask 场景；子 Agent 补显式读取和等待，以观察批准后的真实使用。仅操作这个 VM 的合成文件、本地 bare 仓库和回环 HTTP，不调用付费模型。每个根任务使用新状态目录、固定限额与一次许可；不提供全局自动批准选项。

`--rehearsal` 用真实 PTY 自动演练同一通道，**humanApprovalRuns 永远为 0**。人工模式不自动回答，要求 TTY；结果保存到 `/srv/ncc-control/results/approval-<run-id>.json`，包含每个计划场景、问题/答案事件 ID、调用/决策、效果与错误。拒绝或错误不会被删出分母。最终是否作为人工验收由真实操作者与复核人按记录确认。
