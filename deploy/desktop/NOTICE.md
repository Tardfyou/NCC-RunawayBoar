# 天蓬巡迹桌面依赖通知

桌面应用沿用仓库授权范围。项目整体开源许可证尚未由负责人确定；开发包不授予额外分发许可。正式发布需先完成项目授权、目标系统验证及签名/公证。

- Electron 45.0.0：MIT，https://github.com/electron/electron 。完整 Electron 许可与 Chromium、Node.js 及第三方组件通知从本机安装的该版 Electron 发布物原样复制到应用资源目录 `licenses/electron/LICENSE` 和 `licenses/electron/LICENSES.chromium.html`。当前打包验证核对版本、完整字节与 SHA-256，并把摘要记录在原生打包回执的 `licenseResources` 中；缺失或不匹配即拒绝。此规则用于下一次构建，不代表旧安装包已经包含这些文件。
- electron-builder 26.15.3：MIT，https://github.com/electron-userland/electron-builder 。仅用于构建；Windows 安装器使用 NSIS（https://nsis.sourceforge.io/License）。
- @electron/osx-sign 1.3.3：BSD-2-Clause，https://github.com/electron/osx-sign 。仅用于 Mac 构建签名。
- React / React DOM 19.2.0、锁文件中的 Zod 4.6.7 及界面中 AIHOT、React Bits、Magic UI、academic 参考实现和字体：沿用 web/vendor 与 web/fonts 中的来源、许可证和构建内嵌通知。
- 系统 OpenSSH：引用用户系统提供的程序，不复制私钥，不启用 agent forwarding。https://www.openssh.com/ 。
- Lima 与 Linux 镜像仅在本机材料明确纳入发布时附带；其版本、逐文件摘要及许可必须在对应平台 manifest/镜像包中列出。缺少材料时不宣称已包含或支持本机运行。
- 当前材料下载器固定 Lima 2.2.1 / Apache-2.0，来源 https://github.com/lima-vm/lima/tree/v2.2.1 ，保留其 LICENSE 和 VERSION。VZ entitlement 直接采用该版上游文件；对应上游 Go 1.27.1 二进制的 94 个实际依赖模块、Go 运行时许可及 Lima 自身归属/NOTICE 随新材料保存在 `lima/share/doc/lima/notices/`，逐文件来源和摘要见 `DISTRIBUTION-MANIFEST.json`。更换二进制或 Go 工具链须重新盘点；镜像内保留 Node/pnpm 许可和系统包清单。

桌面应用图标由 scripts/build-desktop.ts 绘制，无外部位图来源。SSH 与桌面控制代码为本项目实现。产品未引入远端网页脚本，归档报告仍附带原有内嵌第三方通知。

## YAML 2.9.1（ISC）

来源：https://github.com/eemeli/yaml ，npm 包 `yaml` 2.9.1；以下保留该包完整 LICENSE 原文。

```text
Copyright Eemeli Aro <eemeli@gmail.com>

Permission to use, copy, modify, and/or distribute this software for any purpose
with or without fee is hereby granted, provided that the above copyright notice
and this permission notice appear in all copies.

THE SOFTWARE IS PROVIDED "AS IS" AND THE AUTHOR DISCLAIMS ALL WARRANTIES WITH
REGARD TO THIS SOFTWARE INCLUDING ALL IMPLIED WARRANTIES OF MERCHANTABILITY AND
FITNESS. IN NO EVENT SHALL THE AUTHOR BE LIABLE FOR ANY SPECIAL, DIRECT,
INDIRECT, OR CONSEQUENTIAL DAMAGES OR ANY DAMAGES WHATSOEVER RESULTING FROM LOSS
OF USE, DATA OR PROFITS, WHETHER IN AN ACTION OF CONTRACT, NEGLIGENCE OR OTHER
TORTIOUS ACTION, ARISING OUT OF OR IN CONNECTION WITH THE USE OR PERFORMANCE OF
THIS SOFTWARE.
```
