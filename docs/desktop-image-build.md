# 桌面本机镜像构建与开发材料

完整目标仍以 [交付设计](desktop-delivery-design.md) 为准。当前 x64/arm64 材料是未签名开发候选；Linux KVM 或 ARM TCG 的 strict 证据不能替代 Windows WSL2 或 Mac VZ 验证。用户已要求暂不调用真实模型，工厂镜像保持未配置模型，任务准入必须拒绝。

构建入口为 `deploy/desktop/guest/install-image.sh` 和 `finalize-image.sh`，清单复制入口为 `scripts/stage-local-kit.ts`。应用准备时再次核对摘要、客体 buildId 和独立安装标识。

1. 为目标架构创建全新独立 Linux 构建客体，核验发行版镜像摘要。当前 x64 输入来自 [Ubuntu 官方 release-20261016](https://cloud-images.ubuntu.com/releases/resolute/release-20261016/)，SHA-256 为 `5645d0318ad21f643ebb1ac4567514620e9893380b07b0201fda163baa5b7eb5`。使用本次专用测试公钥，私钥留在宿主 `.runtime/`。客体须名为 `ncc-desktop-image-builder`，由操作者创建 `/run/ncc-desktop-image-build`；安装器还拒绝已有应用或证据目录。
2. Linux 上冻结依赖并 `pnpm build`。源码档案只含源码、dist、脚本、界面、部署、配置、策略、vendor、测试/评估及包和 TypeScript 元数据，排除 `.runtime/`、Git 状态、密钥和运行证据。运行时档案包含固定 Node 24.18.0、pnpm 12.10.1 及完整 LICENSE。metadata 记录随机 buildId、版本/架构、发行版来源和摘要，以及源码、运行时、安装/封存脚本摘要。
3. 安装客体系统依赖后，以 root 执行 `bash install-image.sh <source.tar.gz> <runtime.tar.gz> <build-metadata.json>`。它核对输入和架构，在客体构建原生 helper，安装服务和有限 sudo 控制器，实际检查九项 strict。保留源码、系统包清单和许可，不保存用户模型 Key。
4. 使用普通 `ncc-desktop` 用户检查 identify、安装归属、一次配对和服务启停。认证查询必须得到 strict ready、model configured=false、canExecute=false；提交任务必须拒绝且任务数仍为零。自动脚本不能计入真人审批。
5. 在预先认证并保持的 SSH 连接中执行 `finalize-image.sh`。它拒绝含用户状态的镜像，清除工厂索引、密钥、安装标识、SSH host key 和机器/构建 SSH 身份。导出 root tar 时排除 proc/sys/dev/run/tmp、日志和缓存内容并补入空运行目录；检查退出码和成员，不能忽略“file changed”。关闭工厂后转换自包含 qcow2 并检查无 backing file，从封存 tar 使用 `scripts/make-wsl-rootfs.py` 派生 WSL 变体。
6. 从只读工厂创建一次性写入层，以新 cloud-init instance-id/公钥启动。独立核对串口与 SSH 指纹，检查安装标识为空、占位密钥自动生成且权限正确，再验证 strict、未配置模型拒绝和启停。该写入层不回写工厂。
7. 逐平台生成 `localManifest`，记录 buildId、镜像路径/格式/大小/SHA-256、工具/许可/来源材料摘要及资源。Mac `minimumMacOS` 必须与实际二进制相符。用 `pnpm desktop:stage-local --manifest <清单> --source <材料目录> --platform <平台>` 核验，再构建对应安装器；x64 客体不能用于声称 arm64 已完成。

当前 `.8` 材料绑定于内部 `v0.1.0-desktop-materials.8` 固定附件；主应用的完整包和逐平台原始回执见[发布说明](desktop-release.md)。旧 `.runtime/local-kit-*` 仅作历史原件保留，不能作为当前材料。实际镜像和组件证据如下：

| 材料 | 本地位置 | 验证范围 |
| --- | --- | --- |
| Windows x64 rootfs | `4df27ac5…`，材料附件 `668364330` | 实际 WSL2 导入、531/HTTP UI 与 full strict 9/9，见[原生记录](../reports/verification-desktop-wsl-refreshed.json)；GUI/维护往返未验 |
| Intel Mac qcow2 与 Lima | `0017bddb…`，材料附件 `668385158` | 独立 Linux clone 与短根原生 VZ 的 531/HTTP UI、strict 9/9、端口隔离及归属清理，见[原生记录](../reports/verification-desktop-intel-vz-refreshed.json)；完整默认路径/维护未验 |
| Apple Silicon qcow2 与 Lima | `21aa45d1…`，材料附件 `668511023` | 派生文件系统源码/身份清理、逻辑比较和独立 TCG clone 通过，见[组件记录](../reports/verification-desktop-arm64-refreshed.json)；原生 Apple VZ 仍未验 |

Lima 2.2.1 官方两架构 Mach-O 均标记最低 macOS 26.0.0，清单和准备入口检查这个实际限制；较旧 Mac 的兼容构建仍待原生 CI。本次构建曾修正源文件读取权限和 ARM 暴露的运行时问题，保留 `recipeOneShotVerified=false`；最终两架构源码档案摘要一致，客体重新编译各自原生 helper 后通过组件测试和 strict，再封存。旧 x64 版本的封存副本首启结果只作历史记录，不计为最终镜像的首启验证。后续[原生安装记录](../reports/verification-desktop-installed.json)补充了实际 NSIS 安装/普通卸载、两种 DMG 复制及 same-user OS 存储 API；授权/重启、生产凭据生命周期、实际任务、宿主导出、升级、完整维护、正式签名/公证和分发许可仍未关闭。

## 空闲块清理与来源刷新（2026-10-23）

旧封存流程删除密钥文件仍会在 QCOW 空闲块留下数据，不能直接用于新发布。新镜像须按[离线清零与整盘扫描入口](../deploy/desktop/README.md)创建全新副本，并将实际 raw 摘要、整盘扫描和新 QCOW 的逻辑等价回执绑定。保留原盘和失败候选，重新验证全部来源文件及新独立 clone 的首启，不能把旧 clone 的通过记录配给新镜像。当前新来源为 `7413bda4820ac3904710f59beb07237b3520669d` / `9d0c46e738f0f9eaa2119bf10b7b0b1e78a996acf7229752ee1d6efc7662ef40`，绑定 531 个运行源码和编译产物，包括当前浏览器界面。具体事实及尚未执行的平台项见[镜像记录](../reports/verification-desktop-image-hygiene.json)。
