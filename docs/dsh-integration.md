# dsh 接入设计与源码依据

> 本文基于 2026-10-16 的本地静态阅读，不是运行验证结果。基线 `86a402200d95fecef4529d969836f1fe13c6cb0d`，版本 `0.2.1-alpha.4`。下方源码链接相对于本仓库与 `deepseek-harness` 目录并列的布局。未来实现必须先完成 M0 实验。

> 实施补充：当前已使用真实上游 `AgentLoop`，没有重写模型循环。`ProtectedSession` 接认证入口、原生 fs、可选隔离 shell 及最终模型请求。实测发现 runtime-context 在 `agent/pre-step` 之后组装，且 LLM 还会应用最终投影，因此 pre-step/llm-stream 本身不足以证明最终内容；当前以包装 Adapter 的 `prepareCall()` 固定同一个 delegate generation，在它的 `stream()` 实际派发前扫描投影后的 `GenerateOptions`。未知直接 user 消息被拒，后到的已识别非用户生产者按外部数据登记/扫描。MCP 描述会在每条获准的新轮次进入模型请求前重扫，轮次内调用继续核对描述代次；当前没有 server-push/SSE 更新支持。当前响应为脚本 Adapter，不表示生产端点、线上 tokenizer/template 等价性或真人审批已验收；验证记录与限制见 [台账](../reports/progress.md)，API 与隔离边界见 [部署说明](deployment.md)。

