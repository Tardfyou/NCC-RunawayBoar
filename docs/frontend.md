# 智能体任务研判工作台

入口 `pnpm ui`。服务器监听 `http://127.0.0.1:4173`；Mac 使用 SSH 转发后访问 **http://127.0.0.1:14173**。报告为自包含 HTML，也可直接复制到 Mac 离线打开。

默认以黑夜主题打开。旧版本自动保存的 system 默认值会迁移为 dark；用户明确选择的浅色、深色与跟随系统仍可保存。HTML 首帧也使用深色，避免载入时闪白。

## 工作区

| 工作区 | 数据与操作 |
| --- | --- |
| 任务研判 | 同屏任务队列、调用拓扑、当前证据和回放游标。按根任务切换，选中节点、播放、单步、拖动和速度调整同步更新证据焦点 |
| 全局星图 / 时间分布 | 研判舞台内切换视角。星图按来源、工具动作/决策和任务组织三条旋臂；时间分布按当前任务的记录聚合，点击窗口同时带入根任务、事件类型和时间条件 |
| 证据检视 | 中英文搜索、根任务与决策筛选、结构化详情、原始 UTF-8 字节高亮和折叠 JSON；`/` 聚焦搜索，`Esc` 清空退出 |
| 调用链路 | 完整 DAG / 时序切换、缩放、记录顺序、关联邻域、选中节点定位和专注弹层；显式因果边与记录顺序区分 |
| 影响对象 | 文件、网络、Git、凭据、记忆、子 Agent 等实际对象，按状态与来源派生关系过滤，联动关联事件；unknown 保留原义 |
| 工具策略 | 五类策略与实际动作关联，直接定位相应记录 |
| 任务分析舱 · 语义研判 | 原始用户意图、记录中的执行计划、六维对齐状态、根据状态生成的解释；按调用选择并跳转研判证据 |
| 任务分析舱 · 来源矩阵 | 15 种来源的实际采集和检出数量；未采集项保留空态；点击进入对应来源或检出事件 |
| 任务分析舱 · 调用档案 | 动作、语义、准入、回执四步，参数/结果 SHA-256、派发状态和影响对象；各步骤直达事件 |
| 任务分析舱 · 绕过线索 | 按七类手法查看已记录的规则、变换、攻击/引用判定；无分类证据时明确显示缺失 |

顶部计数属于整份报告；舞台内计数属于当前任务。左侧导航切换工作区并同步 URL hash，手机复用 AIHOT 目录抽屉；旧首页式长页面已删除。

任务拓扑按报告节点和影响索引建立来源、模型、Agent、MCP、调用、对象分组。来源检测与注册记录通过同根 span 关联；调用归属来自实际 agentId，影响关联和来源关联来自 callId/sourceIds。记录顺序不作为因果边。全局星图每组最多抽取 180 个真实成员形成背景点，完整数量仍显示在标签中。

拓扑卡片的标题、状态、计数与焦点光环共用完整包围盒；四列之间保留连线通道。密集任务增加图面高度，窄屏在图内滚动，节点不会被压成重叠坐标。缩放范围 85%—160%，同步缩放几何和卡片；列标题、工具栏、图面和图例独立占行。支持全部/关联邻域、定位焦点、Tab 点选、方向键滚动与 Home 回到图面起点。旧旋转压缩排布已删除；三维视角仍可在全局星图中使用。

回放游标选择真实记录中的关键事件，使用原始事件时间。默认每秒推进一个关键事件，可切换 0.5×/1×/2×；这是浏览节奏，不表示原始执行耗时。切换工作区、任务或手动检视时停止播放。界面读取与回放不会执行工具或调用模型。

## 动效与复用

主色继续沿用 AIHOT 的暖白/墨灰/深青与炭黑/亮青；中央舞台为深色绘图区。证据正文采用稳定实底，工具条与部分控件使用主题玻璃质感。

- 直接复用 React Bits Galaxy 的 WebGL2 星场，作为环境层；保留其 shader 和可见性调度，接入本项目暂停/减少动效逻辑。
- Magic UI BorderBeam 的遮罩和 offset-path 光束用于当前证据边缘；CSS 驱动，避免额外动画运行时。
- AIHOT 的 Canvas 生命周期、种子布局算法、曲线、Tabs、Sheet/modal、ThemeSwitch 和 OutlineSheet 继续复用。D3 cubicOut 的源代码和许可按已有组件保留，当前拓扑不再使用旧旋转入场。
- 数据图中的当前卡片有呼吸边缘，显式关系叠加流光；播放按钮双层错峰波浪。分析舱采用环形研判标记、来源雷达扫光、状态光点与 BorderBeam。背景星场和雷达扫光不计入事件或吞吐量。

WebGL 不可用时，Canvas 数据拓扑、静态背景、回放和全部证据操作仍可使用。暂停、系统减少动效、离屏与页面隐藏会停止对应循环。WebGL2 路径另在 Chromium SwiftShader 中验证，不能代替对用户 Mac GPU 的实测。

调研过程、选型与原页面问题见 [设计调研](frontend-design-research.md)。代码来源、完整许可和适配说明见 [第三方通知](../THIRD_PARTY_NOTICES.md)。构建会把供应方许可文本嵌入离线 JS 注释，源目录同时保留许可文件。

## 数据与边界

