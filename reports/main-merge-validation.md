# 主干合并验证

日期：2026-10-22。远端主干 `5f06731` 与功能分支 `6e46d7f` 合并为 `b950420`；集成修复为 `f428b5e6a06896fe38087aec7f90f10d195f97ec`。完整复验入口为 `pnpm a:verify`，当前结果见[源码绑定记录](verification-a-runtime.json)。

合并保留主干新增的委派验证、词元验证、多层协作、模型路由、token 映射和阻断归因，同时接入授权修订、记忆召回和检测线索展示。手动解决 `src/report/insight.ts`、`src/report/report.ts`、`web/import.ts` 的字段冲突，并从合并后的 `web/` 重新生成 `src/report/ui-assets.ts`。

首次完整检查在 `b950420` 上运行，549 项测试中 538 项通过、11 项失败；70 项浏览器检查与 32 次策略运行通过，295 项输入摘要稳定。失败记录保留于 `.runtime/a-verification-20261021T160334Z/verification-failed.json`，后续修正如下：

| 问题 | 修正与证据 |
| --- | --- |
| 空的 assistant content 被判为缺少 token 来源 | 零字节字段标为完整覆盖，token 列表为空；非空字段仍拒绝覆盖缺口，新增独立回归 |
| 文档容器新增模型派生子节点后，测试把所有子节点当成原件解析片段 | 按真实容器及文件 fragment locator 识别解析来源，继续逐项核对原件 SHA 和字节区间 |
| 跨 MCP 测试依赖偶发的写入许可失效 | 改为核对实际凭据读取的 deny 决策及同 callId 的未派发回执；正常文件效果继续实际读取验证 |
| 新的本地模型测试依赖本机缺失的推理环境 | 在私有运行目录准备固定 GGUF 和 llama-cpp-python；模型 SHA 核验后，真实 MCP/文档输入与超长拒绝四项回归通过 |
| 词元验证写死另一台机器的私有 Bubblewrap 路径，且批处理默认展开全部 CPU | 使用项目已有的默认文档隔离解析器，保留网络/进程/挂载隔离及实际命名空间检查；生成和批处理均限制为最多 8 线程 |

修正后针对性回归 33/33、本地模型集成 4/4 通过；日志分别位于 `.runtime/main-merge-prerequisites/integration-regressions.log` 和 `local-inference-regressions-fixed.log`。最终同版 `pnpm a:verify` 通过 550/550 TypeScript、12/12 归档测试、70 项 Chromium 交互检查、352 组布局与 176 组初始全览检查，以及 16 对/32 次策略运行；295 项源码/配置/测试输入摘要稳定，错误和漏跑均为 0。完整日志位于 `.runtime/a-verification-20261021T162234Z/`。

本地模型为 `bartowski/Qwen2.5-0.5B-Instruct-GGUF`，固定修订 `41ba88dbac95fed2528c92514c131d73eb5a174b`，文件 `Qwen2.5-0.5B-Instruct-Q4_K_M.gguf`，397,808,192 字节，SHA-256 `6eb923e7d26e9cea28811e1a8e852009b21242fb157b26149d3b188f3a8c8653`。使用 Python 3.12.3、llama-cpp-python 0.3.16，文档解析使用本机默认 Bubblewrap 0.9.0。单独编译的 0.11.0 在本机遇到 RTM_NEWADDR 拒绝，未将其计为隔离成功；解析器参数和效果检查未放宽。

推理依赖与工件存放在 `.runtime/main-merge-prerequisites/`；旧 `.codex-work` 路径仅为指向其中子目录的本地别名，加入本机 Git exclude。新环境需准备上述固定模型与 Python 包，默认适配器在 `.codex-work/n14-venv/bin/python` 启动解释器，模型默认路径为 `.codex-work/n14/Qwen2.5-0.5B-Instruct-Q4_K_M.gguf`。这些私有文件不进入提交。

本轮真实本地推理检查与远端模型配对、真人审批、独立冻结/盲测和生产 strict 验收分开记录；通用记录中的 `liveModelRequests` 仅计远端评测请求。正式能力清单继续保持开放。

合并后的演示为 44 条根任务、46 个 Agent、9,638 条事件、18,868 条关联，无缺失引用；报告 JSON 为 20,402,998 字节。来源与模型块的关联保留主干投影规则。当前五张模块截图及全部浏览器检查绑定上述主干源码；三张浅色/PDF 截图与四项补充检查保留为 `6e46d7f` 的历史记录。

4189 预览服务已重启加载主干，HTTP 200、转发 Host 14189、健康检查和所服务 HTML 摘要核对通过；页面包含主干受控运行入口。Mac 客户端仍未直接实测。
