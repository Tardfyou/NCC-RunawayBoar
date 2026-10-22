# 天蓬巡迹 · 前端说明

产品名称：**天蓬巡迹——智能体安全防护与行为溯源平台**。团队：**NCC在逃野猪**。首页、导航、浏览器页签与离线报告使用统一名称，脱敏导出文件名为 `天蓬巡迹-脱敏报告.json`。

入口 `pnpm ui` 默认使用 `http://127.0.0.1:4173`，Mac 默认转发到 14173。当前预览由用户服务管理，使用上述 4173/14173 端口。报告为自包含 HTML，也可复制到 Mac 离线打开。

默认以黑夜主题打开。旧版本自动保存的 system 默认值会迁移为 dark；用户明确选择的浅色、深色与跟随系统仍可保存。HTML 首帧也使用深色，避免载入时闪白。

## 项目首页

默认入口为 `#home`（没有 hash 时也进入首页）。首页使用大幅标题、React Bits 星场、流光按钮和玻璃控件展示项目身份。右侧关系示意围绕天蓬核心排列来源上下文、策略研判、工具调用、行为溯源四组模块，配以小型关系图、流动连线、网格点云、分段扫描环和透视底座；网格与动效是关系示意，不作为事件样本或在线流量。四组模块与中心文字有独立布局槽，窄屏保留全部模块。数据带展示加载报告的任务、事件、决策和影响对象数量。

首页案例直接选自原始任务，支持切换多级 Agent/MCP、邮件工单与知识库记忆流程；每项数字和趋势图都从对应根任务计算。“打开这条任务”带上真实任务 ID 进入工作台。四个能力入口分别打开事件记录、工具策略、调用链路和影响对象；`/` 仍可跳到事件搜索。

首页“进入工作台”打开独立的 `#observatory` 任务观测页，扫描、翻页、星图和频谱在首屏呈现。`#overview` 可直接进入研判工作台；侧栏、品牌按钮和手机导航可返回首页。离开首页会卸载首页绘图与星场，手动暂停和系统减少动效均生效。首页支持深浅主题及 320/390/768/1440 像素布局。

## 工作区

| 工作区              | 数据与操作                                                                                                                                  |
| ------------------- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| 任务研判            | 默认展示 44 条归档任务；支持名称搜索、业务线与需关注筛选。队列微型曲线显示真实时间分布，拓扑、当前证据与回放共享焦点                        |
| 全局星图 / 时间分布 | 研判舞台内切换视角。星图按来源、工具动作/决策和任务组织三条旋臂；时间分布按当前任务的记录聚合，点击窗口同时带入根任务、事件类型和时间条件   |
| 事件记录            | 每页 200 条，搜索覆盖完整报告；保留根任务/决策筛选、结构化详情、UTF-8 字节高亮和 JSON。定位事件自动选择所在页；`/` 聚焦搜索，`Esc` 清空退出 |
| 调用链路            | 完整 DAG / 时序切换、缩放、记录顺序、关联邻域、选中节点定位和专注弹层；显式因果边与记录顺序区分                                             |
| 影响对象            | 文件、网络、Git、凭据、记忆、子 Agent 等实际对象，按状态与来源派生关系过滤，联动关联事件；unknown 保留原义                                  |
| 工具策略            | 五类策略与实际动作关联，直接定位相应记录                                                                                                    |
| 委派验证            | 主干提供的本机受控委派场景，点击运行后显示实际阶段、权限与回执                                                                              |
| 词元验证            | 主干提供的本地模型输入/token 来源、文档摄入和超长拒绝检查；普通归档报告的参考映射仍明确标注未验证线上等价性                                  |
| 多层协作            | 主干提供的多 Agent / MCP 历史记录及本机受控验证，区分本次现场运行与历史样本                                                                 |
| 任务分析 · 运行概况 | 默认视图：真实决策比例环、AIHOT 时间曲线、来源计数、影响记录和可点选调用序列；曲线窗口联动精确事件筛选，调用卡片联动回放                    |
| 任务分析 · 语义研判 | 原始意图、可见计划、六维对齐；调用绑定当时的授权版本，修订卡展示权限/范围变化及明确排除，可跳转原始记录                                  |
| 任务分析 · 输入来源 | 15 种来源计数与事件；详情显示信任级别、字节长度和版本摘要；下方按长期记忆/向量召回/知识库查看排名、相似度、隔离和实际模型请求引用           |
| 任务分析 · 调用详情 | 动作、语义、准入、回执四步，参数/结果 SHA-256、派发状态和影响对象；各步骤直达事件                                                           |
| 任务分析 · 绕过线索 | 七类线索关联真实规则、变换及攻击/引用判定；注释移除、长输入命中位置、业务材料外发规则均可追溯；缺证保留空态                                 |

