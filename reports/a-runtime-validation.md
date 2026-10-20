# A 运行时与前端验证

记录时间：2026-10-20 21:39:51（北京时间）。入口 `pnpm a:verify`，结构化结果见 [源码绑定记录](verification-a-runtime.json)。

| 项目 | 实际结果 |
| --- | --- |
| TypeScript 全量 | **457/457 通过，失败 0，跳过 0** |
| 归档工具 | 12/12 通过 |
| 类型 / 构建 / CLI / 空白检查 | 全部通过 |
| 浏览器 | 25 项实际交互检查通过；增加时间区间/事件类型联动、滑动控件键盘操作、图形专注视图、抽屉焦点/拖拽/背景退出及动画退出后的图形控件复核，保留 CSP 与零外连检查 |
| 五组策略 | 16 对 C0/C1，32 次运行；15 个显式分支均有实际匹配，错误 0、漏跑 0 |
| 源码稳定性 | 全部检查期间源码摘要一致；分支矩阵 sourceStable=true |
| 独立 strict VM | Linux 7.0.0-34-generic / Node 24.18.0，full，九项实际预检通过 |
| VM 工具效果 | 文件/命令/HTTP/Git/子 Agent 同次完成；敏感写入未发生；同 UID 根搬移 EACCES；退出清理 runtime |
| VM 运行记录 | 11 次本地脚本模型请求、583 个实际事件、0 个未解析引用；记录绑定 18 项源码摘要，当前 17/18 相同，差异为新增原生 dsh 与评测入口的 package.json |
| 正式验收 | 真人审批待实际操作者；自动演练不计真人；真实模型/独立冻结/完整断电验收分别跟踪 |

独立 VM 证据见 [目标记录](verification-strict-target.json)，与开发宿主的 partial 分开记录。VM 使用 2 vCPU/4 GiB，仅是本次合成任务实测，不作为最低生产资源结论。

合并后的检查覆盖原生 dsh、远端 D 评测框架与 CVE 回归。修复三处新增测试对中文文件 URL 的路径读取；全部断言保留。

前端本轮继续迁移 AIHOT 的 HeatChart、Tabs、Sheet/modal、ThemeSwitch 和 hydration。新增真实归档时间曲线、区间联动、图形专注视图、手机详情抽屉和主题渐变；选中节点关联高亮、通道标题与节点定位同步优化。七张截图和前端源码摘要见 [前端验证](verification-frontend.json)。

生成包增大暴露了评测源码快照复用证据 JSON 大小限制的问题。现直接计算文件 Base64 JSON 表示的 SHA-256，保留旧摘要算法；新增回归证明大文件可处理、尾部变化可检测、小文件摘要保持一致，证据 JSON 限额继续有效。

预览服务新增实际 HTTP 转发回归：本地端口不同于远端端口时可以读取报告，localhost 与 IPv6 loopback Host 可用，外部主机名和写入方法被拒绝。该检查覆盖服务端转发兼容性；Mac 客户端监听及浏览器代理仍需客户端诊断确认。

本轮验证包括：JSON/header 键名、Base64URL、分片键与恢复后的标签；mkdir→owner marker 窗口的实际 SIGKILL；空孤儿回收、活 owner/未知非空目录保留；broker 不完整空闲连接排空和共享关闭 Promise；审批回调不理会取消时无 pending 写入效果；Git 三次连续提交/发布、合法重压缩、尾随垃圾及伪造内容拒绝；委派确认展示真实任务与范围。

五组真正 CLI 通道已完成 [自动 PTY 演练](verification-approval-rehearsal.json)：5/5 场景通过，6 次逐调用自动答复，明确 `humanApprovalRuns=0`。人工入口见 [VM/操作者流程](../deploy/strict/vm/README.md)；真实操作者可在 Mac 执行外层 `在Mac完成人工审批.command`，逐调用审阅并输入 `APPROVE ONCE`。拒绝、取消与失败保留在五场景分母内，不改写为通过。

当前检查为开发/回归证据。它不替代正式独立盲测、76 次自主模型配对、匹配线上 tokenizer、N24 未参与开发者复现或赛事提交回执。
