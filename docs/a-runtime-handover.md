# A 人员：运行时与工具防护交接

更新：2026-10-21。初始仓库基线 `5afb5433a8300bd4070d4d64e116e3301281c39c`，当前维护分支 `main`。今后本工作区按 A 角色维护；原始任务和完成条件仍使用 [四人计划](four-person-work-plan.md) 与 [剩余清单](remaining-task-plan.md)，不把开发验证改称正式验收。

## 任务与交付

| 任务 | 本轮实现/复核                                                                                                                                                                                                  | 可复验入口                                                                                      | 剩余验收条件                                                          |
| ---- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------- | --------------------------------------------------------------------- |
| N02  | 新增只读 strict 预检，复用实际生产 cgroup 与私有 tmpfs 检查；独立 full VM 已运行专用身份、不可移动祖先链和 one-shot service                                                                                    | `pnpm a:preflight --config …`；`deploy/strict/`；immovable-write-roots、Landlock、profile 测试  | 已提供独立 full VM 的真实合法/拒绝/搬移证据；迁移至实际生产主机时重测 |
| N08  | 原生 write/edit、shell、MCP effector 继续复用统一策略和 fd 锚定；验证敏感目录、符号/硬链接、父目录/根搬移与合法写入                                                                                            | session、runtime-host、resources、MCP、filesystem-race 回归                                     | 目标 strict 环境的动态挂载/同 UID 外部进程边界依赖 N02                |
| N09  | 修复 JSON 字段名、HTTP header 名中的敏感传播；补 Base64URL 与分片键名，恢复后仍保留来源标签；普通公开字段仍可外发                                                                                              | `tests/a-runtime.test.ts`、dataflow、HTTP、broker、model、MCP、public-sensitive-egress 对照     | 任意语义转述未宣称可追踪；二进制上传不开放                            |
| N10  | 复核 Bash AST、静态变量/引号/注释/连接符、解码/下载后执行；危险/不透明命令在派发前拒绝，保留合法命令                                                                                                           | shell、sandbox、runtime-host、eval 中 dangerous-exec、取消及延迟后代用例                        | 未知解释器/任意动态程序不开放；完整目标机边界依赖 N02                 |
| N11  | 复核检视任务拒绝 commit/push，合法发布绑定 staged tree/history、remote/ref 及旧 ref；敏感路径/blob 与 hook/helper 配置不能绕过                                                                                 | Git 集成测试、五组分支 C0/C1 矩阵                                                               | 本轮仅证明本地 bare 远端，不宣称任意网络 Git                          |
| N13  | 审批展示风险、原任务、动作/目标、调用与策略版本；单次许可；审批回调即使忽略取消也不能拖住根任务；结构化回调含原任务/根 ID/call ID                                                                              | 五组十五分支矩阵；authorization、dsh-integration、profile 测试                                  | 自动批准回调不计真人；仍需真实操作者在五组 ask 场景留证               |
| N22  | 恢复前先落 reservation，解决 mkdir→owner marker 崩溃窗口；实际 SIGKILL 证明空孤儿回收，活 owner/未知非空目录保留。broker 限连接/帧期限，关闭时中止请求、销毁空闲连接、等待同一关闭 Promise，防止晚到 plan 发布 | `tests/a-runtime.test.ts`；evidence、profile、network-broker、scheduler、session 恢复与故障回归 | 完整断电耐久性未测；未启用 spill/附件不纳入恢复承诺                   |

## 源码与接口

A 继续整合 `src/runtime/host.ts`、profile、文件/网络/Git 执行器、策略、许可和 supervisor。新增 `src/runtime/preflight.ts` 与生产启动器使用同一个实际 cgroup 判据，避免展示状态与准入条件漂移。

`ApprovalQuestion` 现在包含 `tool`、`reason`、`signal`、`callId`、`rootSessionId`、`originalTask`。它只提供给可信宿主；外部输入不能调用审批或把文本当作批准。回调返回 true 后仍须通过当前参数/目标/任务/策略/数据绑定检查。

数据流检查同时覆盖字符串值与键名；键名参与敏感匹配，但不作为“公开业务文本已证明”的额外要求。JSON 键展开仅用于外发检查，避免把传输扫描的额外视图预算施加给来源检测器。任一预算不足仍保留 unknown/拒绝结果。