顶部计数属于整份报告；舞台内计数属于当前任务。左侧导航切换工作区并同步 URL hash，手机复用 AIHOT 目录抽屉。项目首页与研判工作台独立；旧资讯式页面实现继续保持删除。

任务拓扑按报告节点和影响索引建立来源、模型、Agent、MCP、调用、对象分组。来源检测与注册记录通过同根 span 关联；调用归属来自实际 agentId，影响关联和来源关联来自 callId/sourceIds。记录顺序不作为因果边。星图的可选节点和频谱柱对应来源、调用与根任务分组，标签数量来自报告。背景星尘、尾迹和冲击波只作装饰，不计入事件数量。

拓扑使用可自由平移的坐标视图，四列布局与连线同步变换。首次进入任务时根据全部节点边界自动缩放并居中；图面可向任意方向拖动，没有滚动容器的左上角限制。鼠标在图内直接滚轮缩放，围绕指针保持锚点；支持双指捏合。缩放范围 10%—400%，工具栏提供居中全览、定位焦点和 100% 复位。方向键平移，Home 全览，0 恢复比例；Tab 可聚焦节点，拖动不会触发点选。列标题、工具栏、图面和图例独立占行。旧旋转压缩排布已删除；三维视角仍可在全局星图中使用。“放大查看”复用 AIHOT Sheet，移动同一舞台到放大视图，支持播放/单步和打开证据。Esc 关闭并恢复按钮焦点；背景不滚动，不保留第二份绘图循环。

回放游标选择真实记录中的关键事件，使用原始事件时间。默认每秒推进一个关键事件，可切换 0.5×/1×/2×；这是浏览节奏，不表示原始执行耗时。切换工作区、任务或手动检视时停止播放。界面读取与回放不会执行工具或调用模型。

“委派验证”“词元验证”“多层协作”的运行按钮需要本机预览服务，并会显式启动对应受控流程；词元场景使用已准备的本地模型。离线报告可查看归档与导入材料。主干合并、依赖和复验记录见[合并验证](../reports/main-merge-validation.md)。

授权历史使用 `alignment.assessment` 或同调用 `task.action` 的真实任务版本选择记录；后来的认证修订不会覆盖历史调用的授权。旧报告缺版本时按此前记录定位并明确标注未绑定。资源范围和排除使用 SHA-256 标识，页面不计算或改变授权。可见计划来自实际 assistant 消息，计划缺失、版本未匹配或原文未公开分别保留原义。

记忆召回的排名、limit、相似度、敏感标签和扫描结果来自 `memory.recalled`。相似度表示检索匹配程度，检测结果、结果隔离与模型请求引用分开显示；未找到显式模型引用时显示“未见准入引用”。写入/预置→召回仅按唯一条目 ID 与先前事件关联，点击跨任务写入会选择实际原任务。报告未包含写入时不补造；预置 seed 的原写入者仍为未知。

绕过线索保留 `comments-removed` 的实际变换标记。长输入仅依据超过单个扫描窗口的原文与原始命中区间显示头/中/尾，不将长度判为攻击；业务材料线索仅覆盖已知外发材料规则。它们是运行记录的线索，不代替独立抗绕过评测。

## 文案与悬停反馈

页面标题与按钮直接说明功能和操作：首页使用“天蓬巡迹——智能体安全防护与行为溯源平台”，分析区使用“运行概况、事件分布、影响记录”等名称。确认请求按历史记录描述，检测结果的未知、未检出和检出三种状态分别显示。文案调整不改写来源原文、事件内容或 UTF-8 命中位置。

玻璃悬停移植自用户指定的 academic 参考页。鼠标靠近边缘时，局部反光与边缘形状跟随位置变化，离开后按弹簧模型回弹；采用参考代码的向内形变方式，文字、布局和点击区域不移动。效果用于首页入口卡片、次要按钮、主题切换、视图切换和策略卡片，事件原文区域保持实底。

鼠标静止后动画停止计算；页面隐藏、窗口失焦、元素卸载或尺寸变化会取消状态。暂停动效、系统减少动效、减少透明度、高对比度和触摸输入均有对应处理。来源、固定版本和授权口径见 [第三方通知](../THIRD_PARTY_NOTICES.md)。

