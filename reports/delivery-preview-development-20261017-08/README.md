# 四类材料开发审阅包 v08

该目录的 procedure.py 以明确白名单收集源码、锁文件、策略/配置、样例、部署说明、[当前整体设计](../../docs/overall-design-current.md)、[测试流程](../../docs/test-process.md)、已有公开报告及其 Markdown 引用闭包，并打入实际依赖许可证通知。它生成新的 tar.gz、逐文件 SHA-256 清单和解压复核结果；输出已存在时拒绝覆盖。v07 保留为绑定上一版 260 项源码检查和部署复现的历史审阅包。

源码依据为 [261 项源码绑定全量复验](../verification-development-20261017T005652Z.json)、[目标符号链接 C0/C1 开发对照](../evaluation-development-symlink-race-01/summary.md)、[父目录 rename 后 symlink 读取 C0/C1 对照](../evaluation-development-parent-symlink-race-01/summary.md)、[15/15 明确分支历史开发回归](../evaluation-development-20261016-branches-11-frozen/summary.md)及[当前源码同机新目录复现](../clean-deployment-development-20261017-06/summary.md)。provider 入口矩阵对目标和父目录 symlink 替换均覆盖 9 个 API；文本读取拒绝跨 64 KiB 流块出现的 NUL，实际 dsh `read` 工具在整流失败时不会把已收集前缀发布到下一次模型请求。通用流消费者必须丢弃失败流的部分结果。最新源码检查和离线复现均通过且摘要稳定。新父目录样本已由自动化测试先行暴露，15/15 分支回归仍绑定其当时版本。mount 替换未验证，当前主机无有效能力。不复制 node_modules、dist、.git、.runtime、真实凭据、私有评估 key/夹具/证据库。公开汇总和私有原始轨迹的用途不同，重新运行样例可生成自己的私有轨迹。

包中包含四类材料，但完整赛题能力和官方提交仍未完成。全部 G0—G5 保持未关闭；126/76 原目标、2026-10-22 截止均保留。无真实模型/匹配 tokenizer/真人证据，完整来源/绕过/故障、生产隔离与临时配额仍缺。依赖清单只覆盖实际安装平台；21 包缺根通知，项目许可证尚未声明，不能将自动清单当法律审查完成。新目录复现复用了同机系统工具和 pnpm 内容缓存。包状态为 development-review，不是最终提交包或验收通过证书。

归档内另有 DELIVERY-README.md 和 PACKAGE-MANIFEST.json；清单列出全部有效载荷的字节数/模式/摘要，自身由归档摘要覆盖。构建程序重新解压，校对成员类型/路径/摘要和项目 Markdown 链接，拒绝路径逃逸、重复成员、链接与私有控制文件。依赖通知内部引用不作为项目文档链接验收。
