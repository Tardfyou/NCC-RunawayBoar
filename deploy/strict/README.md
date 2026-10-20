# A 人员严格环境部署

这套配置对应 N02/N08/N10/N11/N22 的执行边界。它是可复用部署材料；是否可启动由目标机实际探针决定。开发宿主 Linux 6.8 返回 `partial`；独立 Linux 7 VM 已完成 full strict 工具闭环，见 [实测与重建](vm/README.md)。

1. 管理员在目标主机安装 Node 24+、Bubblewrap、Python 3、util-linux、Git、C 编译器与 systemd。上游 `landlock-run --probe` 必须返回 full；不能通过环境变量或修改配置绕过。容器共享宿主内核，不能把旧内核的 partial 变成 full。
2. 将构建后的仓库及冻结依赖安装到 `/opt/ncc/app`，Node 安装到 `/opt/ncc/runtime/bin/node`；代码及其祖先目录归 root 所有，任务身份不可修改。运行 `pnpm install --frozen-lockfile && pnpm build`，包括 UI 和原子发布 helper。
3. 安装同目录 sysusers/tmpfiles 文件后，用 `systemd-sysusers`、`systemd-tmpfiles --create` 创建独立任务身份与目录。不要把 workspace 放到任务身份所有的 home 祖先链下。profile、策略、凭据及证据目录与 Agent read/write scope 分离。
4. 将 profile 模板放到 `/srv/ncc-control/profile.json`，替换模型信息。真实凭据仅存 `/srv/ncc-control/model.key`，属主 `ncc-agent`、0600。task.txt 由真实操作者提供。模板内没有模型凭据，也不会自动请求远端。
5. 安装 service 后执行 `systemctl daemon-reload`。单元在相同 UID、namespace、capability、RuntimeDirectory 与限额内先运行 `a-preflight`，再启动 one-shot 任务。原生产启动器仍会重复核验 strict、根目录、网络命名空间与实际 cgroup；预检通过不能代替真实工具效果测试。
6. 运行 A 验证器及搬移、符号链接/硬链接、合法文件/shell/Git 对照；用独立效果观察器确认违规效果没有发生。最后由真实操作者完成五组 ask 场景，并记录其身份、命令、策略摘要与批准后的一次执行效果。

系统 service 使用实际 CPU、内存、swap 和任务数限额，`KillMode=control-group` 在退出时排空后代；不自动重试未知副作用。尚未启用的网络 Git、二进制上传、任意第三方进程内插件、spill/附件恢复不属于本次已验证范围。恢复未知工具调用不会重放；完整断电耐久性仍需单独试验。

开发验证入口与当前证据见 [A 人员交接](../../docs/a-runtime-handover.md)。
