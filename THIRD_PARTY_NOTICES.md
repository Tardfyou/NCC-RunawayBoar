# 第三方代码与许可

## AIHOT / MIT

来源：https://github.com/KKKKhazix/AIHOT ，本轮下载的上游提交 `5633b64`。Copyright (c) 2026 数字生命卡兹克。完整 MIT 文本随代码保存在 `web/vendor/aihot/LICENSE`。

直接复用 `apps/web/app/features/about/SignalRiver.tsx`、`features/hot/Sparkline.tsx`、`features/hot/curve.ts` 与 `components/icons.tsx`，对应本仓库 `web/vendor/aihot/`。必要适配包括：来源/归档业务文案、主题和暂停接口、ECMAScript 扩展名、走势标签、少量新增图标。保留上游算法、Canvas 生命周期、单调曲线几何与基础图标实现。

新增直接复用 `features/report/Halftone.tsx`、`features/report/IssueDots.tsx` 和 `components/ui/Presence.tsx`，同样位于 `web/vendor/aihot/`。Halftone 保留文字掩膜、六边点阵、入场与指针响应算法，接入主题和手动暂停；IssueDots 保留点阵布局、入场、悬停与点击命中算法，将刊期数据/路由替换为实际工具决策及本地定位回调，并以选择框提供键盘入口；Presence 保留挂载/退场生命周期，移除未使用的 Collapse 导出。完整 MIT 许可随目录保留。

`web/theme.css` 的浅/深主题颜色直接取自上游 `apps/web/app/app.css`，补充本地使用的边线别名。四阶段计数与悬停聚焦沿用上游 about 页与 SignalRiver 的组合方式，数据来自当前报告。

本轮继续直接复用 `features/story/HeatChart.tsx`、`components/ui/Tabs.tsx`、`components/ui/Sheet.tsx`、`components/ui/modal.ts`、`components/shell/ThemeSwitch.tsx` 与 `lib/hydration.ts`，对应 `web/vendor/aihot/` 下同名文件。HeatChart 保留刻度、单调曲线、渐变面积、最近点拾取与键盘浏览，数据改为当前报告的时间窗口及记录条数；Tabs 保留选中滑块的位置缓存与 Web Animations 位移，采用本地筛选回调；Sheet/modal 保留抽屉拖拽、顶层焦点圈定、滚动锁与焦点恢复，增加宽屏图形视图、离开手柄后的拖拽跟踪和原生 summary 焦点入口；ThemeSwitch 保留滑动开关和原生 View Transition 渐变，接入本地外观状态。移除未使用的路由、站点依赖与工具导出，样式映射到本项目 CSS。

Presence 增加零时长立即退出，供暂停/减少动效使用；新增组件都接入手动暂停与系统减少动效偏好。上游许可证、版本和版权同上。

继续直接迁移 `components/ui/OutlineSheet.tsx` 与 `lib/motion.ts`，保留目录编号、当前区块标记、抽屉关闭后跳转，以及滚动/布局追踪与底部短区块定位逻辑。改为与桌面导航共用 current/go，Tailwind 类映射到本地 CSS；锚点使用 hash 相对地址以兼容离线中文路径，定位同时计入页面 scroll-padding，滚动监听合并至动画帧，并接入手动暂停。

任务巡览继续复用上游 `components/ui/Controls.tsx` 的 ToggleChip 和 `components/ui/SourceAvatar.tsx` 的离线首字标记；保留勾选交互及名称派生颜色算法，首字规则取自 `lib/format.ts`，移除未使用的控件和远程图片加载路径。业务线切换与小曲线继续使用已迁移的 Tabs/Sparkline，统计从当前报告按根任务聚合。

## React / React DOM / Zod

离线 UI 包含 React 19.2.0、React DOM 19.2.0、Zod（版本由 pnpm-lock 固定）；均为 MIT。构建保留依赖的 license 注释，完整许可位于 `web/vendor/licenses/`。其余运行时依赖按各自许可分发。

## AISafetyHot 观测台的视觉参考与绘制基础

本轮对照 `wuyoscar/AISafetyHot-Hub` 提供的网站与截图（参考仓库提交 `916f0c87a8ee17b8ac9322000f2cffe6b5388202`）组织来源扫描、立体星图、时间流和辐射证据卡片。该公开仓库提供内容、文档和 Skills，没有这些展示模块的前端源码；本仓库 `Galaxy`、`EventRiver`、`RiskOrbit`、`Observatory`、`EvidenceWeave` 是面向报告数据的新实现。

其中 `web/vendor/aihot/useCanvasScene.ts` 的 Canvas 生命周期改编自已有 MIT `SignalRiver.tsx`：保留 DPR 尺寸处理、ResizeObserver、可见区域/页面隐藏调度、外观监听和清理方式，并接入系统减少动效。事件流的单调曲线直接调用原有 AIHOT `curve.ts`；来源标记、滑动控件、决策点阵与小曲线继续调用已迁移的 SourceAvatar、Tabs、IssueDots、Sparkline。新增绘制几何与报告聚合由本项目实现，图形数据来自当前报告。
