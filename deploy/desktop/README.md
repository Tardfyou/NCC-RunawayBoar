# 桌面开发构建

安装后的操作见[桌面安装与首次连接](../../docs/desktop-installation.md)，包含配对码、Windows 加密私钥解锁与连接排错；本文说明源码构建和打包。

内部镜像和工具材料使用独立的 `vX.Y.Z-desktop-materials.N` 草稿标签，以固定 release ID、来源提交和完整摘要分发构建输入；它不是安装包版本。安装包仍使用 `vX.Y.Z-desktop.N`，同一发布守卫对两类草稿均执行提交/状态核验并拒绝覆盖既有资产。

当前为开发构建，完整目标与剩余验收见 `docs/desktop-delivery-design.md` 和实现台账。发布时每个平台/架构只提供一个完整包，内含 Agent 对话、运行环境设置、示例、SSH 接入、同版研判界面及对应本机镜像/工具。选择本机运行后才初始化客体或请求系统授权。Mac 初版用 ad-hoc 开发签名，正式签名/公证仍待受保护凭据设施。

```bash
pnpm desktop:build
pnpm exec electron-builder --config deploy/desktop/electron-builder.yml --win nsis --x64
# macOS 上分别构建 arm64 与 x64；签名/公证使用受保护 CI 的凭据设施
pnpm exec electron-builder --config deploy/desktop/electron-builder.yml --mac dmg --arm64
```

原生 Windows/Mac 构建机只编译桌面端：先用 `pnpm install --frozen-lockfile --ignore-scripts` 安装冻结依赖，再运行 `node node_modules/electron/install.js` 和 `pnpm desktop:build`。这样不会在宿主构建 Linux 工具插件；服务端原生依赖在对应 Linux 客体中安装/构建。`pnpm test:desktop:native` 检查宿主文件、材料清单和 SSH 协议；Windows 的链接用例须有 Developer Mode 或链接创建权限，不能把跳过它们视作通过。完整服务测试仍在 Linux 上运行。

主进程以 ESM 打包，构建保留 Node `createRequire` 供 YAML 等 CommonJS 依赖使用；这不向 renderer 开放 Node。入口回归调用真实构建脚本并加载生成的 `main.mjs`，只替换 Electron、在单实例锁处结束，不创建窗口或客体。Windows 文件夹具优先使用 `RUNNER_TEMP` 并取得原生规范路径；不能将 8.3 别名、AppData 或隐藏父目录误当成获准的普通导出目标。

后续预览使用 `.github/workflows/desktop-preview.yml`：先为已推送的精确提交创建新 desktop tag 与同名 draft，再以 `release_tag` 和 `platform=all` 调度。三平台均从同一提交原生编译，Windows 不再取旧 EXE 改名。流程只接受既有 draft；上传前后核验 tag、提交、release ID、资产大小和摘要，拒绝同名资产，不能覆盖已发布版本。上传从已验证的文件描述符发送，并显式声明相同大小的 Content-Length。仅需重跑一个平台时显式选择该平台，先检查上次是否留下资产或未知上传结果。

Windows 上传工具使用 Python 3.12+ 提供的创建时间进行首次路径/句柄身份比较；两种查询对 `ctime` 和可执行扩展名权限位的表示不同。打开后分别保留双方完整身份快照，之后的权限、替换、大小或时间变化仍拒绝。原生 CI 先用实际 `.exe` 文件和真实 gh 回环传输检查这个边界，再下载和打包大镜像；未提供创建时间时明确拒绝。

发布构建设置 `TIANPENG_RELEASE_TAG`，内部应用版本也取该 tag。`build-manifest.json` 记录真实 Git 提交、完整构建输入摘要及客体材料来源；`verify-desktop-package.ts --app <应用目录> --installer <EXE或DMG> --output <回执>` 从实际 `app.asar` 回读每个文件和源码绑定，检查完整离线材料，并原生启动应用检查有限 IPC 与系统沙箱。检查使用独立用户目录和仅测试开启的回环调试端口，不初始化 WSL/VM 或调用模型；它不计为安装器执行或完整平台验收。`@electron/asar` 仅用于构建验证，不进入产品运行依赖。

