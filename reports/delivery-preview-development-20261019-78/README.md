# 四类材料开发审阅包 v190

状态：`development-review`，不是最终提交或赛题验收结论。

归档文件：[preview.tar.gz](preview.tar.gz)。归档内的 `PACKAGE-MANIFEST.json` 保存逐文件摘要和权限；本仓库另附 `package-manifest.json`、`results.json` 与 `extracted-rebuild-check.json`，记录归档重建及链接完整性检查。这三份复核记录不嵌入 tar.gz。

本包绑定 [104718Z 源码验证](../verification-development-20261019T104718Z.json)：冻结安装、类型检查、346/346 测试、构建、26 个模块导入和 CLI help 均通过，129 项源码摘要稳定。当前源码没有重新执行清洁部署；部署 17 绑定更早版本，仅为历史同机开发复现。

本轮新增 [4-case 本地真实摄入脚本评测](../ingress-evaluation-development-20261019-01/summary.md)：保存上下文和文档解析各有攻击与良性 fixture。攻击来源未进入模型请求且没有观察到写入，良性来源进入模型并完成预期本地写入。评测使用 ScriptedAdapter、0 次真实模型请求；不属于 126-case 冻结评测、盲测或真实模型验收。

五项核心能力均为部分实现，完整验收 0/5；G0—G5 均开放。项目 adapter 仍只有 1 次固定文本连通探针，真实模型攻击/良性评测和真人审批均为 0。Landlock 仍为 `partial`；spill/附件恢复、线上 tokenizer/template 等价性、完整生产隔离、法律复核及官方提交回执仍未完成。
