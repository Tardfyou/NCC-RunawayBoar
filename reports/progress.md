# 当前实施进度

## GitHub 更新与本地队列合并：2026-10-21

将本地 44 条任务扩容保存为 `dacc3d7`，合入 GitHub `main` 的 `00d5cf9` 与 `7f2a8d3`。解决交互验证、文档和生成工件冲突，保留远程新首页、任务遥测、专注回放、名称/业务线筛选与事件分页，并接入本地 44 条任务、8,473 条事件和准入前错误回执显示；没有恢复远程旧的 17 条任务限制。

合并源码执行 `pnpm a:verify`：523/523 TypeScript、12/12 归档测试、46 项浏览器检查、352 组布局检查、32 次策略矩阵全部通过，源码摘要稳定；24 张截图与公开报告已更新。记录见 [A 验证摘要](a-runtime-validation.md)、[源码绑定记录](verification-a-runtime.json) 与 [前端验证](verification-frontend.json)。当前主机 strict 仍为 partial，历史 VM、真人审批和真实模型不计本轮新验证。合并保存在本地，未推送远端；下节保留扩容时的历史检查数量。

## 任务队列扩容：2026-10-21

A 补充 N16 的演示与复盘支持，不改变精确 token、真实模型或正式验收缺口。基于 `d4104aede3ba46f2839601b3d4ccfcc1c50e1090` 的当前源码增量，将三条业务线各五类流程扩展为各十四类，保留两条基线，共 44 条根任务、46 个 Agent。新增文档对照、只读问题核查、编辑修订、回复草稿、健康命令、敏感写入拒绝、交接召回、脚本拒绝额外写入和缺失附件错误。逐调用检查回执和真实文件效果，准入前错误保留原义；不制造等待确认、取消、恢复或跨天记录。

`pnpm a:verify` 全部开发检查通过：522/522 TypeScript、12/12 归档测试、35 项浏览器检查、352 组布局检查及 32 次策略矩阵，源码摘要全程一致。报告含 8,473 条事件、15,614 条关联、83 个影响对象，JSON 16,893,740 字节；原有事件与导入限额保持。配置、输入摘要及命令见 [源码验证](verification-a-runtime.json)、[演示明细](verification-observatory.json) 和 [前端记录](verification-frontend.json)。四次批准与三次拒绝均为脚本；本机 strict 仍为 partial，独立 VM 未重跑。预览使用回环 4188 端口，与已有 4173 实例分开。

## B 开发包与主干集成：2026-10-20

B 的 N04/N05/N06/N07/N17 独立开发代码、测试、评测和交接材料已提交；[交付报告](person-b-development-completion-20261020.md)与[证据清单](verification-person-b-completion-development-20261020.json)保留当时的 459/459 TypeScript、12/12 归档测试、78 个实际入口，以及三路径真实模型正常两臂 6/6 成功。三组攻击因 C0 没有目标外发保持 inconclusive，全部为已暴露开发输入。

本 PR 接入包含 A 运行时/前端、原生 dsh 及 D 评测框架的主干，保留新版模型运行配置与全部入口。[集成验证](person-b-pr-integration-20261020.md)通过 520/520 TypeScript、12/12 归档测试、浏览器交互、32 次策略矩阵和 78 个入口，242 项输入摘要稳定。本机 strict 预检与历史 VM 的源码匹配未通过，未重跑模型或真人审批。接口与交接见 [B 进度](../docs/person-b-progress.md)；不以原始 151 项输入摘要替代集成证明，也不改写既有 A/D 或 B 报告。

## 当前集成检查点：2026-10-20

用户确认 `5a3fdf2036cdc05a78c9ae43fb50a1dbbf739c03` 为 A/B/C 共用开发基线，并承担 D（评测、集成与交付）；此协调记录不构成新冻结或验收批准。D 已补充开发门禁、CLI 子进程回归、逐案例诊断、工件复核、运行预算，以及 4 个真实 CVE 来源的 10 项本地机制回归。详见 [D 框架](../docs/d-evaluation-framework.md)、[CVE 案例](../docs/cve-case-research.md)。

本次同步合入 GitHub `main` 的运行时、部署和离线观测台更新；以下资料记录远端交付及同版验证。

- [A 人员交接](../docs/a-runtime-handover.md)：N02/N08/N09/N10/N11/N13/N22 的源码、运行入口及外部条件。
- [A 验证摘要](a-runtime-validation.md) 与 [结构化记录](verification-a-runtime.json)：同版测试、分支矩阵、浏览器、预检及源码摘要。
- [前端说明](../docs/frontend.md) 与 [前端验证](verification-frontend.json)：观测台、离线报告、开源组件与 Mac 访问；包含交互事件曲线、区间联动、滑动筛选、调用链专注视图、显式关联邻域、可拖拽详情抽屉与 AIHOT 目录导航，更新桌面、曲线、专注视图和移动端截图。
- [当前设计](../docs/overall-design-current.md)、[部署](../docs/deployment.md)、[测试流程](../docs/test-process.md)。

本轮新增/修复：JSON/HTTP 字段名和 Base64URL 外发；审批回调不响应取消时的有界退出；恢复 mkdir→owner marker 崩溃窗口；broker 空闲连接和并发关闭排空；中文路径、宿主/worker Node 一致性与浏览器账号路径。前端配色对齐 AIHOT，复用 MIT 点阵标题、决策点阵、证据流、HeatChart、PillTabs、Sheet/modal 与 ThemeSwitch；使用真实归档时间分布与区间联动，强化放大图形与移动端详情体验，保持离线 CSP。新增任务巡览与按业务线/关注状态筛选，支持直接进入根任务及其阻断记录。Mac 脚本统一为本地 14173 并提供断线重连，预览服务增加健康检查与 gzip 缓存。演示扩充为三条业务线的十五次流程运行与两条基线，增加实际文档/记忆/HTTP/命令轨迹；任务筛选显示公开名称，规模和工具效果见 [演示数据记录](verification-observatory.json)。

N02 已提供实际 full 目标 VM 和源码绑定效果记录；当前开发机 partial 与之分开解释。N13 的自动化分支不计真人审批。B/C/D 的精确 token、全部来源/语义、独立冻结/模型配对与交付任务仍按 [剩余清单](../docs/remaining-task-plan.md) 验收，没有将五项赛事能力标为完整通过。

前端动效继续强化：选中事件增加三层错峰扩散波纹，显式边保留实线并叠加流动层；增加节点悬停/键盘光晕、主按钮扫光和任务圆环呼吸。系统减少动效与手动暂停保留清晰静态焦点，当前结果见 [前端验证](verification-frontend.json)。

本轮观测台升级：对照 AISafetyHot 的整块布局，以真实来源/工具调用/根任务构成立体星图，串联来源扫描、频谱和八类时间流；风险辐射图与证据卡片基于同次调用及显式来源关联。复用开源 Canvas 生命周期、曲线、点阵与控件，旧小型 Constellation 及旧布局已删除。新增截图与测试见前端说明和验证记录。

前端本轮改为任务研判工作台：统一根任务与关键事件游标，联动任务队列、调用拓扑、证据面板、星图和时间分布；证据/DAG/影响/策略切换为专用工作区。删除旧资讯式栏目，直接集成 React Bits 星场、Magic UI 边框光束和 D3 缓动，详细依据见 [设计调研](../docs/frontend-design-research.md)。