`desktop:stage-local` 要求镜像实际存在并匹配清单，声明下载 URL 不能代替完整包。版本化材料按固定 release/asset ID 下载并核验分块和整体摘要。新来源记录使用 `guest-source.json` schema 2，绑定运行源码、Web/字体/许可、UI 生成器、生成的 `src/report/ui-assets.ts` 和实际生产 `dist/src` 文件；桌面代码只保留 Web 依赖的 contracts 输入，架构相关的 native helper 仍在客体安装时编译。仅根开发依赖引用可变化，所有已解析包、快照及其他 lockfile 文档保持严格绑定。Mac 签名前的输入清单与签名后包内清单分别记录。旧 schema 1 和现有镜像保持历史归属，不能继续用于新的发布构建。

在 Node 24 / pnpm 12.10.1 可用的 Linux 构建机，先提交匹配的 Web 与生成 UI，再运行 `python3 scripts/build-desktop-guest-source.py --output-directory <私有父目录下的新目录>`。这是本仓库的构建 CLI，固定使用自身 checkout 的来源校验器与 tsx loader；`--checkout` 只选择待构建的已提交源码。脚本拒绝覆盖、链接和未提交输入，在新临时 Git checkout 中执行冻结依赖安装（不运行安装脚本）及一次 `pnpm build`，不会复制调用方旧 `dist`、`node_modules` 或私有状态。输出仅为 `source.tar.gz` 和来源清单；`--verify <输出目录>` 逐成员回读摘要。生成 UI 若与提交不同则拒绝。包名、module type 和 exports 与运行依赖一起绑定，避免改变安装根定位、Node 解析或原生 helper 自引用路径。脚本不创建镜像或平台验收证明；须在全新隔离 builder 安装、封存、克隆首启复验后，才能更新对应 guest-source、镜像 provenance 和材料摘要，禁止将新来源清单配给旧镜像。

基础包读取 `example-report.json.gz` 的冻结脱敏脚本示例，构建前核对压缩包及解压 JSON 的摘要。更新示例须在 Linux 显式运行 `pnpm desktop:freeze-example`，同时记录生成源码和零真人/真实模型的来源；普通桌面构建不运行示例工具。当前示例不承担目标平台验收。

`pnpm desktop` 启动开发应用，`pnpm desktop:pack` 生成当前平台目录。应用源为 `src/desktop`，`.runtime/desktop-app` 是可重建打包目录，`.runtime/desktop-release` 为输出。打包主进程已把所需 JavaScript 依赖捆绑，服务和 Linux 原生工具不进入 Electron 的 node_modules。Electron 沙箱、上下文隔离、CSP、导航/权限拒绝、有限 IPC 均保留；不能用关闭沙箱作为产品运行验证。

Linux 交叉生成 NSIS 时需要 Wine。可将 `scripts/wine-builder.sh` 作为当前构建进程的 wine 命令；它使用固定摘要的构建容器、当前 UID、无网络及仅发布目录/自有 Wine prefix 挂载，不挂载源码或密钥。交叉生成 exe 仅证明构建成功，不是实际 Windows 安装/权限/工具验证。

SSH 配置只保存主机和密钥引用；主机指纹须在原生对话框独立核验，变化时停止自动连接。Token 进入 Electron 异步安全存储，系统存储不可用时仅留在本次进程内存。主进程验证服务实例、协议和认证应用用户；断线按 1 秒起、最高 60 秒退避恢复，补取持久事件，不重新发送任务或审批。显式断开取消待连接操作。退出闸门等待已经排队的本机生命周期，并在原生确认返回后再次阻止新操作；取消退出恢复原只读重连。相关入口为 `tests/desktop-build.test.ts`、`tests/desktop-lifecycle.test.ts` 与 `tests/desktop-browser-session.test.ts`；这些夹具不代替真实 WSL/VZ 或真人验证。

选定材料导入 Linux 后，任务终态可查看初始/当前文本与摘要。导出时再次查询该任务的当前文件并核对展示摘要，宿主位置只能来自系统选择器或同连接/实例下的原导入记录。覆盖前复核路径组件、单链接对象、基础摘要和目录身份；使用固定文件描述符写入并核对结果。失败发生在写入开始后则记录 unknown，不自动重试。当前采用有审计的描述符原位写入，不承诺跨平台原子替换；应用重启后缺少本次导入的宿主对象记录时，改用明确的另存选择。

