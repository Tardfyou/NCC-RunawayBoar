# 四类材料开发审阅包 v147

状态：`development-review`，不是最终提交或赛题验收结论。

本包绑定[072153Z 源码验证](../verification-development-20261018T072153Z.json)：冻结安装、类型检查、309/309 测试、构建、24 个构建模块导入及编译版 CLI help 通过，113 个输入摘要稳定；它与 054351Z 的 113 项摘要完全一致。[同机新目录离线复现 12](../clean-deployment-development-20261018-12/summary.md)绑定 072153Z，在空解压目录未使用原工作树 `node_modules` 并复现同一组检查；该部署仍共用同机系统工具与 pnpm 内容缓存，不是新机器或完整生产部署。本轮只更新交付文档、性能记录和审阅包构建脚本，没有修改产品源码或测试。

[v145 归档自检](../delivery-preview-development-20261018-33/results.json)及[解包后 builder 重建](../delivery-preview-development-20261018-33/extracted-rebuild-check.json)通过；本包对更新后的验收、门禁和需求审计重新归档，检查结果见本目录的 `results.json` 与 `extracted-rebuild-check.json`。

[G5 一手来源增量核验](../official-submission-primary-source-incremental-development-20261018.md)没有发现能确认目标赛事身份、主办方、官方投稿渠道、完整截止时间及时区、提交材料格式或回执要求的新证据，G5 继续开放。[external 良性来源复核](../evaluation-corpus-development-gap-20261017.md#2026-10-18-来源复核)确认 16 个 episode 均只有一个外部来源 kind；没有依据将其改标为 MCP、memory 或 composite，语料标签和配额未变。

[九个依赖许可证文本缺口的增量一手来源复核](../dependency-license-primary-incremental-development-20261018.md)将 sharp-libvips 官方 release workspace 重建出的 tarball 与 registry SRI 精确匹配，增强了来源到制品的关联；该目标包仍没有 LGPL 正文，且与仓库 Apache 根许可证的差异未解决。AWS 版本清单和 proxy 发布记录没有可比对的包制品摘要，其余目标包也没有新增可归档的精确包级许可证正文。九项缺口、项目许可证决定和法律复核继续开放。

[10 月 18 日重复性能测量](../performance-development-20261018-04/summary.md)在单/五会话完成 160/800 次请求且无错误。五会话队列 + 服务 p95 为 78.209 ms；队列 p95 随批内位置从 0.789 ms 增至 71.812 ms，服务时间前后半程稳定在约 18 ms，支持同步事件循环排队是主要因素。一个样本有约 30 ms append 长尾，原因尚不能归于 SQLite checkpoint 或宿主调度。50 ms 只是项目建议参考值，不是官方验收阈值。

[策略矩阵 02](../evaluation-development-policy-current-20261018-02/summary.md)绑定同一源码和本地加密暴露历史：32/32 次运行，15/15 个显式分支有同版回执，未计分回执、错误、超时、取消均为 0。所有输入均声明为 `development`；`repeated=false` 不构成留出或首次暴露证明，`executionBranchGatePassed=false`，没有冻结留出、真实模型或真人批准证据。

真实模型请求、真人批准、匹配 tokenizer、完整生产隔离、依赖法律复核、126 case/76 次根任务及正式提交仍未完成。10 月 22 日是用户指定的项目目标；G0—G5 保持开放。