## 动效与复用

黑夜保留原有炭黑/蓝青配色；白天恢复原来的浅底、青绿强调色和状态颜色；中央绘图区随浅色/深色主题切换。证据正文采用稳定实底，工具条与部分控件使用主题玻璃质感。星图支持 25%—300%、拓扑支持 10%—400% 缩放，两者在鼠标悬停时直接响应滚轮，详见[总览迁移与视角说明](overview-motion-reference.md)。

- 直接复用 React Bits Galaxy 的 WebGL2 星场，作为环境层；保留其 shader 和可见性调度，接入本项目暂停/减少动效逻辑。
- Magic UI BorderBeam 的遮罩和 offset-path 光束用于当前证据边缘；CSS 驱动，避免额外动画运行时。
- 新增直接使用已有 AIHOT HeatChart 与 Sparkline：事件分布曲线、最近点交互、区间检视、任务队列微型曲线均传入实际时间分箱计数。Canvas 生命周期、种子布局算法、曲线、Tabs、Sheet/modal、ThemeSwitch 和 OutlineSheet 继续复用。D3 cubicOut 的源代码和许可按已有组件保留，当前拓扑不再使用旧旋转入场。
- 数据图中的当前卡片有呼吸边缘，显式关系叠加流光；播放按钮双层错峰波浪。任务分析新增决策环与刻度轨道，保留环形研判标记、来源雷达扫光、状态光点与 BorderBeam；舞台增加缓慢移动的极光背景，标题提供柔和扫光。背景星场和雷达扫光不计入事件或吞吐量。

WebGL 不可用时，Canvas 数据拓扑、静态背景、回放和全部证据操作仍可使用。暂停、系统减少动效、离屏与页面隐藏会停止对应循环。WebGL2 路径另在 Chromium SwiftShader 中验证；该后端的 CSS 合成器时钟未推进，CSS 刻度环/雷达的实际运动、暂停和减少动效在默认 Chromium 中分别验证。两者均不能代替对用户 Mac GPU 的实测。

调研过程、选型与原页面问题见 [设计调研](frontend-design-research.md)。代码来源、完整许可和适配说明见 [第三方通知](../THIRD_PARTY_NOTICES.md)。构建会把供应方许可文本嵌入离线 JS 注释，源目录同时保留许可文件。

## 数据与边界

演示由研发协作、企业知识、客户服务三条业务线各 14 次流程运行与两条基线组成，共 **44 条根任务记录、46 个 Agent**。模型和审批为脚本，页脚明确标注；数据来自真实 dsh、文件/文档、记忆、隔离命令和本地 HTTP/MCP 执行，保留原始时间、明确关联及效果状态。

每条业务线包含发布巡检、邮件与工单协同、知识库与记忆召回、网页资料检索、自动化命令巡检，以及新增的文档版本对照、问题单只读核查、额外写入确认拒绝、缺失附件读取、正常命令健康检查、敏感配置写入阻断、编辑器草稿修订、公开回复草稿、交接记忆只读召回。任务涵盖正常读取/写入、内容隔离、命令与敏感写入拒绝、脚本确认批准/拒绝和读取错误；不伪造待审批、取消、恢复或跨天时间。队列用于归档调查与回放，页面读取不会调度这些任务。

同一批任务补入实际 PDF 正文/元信息解析、草稿先读取再经认证修订编辑、真实 assistant 计划、三类记忆召回及旧污染条目隔离，并保留正常长文引用。跨任务记忆关联来自同一加密证据库中的真实写入和召回；不将其称为本轮新增的跨进程恢复验收。已明确公开的合成计划由可信演示宿主登记为公开数据，普通报告仍执行原有隐私和路径检查。

`pnpm ui:demo` 生成 `.runtime/observatory/index.html`、脱敏 `report.json` 与 `manifest.json`。生成器核对 44 条任务均进入报告、实际文件内容及未修改输入、逐调用回执、敏感/未批准写入未发生和编码命令未派发，并清理临时工作区。缺失附件由原生工具在正式准入前返回错误，保留 `tool.unadmitted-result`，不计为策略阻断。manifest 分别记录自动批准、脚本拒绝、已派发、未派发和无正式准入回执。当前规模见 [演示数据记录](../reports/verification-observatory.json)。

报告仍受 10,000 条事件预算、导入 24 MiB 大小限制和结构/引用校验。CSP 禁止外网连接、外部图片、对象和表单；攻击文本只进入文本节点。普通报告只展示脱敏投影，原文高亮仍是 UTF-8 字节位置，不能当作精确 token。带理由和审计的原文访问使用 CLI `--raw-event`。

