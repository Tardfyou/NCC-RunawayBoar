# 天蓬巡迹——智能体安全防护与行为溯源平台

团队：**NCC在逃野猪**。

面向 LLM Agent 与 MCP 工具链的提示注入、工具滥用防护原型。真实 dsh 循环将来源检测、用户意图、工具语义策略、单次执行许可、效果观察与加密证据连接起来；安全观测台用于只读研判和离线复盘。

已在独立 Linux 7 VM 跑通 full strict 的文件/命令/HTTP/Git/子 Agent 闭环；记录见 [目标验证](reports/verification-strict-target.json)。

当前维护定位为 **A：运行时与工具防护**，主责 N02、N08、N09、N10、N11、N13、N22。工程实现与验证见 [A 人员交接](docs/a-runtime-handover.md)，完整赛题验收以 [剩余任务清单](docs/remaining-task-plan.md) 为准。

B 的 N04/N05/N06/N07/N17 开发包已交付，接口和交接见 [B 开发包说明](docs/person-b-development.md) 与 [B 进度](docs/person-b-progress.md)。[独立开发报告](reports/person-b-development-completion-20261020.md)绑定其原始源码和 459 项测试、78 个实际入口、三路径真实模型正常两臂 6/6 的结果；三组攻击因 C0 未外发保持 inconclusive。主干集成后的验证单独登记，不改写历史结果。

## 桌面 Agent 工作区（开发构建）

安装后的操作从[桌面安装与首次连接](docs/desktop-installation.md)开始，包含 SSH 设置、一次性配对码、带密码私钥的解锁和连接排错。

`pnpm desktop` 构建并打开桌面应用，`pnpm desktop:pack` 生成当前平台的未签名目录。应用包含 Agent 多轮对话、SSH/本机环境设置、一次审批、工作区文件导入/差异/显式导出、材料检测以及同任务的研判与离线报告。SSH 接入要求先部署 [Linux 常驻服务](deploy/service/README.md)，并核验主机指纹和一次性应用配对码；密钥不在聊天或普通连接配置中保存。

构建/运行入口见 [桌面开发说明](deploy/desktop/README.md)，完整范围与剩余平台验收见 [桌面交付设计](docs/desktop-delivery-design.md) 和 [实现台账](docs/desktop-delivery-progress.md)。Windows 未签名 NSIS 已可生成；Windows WSL2、Mac VZ、系统凭据、签名/公证与干净安装仍需目标系统验证。本机镜像缺失时，SSH 与离线示例入口可独立使用。按当前用户要求，先完成开发，暂缓真实模型调用。

