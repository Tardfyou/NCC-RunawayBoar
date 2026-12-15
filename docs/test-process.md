# 测试与验证流程

统一入口：`pnpm a:verify`。执行器保留已有全部 TypeScript 测试，不通过删测试或扩大 skip 取得通过。每次运行保存源码摘要、命令、退出码、耗时和本地日志，输出 `reports/verification-a-runtime.json`。源码不稳定、真实分支不齐、任何预期效果未满足均不算开发检查通过。

## 常用命令

```bash
pnpm typecheck
pnpm test
pnpm eval:scale check
pnpm eval:scale detect --partition dev --history reports/scale-history-local --output reports/detection-scale-dev-NEW
python3 -B -m unittest discover -s tests -p test_submission_archive.py
pnpm build
pnpm exec tsx scripts/verify-ui.ts
pnpm eval:replay run --manifest eval/development-policy-branches.json --output .runtime/a-branches-NEW --history .runtime/a-history-NEW
pnpm a:preflight --config /path/to/target-profile.json
```

Chromium 可通过 `NCC_CHROMIUM` 指定，或放在 `PLAYWRIGHT_BROWSERS_PATH`/当前账号的 Playwright cache。支持 chrome-linux 与 chrome-linux64 布局。测试清理自己创建的浏览器 profile，不使用其他账号路径。父目录可含中文/空格。

## A 的正反向证据

| 任务 | 检验 |
| --- | --- |
| N02 | 实际 full 探针、身份/能力、根祖先、命名空间、cgroup；搬移/挂载不能由纯 API 测试替代 |
| N08 | 合成敏感目录与同类合法写入；symlink/hardlink、根/父目录替换，原生/shell/MCP 效果 |
| N09 | 实际读取→URL/headers/body/MCP/模型/子 Agent；原文、编码、分片、JSON 键、Base64URL、公开/敏感同字节及恢复 |
| N10 | AST/变量/引号/注释/管道/解码/下载组合；危险动作无标记，合法命令有实际输出，取消后后代排空 |
| N11 | 实际 staged commit、本地 bare push、检视拒绝、合法修订、敏感历史与 ref/config/index 变化 |
| N13 | 每组 allow/ask/deny 匹配回执；待答时无效果，一次批准、拒绝、无回答、超时、取消、重用和绑定变化 |
| N22 | 证据满额/写入失败、来源/数据预算、插件失效、模型/解析器/MCP 故障、恢复 unknown 与资源退出；实际 SIGKILL 覆盖 mkdir→marker 窗口 |

十五分支 manifest 实际为 16 对 C0/C1（额外一个非信任接收方攻击），共 32 次根任务。两臂共用外层基础沙箱；C0 实际违规效果、C1 的本项目阻断及同类良性成功分别统计。观察器在 worker/supervisor 排空后读文件、接收端和 Git ref，不把基础隔离拒绝算作本项目贡献。审批回调是自动化开发工具，不算真人。

浏览器阶段验证真实 HTML 在原 CSP 下执行：移动端无横向溢出、明暗主题、筛选/来源高亮、DAG/时序/缩放、对象关联、导入/拒绝无效图、导出与无额外网络请求。截图保存在 `.runtime/ui-review/`。

## 验收边界

开发/回归、冻结留出、真实模型与真人确认分别报告。当前 A 验证器不冒充 N18/N20/N21 的独立正式验收，也不因脚本轨迹生成了 DAG 就声称精确 tokenizer/token 路径已经实现。当前主机 partial、真实操作者五组确认、独立新目标机、完整断电耐久性和未启用 spill/附件保持各自的明确状态。