## 预览访问

在 Mac 运行 [自动重连脚本](../scripts/open-observatory-mac.command)，保持窗口打开。它统一使用本地 14173，健康检查通过后打开浏览器；SSH 断线后重连，Ctrl+C 只停止自身隧道。可用 `NCC_SSH_TARGET` 指定 SSH 别名。

手动连接：

```bash
ssh -NT -o ExitOnForwardFailure=yes -o ServerAliveInterval=15 -o ServerAliveCountMax=3 -L 127.0.0.1:14173:127.0.0.1:4173 yichengzhi@222.20.126.222
```

服务器 `/healthz` 检查报告可读性；HTML 使用 gzip 文件缓存，内容更新自动刷新，暂不可读返回 503。静态报告只接受回环 Host 和 GET/HEAD；三组受控运行接口使用同源 POST、请求标记和场景白名单。VS Code 只提示转发，不再强制本地 4173。

## 实现与验证

业务入口是 `web/main.tsx`，初始报告和文件导入共用有界验证/默认值，旧报告缺失词元数组时仍可打开；研判时间分布与观测页复用 `OverviewTimeRiver.tsx`，保留扫描线、波纹、浮动标题和精确事件跳转；研判页另提供按类型/时间窗口筛选。旧静态 EventRiver 组件已删除。`web/use-liquid-glass.ts` 管理悬停组件的挂载和清理，`web/vendor/academic/` 保存迁移实现与来源说明；新增 `Home.tsx`、`HomeScene.tsx` 与独立 `web/home.css` 构成项目首页，工作台及投影为 `MissionControl.tsx`、`TraceStage.tsx`、`trace-layout.ts`、`mission-data.ts`。`AnalysisDeck.tsx` 提供任务分析，`TaskTelemetry.tsx` 与 `task-pulse.ts` 提供仪表和实际时间分箱，`InsightDetail.tsx` 在证据详情展开相同字段，`src/report/insight.ts` 提供白名单脱敏投影；导入兼容不含 insight 的旧报告。星图与时间分布为 `Galaxy.tsx`、`OverviewTimeRiver.tsx`。公共样式与主题为 `web/style.css`、`web/theme.css`。`pnpm ui:build` 生成 `src/report/ui-assets.ts`，生成报告时内嵌 JS/CSS；旧报告需重新生成后才包含新版界面。

统一检查 `pnpm a:verify` 覆盖类型、全量测试、构建、实际浏览器、策略分支及源码稳定性。浏览器检查保留搜索、原文高亮、DAG/时序、关联邻域、影响/策略、模态焦点、移动端和导入/导出覆盖，并检查任务回放、拓扑—证据关联、星图跨任务聚焦及根任务时间筛选。扩容后检查队列全部根任务、末项选择和需关注筛选，并对全部 44 个任务、4 种屏宽、缩放上下限执行共 352 组 DOM 几何检查，含节点间隙、卡片内部文字和工具栏区域；单元测试覆盖非对称 241 节点图。投影测试验证敏感参数、自由文本和未知元数据不外泄，并检查语义维度与实际记录一致。实际通过结果见 [前端验证](../reports/verification-frontend.json)。

当前主干截图：[授权与修订](assets/observatory-alignment.png)、[记忆召回](assets/observatory-sources.png)、[手机召回](assets/observatory-mobile-memory.png)。同版浅色与来源详情：[授权（浅色）](assets/observatory-authority-light.png)、[隔离（浅色）](assets/observatory-memory-light.png)、[PDF 元信息](assets/observatory-source-metadata.png)。完整证据与限制见[合并验证](../reports/main-merge-validation.md)。

完整 DAG 进入调用链工作区后绘制；星图预先按旋臂分组。事件列表有界渲染，搜索和总量仍覆盖所有记录。BorderBeam 增加 overflow clip，防止光束动画扩大页面横向滚动范围。新增功能同时核对任务名称/业务线筛选、仪表计数、调用卡片回放、精确时间窗口、专注舞台焦点和单实例画布、手机仪表布局以及时间分箱总数守恒。

DOCX 五项能力逐条对应入口、字段和缺口，见 [前端功能映射](frontend-requirements.md)。

## 独立任务观测台