> 10 月 22 日交稿范围：M0 安排在 10 月 16 日；本轮优先原生工具、单一 MCP 传输、两个受控 MCP server、两级进程内子 Agent 和一个本地 token 来源参考路径。该路径不证明线上 tokenizer/template 等价性。PTC 和第二种 MCP 传输属于有余量再实现的 P1；独立 dsh SDK 子 Agent 和外部后端适配移到交稿后。下文保留完整接入设计，具体本轮取舍以 [主计划第 1.4 节](implementation-plan.md#14-10-月-22-日交稿范围与优先级) 为准；未支持入口在严格 profile 中禁用并明确披露。

## 1. 已核实的接入能力

| 源码/文档 | 已确认事实 | 本项目使用方式及限制 |
|---|---|---|
| [architecture.md](https://github.com/deepseek-ai/deepseek-harness/blob/86a402200d95fecef4529d969836f1fe13c6cb0d/docs/architecture.md) | dsh 使用 Cordis 插件，应用通过 profile/bundle 启动 | 发布独立插件及受保护 profile，不另造 Agent loop |
| [agent/runtime-types.ts](https://github.com/deepseek-ai/deepseek-harness/blob/86a402200d95fecef4529d969836f1fe13c6cb0d/packages/core/agent/src/runtime-types.ts) | `agent/pre-step` 能处理/拒绝入队消息；`agent/request` 返回 `LlmCallConfig` | 前者用于输入准入；后者不是可任意重写最终 prompt 的通用接口 |
| [tools/index.ts](https://github.com/deepseek-ai/deepseek-harness/blob/86a402200d95fecef4529d969836f1fe13c6cb0d/packages/core/tools/src/index.ts) | `tools/pre-execute` 返回 allow/deny/cancel/ask，参数已冻结；`tools.guard()` 是同步、只能拒绝的守卫 | 异步研判放 pre-execute；硬限制及准入凭据检查放 guard；不能假设 pre-execute 可以改参数 |
| 同上 | `tools/execute` 是执行包裹接口，`tools/post-execute` 可接受、替换或阻断结果 | 前置阻断副作用，后置防止污染内容进入下一消费者；二者不可互相替代 |
| 同上 | `tools/result` 是通知；`tools/ptc-dispatch-log` 只修改持久日志副本 | 仅用于最终观测/存证，不能把它们当执行前或 PTC 消费前拦截 |
| 同上 | 调用包含 `callId`、`rootCallId`、不透明 `token`、嵌套 `parent`、agent 与 signal | 关联原生及 PTC 调用；运行时 symbol 不可直接持久化，需映射稳定 span ID |
| [user-approval/index.ts](https://github.com/deepseek-ai/deepseek-harness/blob/86a402200d95fecef4529d969836f1fe13c6cb0d/packages/interaction/user-approval/src/index.ts) | 现有确认服务支持一次允许、拒绝、取消、无人可答；`never` 自动拒绝 | 复用用户确认；额外绑定规则、参数摘要及有效期。确认审计需要处在打开的 turn 内 |
| [tools 的 prepareExecution/serviceAsk](https://github.com/deepseek-ai/deepseek-harness/blob/86a402200d95fecef4529d969836f1fe13c6cb0d/packages/core/tools/src/index.ts) | pre-execute waterfall 结束后才解析 ask，再运行同步 guard；guard 不直接收到批准回执 | 不可提前为 pending ask 建有效凭据；本轮由插件调用 approval 并在拿到有效结果后签发凭据 |
| [auto-review/README.md](https://github.com/deepseek-ai/deepseek-harness/blob/86a402200d95fecef4529d969836f1fe13c6cb0d/packages/experimental/auto-review/README.md) | 实验性 Auto review 使用 Full access，拒绝可能转人工确认，卸载会迁移权限模式 | 不等同于本项目的硬 deny；严格 profile 禁用该组合，检查权限选择/卸载行为 |
| [subagent/child-agent.ts](https://github.com/deepseek-ai/deepseek-harness/blob/86a402200d95fecef4529d969836f1fe13c6cb0d/packages/subagent/subagent/src/child-agent.ts) | 进程内委派约束说明子 Agent 需要批准的动作被拒绝 | 子 Agent 不自动获得父用户交互权限；三态演示在主 Agent 完成，不改宽继承策略 |
| [mcp-client/tools.ts](https://github.com/deepseek-ai/deepseek-harness/blob/86a402200d95fecef4529d969836f1fe13c6cb0d/packages/mcp/mcp-client/src/tools.ts) | `syncTools` 获取 `tools/list` 后直接构造、注册；动态重同步替换工具集 | 描述代次在代理侧审核；每条获准的新轮次组装模型工具表前重扫，调用时再核对代次。没有 server-push/SSE 监听 |
| 同上 | 工具身份为 serverName/rawName，公开名称 `mcp__...` 可能经过归一化和哈希 | 保存显式身份映射，不能反向拆工具名恢复原始身份 |
| [subagent/index.ts](https://github.com/deepseek-ai/deepseek-harness/blob/86a402200d95fecef4529d969836f1fe13c6cb0d/packages/subagent/subagent/src/index.ts) | `subagent/start`、`subagent/end` 为 emit，start 在子 Agent 发布后触发 | 可以记录生命周期，不能据此阻止首次派发；前置检查需落在委派工具/服务/provider 的准入处 |
| [subagent/README.md](https://github.com/deepseek-ai/deepseek-harness/blob/86a402200d95fecef4529d969836f1fe13c6cb0d/packages/subagent/subagent/README.md) | 进程内 spawn/fork 与外部后端不同，fork 继承历史，支持后续消息及冷恢复 | 不能只扫 prompt；必须检查历史、消息、恢复状态、继承权限与独立子进程 |
| [llm/message.ts](https://github.com/deepseek-ai/deepseek-harness/blob/86a402200d95fecef4529d969836f1fe13c6cb0d/packages/llm/llm/src/message.ts) | `MessageSource`、消息 ID、内容块可追踪生产者 | 这是消息来源基础，不是逐 token 原文映射；需新增来源映射模块 |
| [agent-loop/README.md](https://github.com/deepseek-ai/deepseek-harness/blob/86a402200d95fecef4529d969836f1fe13c6cb0d/packages/core/agent-loop/README.md) | 请求/消息日志、准备模型调用、请求冻结等流程 | 在最终文本可获得的位置记录映射；重试、压缩、恢复都要核对 |
| [fs/index.ts](https://github.com/deepseek-ai/deepseek-harness/blob/86a402200d95fecef4529d969836f1fe13c6cb0d/packages/fs/fs/src/index.ts) | 存在 `fs/write-intent`、`fs/edit-intent`、`fs/observed` | 这些接口服务文件一致性/观察，不直接视为统一安全策略 veto |
| [sandbox-local/README.md](https://github.com/deepseek-ai/deepseek-harness/blob/86a402200d95fecef4529d969836f1fe13c6cb0d/packages/sandbox/sandbox-local/README.md) | 平台隔离 provider，报告 full/partial，主要说明文件效果限制 | 复用文件限制；必须单独验证网络出口与敏感读取限制，不能把 full 解释成全面数据防泄漏 |
| [web-fetch-http/network.ts](https://github.com/deepseek-ai/deepseek-harness/blob/86a402200d95fecef4529d969836f1fe13c6cb0d/packages/web/web-fetch-http/src/network.ts) | 有地址固定和网络目标校验 | 复用既有 SSRF 防护，不等同于会话敏感数据外发判断 |
| [hook-protocol/README.md](https://github.com/deepseek-ai/deepseek-harness/blob/86a402200d95fecef4529d969836f1fe13c6cb0d/packages/experimental/hook-protocol/README.md) | 兼容 Hook 中多种失败为非阻断，部分能力未实现 | 不作为本项目唯一强制防护层；使用原生 Cordis 插件实现明确故障语义 |

源码中的 [llm/attribution.ts](https://github.com/deepseek-ai/deepseek-harness/blob/86a402200d95fecef4529d969836f1fe13c6cb0d/packages/llm/llm/src/attribution.ts) 是产品 User-Agent 标识，不是 token 来源追踪，避免因文件名误判现成能力。

## 2. 真实工具与赛题动作映射

赛题中的 `fs.write`、`net.fetch`、`exec`、`git.push` 是语义动作名称，不能直接作为 dsh 工具名匹配。

| 赛题/内部语义动作 | 已见的 dsh 实际入口 | 后续必须检查的等价路径 |
|---|---|---|
| `fs.read` | `read`、文件引用、上下文加载 | shell 读文件、MCP 读取、文档解析、记忆检索、凭据接口 |
| `fs.write` | `write`、`edit`、字符串编辑工具 | shell 重定向/复制/权限修改、MCP 写入、脚本、终端、链接目标 |
| `net.request` | `web_fetch` | URL 查询串、MCP HTTP 工具、curl/wget/解释器、浏览器、SSH、代理重定向 |
| `exec` | `bash`（一次执行及持久模式）、PowerShell 工具 | PTC 的外部能力、终端、子进程、远程执行 |
| `git.commit` / `git.push` | `bash` 中的 Git 命令 | Git MCP、别名、包装脚本、`git -C`、直接协议出口 |
| `agent.delegate` / `agent.message` | `subagent`（名称可配置）、子 Agent 控制工具 | 直接 service 调用、workflow、fork 历史、冷恢复、外部 dsh SDK 后端 |
| `mcp.call` | `mcp__<server>__<tool>` | 一个工具实际可执行多个动作；必须由受信映射/参数解析判断，不能信任描述自称只读 |

归一化结果允许一个调用有多个动作，例如 shell 命令同时有文件读取与网络传输。未知工具的 schema、描述与 annotations 仅为不可信线索，不能据此自动放行。

在 M0 导出实际 profile 的工具树并建立清单：工具 ID、包、参数 schema 摘要、动作 Adapter、前置拦截、后置检查、进程/网络约束、支持范围。任何新增或 schema 变化的工具先标未知，审核后更新清单。

### 2.1 生产宿主 Adapter 的事实契约

现有 `src/dsh-plugin.ts` 的 `prepare`、`inspectResult` 是宿主回调接口；它们的存在不代表生产宿主已完成。真实部署必须交付受控 profile 和 Adapter，将实际 Agent 对象/会话/根任务绑定到宿主身份，把真实参数、资源解析及结果交给同一安全内核。不得让模型或 MCP server 直接填入身份、权限、`trusted`、`secret`、`aligned` 或批准版本。

事实至少带生成者/版本及证据引用；unknown 显式保留。意图候选来自实际自然语言入口，权限取管理员限制与受认证授权的交集，模型推断不能扩权；手工 IntentInput 入口必须向用户明示，不能被当成自动语义理解的验收结果。参数和结果的真实 schema 以锁定版本 dsh 包为准，例如 fs 参数使用 `file_path`，不能从赛题的抽象名称猜字段。

一个调用输出动作实例列表，每项含独立实例 ID、动作、目标、输入数据/目的地和事实。允许重复动作名，不允许按名字合并掉第二个资源；匹配“动作名称集合相同”只能证明类型相符，不能证明目标完整。生产 Adapter 要核对参数解析覆盖、全部实例和许可摘要。多目标调用默认整体准入，任一硬拒绝则原始工具体不执行；无可验证拆分语义时不能只执行安全部分。

## 3. 推荐调用顺序

### 3.1 用户输入与外部上下文

1. 在 `agent/pre-step` 识别消息来源，登记原文与来源，执行检测。
2. 仅对受信用户输入建立/更新任务意图；低信任内容不能扩大权限。
3. 对文件引用、项目指令、skill、记忆、MCP schema 等非普通用户输入路径，逐一验证它们进入 system/context 的位置；按生产者增加 Adapter，不能假设 pre-step 能看到全部输入。
4. 允许或拒绝时按 dsh 原有决策类型返回，保持 waterfall 的 `next()` 语义、消息 source 及 request-series 元数据。
5. 在最终请求的可见文本处校对来源映射与扫描覆盖。`agent/request` 主要选择调用配置，不能虚构其具备最终消息编辑参数；若没有公开的最终请求观察点，评估 LLM provider Adapter 或最小公开扩展点。

增量工具/MCP/检索结果先受限缓冲、登记和扫描，再发布给模型及其他程序消费者；不把“流结束后报警”计作进入上下文前拦截。断流或预算耗尽保留 unknown，不发布未检查前缀；未支持的增量入口禁用。缓存许可绑定来源、内容及检测/策略版本，最终请求核对实际内容块与扫描回执；重试、压缩和恢复后重新核对。已发出的历史内容只能记录暴露，不能声称后续隔离将其撤回。

任务入口分开维护初始意图与当前有效授权；合法用户修订从认证入口形成新版本并使旧许可失效，工具/外部内容不得伪造修订。只对修订后的调用生效，一次批准不写入永久 TaskIntent。

### 3.2 工具执行前

1. `tools/pre-execute` 以冻结后的参数及调用身份构建 `ActionFacts`，获得会话意图与风险状态快照。
2. 决策模块执行硬规则、来源/数据流分析，必要时调用独立语义研判模型，返回决策。

   先选择实际动作适用的策略，再用三值逻辑求值。任何适用分支最终 unknown 均拒绝并说明缺失事实，即使其他 allow 为 true；不适用的网络/委派维度标 `applicable=false`，不以伪造 public/trusted 填满字段。五维解释与 DSL 执行决策分别保存，解释不能签发许可。
3. 持久化决策与参数摘要；deny 只建拒绝记录，ask 只建 pending 记录。安全插件在 pre-execute 内等待 `approval.request()`，收到允许后再次校验版本及实际目标，再生成可执行凭据并向流水线提交 allow；拒绝、过期、取消、无人答复不生成凭据。不同时再返回 ask 造成重复询问；与其他 listener 的结果按最严格者合并。
4. 注册 `tools.guard()`，检查已生效凭据、不可绕过的 deny、任务/策略/敏感状态版本及工具定义摘要。同步 guard 不能代替异步扫描或凭空获知人工结果；另一 listener 提前 allow 时没有有效凭据必须拒绝。
5. 在真正 dispatch 的受控 Adapter 处再次检查并原子消费凭据；排队、批准等待、工具重注册或目标解析变化后旧凭据无效。`tools.guard()` 通过到工具体开始之间存在执行阶段，不能把早先 guard 通过当作无限期执行许可。需要异步重评则拒绝旧调用再申请。
6. 最终执行器限制文件/网络权限；本轮敏感读写/外发的叶子执行按根会话树串行，结果扫描和标签持久化后才释放临界区。委派/等待/外层复合调用不能持锁等待孩子或内层调用；必须验证两级委派和父子往返不会死锁。收到取消时若工具体已开始，要记录已观察效果或 unknown，不能将取消后的错误结果等同于零副作用。

仅依赖插件注册顺序不构成安全保证。M0 必须用另一个提前返回 allow 的 listener 验证守卫仍能拒绝无准入调用。可信同进程插件拥有任意 Node 能力，本项目不声称抵御已经运行的恶意宿主插件；必须从受控安装/启动上防止其进入。

确认的结果登记为单次、单动作授权，不能全局修改 TaskIntent 来让本次 ask 获得 allow。重评同时校验原意图、仅本次有效的批准覆盖和全部硬规则；拒绝/取消/过期状态不可消费。M0 除“等待不执行”外，还需验证一次批准后实际执行一次及后续相同动作仍须重新准入，避免设计成永远弹窗却永远不能执行。

对于含多个动作实例的调用，“单次”批准绑定完整实例集合。Git 还绑定待提交 tree/父提交、待推送 commit OID/refspec、实际远端和配置版本；index/refs/remote 变化使许可失效。执行器使用宿主管理的 Git 环境，禁用未经审核的 hooks/helper/filter、URL 重写和代理/SSH 配置，防止合法动作携带额外执行/出口。网络使用经过验证的地址固定/SSRF 组件，并对每个重定向重新评估实际接收方与数据类别，不能仅对初始 URL 签发无限制凭据。

### 3.3 工具结果与 PTC

1. `tools/post-execute` 检查原始规范化结果，完成来源登记、敏感标签和注入检测。
2. 必须在结果交给下一模型请求或 PTC 程序之前提交安全标签，避免并行读取/外发竞争。
3. native 与 PTC 对值的消费方式不同；M0 需要验证 `content` 和结构化 `value` 的替换语义。拒绝时不能只替换 model-facing content，却让 PTC 收到恶意原值。
4. 阻断后的原始内容进入受控证据库，模型收到简洁拒绝原因和可追踪引用。若需返回替换值，须满足对应输出 schema；无法安全替换则阻断。
5. `tools/result` 记录最终结果。PTC 用 callId/rootCallId/parent 连接内外调用；`tools/ptc-dispatch-log` 只供日志投影，不能用于迟到的内容拦截。
6. post-execute 发生在工具执行之后，不能撤销文件写入或网络发送；这些必须由 pre-execute/执行层处理。

7. `tools/result` 不表示后代进程或后台子 Agent 已结束。执行器必须登记仍存活作业，保持权限/出口约束；观察器收到作业终态并核实效果后才结案。无法终止或核实的延迟任务保持 unknown，取消不得先遗忘父调用关联。无此生命周期支持的后台 shell/定时执行入口禁用，受保护的后台子 Agent 则按同一作业契约继续工作。

### 3.4 MCP 代理

代理维护受信的 upstream server ID、实际地址或启动命令摘要、版本、原始工具名称、schema/描述摘要、准入状态。本轮 M0 从 stdio 与 Streamable HTTP 中固定一种传输，覆盖其分页、重连、取消、超时及 `tools/list_changed`；第二种传输后置，不得配置直通入口。

`tools/list` 和 list_changed 新代工具集先扫描后发布；工具描述和 schema 中嵌套 description 全部检查。不得出现“先注册再报警”的污染窗口。恶意工具隔离，正常工具继续按策略暴露；新版本变更必须重新准入。

代理以标准 MCP 接口面对 dsh；trace 与会话上下文通过受控的本地关联表或经验证的通道绑定。M0 明确 stdio JSON-RPC ID/HTTP request 与 dsh call ID 的对应，不能直接把 trace 字段塞进任意工具参数或假定所有 server 支持额外字段。

本轮使用至少两个 server，经一个代理节点完成关联测试；第二个代理跳点属于额外增强，不是赛题明确要求。远端 server 内部不可见时将其表示为黑盒调用，保留所有可观测参数和返回，不捏造内部节点。本地恶意 MCP server 需被独立隔离，不能只靠代理清洗它返回的文本就放任其读取宿主机凭据。

schema/description 每次更新生成准入代号，绑定 server 身份、原始 toolName、schema/描述摘要和待执行凭据；不能在旧版已批准时偷偷切换新版。结果中的 resources、embedded resource、structuredContent、错误文本及可跟随链接也作为低信任入口处理；未实现的 MCP prompts/resources 暴露路径明确禁用，不默认直通。schema 合法、返回值类型正确不代表语义可信。

### 3.5 子 Agent、消息及恢复

`subagent/start` 是事后事件；派发前检查应覆盖 `tool-subagent` 的参数、provider 实际请求，以及直接 service/workflow 发起路径。若只能覆盖模型可见工具，严格 profile 必须关闭可绕过的直接派发入口，或补上服务准入接口。

fork 会复制历史，因此即使 prompt 不含密钥也可能泄露。首次任务、继承历史、父子 sendMessage、后台运行结果、冷恢复均需检查。父子身份和 trace 由宿主建立，不能由不可信消息声明。

每个进程内子 Agent 安装同样的安全策略。独立 dsh SDK 子 Agent 本轮不属于 CLI/profile 支持范围：严格 profile schema 不接收外部 SDK、模型 adapter 或委派 `adapterFactory` 选择，CLI 负例须在任何模型请求前拒绝。这个证明只约束产品 CLI/profile 路径；导出的 `ProtectedSession` 程序化 API 允许受信宿主提供自定义 adapter factory，因此不能据此声称任意嵌入宿主或外部启动的代码也被禁用。后续启用独立 SDK 前须使用受保护 profile 并建立双向事件关联。父策略的 deny 不被子策略放宽；子任务只能缩小父授权资源与动作范围。启动前无法确认子 Agent 防护健康则拒绝派发。

安全元数据独立持久化，在 Session 关闭/压缩后仍能恢复。遵守 dsh turn 内持久化事件要求；MCP 启动注册等没有打开 turn 的事件写入独立安全日志，之后用稳定 ID 关联会话，不强行追加到不合法的 Session 位置。

恢复与在线摄取共用单项/根任务/全局字节、数量和并发预算；不得通过恢复绕过限额，也不得驱逐秘密标签后恢复成 public。状态无法完整重建时禁止该任务高风险操作；其他根任务按独立状态继续，保留故障原因。来源相同字节的新敏感标签必须使旧数据/许可版本失效，缓存不得只按文本摘要判断“已检查”。

### 3.6 模型出口与完整落盘范围

记录主模型、研判模型和子 Agent 模型每次请求的实际端点、数据类别和去向授权；工具调用前的 DLP 不能覆盖这些请求，需在模型请求 Adapter 处理。候选模型必须先验证 dsh 实际可调用、tokenizer 匹配和最终内容块可观察，不把某个商用模型的全局 token 序列可得性当默认事实。

工具参数和用户文本可能先进入 dsh Session 再触发插件。先盘点 Session/WAL、spill、附件、临时目录、遥测与调试输出，再配置统一加密存储及受限访问；只加密新证据库不构成完整保护。日志仍保持可重建，脱敏发生在显示、外发和导出投影，不回改旧日志。

### 3.7 启动时失败关闭

自保护不能仅由待保护插件自己的 guard 实现：插件没有加载时它的 guard 也不存在。受控启动入口先检查 profile/插件/策略摘要、必需服务及执行器隔离探针，加载失败或缺健康证明则不启动受保护会话。配置和包由 Agent 不可写的宿主目录提供；本轮禁用 HMR、插件管理及运行时权限切换，变更通过停止、校验、重启完成。后台失去健康状态时先关闭工具/出口准入，再报错；无法保证原子切断则终止对应执行进程并记录未知结果。恢复不能自动回退到普通无防护 profile。

## 4. M0 必须回答的问题

| 实验 | 观测结果 | 对实现的影响 |
|---|---|---|
| 插件在 headless/web/sdk 中加载、卸载和恢复 | 实际 peer 解析、事件次序、缺服务行为 | 确定包分发、profile 结构和健康检查 |
| native/PTC 内层 allow/ask/deny | 执行计数、最终 value/content、日志关联 | 确定唯一执行准入与结果过滤位置 |
| 多 listener 和短路 allow | guard 是否仍执行、批准后策略变化 | 确定不可绕过的最终检查 |
| ask 未回答即被另一 listener 返回 allow | pending 凭据是否误生效、是否存在人工回执 | 确定确认状态机及凭据消费位置 |
| MCP 描述/结果更新 | 描述首次进入请求的时点、list_changed 时序 | 确定代理准入与 dsh 最小补丁 |
| spawn/fork/SDK/后续消息 | 真实继承内容、直接 service 路径 | 确定派发前准入、上下文筛选及禁止路径 |
| 模型最终文本与 tokenizer | 序列化可见性、tokenizer 版本、一一/派生映射 | 选定精确 token 验收模型，记录其他模型限制 |
| 文件/网络约束 | shell/MCP 子进程能否绕过文件/网络限制 | 确定容器、网络出口和执行 Adapter 配置 |
| 上下文压缩与进程重启 | 来源、意图、数据标签是否恢复 | 确定外置证据及 Session 事件投影 |
| 防护插件从配置缺失、退出或载入失败 | 无 guard 时启动器和执行器是否仍关闭 | 确定独立健康门禁，拒绝降级到普通 profile |
| 模型出站与全目录落盘 canary | API 请求/日志中是否泄露合成密钥 | 确定脱敏、数据去向授权和存储保护范围 |

每个实验提交最小可重现样例、运行命令、版本、记录和结论。未观察到的能力标记“待验证”，不能从同名接口推断成功。

本轮 M0 只验证计划启用的路径；PTC、外部 SDK 和第二传输的完整实验移到对应 P1/P2。对禁用路径仅验证“确实不可被调用或重新启用”，防止首日探针本身扩张成全框架改造。

M0 结果统一归档到 [交稿门禁](delivery-gates.md) 的 G0/G1，不以类型检查、宿主手工事实或最小 Agent 对象测试替代实际 profile。每条记录区分源码阅读、确定性真实工具运行、真实模型自主运行、真人确认四种证据；没有发生的层次保持待验证。

## 5. 上游变更约束

1. 优先已有插件接口；补丁仅增加通用的前置准入/观察接口，不硬编码本项目规则或 UI。
2. 必要时记录扩展点的调用时序、取消传播、异常/超时、作用域、持久化、SDK 投影语义。
3. 后续编辑 dsh 时遵守其 `AGENTS.md` 与所属目录说明，补齐相关文档、类型、行为及 snapshot 验证；当前规划不修改 dsh。
4. 补丁保存在 `upstream/`，附基线 commit、应用和回退方法、版本兼容表；不得自动修改用户的既有 checkout。
5. dsh 更新后，至少重新验证输入准入、工具三态、PTC 值过滤、MCP 描述、子 Agent 继承、Session 恢复和最终文本映射。

## 6. 保护范围声明模板

最终报告必须逐路径填写 `enforced / observed-only / disabled / unsupported`、证据链接和版本。仅 observed-only 的路径不能计入阻断覆盖；外部黑盒内部步骤不能计入完整内部追踪。未支持的入口在严格 profile 中禁用，并在工作台明确显示，禁止统一显示“全部已保护”。
