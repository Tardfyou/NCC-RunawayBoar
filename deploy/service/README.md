# Linux 常驻接入服务

本文供 Linux 服务管理员部署和运维使用；桌面用户的安装、SSH 连接、配对码填写和 Windows 加密私钥解锁见[桌面安装与首次连接](../../docs/desktop-installation.md)。

接入账号 `ncc-access` 负责身份、队列和脱敏查询索引；每个任务由固定 root helper 启动独立 `ncc-agent` systemd 单元，继续通过生产启动器检查 full Landlock、不可移动根、命名空间、私有 tmpfs 和实际 cgroup。接入进程不能直接运行用户工具。默认串行运行，不改变原 one-shot 模板的用途。

在已配置 strict 的目标上，把本仓库与冻结依赖、构建产物部署到 root 所有的 `/opt/ncc/app`，Node 24+ 部署到 `/opt/ncc/runtime/bin/node`。管理员先按 `deploy/strict/README.md` 配置工作区和模型 profile，再执行：

```bash
sudo bash /opt/ncc/app/deploy/service/install.sh
sudoedit /etc/ncc/service.json
sudo systemctl restart ncc-access.service
sudo -u ncc-access /opt/ncc/runtime/bin/node /opt/ncc/app/dist/src/service/main.js \
  --pair --user owner --role operator
```

每个工作区绑定一个应用用户和一组管理员预设模型 profile。配置不能由任务身份修改。每次配对码只可用一次，五分钟后失效；返回的应用 token 绑定此服务实例。`observer` 只能读取本用户记录，不能启动任务、检测或批准。身份与 SSH 登录分别验证。撤销身份时可由管理员删除索引 identities 中相应 token hash 并断开客户端；桌面凭据不存入普通连接配置或报告。

服务仅监听 `127.0.0.1:4180`。SSH 账号可以与应用用户不同。建议配置专用无命令账号，将 OpenSSH 转发限制为本机回环 4180（`AllowTcpForwarding local`、`PermitOpen 127.0.0.1:4180`、禁止 TTY、agent/X11 转发和 tunnel），不要给日常桌面用户 root 或本 helper 的 sudo 权限。只有 `ncc-access` 获得固定 helper；helper 校验操作和 UUID，不能传入程序、unit 名称或任意系统路径。

客户端发送 `Authorization: Bearer …`、`X-NCC-Request: desktop-v1`、`X-NCC-Instance: …`。URL 不带 token。不配置 CORS。浏览器请求必须同源，Host 必须属于实际回环端口或配置的精确 HTTPS origin。直接 Web 接入需管理员配置 HTTPS 反向代理、限流及 browserOrigins；SSH 模式无需开放公网 Web 端口。

`/api/v1/tasks` 创建请求使用用户级幂等 UUID；`/tasks/:id/messages` 恢复同一加密会话并提交认证修订。仅完成且结果确定的会话可继续；中断、进程故障和未结案调用保留 unknown。SSE `/events?after=…` 只补取持久索引；聊天内容、审批详情分别查询。审批记录先原子消费并落审计，再向原 worker 管道发送；重复点击、过期、他人或内容变化均拒绝。运行时仍复核原有全部执行绑定并只消费一次 permit。

原证据位于 `/srv/ncc-tasks/<task UUID>/state`，每个实例有独立加密库和单写者。服务索引位于 `/var/lib/ncc-access`，私有任务、聊天和审批内容以单独服务密钥加密；二者不能混写。服务停止时先停止活跃任务并排空，异常退出后的原单元在恢复时停止并标 unknown，不重新提交。客户端关闭/SSH 断开不停止远端接入服务或任务；无人答复的审批到期拒绝。

当前索引默认上限 4096 任务、250000 事件及 512 MiB；队列最多 32 项，检测会话最多 1024，检测目录合计 512 MiB。任务目录合计 4 GiB，启动前为当前任务预留 256 MiB 并检查磁盘余量；每个 EvidenceStore 另受既有配额约束。这些是准入及证据存储限制，不是 Linux 文件系统的整卷硬配额。到限额停止准入，不自动删除风险证据。接入服务持有内核 flock；第二个进程在恢复队列前即被拒绝，遗留锁文件不会冒充运行中的所有者。

模型配置位于 `/api/v1/model?workspaceId=…&modelId=…`。管理员为某个预设模型声明 `configuration.publicHttps` / `configuration.loopback` 后，所属用户可保存兼容 Chat Completions 的地址、名称、输出上限和 Key。服务端加密保存，查询只返回是否已配置；改地址必须重新提供 Key。`requireConfiguration: true` 可强制首次配置后才能执行。保存不发模型请求。任务创建时固定配置版本，已有会话不随设置改变；运行时继续执行管理员原 profile 的权限和数据上限。

`POST /api/v1/materials` 接收有摘要的 base64 文件；每个文件最多 1 MiB，每批 32 个、合计 4 MiB，最多保存 128 批。只接受扁平普通文件名，拒绝重复、链接、敏感/启动名称；不会解包上传目录。材料进入指定管理员工作区的 `materials-<UUID>`，所属用户的 taskInput 通过 `materialIds` 显式关联。文件名不会拼入认证任务指令。原始上传内容加密保存于索引，工作区文件按用户明确选择落盘。导入/快照只在队列空闲时处理。

文件操作经同一固定 helper 启动单独的有界管理单元；只允许该工作区、任务清单目录和私有 spool 可写。它处理有界文件字节和目录身份，不运行用户程序或文档解析。每个导入目录的设备/inode 与初始摘要写入 root 控制清单，读取逐级锚定文件描述符，拒绝软/硬链接和搬移替换。`GET /tasks/:id/materials/:batch` 在所属任务终态后返回差异与有界内容，先审计再返回。宿主输出路径由桌面原生选择器与导入记录决定，API 中的工作区路径不进入宿主写入操作。

`POST /api/v1/detections` 处理文本，`POST /api/v1/detections/file` 处理至多 1 MiB 的 TXT/MD/JSON/CSV/XML/PDF/DOCX。文件原字节分片进入加密证据，复用无网络、有资源/时间限制的 DocumentParser；解析失败、格式不支持或保护不可用返回 unknown。并发解析最多 2 个，同一检测会话串行；二者继续使用经过用户归属校验的持久来源/跨片段检测状态。未检出只说明这次规则扫描范围。

停机备份至少包含 `/var/lib/ncc-access`（连同 service.key）、`/srv/ncc-tasks`（原证据、各自 evidence.key、会话配置与材料身份清单）、管理员配置/策略，以及对应工作区文件。先停止接入服务并核验已无本产品任务单元，再以管理员身份保存到新的私有备份目录，保留 UID、模式、目录身份和实际文件。单纯复制加密库而遗漏密钥不能恢复。不要在普通报告中打包明文 Key。恢复到新服务实例必须重新配对，不能靠改 UUID 合并历史；直接恢复原实例则先核验代码、profile 和工作区身份，未结案任务保持 unknown。
