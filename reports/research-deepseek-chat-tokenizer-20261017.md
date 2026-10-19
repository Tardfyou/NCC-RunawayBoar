# DeepSeek `deepseek-chat` 与 tokenizer 绑定核查

补充路径核查：[V4.1-Flash API 与 A16 确定路径报告](research-deepseek-a16-deterministic-path-20261017.md)确认当前公开资料支持固定 artifact 的本地参考复算，但没有线上 API tokenizer/template/序列化绑定或输入 offsets/来源映射契约；因此不能将参考链用来关闭 A16。

核对日期：2026-10-17。范围仅限 DeepSeek 官方 API 文档、DeepSeek 官方 GitHub 仓库及 Hugging Face `deepseek-ai` 官方组织发布的资料；未调用 DeepSeek 模型/API 推理端点，未使用或读取凭据，未安装依赖。

## 结论

截至核对日，**不能从公开官方资料确认线上 `deepseek-chat` 当前绑定到某个可识别、不可变的 tokenizer 名称/版本，也不能证明某个公开 tokenizer artifact 与该 API 别名当前服务的模型精确对应**。因此，使用 `deepseek-chat` 的匹配 tokenizer/token 坐标验收应继续阻断，不能以“同为 DeepSeek”或开源仓库存在 tokenizer 代替线上绑定证据。

官方资料给出了两种不同强度的证据：