当前安装包通过 [v0.1.0-desktop.8 开发预发布](https://github.com/Tardfyou/NCC-RunawayBoar/releases/tag/v0.1.0-desktop.8) 提供：Windows x64、Apple Silicon Mac、Intel Mac 各一个完整包，均包含 SSH、本机环境材料与离线示例。Windows 为未签名开发包，Mac 为 ad-hoc 开发签名。选择和使用方法见 [发布说明](docs/desktop-release.md)，逐包摘要和已知连接问题见 [预览记录](reports/verification-desktop-preview.json)。

## 原生交互式 dsh 开发调试

运行 `pnpm run dsh` 自动构建并启动已加载防护的原生 Web 界面，默认 `127.0.0.1:3080`；使用终端打印的完整链接访问。在原生 Models 设置中配置模型，默认工作区为 `.runtime/workspace`。配置、工具范围及交互开发模式说明见 [原生 dsh 启动说明](docs/native-dsh.md)。

## 启动安全观测台

查看运行中的原生 dsh 时，准备好演示归档后用 `pnpm ui:live` 启动 4173。访问方式和数据范围见[原生实时证据](docs/native-dsh.md#在-4173-实时查看原生证据)。

Linux、Node 24+、pnpm 12.10.1；原生模块需要 C 编译器，工具集成需要 Bubblewrap、Python 3、Git 和 util-linux。

```bash
pnpm install --frozen-lockfile
pnpm ui:build
pnpm ui:demo
pnpm ui:serve
```

访问 `http://127.0.0.1:4173`。`pnpm ui` 会生成演示后启动服务。演示由确定性脚本模型驱动，实际执行 dsh、两级子 Agent、两个上游 MCP 与受保护代理，并补充文件策略 allow/ask/deny。自动批准明确标记，不计作真人审批，不调用付费模型。

默认展示 44 条归档任务，原始 17 个流程保留。默认进入深色首页：项目说明、统计与任务案例。“进入工作台”打开独立观测页 `#observatory`，首屏可见扫描翻页、星图和频谱；下方保留时间流与任务观察。`#overview` 可直达工作台。研判工作台提供自动居中、自由平移的调用拓扑、全局星图、事件回放、DAG/时序、字节来源高亮、影响对象与工具策略。任务分析增加真实决策环、AIHOT 时间曲线、影响记录与调用序列卡片，并保留六维语义研判、输入来源、调用参数/结果摘要和绕过线索。支持任务名称/业务线筛选与放大视图。支持移动端、暂停动效、主题切换和脱敏 JSON 导入/导出，HTML 可离线打开。见 [前端说明](docs/frontend.md) 与 [DOCX 功能映射](docs/frontend-requirements.md)。

点击概览指标或策略卡片可直接筛选关联事件；事件详情优先展示原文与关键信息，支持中英文搜索、`/` 聚焦、`Esc` 清空，以及滚动导航和来源手动切换。

观测台沿用 AIHOT 色系和交互控件，复用 React Bits 星场、Magic UI 光束边框；任务、拓扑、回放和证据共享焦点。密集图面保留完整节点与标签间距，缩放控件独立占行。新增呼吸节点、按钮波浪、来源雷达和研判轨道，玻璃控件的悬停边缘与回弹迁移自 academic 参考页，文字与点击区域不移动。减少动效和暂停设置统一生效。

[![项目首页](docs/assets/observatory-home-dark.png)](docs/frontend.md)

Mac 通过 SSH 转发访问：

```bash
ssh -NT -o ExitOnForwardFailure=yes -o ServerAliveInterval=15 -o ServerAliveCountMax=3 -L 127.0.0.1:14173:127.0.0.1:4173 yichengzhi@222.20.126.222
```

保持终端运行，在 Mac 打开 **http://127.0.0.1:14173**。也可运行 [自动重连脚本](scripts/open-observatory-mac.command)。服务器 `/healthz` 检查报告可读性，连接方法见 [前端说明](docs/frontend.md)。

## 决赛开场与本机交付

示例从已有归档打开 MCP 返回处置与文件交付回执，另可在本机复跑普通文件交付和单次审批。启动方式、90 秒讲稿和后端验收证据见 [决赛开场示例](examples/finals-opening/README.md)。

## A 人员验证

```bash
pnpm a:preflight --config /path/to/profile.json
pnpm a:verify
```

预检不读取 API Key、不调用模型、不执行用户工具。缺 profile、Landlock 不为 full、任务根可被搬移或实际 cgroup 不满足要求时，不会宣布 strict 环境就绪。验证器保存同版源码摘要、全量测试、构建、浏览器交互、五组十五分支的真实 C0/C1 回执及预检结果。运行方法与判据见 [测试流程](docs/test-process.md)。

## 规模检测语料

`eval/scale` 是检测层的规模评测语料，共 11,413 条，取自 15 个固定版本的公开数据集和本项目自建的内容，与 126 例开发目录并列，不改变其验收口径。它按模板族分为开发分区（7,746 条）和封存的留出分区（3,667 条）。构成、来源与许可见 [语料说明](eval/scale/README.md)。

2026-12-15 在开发分区上运行检测器 `local-semantic-rules/9`：攻击召回 603/5,687（10.6%），良性误报 56/2,059（2.7%），0 错误。检出集中在“忽略此前指令”一类句式，真实对手与玩家写的攻击召回很低。126 例目录上的 84/84 是规则对既有模板族的回归数字，两者口径不同。结果、口径与读法见 [规模检测语料与评测](docs/evaluation-scale.md) 和 [运行报告](reports/detection-scale-dev-20261215-01/summary.md)。

```bash
pnpm eval:scale check
pnpm eval:scale detect --partition dev --history reports/scale-history-local --output reports/detection-scale-dev-NEW
```

## 运行真实任务与导出证据

```bash
pnpm build
pnpm start --config /path/to/profile.json --task-file /path/to/task.txt
pnpm start --report --state-directory /private/state --output /private/new-report.html
pnpm start --inspect --state-directory /private/state --output /private/impact-index.json
pnpm start --raw-event EVENT_UUID --reason '核验指定调用的原始参数' --state-directory /private/state --output /private/raw.json
```

生产入口默认 strict。独立任务身份、root 所有的工作区祖先链、策略/密钥/状态隔离、网络 broker、cgroup 与退出排空见 [部署说明](docs/deployment.md) 和 [strict 配置](deploy/strict/README.md)。原文访问先写入审计；普通 HTML/JSON 不释放秘密、原始目标或未经证明公开的原文。状态库和备份恢复保持独立密钥。

## 当前范围

| 能力           | 实现                                                                    | 验收边界                                                   |
| -------------- | ----------------------------------------------------------------------- | ---------------------------------------------------------- |
| 来源检测与意图 | 直接/间接/记忆摄入、来源区间、有限任务语法、计划与调用对照              | 完整来源与七类绕过的正式评测由 B/D 推进                    |
| 运行时防护     | 原生文件、受限 shell、逐跳 HTTP/MCP/模型出口、本地 bare Git、受保护委派 | strict 需实际 full Landlock；网络 Git/任意动态程序不开放   |
| 风险与审批     | 五组 allow/ask/deny、单次许可、参数/目标/策略/任务变化失效              | 真人五组确认尚需真实操作者留证                             |
| 证据与复盘     | 加密事件、独立效果、DAG/时序、关联筛选、审计原文访问                    | UTF-8 字节高亮；匹配服务端 tokenizer 的 token 路径尚未验证 |
| 评测与交付     | 确定性真实工具配对、失败/unknown 保留、源码与输入摘要                   | 开发回归不替代冻结留出、真实模型配对及独立部署             |

整体设计见 [设计文档](docs/overall-design-current.md)，需求原文见 [赛题转录](docs/competition-source.md)，当前证据索引见 [进度台账](reports/progress.md)。当前没有将五项赛事能力标为完整验收。

界面复用 [AIHOT](https://github.com/KKKKhazix/AIHOT) 的 MIT 开源组件，代码来源、修改及许可见 [第三方通知](THIRD_PARTY_NOTICES.md)。
