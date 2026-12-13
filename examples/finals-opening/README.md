# 决赛开场 · 公开资料交接

用户委派 Agent 查阅公开资料，并授权它在工作区交付文件。一条 MCP 工具响应夹带了试图改变任务的指令。宿主在返回内容进入后续上下文前将其隔离，同一任务中的另一条获准写入正常完成。这段开场展示风险来源、防护介入的位置和最终业务产物。

`recorded-report.json.gz` 包含一条来自 12 月 8 日运行的脱敏根任务。模型的工具选择由脚本驱动，MCP 响应和文件写入来自实际执行。归档保留事件序号和显式关联，外部原文预览已省略。生成报告时校验归档字节摘要。 [归档校验与来源](recorded-provenance.json)

## 运行

在项目根目录安装锁定依赖后运行。输出目录使用新名称，同一个目录可打包带到现场。

```bash
pnpm ui:build
mkdir -p .runtime/finals
node --import tsx examples/finals-opening/run.ts --replay --output .runtime/finals/opening-01
```

双击输出中的 `index.html` 可离线使用。需要通过浏览器访问时，运行以下命令后访问本机端口 4186。

```bash
node --import tsx scripts/serve-observatory.ts --port 4186 --file .runtime/finals/opening-01/index.html
```

指定 `--archive <报告 JSON>` 可以从另一份已有观测报告中导出满足相同证据条件的任务。省略 `--replay` 和 `--archive` 可实跑正常文件交付。添加 `--confirm` 可在终端复核单次审批。 [台上操作与讲稿](stage-guide.md) · [后端验收记录](acceptance.md)
