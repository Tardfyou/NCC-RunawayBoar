# 原生本机维护组件验证

`desktop-installed.yml` 的 `verify_local_backup` 默认关闭。具备足够磁盘和原生虚拟化能力的全新 GitHub hosted runner 可显式开启；Windows 使用已有 WSL 探针，Mac 使用 `scripts/verify-desktop-native-mac-maintenance.ts`，也允许在专用原生 Mac 上显式执行。Mac 不依赖 GitHub 环境变量，回执记录其真实值。本入口尚未在真实 Mac VM 上运行，不能据此记为 VZ、恢复或完整应用验收通过。

Mac 入口首版只接受实际已发布的 `v0.1.0-desktop.8`：原应用源码为 `40cd2df4`，客体源码为 `7413bda4` / `9d0c46e7` / 531 文件。控制器源码另行记录；不修改旧包，不将当前 `.9` 构建材料当作已存在的原生安装器。未来版本需要按其真实发布物与客体 UI 重新绑定后才能使用此探针。

操作顺序如下：

1. 先用已有 fetch/安装流程取得发布 DMG、原始打包回执、`witnesses/download-binding.json` 与实际安装的应用。下载 token 只放下载步骤，不能进入维护步骤。
2. workflow 选择 `platform=darwin-x64` 或 `darwin-arm64`，显式设置 `verify_local_backup=true`。它保留原安装/打开检查，再进入 Mac 维护探针。此文档不触发 workflow。
3. 探针在 `RUNNER_TEMP` 下独占创建短路径、0700 私有根和 0600 marker；只访问其中的 `LIMA_HOME`。不读取或接管默认 `~/.lima`、既有同名客体、共享目录、agent socket 或全局设置。
4. 核固定下载 asset ID/digest、原始回执、ASAR 源码和全部材料后，调用公开 `LocalEnvironment.prepare/start/rememberInstance/stop/backup/restore`。先验证一份备份并拒绝移除，再验证第二份并确认移除，恢复到同一目录。
5. 恢复后先只检查宿主目录、磁盘摘要及停止状态，再显式启动并重新配对，复查源文件、HTTP UI、strict 九项、零用户状态和合成工作区文件。最后重新核对 marker、宿主目录/磁盘身份和客体安装标识，停止后仅删除己方客体。

空间检查按实际文件长度和各卷可用空间采样。创建前按声明磁盘估算；两次备份分别预留完整压缩上界；确认删除前及恢复前要求 `free >= 2D + R + 1 GiB`，其中 D 为实际停止磁盘、R 为固定材料和持久配置。两份加密备份已占用的空间不扣除，也不预支删除、稀疏磁盘或复制克隆可能释放的空间。空间不足、系统依赖或 VZ 不可用时如实失败，不安装 Homebrew 依赖、重启客体或放宽 strict。

Node 24 没有 Electron 的 `process.getSystemVersion` 时，只用真实 `/usr/bin/sw_vers -productVersion` 补同值读取，仍由生产控制器检查最低 macOS 版本。子进程使用系统 PATH，避免 CI 的额外 Homebrew 工具掩盖安装包缺依赖。

专用原生 Mac 需由操作者提供独占测试目录、足够真实空闲空间、HV/VZ 能力和符合材料最低版本的 macOS。输入须包含核验过的实际 `.8` DMG、原始打包回执、原应用源码 checkout、复制安装的应用，以及真实下载核验产生的 `download-binding.json`；该文件可随已验证输入包一起传入，不得手填核验结果或伪造 GitHub 环境变量。所有文件仍逐项核固定 asset ID/digest、原始回执和材料。使用新的短私有目录，例如：

```sh
export RUNNER_TEMP="$(mktemp -d /private/tmp/tp-mac.XXXXXX)"
export PROBE_ROOT="$RUNNER_TEMP/input"
mkdir -m 700 "$PROBE_ROOT" "$PROBE_ROOT/witnesses"
```

将上述已核验输入放入这个新 `PROBE_ROOT`，应用位于其内部，原始下载核验记录位于 `witnesses/download-binding.json`；设置 `APP_DIRECTORY`、`INSTALLER`、`ORIGINAL_RECEIPT` 指向这些真实文件。使用 Node 24 和冻结依赖，从控制器源码目录执行：

```sh
pnpm exec tsx scripts/verify-desktop-native-mac-maintenance.ts \
  --app "$APP_DIRECTORY" --installer "$INSTALLER" \
  --source-checkout ../product --original-receipt "$ORIGINAL_RECEIPT" \
  --release-tag v0.1.0-desktop.8 \
  --output "$PROBE_ROOT/witnesses/mac-native-maintenance.json"
```

密码、配对码和 token 仅驻留内存，不写参数、环境或回执。确认回调是自动组件检查，真人审批次数仍为 0；没有模型调用或审批重放。服务状态只证明显式启动后的状态。发生失败或结果未知时保留客体、部分恢复和备份，不自动重试、删除或清理未知对象；专用 Mac 的操作者应保留回执与私有目录并先核验，不能照搬全局 stop/delete 清理。临时 runner 则在到期时处理剩余私有文件。此入口不验证 GUI 双重确认、生产凭据失效、系统断电耐久性或任意用户数据负载。
