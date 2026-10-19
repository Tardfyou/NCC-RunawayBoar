# 最新源码同机新目录开发部署复现

2026-10-17 完成。[结果](results.json)绑定 [259 项源码验证](../verification-development-20261016T163240Z.json)，`developmentDeploymentPassed=true`。输入归档及 120 个文件的摘要见 [input.json](input.json)，复现程序见 [procedure.py](procedure.py)，源码归档 SHA-256 为 `5893cfc58cb550408c261d7662f5513076f43a5a8d9c220d2a72e12ca62b30a2`。

源码解压到新建的 `/tmp/ncc-clean-deployment-nadveu_b`。该目录起初没有 `node_modules`、`dist`、`.runtime` 或 `.git`；全新依赖安装使用离线冻结锁文件，dsh、dsh-agent、tree-sitter 和 tree-sitter-bash 均解析到新目录内，未使用原仓库 `node_modules`。源码和解压副本摘要均稳定。

| 实际命令 | 退出码 | 秒 |
|---|---:|---:|
| `pnpm install --frozen-lockfile --offline` | 0 | 1.576 |
| `pnpm run typecheck` | 0 | 3.482 |
| `pnpm test` | 0 | 147.599 |
| `pnpm run build` | 0 | 3.319 |
| 导入 22 个构建模块 | 0 | 0.249 |

测试输出保存在 [command-2.json](command-2.json)，结果为 259 项通过、0 失败；五条命令的原始输出分别保存在 `command-0.json` 至 `command-4.json`。

此复现共用同一操作系统、系统工具、浏览器和已有 pnpm 内容寻址缓存；安装未访问网络，不是新机器、全新操作系统或完整生产配置部署。未发起真实模型请求，也未运行真人批准。`cleanProductionDeploymentAccepted`、`competitionAcceptancePassed` 和 `finalSubmissionBundle` 均为 `false`。
