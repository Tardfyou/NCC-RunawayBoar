# 2026-10-22 阶段候选包

状态：`stage-candidate`。本目录索引仓库内四类交付材料和当前证据，并引用已校验的 v197 开发审阅归档。该归档包含部分源码、配置、测试、文档和开发证据，不代表完整验收或官方最终提交。项目指定目标日期为 2026-10-22（北京时间），官方赛事身份、提交渠道和截止规则尚无可验证的一手来源。

当前可下载的材料快照为 [v197 开发审阅归档](../../reports/delivery-preview-development-20261019-85/preview.tar.gz)。SHA-256 为 `652d0dafd01bad24d771924d41ba4a93c43ac3f3c62a8b07af603eb6e55b8eba`，逐成员清单和解包重建记录见[v197 包结果](../../reports/delivery-preview-development-20261019-85/results.json)。该归档绑定源码基线 `53ad5a089a371fc5f17b3844f5c9b051fb6dc6b1`，不包含本次新增的候选索引文件；它仍是 `development-review`，不是最终提交包。

当前候选基线为源码验证记录 [152221Z](../../reports/verification-development-20261019T152221Z.json)：冻结安装、类型检查、363/363 测试、构建、26 个模块导入和 CLI help 通过，133 项源码摘要稳定。该记录只证明对应开发检查通过，不代表系统赛题验收通过。对应源码基线为 v197 归档所绑定的提交 `53ad5a089a371fc5f17b3844f5c9b051fb6dc6b1`；归档检查 SHA-256 为 `652d0dafd01bad24d771924d41ba4a93c43ac3f3c62a8b07af603eb6e55b8eba`，归档说明见 [v197](../../reports/delivery-preview-development-20261019-85/README.md)。

## 四类交付件

| 交付件 | 当前材料 | 状态 |
| --- | --- | --- |
| 部署说明 | [部署说明](../../docs/deployment.md)、[profile 示例](../../configs/profile.example.json) | 已整理；生产隔离、其他主机部署和最低资源配置仍有缺项 |
| 整体设计 | [当前实现设计](../../docs/overall-design-current.md)、[实施计划](../../docs/implementation-plan.md) | 已整理；设计中和未验证项需与源码、证据一并阅读 |
| 程序源码 | [源码](../../src/)、[策略](../../policies/)、[配置](../../configs/)、[脚本](../../scripts/)、[依赖锁](../../pnpm-lock.yaml) | 位于仓库；以 Git 提交和锁文件复现 |
| 测试样例与流程 | [测试流程](../../docs/test-process.md)、[验收方案](../../docs/acceptance-plan.md)、[评测样例](../../eval/)、[自动化测试](../../tests/) | 开发样例和流程已整理；冻结留出评测、真人确认和强制覆盖验收仍未通过 |

## 结果与边界

- 五项核心能力均有部分实现，但完整验收为 **0/5**；G0—G5 均开放。
- 最终 runner 的三次 Codex CLI 诊断尝试均未形成有效 C0/C1 配对；最新尝试在 C0 第二次 completion 收到通用 CLI error，其余 arms 未运行，详见[尝试报告](../../reports/live-model-paired-development-20261019-04.md)。
- 历史 18 请求运行不绑定最终 runner，未形成有效攻击阻断归因，详见[历史运行](../../reports/live-model-paired-development-20261019-02.md)。真实模型真人审批为 0。
- v197 的 1,379 个归档成员、431 份 Markdown 链接及解包重建检查通过；它的状态是 `development-review`，不作为最终提交包或验收证书。
- 检测开发集、策略分支和本地真实工具评测均为开发证据，不是冻结盲测。当前版本的清洁部署、精确线上 token 来源映射、完整生产隔离和官方提交回执仍缺证。

## 复现入口

在仓库根目录按 [测试流程](../../docs/test-process.md)运行。当前源码对应的开发检查记录为 [152221Z](../../reports/verification-development-20261019T152221Z.json)；该记录中的所有检查均通过，但其中 `competitionAcceptancePassed` 为 `false`。真实模型对照入口和边界见[运行说明](../../docs/live-model-paired-development.md)。

后续生成正式候选归档时，应将归档源码提交、文件摘要、四类交付件、评测尝试及所有 `not-run` 项写入独立总清单；不能把未验证内容补写为通过，也不能将该阶段候选直接标记为赛题达标。