Windows 的专用 WSL 导入不主动更改已有默认发行版、不修改全局 .wslconfig，也不调用全局 shutdown。空白 WSL 平台会自动将第一次导入设为默认；原生探针仅在确认发行版与有效默认均为空的临时 runner 上允许这一平台行为。准备过程可在系统授权后调用 `wsl --install --no-distribution --web-download`，可能需要 Windows 重启；依据 [Microsoft WSL commands](https://learn.microsoft.com/en-us/windows/wsl/basic-commands)。Mac 使用 VZ、当前架构镜像及独立 LIMA_HOME，框架要求 macOS 13+，当前所带工具的实际最低版本见下文；依据 [Lima VZ](https://lima-vm.io/docs/config/vmtype/vz/)。退出时明确选择保留本机运行或先停止本产品服务/客体，远端服务继续由管理员管理。

Mac 主默认用户数据目录的新环境位于 `~/Library/org.ncc.tianpeng`，使 Lima 的最长 SSH 套接字路径保持在其限制内；准备前按包含 16 字节临时后缀的实际 UTF-8 路径检查，达到 104 字节即拒绝。显式自定义或检查用用户数据目录始终使用其内部 `local-environment`，与主 profile 隔离。旧应用数据目录中的 `local-environment` 只要非空或状态无法确认，仍使用原位置和归属，保留停止、备份、恢复等维护入口；不会自动搬移或复制磁盘、任务或凭据。空旧根可使用新默认位置。Windows 继续使用应用数据目录中的 `local-environment`。Mac 的主短根始终纳入宿主文件导出保护，包含使用自定义 profile 时。

准备过程支持取消和修复，导入前持久记录版本/摘要/安装标识。已有同名环境只有在准备记录和客体 root 管理的安装标识一致时才可继续；不覆盖未登记的发行版或 VM。镜像与实际使用的工具缓存到本产品数据目录，应用更新后保留原环境、工具版本和证据。停止时先停服务并把从未启动的排队项记为停止，再停本产品客体；未知任务不重放。客体归属不变但服务数据库被重建时，连接新实例仍须原生对话框确认，旧任务/审批不迁移。

`guest/install-image.sh` 仅用于有明确标记的全新隔离构建客体，核对输入档案摘要、安装 strict 服务和有限控制器、运行九项实际预检。`guest/finalize-image.sh` 拒绝含任务、材料、检测或模型配置的镜像，清除工厂配对、密钥和机器身份；只能在已认证的同一导出连接中封存。`scripts/make-wsl-rootfs.py` 从封存 tar 派生 WSL 专用变体，移除云磁盘挂载并关闭 cloud-init，不修改 Mac 镜像。输入的 GNU sparse 成员按逻辑文件展开，移除对应 sparse 编码头，保留文件内容与文件系统元数据；输出须由 Python 与原生 tar 完整读取核验。镜像材料和 Linux KVM 通过都不表示 WSL/VZ 已验证。

仅删除私钥路径不足以封存 QCOW：ext4 空闲块仍可能恢复工厂主机私钥。离线清理只接受已正常关机、归属明确的封存盘副本，不读写活动客体。保留原镜像和失败记录，先将只读副本转换为普通 raw，再运行以下宿主工具（Python 3.11+、`e2fsck`、`zerofree`、GNU `cp`；扫描另需宿主 Python `cryptography`）。使用绝对路径和新的私有输出目录，不能覆盖旧材料。`<raw-sha256>` 必须先从实际输入计算；指纹文件为从对应工厂认证记录独立取得的 SHA256 公钥指纹 JSON 数组，权限 0600，不能改用其他工厂的指纹。

```bash
python3 scripts/audit-desktop-image-keys.py --raw /private/original.raw --known-fingerprints /private/factory-fingerprints.json --output-directory /private/before-scan
python3 scripts/desktop-zero-free-blocks.py --raw /private/original.raw --sha256 <raw-sha256> --output-directory /private/clean-copy
python3 scripts/audit-desktop-image-keys.py --raw /private/clean-copy/image.raw --known-fingerprints /private/factory-fingerprints.json --output-directory /private/after-scan
qemu-img convert -c -f raw -O qcow2 /private/clean-copy/image.raw /private/new-sealed.qcow2
qemu-img compare -f raw -F qcow2 /private/clean-copy/image.raw /private/new-sealed.qcow2
qemu-img check /private/new-sealed.qcow2
```

清理脚本校验 GPT 校验和、分区边界及唯一 `cloudimg-rootfs` ext4 标签；不把 BOOT 分区当根分区。它提取新分区副本，依次运行 `e2fsck -fn`、`zerofree -n -v`、`zerofree -v`、`e2fsck -fn`，任一非零退出即保留现场并拒绝。随后将整个根分区完整写入新 raw，零块也实际覆盖，逐字节确认根分区与清理副本相等、所有非根区域与原盘相等，复核原 raw 摘要不变。禁止用跳过零块的 sparse 写入覆盖旧非零块。脚本不会挂载、启动或批准发布镜像；其他磁盘格式或标签须另行审阅，不自动猜测。

扫描覆盖整个实际 raw 并记录其 SHA-256，只识别最多 64 KiB 的连续完整 OpenSSH/PEM 块，以受 CPU、内存和时间限制的子进程完成真实私钥运算；报告只含计数、类型和是否匹配对应工厂，候选内容与指纹留在 0700/0600 私有目录。加密、碎片化、超长块和其他秘密格式不能据此排除。其他有效或加密候选逐一对应逻辑 tar 文件、包版本/载荷摘要及明确的公开测试或示例来源，否则保留 unknown。须保留扫描 raw 的实际摘要、原 QCOW 摘要、新 QCOW 摘要及 `qemu-img compare` 的逻辑等价回执，不能将 parent QCOW 摘要冒充扫描 raw 的摘要。

ARM 工厂镜像还可能包含 fwupd 在运行时生成的 `/var/lib/fwupd/pki/secret.key` 与 `client.pem`；它们不是公开测试向量。确认这是自有、全新工厂的生成身份后，可运行下列 **宿主侧** 派生步骤；已有用户环境、已登记的企业证书或归属不明的盘不得使用。`scripts/desktop-clear-fwupd-identity.py` 不更改 guest finalizer 或来源清单：它只在新离线副本上核验两个固定路径均为单链接 root 普通文件、权限分别为 0600/0644、RSA 私钥与证书公钥配对，再删除这两个路径。它直接读取派生 ext4 的 `/opt/ncc/app` 文件核对传入来源清单，随后调用现有 `desktop-zero-free-blocks.py` 清除空闲块并完整回写，复核所有非根字节和原 raw 摘要。错配、加密/其他类型密钥、异常权限、重复输出或检查失败均拒绝并保留现场。

```bash
python3 scripts/desktop-clear-fwupd-identity.py --raw /private/original.raw --sha256 <raw-sha256> --known-fingerprints /private/ssh-fingerprints.json --source-manifest /private/guest-source.json --output-directory /private/fwupd-derived
python3 scripts/audit-desktop-image-keys.py --raw /private/fwupd-derived/clean/image.raw --known-fingerprints /private/fwupd-derived/private/factory-fingerprints.json --output-directory /private/fwupd-after-scan
```

此入口另需 `debugfs` 和宿主 Python `cryptography`，不需要挂载或启动客体。输入指纹文件必须是对应工厂三个已认证 SSH 主机指纹；脚本内部加入实际 fwupd RSA 公钥指纹，四个值只写入 0700/0600 私有输出，不进入 stdout 或公开回执。输出 `identity-derivation.json` 记录输入/输出摘要、被清路径和实际核对文件数；待扫描对象只有 `clean/image.raw`。`private/` 的密钥转储、中间 raw/ext4 和原盘均保留私有，不能打包分发。该流程需要两份临时 raw/根分区空间；零块须实际回写，不能用稀疏跳写替代。

[fwupd 2.1.1](https://github.com/fwupd/fwupd/blob/2.1.1/src/fu-engine.c) 的 `fu_engine_ensure_client_certificate` 会请求建立客户端证书，[libjcat 0.2.5](https://github.com/hughsie/libjcat/blob/0.2.5/libjcat/jcat-gnutls-pkcs7-engine.c) 在签名身份文件缺失时生成对应私钥与证书。此次 ARM 的安装版本分别为 `2.1.1-1ubuntu3.1`、`0.2.5-1build1`；源码依据只说明按需再生成行为，不能据此声称克隆已经实际生成 fwupd 身份。派生后仍须按上面的整 raw 扫描、四指纹匹配、QCOW 逻辑等价比对和新独立 clone 流程验收；删除前的 logical tar 只证明原封存状态，不能冒充新 QCOW 的文件系统证明。该主机步骤不改来源档案，未来修改 guest finalizer 应另建新来源包与镜像，不能给旧镜像换清单。

清理后再次核对来源清单全部 531 项（包括生成 TS 和编译 JS），从新 QCOW 的新独立 clone 首启复验自动服务、不同机器/服务/安装身份、实际 HTTP JS/CSS 与编译产物、九项 strict、空用户状态及未配置模型拒绝，再正常关机。旧盘验证不能替代新摘要的 clone 验证。此次 x64 原 QCOW `a292dcf4…` 保留且拒绝分发；清理 raw `aa220f50…` 整盘匹配工厂私钥为 0，新 QCOW `0017bddb…` 与该 raw 逻辑等价，独立 clone 的 531/531、HTTP 和 9/9 已通过。这些是 Linux KVM 构建事实，Mac VZ 原生验收仍单独记录。

Mac 的 VZ 工具固定为 [Lima v2.2.1](https://github.com/lima-vm/lima/releases/tag/v2.2.1)。`python3 scripts/fetch-lima-materials.py --architecture x64 --output .runtime/local-kit-darwin-x64` 按固定官方摘要下载 limactl、同架构 Linux guest agent、默认模板及 Apache-2.0 许可；arm64 单独下载。该流程不执行下载的程序。应用签名钩子先按上游 VZ entitlement 签署 Lima，再更新安装材料中的实际字节摘要，最后签署应用；签名设施尚未提供时，这一路径保持待验证。

离线包清单使用 `src/desktop/local.ts` 的 `localManifest` 格式：逐平台记录 buildId、镜像路径/格式/大小/SHA-256、所有工具的相对路径/SHA-256，以及客体资源。用 `pnpm desktop:stage-local --manifest <清单> --source <材料目录> --platform win32-x64`（或 darwin-x64/darwin-arm64）核验并复制到 `.runtime/desktop-local`，然后构建对应架构安装器。此命令只替换自身标记的生成目录；完整安装包始终要求本地镜像和工具齐全，清单中的 HTTPS URL 不能替代镜像。准备时重新核验摘要。材料包的来源、许可和平台验收记录须随包保留。

下载器固定的 Lima 2.2.1 两种 Mach-O 二进制均实测标记最低 macOS 26.0.0（LC_BUILD_VERSION）。清单必须记录 `minimumMacOS`，准备入口显示并检查它；这个材料版本不能用于声称较旧 Mac 的本机环境已经可用。较旧系统需要在原生 CI 从同一固定源码构建兼容组件并另行验证，继续列入交付缺口；应用的 SSH 功能与本机组件要求分别检查。

后续源码的 Mac 新环境使用单条 `guestIP: 0.0.0.0`、`guestIPMustBeZero: false`、`proto: any`、全端口 `ignore: true` 规则，禁用 TCP 和 UDP 的自动转发。仅写 `guestIP: 0.0.0.0` 会被 Lima 缺省处理为精确 wildcard 匹配，必须同时明确 `guestIPMustBeZero: false` 才覆盖 loopback；同时显式写出 `proto: any`，不依赖协议默认值。原 `.7` 配置仍可能尝试 UDP 转发。旧配置仅保留已归属环境的停止、加密备份和原样恢复能力，启动/接入在任何 VM start 或任务请求前拒绝；检查不会自动改写旧配置、删除客体或重放任务。原有宿主目录、磁盘、服务实例及材料身份绑定继续执行。

Windows DPAPI、Mac Keychain、WSL full Landlock/cgroup、VZ 两类架构、系统授权/重启、安装/升级/卸载以及签名/公证都须在真实目标上验证。Linux KVM 的通过记录不能关闭这些项目。开发检查可在用户要求暂缓真实推理时使用 `pnpm a:verify --without-model-inference`；记录会明确列出暂缓测试，不冒称完整推理检查。
