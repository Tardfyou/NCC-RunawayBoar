# 第三方代码与许可

## 内嵌字体

Inter 与 Noto Sans SC 的 WOFF2 子集用于英文/数字和首页品牌标题，均为 SIL OFL 1.1。字体随离线报告内嵌，不请求字体服务。原始版权、完整许可、版本及 SHA-256 见 [字体来源](web/fonts/NOTICE.md) 与 [资源清单](web/fonts/sources.json)。子集内部使用 Tianpeng UI / Tianpeng Display 名称，保留原版权和许可记录。

## AIHOT / MIT

来源：https://github.com/KKKKhazix/AIHOT ，使用的上游提交 `5633b64`。Copyright (c) 2026 数字生命卡兹克。完整 MIT 文本位于 `web/vendor/aihot/LICENSE`。

`web/vendor/aihot/` 保留已迁移的组件源代码，按实际导入打包。对应上游路径包括 `features/about/SignalRiver.tsx`、`features/hot/Sparkline.tsx`/`curve.ts`、`features/report/Halftone.tsx`/`IssueDots.tsx`、`features/story/HeatChart.tsx`、`components/icons.tsx`、`components/ui/` 下的 Tabs、Sheet、modal、Presence、OutlineSheet、Controls、SourceAvatar，以及 ThemeSwitch、hydration、motion。

当前任务工作台使用 HeatChart、Sparkline、Tabs、Sheet/modal、OutlineSheet、ThemeSwitch、Presence、curve 和 icons；HeatChart 的曲线、最近点选择和时间区间检视、Sparkline 的曲线与面积绘制直接用于真实记录分箱。Canvas 生命周期 `useCanvasScene.ts` 与种子布局 `random.ts` 改编自 SignalRiver。适配包括本地回调、CSS 类映射、外观/暂停接口、焦点管理、窗口拖拽和无需路由的导航。SourceAvatar 首字规则来自上游 `lib/format.ts`。原 SignalRiver、Halftone、IssueDots 等组件源码及许可保留供应用复用。

`web/theme.css` 的语义色和深色基础取自上游 `apps/web/app/app.css`；浅色中性底/边框结合下述 shadcn-portfolio 适配。工作台的中央深色绘图区使用该色系的语义颜色。新增的 Home/HomeScene、WorkbenchHero、MissionControl、TraceStage、任务投影与全局星图场景几何由本项目实现。首页直接使用已有 AIHOT Tabs/Sparkline/icons/useCanvasScene、React Bits Starfield 和 Magic UI BorderBeam。

## AISafetyHot / Jaeger 的视觉与交互参考

对照 https://aisafetyhot.com/zh 的公开页面与用户提供的截图研究密度、纵深、粒子和多视图联动。`wuyoscar/AISafetyHot-Hub`（参考提交 `916f0c87a8ee17b8ac9322000f2cffe6b5388202`）公开内容、文档和 Skills，没有该站观测台模块的前端源码。

Jaeger UI 的 Trace Details 示例用于研究以单次 trace 为中心的信息结构。本项目未引入其代码或页面素材。参考过程与本轮落地见 `docs/frontend-design-research.md`。

## React / React DOM / Zod

离线 UI 包含 React 19.2.0、React DOM 19.2.0、Zod（版本由 pnpm-lock 固定）；均为 MIT。构建保留依赖的 license 注释，完整文本位于 `web/vendor/licenses/`。

## React Bits Galaxy / MIT + Commons Clause

