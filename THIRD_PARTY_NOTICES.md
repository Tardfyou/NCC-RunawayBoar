# 第三方代码与许可

## AIHOT / MIT

来源：https://github.com/KKKKhazix/AIHOT ，本轮下载的上游提交 `5633b64`。Copyright (c) 2026 数字生命卡兹克。完整 MIT 文本随代码保存在 `web/vendor/aihot/LICENSE`。

直接复用 `apps/web/app/features/about/SignalRiver.tsx`、`features/hot/Sparkline.tsx`、`features/hot/curve.ts` 与 `components/icons.tsx`，对应本仓库 `web/vendor/aihot/`。必要适配包括：来源/归档业务文案、主题和暂停接口、ECMAScript 扩展名、走势标签、少量新增图标。保留上游算法、Canvas 生命周期、单调曲线几何与基础图标实现。

## React / React DOM / Zod

离线 UI 包含 React 19.2.0、React DOM 19.2.0、Zod（版本由 pnpm-lock 固定）；均为 MIT。构建保留依赖的 license 注释，完整许可位于 `web/vendor/licenses/`。其余运行时依赖按各自许可分发。
