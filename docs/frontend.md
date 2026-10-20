# 安全观测台

入口：`pnpm ui`，默认 `http://127.0.0.1:4173`。页面复用实际加密证据的 `projectReport`/`reportFromEvidence` 投影，支持 CLI 导出的自包含 HTML，和本地 JSON 导入。服务只监听回环地址、仅接受 GET/HEAD，不提供工具执行或远程审批接口。

## 页面与数据

| 界面 | 数据与交互 |
| --- | --- |
| 概览指标 | 点击决策、阻断、确认卡片直接筛选对应工具决策；影响对象卡片跳转对象列表 |
| 来源扫描 / 关联星图 | 实际来源事件、检测区间和显式边；点击定位事件详情。前后按钮切换来源并暂停自动轮播 |
| 决策与来源 | 中英文搜索事件/来源/通道/决策及公开原文，支持空格修剪；按根任务和三态过滤。详情先展示时间、通道与原文，JSON 收起；无结果时清空详情 |
| DAG / 时序 | 同一事件/边集合切换布局，显示/隐藏记录顺序，缩放与复位；实线为显式关联，虚线为记录顺序 |
| 影响对象 | 文件、网络、Git、凭据、记忆、子 Agent；按状态、对象和来源派生链筛选，联动精确调用。unknown 不被改写为阻断成功 |
| 工具策略 | 五类策略卡片及 allow/ask/deny 状态，按实际动作和显式事件 ID 定位关联记录；筛选标签可单独移除 |
| 导入/导出 | 导出脱敏 JSON；导入上限 24 MiB，校验结构、预算、唯一 ID、引用和有向无环顺序；非法文件保留当前视图 |

脚本演示包含真实四个 Agent、两个上游 MCP 和受保护代理，以及实际 allow/ask/deny 文件效果；模型与审批均为脚本，页面明确标注。浏览器查看不触发模型请求。普通报告不包含原始参数、敏感目标或受保护原文；需要原文时使用带原因和审计的 CLI `--raw-event`。

## 界面与组件

采用冷灰蓝/青绿配色、细线分隔与分层标题。玻璃质感用于侧栏、移动导航、搜索和小型操作控件；正文和证据使用实底。

直接复用 AIHOT MIT 代码：`web/vendor/aihot/SignalRiver.tsx`、`Sparkline.tsx`、`curve.ts`、`icons.tsx`。适配业务文案、主题/暂停接口、走势标签、导入扩展名和少量新图标。页脚保留 AIHOT / MIT 署名；具体版本、版权和修改见 [第三方通知](../THIRD_PARTY_NOTICES.md)。

产品导航为安全观测台、检测与决策、全链路溯源、影响对象、工具策略。已删除内部人员身份、任务工作台、部署验收区块、视觉参考链接及重复的解释性段落；相关数据装配和样式也已删除。工程分工与运行验证留在仓库文档中。

导航高亮跟随页面滚动，手机导航固定在顶部。按 `/` 聚焦搜索，`Esc` 清空并退出搜索；清空按钮保留输入焦点。点击手机事件后自动滚动到详情，列表始终将选中行保持可见。手动暂停后，切换来源卡片仍保持可见。

搜索索引与日期格式器复用；查询延后更新，输入框保持即时响应。关联星图和 DAG 避免因无关状态变化重复渲染；筛选结果变化时，图与列表同步使用完整事件集合。

布局与主题在 `web/style.css`、`web/theme.css`；业务入口 `web/main.tsx`；图组件 `web/components/`；导入校验 `web/import.ts`。`scripts/build-ui.mjs` 用 esbuild 生成 `src/report/ui-assets.ts`，生产报告将 JS/CSS 和投影一起内嵌。修改 web 后执行 `pnpm ui:build`，再生成报告；旧报告不会自动更新。

## 浏览器与安全

报告采用逐份计算的 CSP 脚本/样式摘要，禁止外网连接、外部图片、对象和表单。攻击文本始终通过 React 文本节点显示，不作为 HTML 执行。支持键盘操作、主题跟随系统、系统减少动效、手动暂停、减少透明度与不支持 backdrop-filter 的降级。

Mac 在本地执行 SSH 转发后访问回环地址；VS Code Remote SSH 已配置 4173 自动转发。自包含 HTML 也可直接复制到 Mac 离线打开。视口/主题、筛选、原文高亮、导入拒绝、导出、DAG、CSP 与零外连检查由 `pnpm a:verify` 中的浏览器阶段执行。

## 当前截图

[浅色桌面](assets/observatory-desktop-light.png) · [深色桌面](assets/observatory-desktop-dark.png) · [事件详情](assets/observatory-evidence.png) · [移动端](assets/observatory-mobile.png)

前端独立检查：`pnpm ui:build`、`pnpm typecheck`、`pnpm ui:demo`、`pnpm exec tsx scripts/verify-ui.ts`。浏览器结果保存在 `.runtime/ui-review/results.json`；更新界面后覆盖以上截图。

浏览器检查覆盖主题、搜索与空态、精确决策筛选、策略联动、来源切换、滚动导航、详情展开、原文字节高亮、导入/导出、DAG 切换、动画暂停及 320/390/768 像素布局。当前源码摘要与执行结果见 [前端验证记录](../reports/verification-frontend.json)。
