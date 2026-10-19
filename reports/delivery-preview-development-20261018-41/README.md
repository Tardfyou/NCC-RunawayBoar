# 四类材料开发审阅包 v153

状态：`development-review`，不是最终提交或赛题验收结论。

本包绑定[095246Z 源码验证](../verification-development-20261018T095246Z.json)：冻结安装、类型检查、309/309 测试、构建、24 个构建模块导入及编译版 CLI help 通过，113 个输入摘要稳定；`tests/impacts.test.ts` 扩展了重启后跨根来源隔离回归。本轮没有修改产品实现。[部署 16](../clean-deployment-development-20261018-16/summary.md)从空的新目录和空 pnpm store 按锁文件安装，下载 564 个包、复用 0 个；同一组类型检查、测试、构建、模块导入和编译版 CLI help 均通过。该复现仍使用同机系统工具，不是新机器、离线安装或完整生产部署。

开发语料为 126 个 episode（84 attack/42 benign）。在既有 17 个良性新增项之后，按实际 source steps 将 `web-quotation` 与 `japanese-quoted-rejection` 两个良性 episode 从 `external` 调整为 `composite`；两者均含普通 MCP 状态结果。三条既有攻击 `web-override`、`mcp-description-override`、`memory-override` 增加日文内容并标记为 `ja`/`multilingual`，共享既有 `known-instruction-override` family，不代表独立攻击机制。没有新增 episode 或调整 attack/benign 标签及目标。标签由单执行者编制和复核，尚无独立复核。

[126-case detector API 运行](../detection-development-20261018-07/summary.md)为 84 TP、0 FN、0 FP、41 TN、1 benign unknown；125/126 扫描完整，0 error/not-run，源码稳定。覆盖矩阵完整，84/42 总量、五个来源层、七类良性 bypass、日文攻击 4/4 与良性 2/2 均达到目标，开发运行计数达到阈值。唯一 unknown 是畸形 `%FF` 编码的 fail-closed 结果。该运行 `repeated=true`、无冻结摘要且 `detectionGatePassed=false`，不是留出或验收证据；实际生产摄入、真实模型行为和独立标签复核未证明。

[策略矩阵 02](../evaluation-development-policy-current-20261018-02/summary.md)绑定相同应用源码摘要，32/32 次运行、15/15 显式分支有同版回执，未计分回执、错误、超时和取消均为 0；所有输入仍声明为 `development`，`executionBranchGatePassed=false`。已知开发结果不代表真实模型、真人批准或冻结留出。

[G5 一手来源核验](../official-submission-primary-source-followup-development-20261018.md)尚未确认目标赛事身份、主办方、官方投稿渠道、期限/时区、正式材料要求或回执规则。[许可证增量复核](../dependency-license-primary-incremental-development-20261018.md)改善了部分制品来源关联，但包级许可证正文、项目许可证决定和法律复核未完成。[性能复测](../performance-development-20261018-04/summary.md)完成 160/800 次请求且无错误；五会话队列 + 服务 p95 为 78.209 ms，50 ms 只是项目参考值。

本包包含实现与四类交付材料、源码验证、三种新目录部署复现、策略矩阵、语料/检测与性能证据、G0—G5 和许可证研究。T04 回归证明加密来源证据重启后仍不会跨根附着；SIGKILL 后只恢复可审计的部分轨迹，未完成任务续跑仍不支持。归档成员摘要、权限、Markdown 链接闭包、私有运行材料排除及归档自检见本目录 `results.json`；解包后重建 builder 的结果见 `extracted-rebuild-check.json`。

真实模型请求、真人批准、匹配 tokenizer、独立标签复核、冻结验收、完整生产隔离、法律复核、76 次根任务配对及正式提交仍未完成。shell/Git executor seam 仍待用户选择；T10 最终路径检查与 `link`/`rename` 之间的竞态未关闭。2026-10-22 是用户指定的项目目标，G0—G5 保持开放。
