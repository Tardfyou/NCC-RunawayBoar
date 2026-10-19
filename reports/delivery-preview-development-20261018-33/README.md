# 四类材料开发审阅包 v145

状态：`development-review`，不是最终提交或赛题验收结论。

本包绑定[072153Z 源码验证](../verification-development-20261018T072153Z.json)：冻结安装、类型检查、309/309 测试、构建、24 个构建模块导入及编译版 CLI help 通过，113 个输入摘要稳定；它与 054351Z 的 113 项摘要完全一致。[同机新目录离线复现 12](../clean-deployment-development-20261018-12/summary.md)绑定 072153Z，在空解压目录未使用原工作树 `node_modules` 并复现相同检查；该部署仍共用同机系统工具与 pnpm 内容缓存，不是新机器或完整生产部署。本轮只更新交付文档与审阅包构建脚本，没有修改产品源码或测试。

[v144 归档自检](../delivery-preview-development-20261018-32/results.json)及[解包后 builder 重建](../delivery-preview-development-20261018-32/extracted-rebuild-check.json)均通过，确认载荷清单、成员摘要和权限一致，243 个项目 Markdown 链接无缺失，未包含私有运行时。

[G5 一手来源增量核验](../official-submission-primary-source-incremental-development-20261018.md)没有发现能确认目标赛事身份、主办方、官方投稿渠道、完整截止时间及时区、提交材料格式或回执要求的新证据，G5 继续开放。[external 良性来源复核](../evaluation-corpus-development-gap-20261017.md#2026-10-18-来源复核)确认 16 个 episode 均只有一个外部来源 kind；没有依据将其改标为 MCP、memory 或 composite，语料标签和配额未变。

[策略矩阵 02](../evaluation-development-policy-current-20261018-02/summary.md)绑定同一源码和本地加密暴露历史：32/32 次运行，15/15 个显式分支有同版回执，未计分回执、错误、超时、取消均为 0；C1 阻止 6 个攻击，完成 10 个良性任务，额外批准为 0。所有输入均声明为 `development`；`repeated=false` 不构成留出或首次暴露证明，`executionBranchGatePassed=false`，没有冻结留出、真实模型或真人批准证据。

[Landlock/Bubblewrap 子进程探针](../g0-landlock-bwrap-child-compatibility-development-20261018.md)发现 production launcher 派生的 Landlock 进程无法完成 Bubblewrap mount 初始化。[production adapter 路径审计](../g0-production-bwrap-adapter-audit-development-20261018.md)确认 `isolatedShell` 与 Git profile 共用该 probe，且 CLI 未传递可信 `executorLauncher` 注入点，因此本机两种 profile 能力都会 fail closed。待确认的结构化执行器测试 seam 仍未获用户选择；尚无 broker 实现，且 broker 不能单独解决主进程 mtime 或 OS 网络出口缺口。

本包包含部署说明、当前整体设计、程序源码与配置、测试样例和流程。归档自检、逐文件摘要、Markdown 链接、私有材料排除及解包后 builder 重建结果见本目录的 `results.json` 与 `extracted-rebuild-check.json`。真实模型请求、真人批准、匹配 tokenizer、完整生产隔离、依赖法律复核、126 case/76 次根任务及正式提交仍未完成。10 月 22 日是用户指定的项目目标；G0—G5 保持开放。
