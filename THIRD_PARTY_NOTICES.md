# 第三方代码与许可

## AIHOT / MIT

来源：https://github.com/KKKKhazix/AIHOT ，本轮下载的上游提交 `5633b64`。Copyright (c) 2026 数字生命卡兹克。完整 MIT 文本随代码保存在 `web/vendor/aihot/LICENSE`。

直接复用 `apps/web/app/features/about/SignalRiver.tsx`、`features/hot/Sparkline.tsx`、`features/hot/curve.ts` 与 `components/icons.tsx`，对应本仓库 `web/vendor/aihot/`。必要适配包括：来源/归档业务文案、主题和暂停接口、ECMAScript 扩展名、走势标签、少量新增图标。保留上游算法、Canvas 生命周期、单调曲线几何与基础图标实现。

新增直接复用 `features/report/Halftone.tsx`、`features/report/IssueDots.tsx` 和 `components/ui/Presence.tsx`，同样位于 `web/vendor/aihot/`。Halftone 保留文字掩膜、六边点阵、入场与指针响应算法，接入主题和手动暂停；IssueDots 保留点阵布局、入场、悬停与点击命中算法，将刊期数据/路由替换为实际工具决策及本地定位回调，并以选择框提供键盘入口；Presence 保留挂载/退场生命周期，移除未使用的 Collapse 导出。完整 MIT 许可随目录保留。

`web/theme.css` 的浅/深主题颜色直接取自上游 `apps/web/app/app.css`，补充本地使用的边线别名。四阶段计数与悬停聚焦沿用上游 about 页与 SignalRiver 的组合方式，数据来自当前报告。

## React / React DOM / Zod

离线 UI 包含 React 19.2.0、React DOM 19.2.0、Zod（版本由 pnpm-lock 固定）；均为 MIT。构建保留依赖的 license 注释，完整许可位于 `web/vendor/licenses/`。其余运行时依赖按各自许可分发。
