# 任务研判工作台：视觉与交互调研

日期：2026-10-21。目标是把 Agent 任务、工具准入和证据作为同一工作对象，让动效帮助追踪关系，同时提高比赛演示的视觉表现。

## 实际对照

| 参考 | 本轮实际查看 | 采用方式 |
| --- | --- | --- |
| [AISafetyHot](https://aisafetyhot.com/zh) | 1440×1000 浏览器实页、材料切换、星图与新闻流；星图 Canvas 约 714×339 | 对齐密度、纵深、分层粒子、焦点光晕和相互联动的视觉节奏；以任务回放统一当前焦点 |
| [React Bits Galaxy](https://github.com/DavidHDev/react-bits/blob/e12c22192ac7b4b452c5e2feb9b586d74765d696/src/content/Backgrounds/Galaxy/Galaxy.jsx) | WebGL2 shader、层次/景深、入场、显隐调度、减少动效与清理代码 | 直接复用为舞台环境星场，适配本项目命名、手动暂停和系统减少动效 |
| [Magic UI BorderBeam](https://github.com/magicuidesign/magicui/blob/efe76fc5755eca1142dd4f74c1d6f0ace2887e3c/apps/www/registry/magicui/border-beam.tsx) | 边框遮罩、渐变光束、offset-path 动画 | 保留绘制结构和运动路径，以 CSS 替换 motion 运行时，接入已有暂停开关 |
| [Jaeger Trace Details](https://github.com/jaegertracing/jaeger-ui) | 项目说明和 Trace Details 实例截图 | 借鉴以一次 trace 为上下文的操作结构：选任务、选事件、看关系和具体证据 |
| [D3 cubic easing](https://github.com/d3/d3-ease/blob/4099c6d715f55874ca4117d94cf4f071376bfb86/src/cubic.js) | 缓动函数与 BSD-3-Clause 许可 | 直接复用 cubicOut 控制拓扑入场，镜头以阻尼平滑跟随拖拽目标 |

AISafetyHot-Hub 提供的公开仓库包含内容、文档和 Skills，未提供该站观测台模块的前端源码。因此新增业务场景几何由本项目实现；实际复用的代码与对应许可证见 [第三方通知](../THIRD_PARTY_NOTICES.md)。

## 对旧页面的诊断

旧首页把 Hero、统计卡、来源扫描、风险观察、任务卡和时间曲线依次纵向铺开，任务切换和不同图形的焦点彼此独立。长标题、摘要卡和多个栏目都加强了资讯站的观感。单独加快波纹或增加粒子，无法改变这一结构。

参考站的优势在于高密度图形和视图之间的共同焦点。工作台采用这一思路：同一个根任务、同一个关键事件游标，驱动调用图、证据面板、时间标记和节点光流；任务切换、点击节点和时间拖动保持一致。

## 本轮落地

- 首屏改为任务队列、中心舞台、当前证据与底部回放控制。证据检视、完整调用链、影响对象和策略是独立工作区，不再堆在长首页上。
- 调用拓扑将实际来源、模型输入、Agent、工具调用和影响对象分组，关系来自报告显式边、调用归属和 callId/sourceIds。未知或混合效果使用中性色。
- 关键事件取自报告：来源首次出现、模型准入、检出记录、工具决策、回执与效果观察。播放、单步、拖动和速度控制只改变查看游标；记录时间一直使用原时间。
- 三维投影支持镜头拖拽、阻尼和入场缓动；当前节点及相关关系显示粒子流和光晕。星场只作环境装饰，不参与业务统计。
- 全局星图提高真实记录采样密度，每组最多 180 点，增加散布与高度；选择节点可切换对应任务，完整数量仍从报告取得。
- 系统减少动效、手动暂停、离屏停帧和页面隐藏均有处理。WebGL2 不可用时保留 Canvas 数据拓扑与静态背景，核心操作可继续使用。

已移除旧的 Observatory、RiskOrbit、TaskDeck、Activity 和 EvidenceWeave 页面模块及其主要样式；AIHOT 组件库保留供应用复用。验证包括新工作台真实操作、已有证据/DAG/影响/策略功能、移动端、CSP 和软件 WebGL2 渲染。当前结果与截图见 [前端说明](frontend.md) 和 [验证记录](../reports/verification-frontend.json)。
