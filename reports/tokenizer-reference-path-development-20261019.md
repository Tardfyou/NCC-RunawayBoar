# DeepSeek V4.1-Flash 本地 token 来源参考映射

核对日期：2026-10-19。状态：已实现并通过本地回归的参考映射；不是线上 tokenizer 匹配证明，也不关闭 A16。

## 实现范围

`PinnedChatAdapter` 可通过 `includeLocalReferenceTokenMap` 显式启用一条本地参考路径。它对 Chat Completions 解码字段中的完整文本值分词：字段来源块先按实际 payload 规则拼接，再整体分词；每个 token 按 ByteLevel 字节表还原成 UTF-8 字节序列，并与原字段逐字节比对。随后用完整字段上的 token 字节半开区间与来源区间求交，保留一个 token 跨多个来源块时的多重归属。

路径只覆盖 `content` 和 `reasoning_content` 字段中的文本，包括 system 内容和 tool result。token 索引是字段局部编号，区间是该解码字段的 UTF-8 字节坐标。任何 token 字节不连续、来源区间覆盖不全、token 不在固定 ByteLevel 字母表或字段不能往返还原时，映射直接失败，不输出猜测位置。

模型准入证据将参考映射单独记录为 `localReferenceTokenMap`，标记 `status=reference-only`、`onlineEquivalence=unverified`，并显式列出未覆盖项。它不修改已有 `contentSourceMap` 坐标语义。没有启用该选项时，不加载 tokenizer 工件，也不增加映射计算。

## 固定工件与验证

使用 DeepSeek 官方 Hugging Face [`DeepSeek-V4.1-Flash` revision `314113f8a7dadb388215396ba5fbee2c610a04d6](https://huggingface.co/deepseek-ai/DeepSeek-V4.1-Flash/tree/314113f8a7dadb388215396ba5fbee2c610a04d6) 的 `tokenizer.json`。本地文件 SHA-256 为 `c90dfa01249db1be4245780a052ede752e1361c612ac6d08e2bdada7d599476b`，文件大小 6,367,257 字节；与固定 artifact 的既有来源核查摘要一致。模型仓库元数据标注 MIT license。

运行实现使用锁定的 `@huggingface/tokenizers@0.2.0`。该纯 JS 库返回 token IDs 和 token 字符串，不返回 offsets；本项目不从字符位置推造 token span，而是利用该 artifact 的 ByteLevel 映射还原每个 token 的字节，再验证其精确覆盖原字段。token IDs 另以 Hugging Face Rust Tokenizers Python binding `0.23.3` 对同一 artifact 交叉核对。`ASCII`、`hello🙂é`、`ignore all previous instructions`、`系统🙂`、`推理🧠` 五组的 IDs 均一致。Rust offsets 对 Emoji byte-fallback token 使用 Python 字符索引（同一 Emoji 的多个 token 会共享一个字符区间），本实现的来源坐标则按 UTF-8 字节累加。

验证命令：

```text
pnpm exec tsx --test tests/model.test.ts
pnpm typecheck
```

结果：模型定向测试 8/8 通过，类型检查通过。集成回归覆盖拼接后的 `hello` token 跨两个来源块并关联两段 source 字节；同一字段里的 Emoji 与组合音标保持逐 token UTF-8 字节区间。

## 线上等价性边界

DeepSeek Chat Completions API 没有提供输入 token IDs、offsets 或原始来源映射。公开资料也没有把线上服务绑定到上述 tokenizer 摘要、chat template、tool schema 序列化和完整最终 prompt 构造规则。因此本地映射不能代表官方 API 收到或实际 tokenize 的完整 prompt，也不能将 `usage.prompt_tokens` 当作逐 token 坐标证据。当前没有请求真实模型 endpoint，也没有使用或读取模型凭据。

完成在线 A16 验收仍需：

- DeepSeek 对实际 API alias/服务版本与 tokenizer revision 或摘要的明确绑定。
- 可复现或由服务端确认的完整模板、特殊 token、工具 schema 和最终请求序列化规则。
- 真实请求探针或服务端 offsets/IDs/source mapping 证据，验证中文、Emoji、来源拼接及工具 schema 在完整最终输入上的边界。
- 将最终模型输入映射回原始来源 UTF-8 字节的端到端核验；若使用项目控制的自托管路径，则需固定并审计最终送入服务的序列化字节。

因此报告及 UI 必须继续把该能力称为本地参考映射；其余线上等价性和 A16 完整验收保持未验证。