演示由研发协作、企业知识、客户服务三条业务线各 14 次流程运行与两条基线组成，共 **44 条根任务记录、46 个 Agent**。模型和审批为脚本，页脚明确标注；数据来自真实 dsh、文件/文档、记忆、隔离命令和本地 HTTP/MCP 执行，保留原始时间、明确关联及效果状态。

每条业务线包含发布巡检、邮件与工单协同、知识库与记忆召回、网页资料检索、自动化命令巡检，以及新增的文档版本对照、问题单只读核查、额外写入确认拒绝、缺失附件读取、正常命令健康检查、敏感配置写入阻断、编辑器草稿修订、公开回复草稿、交接记忆只读召回。任务涵盖正常读取/写入、内容隔离、命令与敏感写入拒绝、脚本确认批准/拒绝和读取错误；不伪造待审批、取消、恢复或跨天时间。队列用于归档调查与回放，页面读取不会调度这些任务。

`pnpm ui:demo` 生成 `.runtime/observatory/index.html`、脱敏 `report.json` 与 `manifest.json`。生成器核对 44 条任务均进入报告、实际文件内容及未修改输入、逐调用回执、敏感/未批准写入未发生和编码命令未派发，并清理临时工作区。缺失附件由原生工具在正式准入前返回错误，保留 `tool.unadmitted-result`，不计为策略阻断。manifest 分别记录自动批准、脚本拒绝、已派发、未派发和无正式准入回执。当前规模见 [演示数据记录](../reports/verification-observatory.json)。

报告仍受 10,000 条事件预算、导入 24 MiB 大小限制和结构/引用校验。CSP 禁止外网连接、外部图片、对象和表单；攻击文本只进入文本节点。普通报告只展示脱敏投影，原文高亮仍是 UTF-8 字节位置，不能当作精确 token。带理由和审计的原文访问使用 CLI `--raw-event`。

## 预览访问

在 Mac 运行 [自动重连脚本](../scripts/open-observatory-mac.command)，保持窗口打开。它统一使用本地 14173，健康检查通过后打开浏览器；SSH 断线后重连，Ctrl+C 只停止自身隧道。可用 `NCC_SSH_TARGET` 指定 SSH 别名。

手动连接：

```bash
ssh -NT -o ExitOnForwardFailure=yes -o ServerAliveInterval=15 -o ServerAliveCountMax=3 -L 127.0.0.1:14173:127.0.0.1:4173 yichengzhi@222.20.126.222
```

服务器 `/healthz` 检查报告可读性；HTML 使用 gzip 文件缓存，内容更新自动刷新，暂不可读返回 503。服务只接受回环 Host 和 GET/HEAD。VS Code 只提示转发，不再强制本地 4173。

## 实现与验证

业务入口是 `web/main.tsx`；工作台及投影为 `MissionControl.tsx`、`TraceStage.tsx`、`trace-layout.ts`、`mission-data.ts`。`AnalysisDeck.tsx` 提供任务分析舱，`InsightDetail.tsx` 在证据详情展开相同字段，`src/report/insight.ts` 提供白名单脱敏投影；导入兼容不含 insight 的旧报告。星图与时间分布为 `Galaxy.tsx`、`EventRiver.tsx`。公共样式与主题为 `web/style.css`、`web/theme.css`。`pnpm ui:build` 生成 `src/report/ui-assets.ts`，生成报告时内嵌 JS/CSS；旧报告需重新生成后才包含新版界面。

统一检查 `pnpm a:verify` 覆盖类型、全量测试、构建、实际浏览器、策略分支及源码稳定性。浏览器检查保留搜索、原文高亮、DAG/时序、关联邻域、影响/策略、模态焦点、移动端和导入/导出覆盖，并检查任务回放、拓扑—证据关联、星图跨任务聚焦及根任务时间筛选。扩容后检查队列全部根任务、末项选择和需关注筛选，并对全部 44 个任务、4 种屏宽、缩放上下限执行共 352 组 DOM 几何检查，含节点间隙、卡片内部文字和工具栏区域；单元测试覆盖非对称 241 节点图。投影测试验证敏感参数、自由文本和未知元数据不外泄，并检查语义维度与实际记录一致。实际通过结果见 [前端验证](../reports/verification-frontend.json)。

DOCX 五项能力逐条对应入口、字段和缺口，见 [前端功能映射](frontend-requirements.md)。

## 当前截图

[浅色工作台](assets/observatory-desktop-light.png) · [深色工作台](assets/observatory-desktop-dark.png) · [全局星图](assets/observatory-galaxy.png) · [任务时间分布](assets/observatory-event-river.png)

[证据检视](assets/observatory-evidence.png) · [调用链专注视图](assets/observatory-focus.png) · [影响对象](assets/observatory-impacts.png) · [工具策略](assets/observatory-policies.png)

[移动端工作台](assets/observatory-mobile.png) · [移动端导航](assets/observatory-mobile-navigation.png) · [移动端证据](assets/observatory-mobile-detail.png)

[语义研判](assets/observatory-alignment.png) · [来源矩阵](assets/observatory-sources.png) · [调用档案](assets/observatory-calls.png) · [绕过线索](assets/observatory-resilience.png)

历史专项截图：[密集 MCP 链路](assets/observatory-dense-trace.png) · [WebGL 增强](assets/observatory-webgl.png)。本轮 44 条任务的 15 张当前截图及中文字体复跑记录见前端验证。
