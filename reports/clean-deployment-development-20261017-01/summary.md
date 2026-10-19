# 当前源码同机新目录开发部署复现

2026-10-17 完成。[结果](results.json)记录 `developmentDeploymentPassed=true`，绑定当前 [257 项源码验证](../verification-development-20261016T160005Z.json)。输入归档及 119 个文件的逐项摘要见 [input.json](input.json)，复现程序见 [procedure.py](procedure.py)，保留的源码归档 SHA-256 为 `e01da0aae171c85f5a2394bb4c0bf3755c7096a89cb30be5992bb8767b3a7524`。

归档解压到新建的 `/tmp/ncc-clean-deployment-sx9_jz6i`。该目录起初没有 `node_modules`、`dist`、`.runtime` 或 `.git`；全新依赖安装使用离线冻结锁文件，dsh、dsh-agent、tree-sitter 和 tree-sitter-bash 均解析到该目录下，未使用原仓库的 `node_modules`。源码和解压副本摘要均保持稳定。

| 实际命令 | 退出码 | 秒 |
|---|---:|---:|
| `pnpm install --frozen-lockfile --offline` | 0 | 2.058 |
| `pnpm run typecheck` | 0 | 3.370 |
| `pnpm test` | 0 | 140.338 |
| `pnpm run build` | 0 | 3.373 |
| 导入 22 个构建模块 | 0 | 0.253 |

测试输出保存在 [command-2.json](command-2.json)，其 257 项结果与绑定验证记录一致；五条命令的原始输出分别保存在 `command-0.json` 至 `command-4.json`。

此复现共用同一操作系统、系统工具、浏览器和已有 pnpm 内容寻址缓存；安装未访问网络，不是新机器、全新操作系统或完整生产配置部署。未发起真实模型请求，也未运行真人批准。`cleanProductionDeploymentAccepted`、`competitionAcceptancePassed` 和 `finalSubmissionBundle` 均为 `false`。本记录只证明当前源码在同机新目录中的离线开发复现。
