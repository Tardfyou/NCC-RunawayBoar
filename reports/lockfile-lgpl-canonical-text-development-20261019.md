# 九个 sharp-libvips 锁文件条目的 LGPL 标准文本核查

核查日期：2026-10-19。范围为 [`pnpm-lock.yaml`](../pnpm-lock.yaml) 中除已安装 `@img/sharp-libvips-linux-x64@1.3.4` 外的九个 lockfile-only 平台包。此报告判断能否把标准许可证正文作为独立来源补充，不判断许可证适用范围、兼容性或法律义务。

## 包与发布工作区证据

当前锁文件 SHA-256 为 `ad44c837680a813b412946d1ff50c325698018ce501477e7bc8f7531de0b30ab`。九个条目的版本和 registry tarball SRI 如下；SRI 来自锁文件，不代表其 tarball 含有许可证正文。

| Lockfile package | Version | `resolution.integrity` |
| --- | --- | --- |
| `@img/sharp-libvips-darwin-arm64` | `1.3.4` | `sha512-5R89nBYiRdUlSWJxPhO+GVtaXzXSxKnRu/xqMn3KTA3L9EB9Oy/P+Nn2f2vlhPuUdy/Zusb2DarbyTpGCfEDuw==` |
| `@img/sharp-libvips-darwin-x64` | `1.3.4` | `sha512-iR2OKH80yi0U+dUplyh3/xdpFvps6YkCwsXenIJxqxR1v9o+xtKTGbS9H7cps+2Vxjc8B1j96p75NmTGjIhtpQ==` |
| `@img/sharp-libvips-linux-arm64` | `1.3.4` | `sha512-Y3dgX/6lE2QhQb+Gxy0WZxfg9MEm/JBjamZpS2IklP7xIQoKN4hzAm7KcMVGtaVDt3neE9OKBC7vAfonA/Lr1A==` |
| `@img/sharp-libvips-linux-arm` | `1.3.4` | `sha512-LmRtTsOHuvM2+wlO2Db37dx5MiZhB0FvSunciw48YjdOkZz9KAiRbm8ujeMOA1INqmei5NapFxYEK1D1ZSidmw==` |
| `@img/sharp-libvips-linux-ppc64` | `1.3.4` | `sha512-Le6boB8Tai0Nis+gIxIpKx68UDVVIqdR8Tin5Yf1z2LJJQLDJvCDRqRu+jC2qCoD+eIomonmOwB4smBRxfVpYQ==` |
| `@img/sharp-libvips-linux-riscv64` | `1.3.4` | `sha512-aHkkIEHPRdQEegJN20MLmGtxYD9R2wQr3Cwpddnu5+YKMt6Uzax7S9h5gpZTo8wyrGuZSlfQ63OevL5mTyOC7Q==` |
| `@img/sharp-libvips-linux-s390x` | `1.3.4` | `sha512-ra/mB6MikESDUO7Yg+Mi95bFBb9GsObURuhnOv3OqknjGe9sZrG8tCe9q0xSIGrtLgvgw0gKnFWcK4blSgQOuQ==` |
| `@img/sharp-libvips-linuxmusl-arm64` | `1.3.4` | `sha512-hvulFwtjUcagsis6BBxHwGFwWoNZjgYmULGVrZcyfNbjA8hKILbRxGg15/7w5HDyXHXUos/j6baAWqnCyQ2DWA==` |
| `@img/sharp-libvips-linuxmusl-x64` | `1.3.4` | `sha512-6zXKeE/p39I1AmA3cJG35eyBGNqNddLnUXjhwBnsGjFPWqf5VKkDBEqaEkPDoTEtkxwi2vv8Tcr2mDyP4So7Fg==` |

The first-party [`v1.3.4` GitHub release](https://github.com/lovell/sharp-libvips/releases/tag/v1.3.4) publishes [`npm-workspace.tar.xz`](https://github.com/lovell/sharp-libvips/releases/download/v1.3.4/npm-workspace.tar.xz). Its SHA-256 is `a40fc59e3aa3635177613fa63f29ceecb28b5ad99e7919def47a61f6ca06f0ee`, matching the release asset digest recorded in the [incremental release audit](dependency-license-primary-incremental-development-20261018.md). The archive contains all nine platform manifests above; each identifies version `1.3.4`, declares `LGPL-3.0-or-later`, and sets `files` to `lib` and `versions.json`. An archive filename scan for license/licence/copying/notice/copyright found only `dev/THIRD-PARTY-NOTICES.md` and `dev-wasm32/THIRD-PARTY-NOTICES.md`, outside the nine target packages. The prior audit also records the bound Linux x64 manifest/tarball check; that result does not establish a build binding for these nine tarballs.

The fixed source commit is [`ebb95f8add54eee8bed840e3fb587e4cbec857d7`](https://github.com/lovell/sharp-libvips/commit/ebb95f8add54eee8bed840e3fb587e4cbec857d7); its root [`LICENSE`](https://raw.githubusercontent.com/lovell/sharp-libvips/ebb95f8add54eee8bed840e3fb587e4cbec857d7/LICENSE) has SHA-256 `b40930bbcf80744c86c46a12bc9da056641d722716c378f5659b9e555ef833e1` and is headed “Apache License 2.0”. This is a separate repository-level text; this report does not assign it to the platform package contents or resolve its relation to their manifest declarations.

## Canonical text source

The [SPDX license-list data](https://github.com/spdx/license-list-data/tree/31ba1a50e5397e00a304dbadc76531740e89ee48) at commit `31ba1a50e5397e00a304dbadc76531740e89ee48` identifies `LGPL-3.0-or-later` as “GNU Lesser General Public License v3.0 or later” in its [license metadata](https://raw.githubusercontent.com/spdx/license-list-data/31ba1a50e5397e00a304dbadc76531740e89ee48/json/details/LGPL-3.0-or-later.json). The corresponding [SPDX text](https://raw.githubusercontent.com/spdx/license-list-data/31ba1a50e5397e00a304dbadc76531740e89ee48/text/LGPL-3.0-or-later.txt) has SHA-256 `996af0513df21f7496288951c41428a03c174e9e4a9d63665c57d670f845ccb1`. GNU/FSF also publishes the [LGPL v3 text](https://www.gnu.org/licenses/lgpl-3.0.txt), SHA-256 `e3a994d82e644b03a792a930f574002658412f62407f5fee083f2555c5f23118`; its heading specifies version 3 dated 29 June 2007, and its preamble permits verbatim distribution of the license document without changes.

## Finding and limits

**Finding:** a generic canonical LGPL text can be added as a separately sourced supplemental reference, explicitly attributed to SPDX (and cross-referenced to GNU/FSF). It must be labeled as sourced license text, not as text recovered from any of the nine npm tarballs. The [supplemental-source audit](lockfile-license-supplemental-sources-development-20261017.md) records these nine package-level text gaps; this finding supplies a candidate standard text but does not erase that provenance distinction.

The SPDX identifier says “or later”, while the linked canonical document is the version 3 text. The package manifests and lockfile establish version/license fields and tarball digests, not component-level license scope or the scope of the repository root `LICENSE`. The nine npm tarballs were not rebuilt from the release workspace in this audit, and no conclusion is made about whether the Apache root text and LGPL package declarations are compatible or how either applies.