来源：[DavidHDev/react-bits](https://github.com/DavidHDev/react-bits)，获取时 HEAD `e12c22192ac7b4b452c5e2feb9b586d74765d696`，文件 `src/content/Backgrounds/Galaxy/Galaxy.jsx`。Copyright (c) 2026 David Haz。完整许可证位于 `web/vendor/reactbits/LICENSE.md`。该许可证允许作为应用、网站或产品的一部分使用和分发，并限制单独销售、再许可或再分发组件、组件包与工具；此处为本应用的环境星场集成。

对应文件 `Starfield.jsx` 保留原 WebGL2 shader、程序变体、指针和可见性调度；改动为本地类名、样式打包、类型声明、手动暂停/动态减少动效、降级标记与帧计数。背景粒子为装饰，不计入业务事件统计。

## Magic UI BorderBeam / MIT

来源：[magicuidesign/magicui](https://github.com/magicuidesign/magicui)，获取时 HEAD `efe76fc5755eca1142dd4f74c1d6f0ace2887e3c`，文件 `apps/www/registry/magicui/border-beam.tsx`。Copyright (c) Magic UI。完整 MIT 文本在 `web/vendor/magicui/LICENSE`。

`BorderBeam.tsx` 保留边框遮罩、渐变光束和 offset-path 路径，将 motion 运行时替换为 CSS 动画，使用应用主题色并接入暂停与减少动效。

## D3 easing / BSD-3-Clause

来源：[d3/d3-ease](https://github.com/d3/d3-ease)，获取时 HEAD `4099c6d715f55874ca4117d94cf4f071376bfb86`，文件 `src/cubic.js`。Copyright 2010–2021 Mike Bostock；Copyright 2001 Robert Penner。完整 BSD-3-Clause 文本在 `web/vendor/d3-ease/LICENSE`。`cubic.ts` 仅增加 TypeScript 参数类型，公式保持原样。旧旋转拓扑已替换；当前回放镜头直接调用 cubicInOut，使视图在约 380 毫秒内平滑跟随事件焦点。源代码与许可保留。

`build-ui.mjs` 将上述许可和已有 AIHOT、React、React DOM、Zod 许可一起嵌入离线 JS 注释，保留自包含报告分发时的通知。

## Academic 玻璃悬停交互

来源：[Tardfyou/academic](https://github.com/Tardfyou/academic)，固定提交 `2aa6c68441ee8f6025e83693447d68f0d75ca631`。本次按用户指定迁移 `studio/lens.js` 的液态边缘部分、`studio/motion.js` 的指针反光层及对应 CSS。源仓库未为该部分声明独立许可证，此处不将其标为 MIT；来源和适配说明保存在 `web/vendor/academic/NOTICE.md`，随离线包嵌入。

`liquid-rim.js` 保留原始圆角周长采样、高斯形变、弹簧参数、按压与回弹逻辑。适配仅涉及 DOM/React 生命周期、暂停与媒体设置、深浅主题以及向内形变；文字和点击区域保持原位。独立的位图折射/Snell 法线贴图部分未引入，原 CSP 与离线限制保持不变。

## AISafetyHot 站点总览资源

本轮按用户指定迁移 `https://aisafetyhot.com/zh` 的扫描、翻页、星图、汇入特效、频谱、时间流和任务轨道实现。发布资源及 SHA-256 见 [来源记录](reports/verification-overview-source.json)，代码与适配范围见 [NOTICE](web/vendor/aisafety-overview/NOTICE.md)。这些站点专属资源未发现独立许可证声明，与上方 AIHOT 框架 MIT 组件分别归属，不将其重新标为 MIT。无新闻正文、商标、追踪脚本或外部请求随报告分发。

验证工作区继续复用上述 AIHOT Canvas 生命周期、PillTabs、图标、Magic UI BorderBeam 和 academic 液态控件。WorkbenchHero 的关系几何由本项目实现；academic 跟随胶囊增加 ARIA tab 选中态监听，以接入归档样本切换，保留原来源说明。

## shadcn-portfolio 的浅色与控件细节

来源：[techwithanirudh/shadcn-portfolio](https://github.com/techwithanirudh/shadcn-portfolio)，固定提交 `4211d7d27aa63981bb3d7f32227ea4b53ee2b883`，Copyright (c) 2024 Anirudh Sriram，MIT。完整许可证与适配范围见 `web/vendor/shadcn-portfolio/`，原文件摘要见 `reports/verification-portfolio-source.json`。

复用其灰白底色/边框、中性链接和透明选择触发器的间距做法；保留本项目原生 select、主题强调色及已有 academic 悬停几何。选择箭头由 CSS 边框绘制，不增加图片源或运行时依赖。academic 的弹簧参数与几何保留，本轮降低白色填充、模糊和内弧不透明度以提高清透度。

## 评测语料中的公开数据集

`eval/scale` 含 15 个公开来源的数据子集，许可为 MIT、Apache-2.0 或 CC-BY-4.0。逐来源的署名、固定修订、取用内容与本项目所做的改动见 [eval/scale/SOURCES.md](eval/scale/SOURCES.md)，许可全文见 `eval/scale/licenses/`。这些数据只用于评测，不进入产品构建或离线报告。

`eval/scale` 中的 `syn-*` 数据块由本项目的 `scripts/scale-corpus-synthetic.py` 生成，内容为项目原创。
