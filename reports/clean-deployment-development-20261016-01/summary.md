# 同机新目录开发部署复现

2026-10-16 21:12 北京时间完成。[结果](results.json)的 developmentDeploymentPassed=true；原工作区源码和解压源码前后均一致。归档输入及逐文件摘要见 [input.json](input.json)，可审阅的实际执行程序见 [procedure.py](procedure.py)。保留原输入归档于本目录，未作清理。

从空的 `/tmp/ncc-clean-deployment-44534wjj` 解压，开始时没有 node_modules、dist、.runtime 或 .git。离线冻结安装在该目录建立全新依赖链接；dsh、dsh-agent、tree-sitter 和 tree-sitter-bash 实际解析到新目录内，没有使用原仓库 node_modules。

| 实际命令 | 退出码 | 墙钟秒 |
|---|---:|---:|
| pnpm install --frozen-lockfile --offline | 0 | 1.087 |
| pnpm run typecheck | 0 | 3.442 |
| pnpm test | 0 | 126.399 |
| pnpm run build | 0 | 3.150 |
| 22 个构建模块导入 | 0 | 0.240 |

[完整测试输出](command-2.json)为 248 通过、0 失败；包含独立 CLI/回环模型、真实文件、确认/拒绝、加密归档、真实隔离 C0/C1、MCP、子 Agent 与浏览器回归。其他命令日志按 command-0 至 command-4 保存。

本次复用同一操作系统、系统工具、浏览器与现有 pnpm 内容缓存；安装未用网络，未复制原 node_modules，也不是从零准备的新机器。模型/确认仍是夹具，没有真实模型或真人批准。cleanProductionDeploymentAccepted、competitionAcceptancePassed、finalSubmissionBundle 均为 false。输入归档仅用于源码部署，不含历史报告链接闭包；后续文档链接改为固定上游 commit 属于文档调整，不改变被复验源码。
