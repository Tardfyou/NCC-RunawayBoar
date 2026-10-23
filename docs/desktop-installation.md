# 桌面安装与首次连接

更新：2026-10-23。本文面向安装后准备连接 Linux 服务的用户，Windows 加密私钥的操作见下文。安装包、架构、开发签名和平台验证范围见[发布说明](desktop-release.md)；管理员部署 Linux 服务见[常驻服务说明](../deploy/service/README.md)。

## 安装与运行方式

当前开发预览为 `v0.1.0-desktop.8`，Windows x64、Apple Silicon Mac、Intel Mac 各一个包含 SSH 与本机运行的完整包。从[发布说明](desktop-release.md)中的下载入口选择对应平台和 CPU 架构的安装包。Windows x64 运行 `.exe` 安装器；macOS 打开对应架构的 `.dmg`，将应用拖入 Applications。源码构建方法及本地 `.runtime/desktop-release/` 输出目录见[桌面开发说明](../deploy/desktop/README.md)。

开发预览的 Windows 包尚未正式签名，Mac 包尚未公证。Mac 若提示无法验证开发者，请先核对本仓库 Release 来源及附件 `SHA256SUMS`，再按[Apple 的单个应用授权说明](https://support.apple.com/zh-cn/102445)，在“系统设置 → 隐私与安全性”中选择“仍要打开”。由组织管理的设备可能需要管理员授权。

`.8` 已刷新三种客体材料并修复已核定的 Windows 首启、Mac 端口及工厂身份问题。旧 `.7` 的对应问题保留原工件归属，详见[发布说明](desktop-release.md)及[镜像记录](../reports/verification-desktop-image-hygiene.json)。

Windows 安装向导提供“通过 SSH 连接 Linux 服务”“在本机运行”和“稍后设置，先查看示例”。安装后均可在应用的“运行环境”中继续设置。选择 SSH 时，本机无需准备 WSL2 或 Linux VM。

如选择本机运行，在“运行环境”点击“准备本机环境”，按提示完成系统授权；Windows 可能需要重启，再回到应用继续。准备完成后再连接本机环境。当前 Mac 本机组件要求 macOS 26.0.0；原生壳启动和沙箱已验证，安装器执行、完整 WSL2/VZ、本机备份恢复和系统凭据仍待正式验收，详见[发布说明](desktop-release.md)。下文说明 SSH 接入。

`.8` 的 Mac 主默认配置中新环境保存在 `~/Library/org.ncc.tianpeng`。已存在的非空旧 `local-environment` 目录继续原位使用，身份和维护入口保留；应用不会自动迁移磁盘、任务或凭据。Windows 的本机目录位置不变。若提示 Mac 本机环境目录过长，准备会在导入前停止，请保留原目录并先备份、核验路径；SSH 仍可使用。独立的自定义/检查配置继续使用自己的数据目录，不读取主配置的本机状态。

## 连接前准备

Linux 服务器须已部署并启动天蓬常驻服务，管理员须已为应用用户配置工作区和模型 profile。仅能通过 SSH 登录服务器，还不能直接使用应用服务；部署步骤见[常驻服务说明](../deploy/service/README.md)。

向管理员取得服务器地址、SSH 端口、SSH 用户名、服务器主机公钥指纹和一次性应用配对码。SSH 账号和应用用户可以不同。当前桌面界面的服务转发目标固定为服务器的 `127.0.0.1:4180`，服务端须使用相应端口并允许该 SSH 账号建立本地转发。

| 界面或终端中的信息 | 用途 | 在哪里取得或输入 |
| --- | --- | --- |
| SSH 私钥 | 登录服务器的身份凭据 | 在应用中选择本机私钥文件，或使用系统 SSH agent |
| 私钥密码（passphrase） | 解锁带密码的本机私钥 | 在本机终端执行 `ssh-add` 时输入，Windows 步骤见下文 |
| 服务器主机指纹 | 核验连接的是预期服务器 | 与管理员提供的指纹核对，再在应用中确认信任 |
| 一次性应用配对码 | 为桌面应用授予指定用户和角色的服务访问权限 | 由 Linux 服务管理员生成，填写到应用的配对码输入框 |

`.8` 在应用用户目录含空格时可能无法读取已保存的主机密钥文件，导致 SSH 连接失败；macOS 默认的 `~/Library/Application Support/…` 也属于此范围（见 [Electron 默认目录](https://www.electronjs.org/docs/latest/api/app#getpathname)）。后续源码已修复路径引用，并保留严格指纹核验；该修复尚未进入 `.8` 安装包。

### Windows：准备系统 OpenSSH

应用使用 Windows 系统自带的 OpenSSH。普通 PowerShell 中可检查两个程序是否存在：

```powershell
Test-Path "$env:WINDIR\System32\OpenSSH\ssh.exe"
Test-Path "$env:WINDIR\System32\OpenSSH\ssh-keyscan.exe"
```

若缺少组件，用管理员 PowerShell 安装 **OpenSSH Client**：

```powershell
Add-WindowsCapability -Online -Name OpenSSH.Client~~~~0.0.1.0
```

安装方式见[微软 OpenSSH 安装说明](https://learn.microsoft.com/en-us/windows-server/administration/openssh/openssh_install_firstuse)。

### Windows：私钥有密码时先解锁

当前应用没有私钥密码输入框，SSH 以 `BatchMode=yes` 运行，也不会弹出口令提示。带密码的私钥须先加载到 Windows 系统 SSH agent。

先用管理员 PowerShell 启用并启动 agent：

```powershell
Set-Service ssh-agent -StartupType Automatic
Start-Service ssh-agent
```

再用与桌面应用相同的 Windows 用户打开普通 PowerShell，执行：

```powershell
& "$env:WINDIR\System32\OpenSSH\ssh-add.exe" "$env:USERPROFILE\.ssh\id_ed25519"
& "$env:WINDIR\System32\OpenSSH\ssh-add.exe" -l
```

将 `id_ed25519` 换成实际私钥文件名或完整路径；按提示输入私钥密码，`-l` 用于确认已加载的密钥。回到应用后选择同一把私钥，或在添加连接时使用默认系统 SSH agent。密钥加载方式见[微软密钥管理说明](https://learn.microsoft.com/en-us/windows-server/administration/openssh/openssh_keymanagement)。

这里使用的是 Windows 系统 OpenSSH；在 WSL、Git Bash 或其他 SSH 客户端里解锁密钥，不代表这把密钥已加载到应用使用的系统 agent。

## 获取一次性应用配对码

在已按默认路径部署服务的 Linux 服务器上，由管理员执行：

```bash
sudo -u ncc-access /opt/ncc/runtime/bin/node \
  /opt/ncc/app/dist/src/service/main.js \
  --config /etc/ncc/service.json \
  --pair --user owner --role operator
```

`owner` 须与 `/etc/ncc/service.json` 中工作区的 `userId` 一致；`operator` 可发起任务，`observer` 为只读观察角色。复制输出 JSON 的 `code` 字段内容，填写到桌面应用的“一次性应用配对码”中。

配对码五分钟有效，只能使用一次；过期或已使用时重新生成。它与 SSH 私钥密码分别填写：私钥密码用于本机解锁，配对码用于应用服务授权。

## 在应用中完成首次连接

1. 打开“运行环境”，展开“添加 SSH 连接”，填写环境名称、服务器地址、SSH 端口和用户名。
2. 点击“选择已有密钥”选择本机私钥，或使用默认系统 SSH agent；点击“保存连接”。
3. 选中刚保存的连接，点击“检测主机指纹”。将显示的指纹与管理员通过独立渠道提供的指纹核对，一致后点击“核验并信任”，在系统对话框中确认。
4. 填写仍在有效期内的一次性应用配对码，点击“连接”。若配对码在核验期间过期，请管理员重新生成。
5. 连接成功后，在 Agent 工作区选择工作区和模型；需要配置时，展开模型设置，保存模型地址、名称和 Key 后再发起任务。

配对成功后，应用在系统安全存储可用时加密保存访问凭据，后续连接可留空配对码；安全存储不可用时，凭据仅保留在本次应用进程内，重启后需要重新配对。私钥仍保留在原位置。

后续源码（尚未进入 `.8`）增加了读取失败恢复：原加密文件会保留，应用仍可打开并手动配对，运行环境页提示本次仅记住会话凭据。不会自动重试登录或用新会话覆盖未读取的旧凭据；退出后恢复系统安全存储，再重新打开应用。`.8` 遇到已存凭据解密失败时可能无法打开，请先恢复系统安全存储后重开。

后续源码若提示“部分本机设置未能保存”，当前已认证连接仍可使用；重新打开应用后请核验连接。此提示不表示已成功加密的凭据未保存。

可以在“运行环境”设置默认环境和“打开应用后连接默认环境”。断线后应用尝试恢复连接；检查原任务状态后继续操作，避免手动重复提交。同一服务实例中的任务、审批和证据不会因切换环境迁移。

Agent 工作区显示其他环境的活跃任务与待审批数。点击“返回原环境查看”会连接并重新核验原服务实例，再打开对应任务；断线时保留最后状态和同步时间。此入口不会迁移会话、创建任务或代替你批准动作。

## 常见连接问题

| 现象 | 排查步骤 |
| --- | --- |
| “系统 OpenSSH 不可用”或无法检测主机密钥 | 检查系统 OpenSSH Client、服务器地址、SSH 端口和网络连通性 |
| SSH 可以在终端登录，应用连接失败 | 检查私钥是否已加载到系统 agent、应用选择的私钥和用户名是否正确；应用使用显式连接参数，不读取用户的 SSH config，也不复用已有 SSH 连接 |
| 私钥有密码，点击连接后没有密码窗口 | 按上文使用系统 `ssh-add` 解锁，再回到应用连接 |
| 提示配对码无效或已过期 | 在同一服务实例重新生成配对码，仅复制 JSON 中的 `code` 值 |
| SSH 已连接，但应用服务无法访问 | 由管理员检查 `ncc-access.service`、回环端口 4180，以及该账号的本地转发权限 |
| 主机密钥不符或服务实例已变化 | 先由管理员核验服务器或服务重建情况；核验后按提示添加新环境 |
| 已连接但提示执行保护或模型尚未就绪 | 展开执行保护检查项；由管理员补齐 strict 环境，或在当前工作区完成模型配置 |

管理员可在 Linux 服务机上检查服务状态：

```bash
sudo systemctl status ncc-access.service --no-pager
```

服务配置、身份撤销和备份恢复统一见[常驻服务说明](../deploy/service/README.md)。

## 备份、恢复与移除本机环境

如提示 Mac 环境仍使用旧版端口隔离配置，请先停止并备份原环境。已完成归属核验的旧环境仍可使用下述维护功能，原样恢复会保留旧配置并继续拒绝启动；应用不会自动改写配置或迁移、重放任务。此项拒绝旧配置的准入规则已包含在 `.8`。

当前包提供以下维护入口，实际 Windows/Apple Silicon/Intel 备份恢复仍待正式验收。

在运行环境页展开“备份、恢复与移除”，输入至少 12 个字符的密码并再次确认，再选择“加密备份”。系统窗口选择本机环境目录以外的新备份保存目录；应用会先停止本机任务与客体，备份完整磁盘、证据和恢复密钥并回读验证。已停止的客体不会为备份被启动。请保存整个生成的备份目录及密码；应用不保存密码，单独复制加密证据库不能代替完整备份。

需要释放本产品客体时选择“备份后移除本机环境”，在备份验证后的系统窗口再次确认。拒绝确认、源变化或备份失败时会保留原环境。SSH 连接、用户 SSH 密钥和其他发行版/VM 不随此操作删除。卸载桌面应用本身继续保留应用数据；需要处理本机证据时应先在应用中完成备份和移除。

恢复时选择“从备份恢复”，在系统窗口选择完整备份目录并输入原密码。当前只支持原平台、架构和应用数据位置，已有客体及不同内容/权限的文件不会覆盖。恢复结束后手动启动、重新配对并检查执行保护和材料身份；不会重提任务、复用审批或放宽材料设备号检查。恢复或移除若中断并显示结果待核验，请保留备份和暂存文件，不要重复删除，先由管理员核验。上述恢复流程尚待真实 Windows/Apple Silicon/Intel 目标验收。

使用 `.8` 时，请勿将备份保存在本机环境内的任何子目录，包括名称以两个点开头的目录。后续源码已修复这类目录的边界判断；`.8` 安装包保持原字节，尚未包含此项修复。各平台构建、组件验证与已知问题见[发布说明](desktop-release.md)。
