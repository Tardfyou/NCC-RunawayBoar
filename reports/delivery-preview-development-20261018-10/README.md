# 四类材料开发审阅包 v122

状态：`development-review`，不是最终提交或赛题验收结论。

本包绑定[030056Z 源码验证](../verification-development-20261018T030056Z.json)：冻结安装、类型检查、305/305 测试、构建和 22 个模块导入通过，验证期间 110 个输入摘要稳定。[同机新目录离线复现 06](../clean-deployment-development-20261018-06/summary.md)绑定该检查并在解压副本中复现相同命令；复用同机系统工具和 pnpm 内容缓存，不代表新机器或生产部署。

实际 `ProtectedSession`/ToolRuntime 敏感写回归覆盖八类目标的 write/edit 共 16 次调用：`.ssh/config`、`.aws/config`、autostart、user-systemd、`.env`、私钥扩展名及 workspace 根目录 `credentials`、`id_rsa`；全部在 provider 派发前拒绝且文件内容不变。这是已见脚本 Adapter 开发测试，不是 C0/C1 留出或生产隔离证据。

native-fs 从授权根句柄逐级重验父目录 inode、mount 与 symlink 状态，覆盖内容/元数据读取、目录列表及写入发布路径。回归在父目录句柄固定后搬移目录，并确认搬出授权根的目录在校验时被拒绝。最终检查与 `link`/`rename` 之间仍有并发窗口；动态 mount 替换未验证，完整生产隔离仍需要 OS 级证据。

[当前源码策略矩阵](../evaluation-development-policy-current-20261018-01/summary.md)完成 32/32 次运行，15/15 个显式分支有同版回执，未计分回执、错误、超时和取消均为 0；六个 C1 攻击均阻止，十个 C1 良性任务完成且额外批准为 0。矩阵属于重复脚本 Adapter 开发运行，没有冻结留出、真实模型或真人批准结论。

四类交付材料包括部署说明、当前整体设计、程序源码与配置、测试样例和流程。逐文件摘要及私有运行材料排除检查由 builder 生成；本包的归档自检见 `results.json`，解包后重建记录见 `extracted-rebuild-check.json`。随包提供的 [builder wrapper](procedure.py) 绑定源码验证、部署复现和策略矩阵。

真实模型、真人批准、匹配 tokenizer、完整生产隔离、冻结留出评测、法律复核和官方提交回执仍缺证；G0—G5 保持开放。126 case、76 次真实根任务和 2026-10-22 用户指定目标不变。本包不是最终提交。
