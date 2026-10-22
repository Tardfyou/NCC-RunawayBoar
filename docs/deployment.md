# 部署与运行

更新：2026-10-20。当前工程按 A 人员维护运行时执行边界，详细交接见 [A 人员文档](a-runtime-handover.md)。开发宿主 Landlock 为 partial；独立 Linux 7 VM 已实际完成 full strict 验证，见 [目标记录](../reports/verification-strict-target.json)。

原生交互入口为 `pnpm run dsh`：自动构建、启动官方 dsh Web profile、加载防护并注册固定工作区。配置与工具范围见 [原生 dsh 启动说明](native-dsh.md)。该交互开发入口与下文 strict 生产 CLI 分开使用。

面向 Windows/macOS 双击启动的目标形态见[桌面交付设计](desktop-delivery-design.md)：桌面应用包含 Agent 对话和防护总台，安装/初次配置及应用内均提供 SSH 连接 Linux 常驻服务、本机 WSL2/受管 Linux VM 两种运行方式；本机环境按需准备和授权。实现与缺口见[桌面台账](desktop-delivery-progress.md)，新常驻服务部署见 [deploy/service](../deploy/service/README.md)，桌面构建见 [deploy/desktop](../deploy/desktop/README.md)。下文保留 strict 单次任务与原开发入口的部署方法。

## 环境与构建

Linux、Node 24+、pnpm 12.10.1、C 编译器、Python 3、Git、Bubblewrap 和 util-linux。原生文件 provider 要求 `/proc/self/fd`。不具备命名空间权限、native helper、证据写入或执行器保护时拒绝启动，不降级为宿主 shell。

```bash
pnpm install --frozen-lockfile
pnpm typecheck
pnpm test
pnpm build
```

`build` 包括离线 UI、`renameat2(RENAME_NOREPLACE)` helper 与 TypeScript。生产启动器使用经验证的 XDG_RUNTIME_DIR（默认登录 runtime 或服务 RuntimeDirectory），保持每任务私有 tmpfs scratch、宿主网络 broker 和独立 Bubblewrap supervisor。评测使用与宿主相同的 Node 二进制，避免系统 Node 版本不同。

## 严格目标环境

使用 [strict 部署模板](../deploy/strict/README.md)。专用任务身份不能修改工作区祖先、保护代码、策略或控制配置；工作区与状态/凭据目录不重叠。read/write/Git 根的整个祖先链必须不可被任务身份 rename/chmod。strict 还要求实际 full Landlock、网络隔离以及 CPU≤400%、memory≤20 GiB、swap=0、tasks≤256 的进程树限额。

```bash
pnpm a:preflight --config /srv/ncc-control/profile.json
sudo systemctl start ncc-agent.service
```

预检返回 0 表示已检查条件满足；2 表示缺失条件；1 表示配置/探针错误。不提供 profile 时 roots 未检查，ready 不会为 true。预检不打开 API Key、不请求模型；启动器仍会在真实运行路径复核条件。

开发 profile 必须显式设置 `isolationMode=development`，它不能作为 strict 验收。容器共享宿主内核；旧内核 partial 不能靠容器配置变成 full。

## 配置与工具范围

profile 声明模型 endpoint/provider/model、私有 API Key 文件、宿主 read/write/exec/transfer/delegate 上限、准确 read/write 根、网络 origins、MCP、可选委派及本地 Git。完整模板见 `configs/profile.example.json`，收敛的 strict 起点见 `deploy/strict/profile.json`。真实凭据不写入仓库。

模型 adapter 固定 HTTPS 目标、禁止隐式代理/重定向/自动重试，认证头仅在最后一跳注入。开发回环 HTTP 需同时声明 `allowInsecureLoopback` 与精确 private address 例外。只开放有界文本/工具 JSON，不宣称 SSE、图片或二进制上传支持。

原生 read/write/edit 使用 fd 锚定、对象/版本复核与管理员范围。敏感权限、自启动、凭据及硬链接写入不能通过确认解除。shell 只支持可分析且执行器具有明确效果语义的命令；不支持的动态解释器、任意网络 shell 和后台进程拒绝。Git 使用配置净化的受控快照、本地 bare remote、固定 ref 和旧值核验；不包含任意网络 Git。

子 Agent/MCP 效果进入相同准入与结果扫描，权限只收窄。五组策略均有 allow/ask/deny；审批展示原任务、动作/目标、风险、call ID 与策略版本。终端逐次输入 `APPROVE ONCE`；无真实答复者默认拒绝。参数、目标、任务、策略或数据版本改变后旧批准失效；超时/取消的晚到答案不执行。

## 证据、报告与恢复

state 目录须属于宿主当前身份、0700、无符号链接。首次创建私有 32 字节 `evidence.key`；已有数据库缺钥时拒绝生成替代钥。API Key 文件须0600、当前身份所有、单链接普通文件。普通报告只释放已证明公开的来源前缀，原始调用参数/结果与秘密留在加密库。

```bash
pnpm start --report --state-directory /private/state --output /private/new-report.html
pnpm start --inspect --state-directory /private/state --output /private/new-index.json
pnpm start --raw-event EVENT_UUID --reason '核验指定证据' --state-directory /private/state --output /private/raw.json
pnpm start --backup --state-directory /private/state --output /private/archive/new-snapshot
pnpm start --restore /private/archive/new-snapshot --key-file /private/keys/evidence.key --state-directory /private/new-state
```

输出必须是新路径；原文和快照要求私有父目录。先持久写入访问审计，再释放内容。备份不含密钥，原密钥须单独保管；丢钥不能恢复。

恢复先验证密钥、链、配额和暂存状态，再通过同父目录 fd 的内核 `RENAME_NOREPLACE` 发布。reservation 在 mkdir 前写入；进程死于 owner marker 建立前时，仅回收有有效 reservation 的空目录，不删除未知非空内容或活 owner。缺少 namespace/guardian 证明时保留孤儿。

程序化 `ProtectedSession.create({…options,resumeSessionId})` 只恢复验证通过的 root/子树与风险状态；未结案工具记 unknown，不重放调用或自动重提任务。已发生副作用不回滚。启用前由宿主核验外部效果。未启用的 spill/附件、全部断电边界与独立尾锚不属于当前恢复证明。

## 生命周期和故障

证据/来源/数据/任务历史均有累计配额，写入失败或状态超限关闭后续准入；不淘汰旧秘密换取放行。broker 限连接和输入帧等待，在关闭时中止活动传输并销毁空闲连接，等待实际 server 退出后清理自己的 socket。解析、模型、shell 和根任务超时/取消均有有界出口。未知远端效果保持 unknown，不自动重试。

部署模板使用 systemd control-group 排空后代，scratch/凭据/证据各有独立权限。完整断电、独立新主机及真实模型部署仍须另行验收。本机开发回归与五组三态结果见 [测试流程](test-process.md) 和 [当前验证](../reports/a-runtime-validation.md)。