恢复 reservation 绑定父目录 inode、owner PID/starttime/PID namespace，且在 mkdir 前独占创建。无 inode owner marker 时只允许回收确认已死 owner 留下的空目录，不递归删除未知内容；父目录/命名空间/guardian 不明确时保留。已有路径导致 mkdir 失败时立即撤销本次 reservation；未建立所有权的路径不进入普通恢复清理。

## 运行证据与诚实口径

统一命令为 `pnpm a:verify`。当前同版结果写入 `reports/verification-a-runtime.json`；摘要见 [A 验证结果](../reports/a-runtime-validation.md)。五组实际匹配分支、效果观察与逐次状态由原有 replay runner 生成，自动审批数与真人数分开记录。开发数据不作为独立盲测，失败/未运行不从分母删除。

本轮也修复中文目录路径（包含主干新合入的 memory-episodes、semantic-recovery 跨进程测试）：将测试中 filesystem URL 的 `.pathname` 换成 `fileURLToPath`；隔离评测把与宿主相同的 Node 二进制绑定进 worker，避免 `/usr/bin/node` 版本不符导致 C0/C1 同时失效。浏览器夹具通过显式环境或本机 cache 查找 Chromium，不再绑定其他账号目录，并清理自己创建的临时 profile。

## 与 B/C/D 的交接

- B 提供认证任务/合法修订、来源与风险标签；A 的准入继续受宿主权限上限约束。
- C 继续负责真实模型/tokenizer、委派/证据恢复接线；前端保留 UTF-8 字节和 token 坐标的区别，不伪造精确 token。
- D 使用验证器、分支 manifest 与独立效果观察器组织冻结、模型配对和交付；目标机 full、真人确认、独立复核仍是显式待办。

演示数据已扩充为三条业务线各十四次流程运行和两条基线，共 44 条根任务、46 个 Agent，覆盖文档对照、只读核查、编辑修订、邮件工单、记忆/向量召回、网页与隔离命令；补充脚本拒绝额外写入和缺失附件错误。来源、决策与效果来自实际执行，模型和确认仍为脚本；准入前读取错误单独保留，不称为策略阻断。生成器验证完整任务数、逐调用回执、文件实际效果和导入预算，浏览器覆盖扩容队列的末项选择与关注筛选。

本轮前端属于只读研判与复盘；读取页面不会调用模型或执行工具。使用说明见 [前端](frontend.md)，生产前提见 [部署](deployment.md)。

前端现为任务研判工作台：以根任务与回放游标联动调用拓扑、当前证据、全局星图和时间分布。独立工作区保留事件搜索/字节高亮、DAG/时序、影响对象与策略；旧资讯式首页模块已删除。动效复用 AIHOT、React Bits、Magic UI 的已说明部分，既有 D3 组件源码保留，来源与许可见第三方通知；模型调用和工具执行不会由前端回放触发。

## 当前前端增量

重读 DOCX 并核对相同 SHA-256，新增[前端需求映射](frontend-requirements.md)。默认黑夜；密集拓扑改为完整卡片占位、可滚动图面、独立工具栏与列标题，删除旧旋转压缩排布。新增任务分析和结构化证据详情，展示实际语义、来源、调用和检测线索。

跨模块依赖限于报告投影：`src/report/insight.ts` 从现有 B 的意图/研判/检测事件和 A 的工具事件导出白名单状态、固定规则名和 SHA-256。不会在公开报告中释放自由文本理由、参数、结果、目标原文。`web/import.ts` 兼容旧报告且继续禁用 schema JIT。MCP lane 根据真实 server/proxy ID 脱敏生成，拓扑显示其调用关联。C 的在线 token 精确映射和 D 的独立抗绕过评测仍按真实缺口显示。

## 当前展示范围

合并保留远程首页、遥测和专注回放，并接入本地 44 条任务、8,473 条真实归档事件。前端增加运行概况（决策比例、真实时间曲线、来源和影响记录）、调用卡片回放联动、大幅专注舞台、业务线/名称筛选和事件分页。新图表直接复用 AIHOT HeatChart/Sparkline/Sheet，静态计数与原始记录一致；不增加模型请求、工具回执或装饰事件。

