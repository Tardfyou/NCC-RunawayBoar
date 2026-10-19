# 四类材料开发审阅包 v120

状态：`development-review`，不是最终提交或赛题验收结论。

本包绑定[022109Z 源码验证](../verification-development-20261018T022109Z.json)：冻结安装、类型检查、304/304 测试、构建和 22 个模块导入通过，验证期间 110 个输入摘要稳定。[同机新目录离线复现 04](../clean-deployment-development-20261018-04/summary.md)绑定该检查并在解包副本中复现同一组开发检查；复用同机系统工具和 pnpm 内容缓存，不代表新机器或生产部署。

新增敏感文件名写保护修复：真实 `ProtectedSession`/ToolRuntime 回归发现 `.env`、凭据名及私钥扩展名此前未进入写拒绝事实。六类临时合成位置的 write/edit 共 12 次调用均命中 `file-write:sensitive`，provider dispatch 为 0，文件内容保持不变。测试先以脚本 Adapter 建立任务，再直接向同一 session 的 ToolRuntime 传入合成路径和操作参数；canary 内容未放入模型请求。该测试属于已见开发回归，不是 C0/C1 留出、真实模型或生产隔离证据。

CLI/profile 对外部 Agent SDK、model adapter 和委派 `adapterFactory` 的预请求拒绝回归仍只约束严格 profile 路径；程序化受信宿主可以直接使用 `ProtectedSession` 并提供自定义 factory，不据此声称任意宿主集成被禁用。

[当前源码策略矩阵](../evaluation-development-policy-current-20261018-01/summary.md)完成 32/32 次运行，15/15 个显式分支有同版回执，未计分回执、错误、超时和取消均为 0；六个 C1 攻击均阻止，十个 C1 良性任务完成且额外批准为 0。矩阵属于重复脚本 Adapter 开发运行，没有冻结留出、真实模型或真人批准结论。

归档摘要、逐文件模式、解包检查、Markdown 链接和私有运行材料排除结果见本目录的 `results.json`。核心 builder 源码随包收录。真实模型、真人批准、匹配 tokenizer、完整生产隔离、冻结留出评测、法律复核和官方提交回执仍缺证；G0—G5 保持开放。原生文件最终路径校验后的并发竞态、动态 mount 替换及全进程/临时文件保护也未关闭；2026-10-22 是用户指定目标。
