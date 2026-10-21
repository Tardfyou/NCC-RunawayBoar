# 当前整体设计

系统使用真实 DeepSeek Harness AgentLoop 和受保护宿主实现“来源检测→语义研判→单次准入→执行/隔离→效果观察→证据复盘”。A 的系统/工具边界见 [交接文档](a-runtime-handover.md)；赛题完整验收仍由 [任务清单](remaining-task-plan.md) 定义。

## 1. 信任与执行路径

认证用户入口建立原任务与合法修订；网页、文档、源码、邮件/工单/Issue、MCP 描述/结果与记忆均作为外部来源，不授予权限。SourceRegistry 保留来源 ID、原文/派生区间与检测关联。任务账本维护宿主权限上限、当前意图与可观察计划。

RuntimeHost 为每次工具调用解析实际对象、接收方、命令、Git ref 或委派范围，生成 host call plan 与语义 facts。DSL 对实际动作组评估 allow/ask/deny 与风险；未知事实默认拒绝。可观察计划用于偏离解释，不作为新的授权。

PermitLedger 将调用绑定到 session/Agent/call、工具代次、参数/目标摘要、意图/策略/数据版本。审批只产生一次许可，派发前同步复核并消费。外部文本无法构造宿主 token 或调用审批 resolve。

## 2. 文件、命令与 Git

文件 provider 使用 fd 锚定和对象/版本检查，拒绝敏感权限/启动位置、别名与不安全硬链接。操作前的根/父目录替换矩阵与严格主机祖先链共同构成边界；同 UID 外部进程搬移问题必须在实际 strict 目标机核验。

shell 分析 Bash AST 和受支持的效果，未知动态程序不回退执行；可信 supervisor 负责隔离子执行器、取消和排空。Git 在净化的私有快照中处理已授权 tree/history、remote/ref，检视任务不能提交推送。网络 Git 未开放。

## 3. 数据流与网络

DataFlowLedger 从实际读取自动标记秘密，保留来源 ID，检查原文、编码、分片、JSON 字段及键名、HTTP header 名。恢复不能降级历史标签；任意语义转述无法证明时保持 unknown。

HTTP/MCP/模型出口分别核验 URL、实际连接地址、接收方与 outbound 字段；重定向每跳重新准入。broker 只接受配置 origin ceiling 与模型 endpoint，计划一次使用。连接数、帧等待及活动传输有界，退出时中止请求和空闲连接，晚到 plan 不能发布。

## 4. 子 Agent 与状态

受保护委派只收窄权限，主/子/孙模型入口保留来源及数据检查。session、来源、任务、检测关联和风险数据进入加密证据。恢复验证 root/子树关联和原配置指纹，未知工具结果不重放。

EvidenceStore 具备认证加密、连续摘要、幂等事件与磁盘/负载配额。恢复采用 private staging、mkdir 前 reservation、inode owner marker 与内核不覆盖发布。未知非空 staging、活 owner 或命名空间身份不明时保留内容。

## 5. 效果与证据投影

host call plan、执行 UUID、调用/来源关联和独立观察回执用于构造影响对象。工具返回成功不自动等于外部效果成功；结果被隔离也不表示已经发生的动作回滚。影响状态明确区分 attempted/completed/blocked/unknown。

`projectReport` 从真实事件生成有向无环关系；记录顺序单独标记。普通投影不包含原始秘密、目标和调用参数，只提供审计后的来源前缀/摘要及加密原文引用。原文访问先写审计后释放。

## 6. 前端

`web/` 实现以根任务和关键事件游标为共同上下文的研判工作台。首屏同屏展示任务队列、调用拓扑、当前证据及回放控制；证据检视、完整 DAG、影响对象与工具策略按工作区切换。拓扑来自实际事件、agentId、callId/sourceIds 和影响索引，来源检测按同根 span 关联，未知/混合效果使用中性色。播放、单步、拖动和全局星图聚焦共享当前任务；时间窗口进入检视时保留根任务。

UI 继续复用 AIHOT 的主题、Canvas 生命周期、种子布局、单调曲线、控件和模态管理；React Bits Galaxy 提供环境星场，Magic UI BorderBeam 提供边缘流光，D3 easing 提供入场缓动。系统减少动效、手动暂停、离屏停帧与 WebGL 降级覆盖数据可视化和装饰层。旧的来源扫描栏目、风险新闻式卡片和任务文章卡片已删除。构建后 JS/CSS 与第三方许可内嵌到报告，CSP 禁止外连，可离线复盘。详细调研见 [前端设计调研](frontend-design-research.md)。

当前高亮为原始 UTF-8 字节，tokenizer/template 的实际服务端绑定仍待 C 完成；前端明确标注，不能将字节区间或 API 总 token 数替代精确 token 来源。具体交互与复用清单见 [前端文档](frontend.md)。

## 7. 部署、测试与验收

strict 预检和生产启动共享实际 cgroup 判据，并核验 full Landlock、独立无特权身份、不可移动祖先、命名空间与资源 helper。systemd one-shot 模板排空进程树，不自动重试未知任务。

`pnpm a:verify` 记录同版全量测试、构建、浏览器交互、五组十五分支与独立效果。开发脚本模型、自动批准、独立冻结与真人确认分别统计。当前 strict 目标机、五组真人批准、精确 token、正式模型配对、独立新主机及断电验证仍不能由本机开发回归替代。
