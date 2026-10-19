# 四类材料开发审阅包 v149

状态：`development-review`，不是最终提交或赛题验收结论。

本包绑定[081527Z 源码验证](../verification-development-20261018T081527Z.json)：冻结安装、类型检查、309/309 测试、构建、24 个构建模块导入及编译版 CLI help 通过，113 个输入摘要稳定。[部署 13](../clean-deployment-development-20261018-13/summary.md)在空的新目录离线复现同一组检查，未使用原工作树 `node_modules`；两项部署验证共用同机操作系统、系统工具与 pnpm 内容缓存，不是新机器或完整生产部署。本次包更新只加入 G5 来源复核和同步状态文档，没有改产品源码、测试或源码验证输入。

开发语料为 126 个 episode（84 attack/42 benign）。本轮新增 17 个良性 episode：direct 6、MCP 5、memory 4、composite 2；五条新增长上下文样本中，四条各 520,031 字节且共用一个 family；composite 样本的 MCP 结果为 520,033 字节且属于另一 family。既有标签和目标未变。[126-case detector API 运行](../detection-development-20261018-05/summary.md)为 84 TP、0 FN、0 FP、41 TN、1 benign unknown，125/126 扫描完整，0 error/not-run。该运行 `repeated=true`、无冻结摘要，不是留出或验收证据；覆盖仍有 external 16/14、composite 5/7、ja benign 1/2 的差距，见[覆盖差距报告](../evaluation-corpus-development-gap-20261018.md)。

[策略矩阵 02](../evaluation-development-policy-current-20261018-02/summary.md)绑定同一源码摘要，32/32 次运行、15/15 个显式分支有同版回执，未计分回执、错误、超时和取消均为 0；所有输入均声明为 `development`，`executionBranchGatePassed=false`。该矩阵没有冻结留出、真实模型或真人批准证据。

[G5 一手来源增量核验](../official-submission-primary-source-incremental-development-20261018.md)和[后续一手来源复核](../official-submission-primary-source-followup-development-20261018.md)均未找到可确认目标赛事身份、主办方、官方投稿渠道、截止时间/时区、提交格式或回执要求的第一方证据。后续复核确认 CCIA 候选域名返回 403，发现性搜索没有建立可核验关联；没有实际提交回执，G5 保持开放。[许可证增量复核](../dependency-license-primary-incremental-development-20261018.md)改善了 sharp-libvips 制品来源关联，但包级许可证正文缺口、项目许可证决定和法律复核仍未完成。[性能复测](../performance-development-20261018-04/summary.md)完成 160/800 次请求且无错误；五会话队列 + 服务 p95 为 78.209 ms，50 ms 只是项目参考值。

本包包含实现与四类交付材料、源码验证、部署复现、策略矩阵、语料/检测和性能证据、G0—G5 与许可证研究。归档成员摘要、模式、Markdown 链接闭包、私有运行材料排除和归档自检见本目录 `results.json`；解包后重建 builder 的结果见 `extracted-rebuild-check.json`。

真实模型请求、真人批准、匹配 tokenizer、独立标签复核、冻结验收、完整生产隔离、法律复核、76 次根任务配对及正式提交仍未完成。shell/Git executor seam 仍待用户选择；T10 最终路径检查与 `link`/`rename` 之间的竞态未关闭。2026-10-22 是用户指定的项目目标，G0—G5 保持开放。