完整 DAG 延后到对应工作区绘制，星图按旋臂预分组；策略记录通过显式 callId/动作关联，覆盖其决策记录。报告字段与运行时策略未改，新增显示仅使用原有脱敏投影。

## 项目首页入口

默认打开 `#home`，可从大幅视觉首页进入原工作台，`#overview` 仍可直达。首页统计与案例复用当前 44 条任务报告；首页展示不增加演示事件。场景复用既有星场和 Canvas 生命周期，切换工作区卸载首页场景，核心研判状态与离线/CSP 约束保持有效。

## 文案与玻璃交互

当前产品文案以功能和操作为主，统一整理首页、任务分析、事件记录、空态与按钮。事件与原文未改写，unknown 检测结果有单独的显示回归。

悬停直接迁移 academic 参考页的边缘弹簧、回弹和反光层。`use-liquid-glass.ts` 负责动态页面/弹层的绑定与卸载，暂停及媒体设置统一生效；原文区域不使用玻璃。移植未引入位图折射，沿用当前 44 个任务，保留原始 17 个流程；CSP、报告格式与运行时执行逻辑保持一致。

## 已落地的独立 full 目标

独立 KVM VM 已在 Linux 7.0.0-34 / Node 24.18.0 上实际跑通 strict one-shot；真实九项预检通过，同一次任务完成 native read/write、隔离 exec、回环 HTTP、受控本地 Git push 与子 Agent，敏感 `.ssh/config` 写入被拒。同 UID 外部进程尝试搬移工作区返回 EACCES；运行目录随退出清理。源码和实际效果见 [目标记录](../reports/verification-strict-target.json)。该记录与当前开发机 partial 分开，不冒充独立操作者、真人批准或正式真实模型配对。

部署使用服务管理的 `RuntimeDirectory`/`XDG_RUNTIME_DIR`，与启动器共用 UID/0700/无别名/tmpfs 检查；服务显式清空 capability，并保留 Bubblewrap 新命名空间所需的路由 netlink。实测排除了与新 proc 挂载冲突的额外 `ProtectKernelTunables`，full Landlock、根目录、控制组、无新权限及命名空间检查保持实际生效。

重复发布还暴露并修复了 Git 的合法压缩表示问题：同 OID 的 loose object 只在有界完整解压后的原文一致、SHA-1 与文件名匹配时合并；尾随垃圾、不同内容和损坏对象仍拒绝。新增三次连续 native commit→受保护 push 的真实 ref 回归。

五组实际 CLI 审批的入口已准备并演练，见 [VM 与真人流程](../deploy/strict/vm/README.md)。自动 PTY 演练明确记 `humanApprovalRuns=0`；真实操作者可从 Mac 运行外层 `在Mac完成人工审批.command`，产生逐调用答案、效果与错误回执。委派范围和后续读取分别确认，不将多个调用合并成可重用批准。

## 回放连续过渡

拓扑定位由瞬移改为 Canvas 帧循环内的缓动跟随，进度条和高亮同步过渡；手动操作取消镜头跟随，页面隐藏暂停播放。邻域筛选保持完整拓扑坐标，减少动效和暂停模式直接定位。事件选择、原始时间、决策与详情仍使用真实记录，未增加任务或事件。浏览器验证采样中间帧，检查镜头/进度连续性、手动接管和减少动效。

## 产品名称

前端统一命名为“天蓬巡迹——智能体安全防护与行为溯源平台”，团队署名“NCC在逃野猪”。首页、桌面/手机导航、页脚、浏览器标题及脱敏导出名称已同步；仓库与接口标识继续按现有契约维护。

## 总览动效与视角

首页已迁移参考站总览的扫描/翻页、星图/频谱/汇入、关键证据时间流与任务轨道，站点专属发布资源与 MIT 框架组件分开记录来源。数据只读且沿用现有 44 任务。旧简化星图实现已替换；浅色主题不再固定黑底，拓扑与星图扩展到 25%—300%，支持拖动、滚轮组合键、适宽/复位。详情见[迁移说明](overview-motion-reference.md)。