- 2025-08-21 的 V3.1 发布说明曾明确写出 `deepseek-chat` 对应 non-thinking mode，并称 tokenizer 与 chat template 已更新，链接到 `DeepSeek-V3.1/tokenizer_config.json`。这是当时发布的历史关联；链接未固定提交，发布说明也没有承诺此映射持续有效，或把 API alias 锁定到 tokenizer 文件摘要。[V3.1 发布说明](https://api-docs.deepseek.com/news/news250821)
- 当前 API Chat Completions 文档列出的 `model` 可选值是 `deepseek-flash`、`deepseek-v4-pro`；定价页将它们分别列为 DeepSeek-V4.1-Flash、DeepSeek-V4-Pro-0813。2026-09-10 发布说明要求使用 `deepseek-flash` 并链接 V4.1-Flash 模型仓库。当前这些官方页面没有列出 `deepseek-chat`。这能证明它不是当前文档列出的模型名，但单凭文档遗漏不能断言服务端一定拒绝旧值。[Chat Completions API](https://api-docs.deepseek.com/api/create-chat-completion)、[Models & Pricing](https://api-docs.deepseek.com/quick_start/pricing)、[V4.1-Flash 发布说明](https://api-docs.deepseek.com/news/news260910)

别名本身可变：当前定价页明确说明，已退休的 `deepseek-v4-flash` 与 `deepseek-v4-flash-vision-exp` 仍可接受，但请求会转到 V4.1-Flash。故不能把 `deepseek-chat` 在 V3.1 发布日的关联外推为当前精确模型/tokenizer 绑定。

## 官方 artifact 与本地复算能力

1. **V3.1 artifact 确实公开。** Hugging Face 官方仓库在核对时的 revision 为 `c0781d039fb7a1ba2abc4add0bdc293e92d2b8db`（仓库元数据的 `lastModified` 为 2025-09-05），包含 `tokenizer.json`、`tokenizer_config.json` 与模型配置。可固定查看[该提交的文件树](https://huggingface.co/deepseek-ai/DeepSeek-V3.1/tree/c0781d039fb7a1ba2abc4add0bdc293e92d2b8db)及[该提交的 tokenizer config](https://huggingface.co/deepseek-ai/DeepSeek-V3.1/blob/c0781d039fb7a1ba2abc4add0bdc293e92d2b8db/tokenizer_config.json)。这证明 V3.1 tokenizer artifact 存在，不证明线上 `deepseek-chat` 当前仍使用它。
2. **V4.1 有更完整的官方参考链，但对应的是新 alias。** 官方 V4.1-Flash Hugging Face revision `314113f8a7dadb388215396ba5fbee2c610a04d6`（仓库元数据 `lastModified` 为 2026-10-16）包含 tokenizer 和消息编码文件；[该提交的 README](https://huggingface.co/deepseek-ai/DeepSeek-V4.1-Flash/blob/314113f8a7dadb388215396ba5fbee2c610a04d6/README.md)指向官方 [`deepseek-recipe`](https://github.com/deepseek-ai/deepseek-recipe)，称其可把 Chat Completions 等协议请求转换成 V4/V4.1 prompt 或 token IDs。该能力是以已知 V4.1 格式做本地复算，不是 `deepseek-chat` 的线上路由证明。
3. **官方 recipe 能为支持的 Chat Completions 请求生成 token IDs。** 在核对的 [`deepseek-recipe` 提交 `8cadfede7063c896b944e7bae05daa3549ae97ea`](https://github.com/deepseek-ai/deepseek-recipe/tree/8cadfede7063c896b944e7bae05daa3549ae97ea)中，[tokenizer 使用说明](https://github.com/deepseek-ai/deepseek-recipe/blob/8cadfede7063c896b944e7bae05daa3549ae97ea/docs/tokenizer.md)示例解析 `ChatCompletionRequest`、转换 conversation、加载 tokenizer，再调用 V4.1 encoder 输出 token IDs。README 同时说明模型推理与 HTTP transport 由调用方提供。它可支持一个固定格式、固定本地输入的复算流程，不能独立证明 DeepSeek API 网关使用完全相同的处理路径。
4. **recipe 内置 tokenizer 不是当前 V4.1 artifact 的逐字节副本。** recipe 提交中的 [`static/tokenizers/v41/README.md`](https://github.com/deepseek-ai/deepseek-recipe/blob/8cadfede7063c896b944e7bae05daa3549ae97ea/static/tokenizers/v41/README.md)说该文件基于 `DeepSeek-V4-Flash-Vision-Exp` revision `6821d6ad3681a4b137b066b76094fa82ebd0a380`，并对图像 token 做了本地调整；其声明 SHA-256 为 `81f64d1248a68ce3663e07ab3ee48b851e5df0e32d27cb98e4c9a268151e8d99`。核对时，对 V4.1-Flash revision `314113f8a7dadb388215396ba5fbee2c610a04d6` 的 `tokenizer.json` 计算得到 SHA-256 `c90dfa01249db1be4245780a052ede752e1361c612ac6d08e2bdada7d599476b`。摘要不同只能证明文件字节不同，不能单独证明全部文本 tokenization 结果不同；但不能把 recipe 内置副本声称为当前 V4.1 artifact 的精确副本。V4.1 模型 README 还称该 release 不包含 Jinja chat template，而同 revision 文件树包含 `chat_template.jinja`；该资料表述也需要上游澄清。

## Token ID、offset 与完整请求

- DeepSeek 的 [Token & Token Usage 文档](https://api-docs.deepseek.com/quick_start/token_usage)提供离线 demo tokenizer 压缩包用于估算输入/输出 token 用量；Chat Completions 文档定义 `usage.prompt_tokens` 等计数。文档没有承诺返回 prompt 的 token IDs、token offsets，或给出从模型内部序列到原始请求字段/字节区间的映射。
- 官方 `deepseek-recipe` 的 tokenizer 接口 [`TokenizerEncoder`](https://github.com/deepseek-ai/deepseek-recipe/blob/8cadfede7063c896b944e7bae05daa3549ae97ea/deepseek-recipe-encoding/src/tokenizer.rs)返回 `Vec<u32>` token IDs；所核对的接口没有 token offsets 或原始 Chat Completions JSON 字节跨度。其协议转换可构造本地 prompt，但 token ID 序列对应的是转换后的 prompt，不是对 JSON wire body 逐字节 tokenize。
- 所以，对**明确固定为 `deepseek-flash` + V4.1 格式 + 固定 tokenizer/recipe revision** 的受支持请求，可用官方开源实现复算参考 prompt/token IDs；对 `deepseek-chat` 当前线上请求，无法证明别名、模型、tokenizer、模板和服务端预处理均与该参考实现一致。即使本地 tokenizer 能产生 prompt 内 offset，也没有官方线上承诺把这些 offset 对应回 API 请求字段或原始 UTF-8 源字节。

## 本地 dsh token-meter 实现核查

2026-10-17 检查了当前冻结依赖树中的 `@deepseek-ai/dsh-token-meter@0.2.1-alpha.4`。锁文件固定包完整性为 `sha512-WfkArv+hHOtKyFNt4ryjNlG1v5gXx0o8TJaYdBUWZSXsQ/UpZPaXf41iFUpXhCkUsRtlhGfMgCXgUCfTt44Klg==`；安装位置是 `node_modules/.pnpm/@deepseek-ai+dsh-token-meter@0.2.1-alpha.4_71a3a120cf0e606ba53b83f684edcb93/node_modules/@deepseek-ai/dsh-token-meter`，由 `dsh-base` 的可选依赖链接引入。

该包不是 tokenizer。其 README 将文本计数定义为固定启发式，并建议需要精确计数时使用 provider tokenizer；`lib/types/estimate.js` 对文本块使用 `Math.ceil(text.length / 4) + 4`，系统文本另加角色开销。`TokenMeter.measure()` 可返回按会话表面节点排列的估算值，并在规范请求信封吻合时复用 provider 回报的聚合 usage，但没有 token ID 或逐 token offset。聚合 usage 也没有来源片段归属。

因此，这个依赖可用于上下文压力遥测，不能满足 A16：它不计算最终请求的 token 序列，不给拼接后跨边界的 token 偏移，也不把 token 映射回原始 UTF-8 来源字节。本轮没有接入它的估算结果作为 token 高亮，没有发送模型请求或读取凭据。`dsh-token-meter` 的存在不能关闭匹配 tokenizer 门禁。

## 验收建议

将“匹配 tokenizer 与 token 坐标”保留为未通过门禁。关闭前至少需要 DeepSeek 对 `deepseek-chat` 的当前支持状态及实际模型版本作出官方确认；明确 tokenizer 与 chat template 的不可变 revision/摘要；并证明完整 Chat Completions 请求的服务端序列化与复算实现一致。若继续使用当前文档中的 `deepseek-flash`，也应固定 V4.1 model/tokenizer/recipe 提交和摘要，并验证 recipe 的内置 tokenizer 与选定 V4.1 artifact 的关系；不能仅以本地 token 数或 API `prompt_tokens` 计数通过精确 token ID/offset 验收。

## 一手来源

以上页面及仓库均于 2026-10-17 核对。未访问 DeepSeek 推理/API endpoint；Hugging Face/GitHub 只用于读取公开 artifact 元数据与官方源码。