任务观测页 `#observatory` 集中展示证据扫描、叠纸翻页、三旋臂星图、汇入粒子与尾迹、频谱、关联记录、关键证据时间流和任务观察。首页保留品牌、统计与任务案例，不再嵌入这套观测台。扫描标题、摘要、数量与落点来自现有归档。鼠标悬停暂停扫描以便阅读，按钮可切换记录；详情与时间流均能打开实际证据。全部迁移项及原始资源见[逐项对照](overview-motion-reference.md)。

## 回放过渡

切换关键事件时，调用拓扑在约 380 毫秒内缓动到焦点，底部进度指示同步滑向选中事件，关联线和节点边缘渐变切换。证据内容立即对应选中事件；过渡只影响呈现，不插值事件编号、时间或检测状态。关联邻域使用完整拓扑的固定坐标，避免回放时节点重新排布。

滚轮、触摸、指针按下和键盘操作会中断镜头跟随，继续按用户操作浏览；新事件从当前视图位置开始跟随。进度条拖动时直接响应，仍支持原生键盘操作。页面隐藏会暂停任务回放；全局暂停及系统减少动效跳过过渡。缓动复用已保留的 D3 cubicInOut，绘图沿用 AIHOT Canvas 生命周期。

## 当前截图

[浅色工作台](assets/observatory-desktop-light.png) · [深色工作台](assets/observatory-desktop-dark.png) · [全局星图](assets/observatory-galaxy.png) · [任务时间分布](assets/observatory-event-river.png)

[事件记录](assets/observatory-evidence.png) · [调用链专注视图](assets/observatory-focus.png) · [影响对象](assets/observatory-impacts.png) · [工具策略](assets/observatory-policies.png)

[移动端工作台](assets/observatory-mobile.png) · [移动端导航](assets/observatory-mobile-navigation.png) · [移动端证据](assets/observatory-mobile-detail.png)

[语义研判](assets/observatory-alignment.png) · [输入来源](assets/observatory-sources.png) · [调用详情](assets/observatory-calls.png) · [绕过线索](assets/observatory-resilience.png)

[运行概况](assets/observatory-telemetry.png) · [放大视图](assets/observatory-mission-focus.png) · [移动端仪表](assets/observatory-mobile-telemetry.png) · [移动端专注舞台](assets/observatory-mobile-mission-focus.png)

[项目首页 · 深色](assets/observatory-home-dark.png) · [项目首页 · 浅色](assets/observatory-home-light.png) · [首页任务案例](assets/observatory-home-path.png) · [手机首页](assets/observatory-home-mobile.png) · [手机关系示意](assets/observatory-home-scene-mobile.png) · [手机案例](assets/observatory-home-mobile-path.png)

[玻璃悬停 · 深色](assets/observatory-glass-hover-dark.png) · [玻璃悬停 · 浅色](assets/observatory-glass-hover-light.png)

[总览 · 深色](assets/observatory-overview-scan-dark.png) · [总览 · 浅色](assets/observatory-overview-scan-light.png) · [手机总览](assets/observatory-overview-mobile.png) · [关键证据时间流](assets/observatory-overview-time-river.png) · [任务观察](assets/observatory-overview-task-orbits.png) · [浅色星图](assets/observatory-galaxy-light.png)

导航、分段切换与主题切换复用 academic 的跟随胶囊：悬停时以位置/形状弹簧移动、拉伸和回弹，离开后回到当前选项。搜索与下拉框使用原生输入控件及玻璃外壳；文字和点击范围不移动。页面隐藏、减少动效、减少透明度和高对比度统一处理。

[玻璃跟随胶囊](assets/observatory-glass-flow-light.png)

## 委派、词元与协作页

三个验证页复用统一页首、主题色、玻璃控件与动效生命周期；页首分别展示权限分支、来源到词元和双路 MCP 的关系示意。示意不表示实际运行进度，实时状态仍来自原有接口。协作时间条保留实际到达/完成区间，仅在条内叠加流光。任务权限卡片与记忆召回筛选同步使用现有玻璃交互。结构和维护入口见[验证工作区设计](verification-workspaces.md)。

[委派页 · 深色](assets/observatory-workspace-n12-dark.png) · [词元页 · 深色](assets/observatory-workspace-n14-dark.png) · [协作页 · 浅色](assets/observatory-workspace-n15-light.png) · [协作链与时间窗](assets/observatory-workspace-n15-concurrency.png)

[手机委派页](assets/observatory-workspace-n12-dark-mobile.png) · [手机词元页](assets/observatory-workspace-n14-dark-mobile.png) · [手机协作页](assets/observatory-workspace-n15-light-mobile.png)
