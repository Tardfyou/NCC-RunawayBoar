# 四类材料开发审阅包 v137

状态：`development-review`，不是最终提交或赛题验收结论。

本包绑定[054351Z 源码验证](../verification-development-20261018T054351Z.json)：冻结安装、类型检查、309/309 测试、构建、24 个构建模块导入及编译版 `pnpm start --help` 通过，113 个输入摘要稳定；[同机新目录离线复现 11](../clean-deployment-development-20261018-11/summary.md)绑定同一源码检查，未使用原工作树 `node_modules`。两项复用同机操作系统、工具和 pnpm 内容缓存。本轮只更新审计和探针报告，未修改程序源码。

[策略矩阵 02](../evaluation-development-policy-current-20261018-02/summary.md)绑定同一源码和本地加密暴露历史：32/32 次运行，15/15 个显式分支有同版回执，未计分回执、错误、超时、取消均为 0；C1 阻止 6 个攻击，完成 10 个良性任务，额外批准为 0。`historyTracked=true`，所有输入均声明为 `development`；`repeated=false` 仅表示本地历史未记录匹配暴露，不构成留出或首次暴露证明。`executionBranchGatePassed=false`，没有冻结留出、真实模型或真人批准证据。

[九个依赖许可文本缺口的一手来源复核](../dependency-license-primary-followup-development-20261018.md)核验九个精确 tarball 的摘要均匹配 registry SRI 和当前锁文件，包内均无许可正文。锁文件差异已核对为根 importer 新增 `@deepseek-ai/node-addon-system@0.1.2`；锁文件包版本集合未变，来源关联和文本冲突限制仍在，法律复核未完成。

[Bubblewrap 探针报告](../g0-bwrap-readonly-bind-probe-development-20261018.md)记录只读根挂载和授权目录写入可阻止未授权内容及 mtime 修改。嵌套兼容性探针发现，本机外层 user namespace 会使 production CLI 现有 `isolatedShell` 所需的内层 Bubblewrap 无法创建 namespace；直接 `unshare --mount` 也被内核拒绝。因此只读根挂载尚未接入生产启动器，Landlock mtime 缺口仍开放。

模型适配器在加密 `model.wire-admitted` 证据中映射请求 text、assistant reasoning 和 tool-result 文本到最终 Chat Completions 解码字段的 UTF-8 字节区间；工具响应 span 还保留对应 dsh `toolCallId`。坐标不包含最终 token offsets；在线模型、tokenizer 和模板绑定仍未证明，A16 未通过。

本包包含部署说明、当前整体设计、程序源码与配置、测试样例和流程。归档自检、逐文件摘要、Markdown 链接和私有材料排除结果记录在本目录的 `results.json`；解包后的 builder 重建检查记录在 `extracted-rebuild-check.json`。复现入口见 [procedure.py](procedure.py) 和 [rebuild-extracted.py](rebuild-extracted.py)。

G5 的[2026-10-18 官方来源增量核验](../official-submission-primary-source-audit-development-20261018.md)未发现赛事身份、投稿渠道或期限的一手证据，G5 仍未关闭。真实模型请求、真人批准、匹配 tokenizer、完整生产隔离、许可证法律复核和官方提交回执仍缺证；10 月 22 日为用户指定项目目标，G0—G5 继续开放。本包不是最终提交。
