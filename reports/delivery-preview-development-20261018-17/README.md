# 四类材料开发审阅包 v129

状态：`development-review`，不是最终提交或赛题验收结论。

本包绑定[050641Z 源码验证](../verification-development-20261018T050641Z.json)：冻结安装、类型检查、309/309 测试、构建、24 个构建模块导入及编译版 `pnpm start --help` 通过，113 个输入摘要稳定；[同机新目录离线复现 10](../clean-deployment-development-20261018-10/summary.md)绑定同一检查，未使用原工作树 `node_modules`。部署复用同机操作系统、工具和 pnpm 内容缓存。

模型适配器新增 text/reasoning 内容块到最终 Chat Completions 解码字段的 UTF-8 字节映射，并保留可用消息 ID 与 `sourceId`。区间在加密 `model.wire-admitted` 证据中，回归覆盖中文、emoji、组合字符、临时用户输入、持久上下文来源和 assistant reasoning。该坐标是 JSON 解码后字符串字段内的 UTF-8 字节偏移，不包含 JSON body 偏移、最终模板/tokenizer 序列化或 token offsets；官方 API 与所选 tokenizer/template 的绑定未证明，A16 仍未通过。

[当前策略矩阵](../evaluation-development-policy-current-20261018-01/summary.md)完成 32/32 次运行，15/15 个显式分支均有同版回执；这是重复开发运行，不是冻结留出、真实模型或真人批准证据。检测开发目录仍为 84 个攻击、25 个良性样本；良性分层冲突与覆盖差距未裁决，本包没有改动标签或配额。

本包包含部署说明、当前整体设计、程序源码与配置、测试样例和流程。归档自检、逐文件摘要、Markdown 链接和私有材料排除结果记录在本目录的 `results.json`；解包后的 builder 重建检查记录在 `extracted-rebuild-check.json`。复现入口见 [procedure.py](procedure.py) 和 [rebuild-extracted.py](rebuild-extracted.py)。[v128](../delivery-preview-development-20261018-16/README.md) 保留为前一版历史快照。

真实模型请求、真人批准、匹配 tokenizer、完整生产隔离、许可证复核和官方提交回执仍缺证；10 月 22 日是用户指定项目目标，G0—G5 继续开放。本包不是最终提交。
