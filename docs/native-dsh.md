# 自动加载防护的原生交互式 dsh

在本仓库执行：

```sh
pnpm run dsh
```

命令先构建当前源码，再调用已安装的官方 `@deepseek-ai/dsh@0.2.1-alpha.4` CLI，加载专用 profile 和 RunawayBoar 插件，打开原生 Web 交互界面。默认地址为 `http://127.0.0.1:3080`；请使用终端打印的完整链接，其中包含本次启动的访问 token。终端应先显示 `RunawayBoar 防护已加载`，再打印 `dsh web:` 地址。Web 服务依赖防护及工作区初始化完成后才监听。

此版本安装包提供的是 Web 界面；本命令不提供额外的终端 TUI，也没有另写聊天循环。模型选择、消息流、会话历史、工具卡片及确认面板继续使用原生 dsh 实现。首次部署先按 [部署说明](deployment.md)安装依赖；需要 Node 24+、Linux、`/proc`、`/usr/bin/flock`、Bubblewrap 及可用的 namespace 权限。构建还需要本项目已有的 C 编译工具链。shell sandbox 探针失败会拒绝创建会话。

## 工作区与模型

默认工作区是本仓库的 `.runtime/workspace`，会自动创建并注册到原生界面。把待处理文件放进这个目录，或显式指定一个独立的目录：

```sh
pnpm run dsh --workspace /绝对路径/待处理项目
```

防护源码、依赖、策略、构建文件和本次私有状态目录不能作为工作区。启动后请选择命令指定的工作区；其他目录的会话、未经验证的 fork 和子会话会被拒绝。每次用户输入必须明确动作及目标；当前采用保守的任务语法，含糊的闲聊可能要求澄清。例如：

```text
创建 hello.txt，内容为 hello native dsh
读取 hello.txt
```

模型凭据由原生 dsh 管理。在原生 Models 设置中配置可用的模型/API Key，也可在启动前设置原生支持的 `DEEPSEEK_API_KEY`。默认官方路由为 `deepseek-official`；自定义地址 `DEEPSEEK_BASE_URL` 需要匹配原生适配器的 Messages 协议，不能直接填本项目批处理 CLI 的 Chat Completions bridge 地址。没有模型凭据时可以打开界面，实际请求仍需有效的模型配置。

模型设置保存在固定的 `profiles/protected/cordis.patch.yml`。启动器另外生成最后应用的防护 overlay；原生 ConfigEditor 会拒绝修改被该 overlay 固定的配置。HMR、插件管理工具、未适配的原生工具 preset 和侧栏终端关闭。直接修改宿主文件或运行任意受信插件属于管理员能力，不在应用内 Agent 的防护边界内。

## 参数与状态

```sh
pnpm run dsh --no-open --port 3081
pnpm run dsh --workspace /绝对路径/工作区 --state-directory /绝对路径/私有状态目录
pnpm run dsh --help
```

| 参数 | 作用 |
| --- | --- |
| `--workspace` | 固定 Agent 可访问的工作区；默认 `.runtime/workspace` |
| `--state-directory` | 独立原生 `DSH_HOME`；默认 `.runtime/native-dsh`；必须由当前用户持有、权限为 0700 且无路径别名 |
| `--port` | Web 端口，默认 3080，仅监听本机回环 |
| `--no-open` | 打印访问地址，不自动打开浏览器 |

默认私有状态目录包含原生凭据/模型设置、工作区元数据，以及 `evidence/` 下的密钥和加密 SQLite 证据。原生 JSONL 会话日志替换为加密会话存储；原生凭据文档、工作区与展示缓存等宿主元数据仍采用 dsh 自己的存储格式，不能将整个目录描述为全部加密。每次启动的 `launch-*/protection.yml` 保留配置快照，不自动清理。`.runtime/` 被 Git 忽略。

同一状态目录仅允许一个原生进程持有运行锁；重复启动返回 75 并给出提示。`Ctrl+C` 正常退出；进程崩溃后 OS 会释放锁。重新执行同一命令即可从原生侧栏打开保存的普通会话；工作区、策略或防护配置指纹不匹配时拒绝恢复。每个会话默认最多 64 次模型请求；会话归档累计上限为 32,768 个事件/16 MiB，证据库另有总量限制。达到限制后停止准入，不能承诺无限会话。

退出原生 dsh 后，可用已有 CLI 导出脱敏报告；输出必须是尚不存在的文件：

```sh
pnpm start --report --state-directory .runtime/native-dsh/evidence --output /tmp/ncc-native-dsh-report.html
```

不指定 `--trace-id` 可以查看全部原生会话及共享归档事件。该命令使用本项目已有的证据审计和脱敏导出；保留 `evidence.key` 才能读取原有记录。

## 当前防护范围

本入口接通用户任务准入、来源扫描、工具策略与一次性许可、原生确认面板、工具结果检查、最终模型请求的敏感数据检查，以及加密证据和会话恢复。原生认证 RPC 写入的来源是 `kind=user` 且带 `rpcId`；普通 user-role 内容不会因此获得授权。各会话分别建立任务与回执，外部材料不能修改用户授权。非 owner 的 RPC 身份不用于授予任务权限。

启用工具为 `read`、`write`、`edit`、受限 `exec`、`read_document`、`memory_write`、`memory_search`。文件使用已有的句柄式工作区 provider，命令使用已有 LinuxSandbox。尚未把批处理宿主的 HTTP、MCP、Git 发布、两级委派等能力迁移到这个原生入口；附件与自动上下文压缩也未支持。原生客户端中的文件树/元数据操作是受信用户界面能力，不等于 Agent 工具策略覆盖的额外工具。

这是**交互开发模式**。Web/模型适配器运行在受信宿主，没有经过严格生产启动器的全进程 Landlock、网络 broker 和 cgroup 约束；最终请求检查发生在 dsh 适配器边界，不证明适配器实际 endpoint/序列化或线上 token 来源已经核验。同 UID 并发搬移、完整 OS 隔离和真实模型攻防验收仍需后续工作。原来的 `pnpm start --config … --task-file …` 严格生产要求保持原有行为；本命令不关闭 N02/G0 等验收任务。

## 验证

```sh
pnpm run typecheck
pnpm run test:native
```

AgentLoop 测试使用实际 dsh 服务与确定性脚本适配器，覆盖文件读写、直接输入注入、越权目标、伪造 user producer、跨会话回执、加密恢复/任务修订，以及归档故障时的拒绝行为。浏览器测试通过 `pnpm run dsh` 启动实际原生 CLI 和界面，使用本地模拟 Messages 模型；它需要 Chromium，可用 `NCC_CHROMIUM` 指定路径。这些是开发回归，不是付费真实模型或真人审批记录。

本次全量回归为 **407/407**，其中原生专项为 10 项；类型检查及原生证据报告导出通过。观察结果与未覆盖范围见[开发验证记录](../reports/native-dsh-interactive-development-20261020.md)。
