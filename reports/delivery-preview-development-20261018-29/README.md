# 四类材料开发审阅包 v141

状态：`development-review`，不是最终提交或赛题验收结论。

本包绑定[054351Z 源码验证](../verification-development-20261018T054351Z.json)：冻结安装、类型检查、309/309 测试、构建、24 个构建模块导入及编译版 CLI help 通过，113 个输入摘要稳定；[同机新目录离线复现 11](../clean-deployment-development-20261018-11/summary.md)绑定同一源码检查，未使用原工作树 `node_modules`。本轮只补充 production Bubblewrap/Git 调用链审计，没有修改源码或增加测试。

[策略矩阵 02](../evaluation-development-policy-current-20261018-02/summary.md)绑定同一源码和本地加密暴露历史：32/32 次运行，15/15 个显式分支有同版回执，未计分回执、错误、超时、取消均为 0；C1 阻止 6 个攻击，完成 10 个良性任务，额外批准为 0。所有输入均声明为 `development`；`repeated=false` 不构成留出或首次暴露证明，`executionBranchGatePassed=false`，没有冻结留出、真实模型或真人批准证据。

[Landlock/Bubblewrap 子进程探针](../g0-landlock-bwrap-child-compatibility-development-20261018.md)发现 production launcher 派生的 Landlock 进程无法完成 Bubblewrap mount 初始化。新增的[production adapter 路径审计](../g0-production-bwrap-adapter-audit-development-20261018.md)确认 `isolatedShell` 与 Git profile 共用该 probe，且 CLI 未传递可信 `executorLauncher` 注入点，因此本机两种 profile 能力都会 fail closed。报告记录了同级 supervisor 的候选 interface；没有 broker 实现，且其不能单独解决主进程 mtime 或 OS 网络出口缺口。

本版为 production shell/Git executor 记录待确认的结构化测试 seam 与验证范围，并重新构建审阅包。本包包含部署说明、当前整体设计、程序源码与配置、测试样例和流程。归档自检、逐文件摘要、Markdown 链接、私有材料排除及解包后 builder 重建结果见本目录的 `results.json` 与 `extracted-rebuild-check.json`。当前包仍为 `development-review`；真实模型请求、真人批准、匹配 tokenizer、完整生产隔离、依赖法律复核、126 case/76 次根任务及正式提交仍未完成。10 月 22 日是用户指定的项目目标，G0—G5 保持开放。
