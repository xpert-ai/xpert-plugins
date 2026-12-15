# Tongyi for Xpert AI

**Bring Qwen chat, knowledge retrieval, visual understanding, and voice capabilities to your Xpert AI applications.**

`@xpert-ai/plugin-tongyi` connects Xpert AI to Alibaba Cloud Model Studio (DashScope). It makes Tongyi models available to Assistants, Agents, and workflows through Xpert AI's model provider settings, so teams can combine model capabilities with their own knowledge and business tools.

Use it to build an employee assistant, answer questions from a knowledge base, interpret screenshots, turn recordings into summaries, or create an assistant that users can talk to.

## What you can build

### Business and customer service assistants

Use Qwen chat models to answer questions, draft replies, summarize information, and extract structured data. On models that support tool calling, an Agent can use the tools you configure in Xpert AI to look up business records or carry out a workflow.

For example, a support assistant can retrieve a product guide, check an order through a connected tool, and draft a response. An internal assistant can help employees find procedures and prepare reports.

### Knowledge assistants and enterprise search

Combine text embeddings, reranking, and chat generation in a retrieval-augmented generation (RAG) application:

1. Use an embedding model to index text from your knowledge sources in Xpert AI.
2. Retrieve candidate passages for a user's question.
3. Use a reranking model to reorder those passages by relevance.
4. Pass the selected context to a chat model to generate an answer.

This pattern suits product documentation, operating procedures, technical manuals, and internal support. Xpert AI provides the knowledge workflow; this plugin supplies the models used at each stage.

### Visual and document assistance

Choose a vision-capable Qwen model to work with images supplied to an Assistant or workflow. Applications include explaining charts, interpreting screenshots, reviewing product images, and extracting information from document page images.

For example, a user can share a screenshot of an application error and ask for troubleshooting guidance. A document workflow can provide scanned pages as images and ask the model to return key fields in a structured response.

### Recorded audio and spoken content

Use speech recognition to turn recordings into text, then pass the transcript to a chat model for summaries, action items, or classification. Use text-to-speech to turn written responses into spoken output with a selected voice.

Example workflows include:

- **Meeting notes:** recording → transcription → summary and action items.
- **Service call review:** recording → transcription → issue classification and follow-up draft.
- **Spoken briefings:** report text → concise briefing → synthesized speech.

The Paraformer transcription adapter accepts audio file URLs that the provider can access. `qwen3-asr-flash` also accepts a bounded Base64 audio data URI through an `input_audio` message, avoiding the need to expose local recording files through public URLs. The text-to-speech adapter delivers output in streaming mode.

### Realtime voice assistants

The realtime model integration supports live audio conversations, user and assistant transcripts, interruptions, and tool calls through Xpert AI's realtime runtime. It can power a spoken assistant that answers questions and works with the business tools made available to it.

The current realtime adapter targets `qwen3.8-omni-flash-realtime`. It requires a compatible Xpert AI realtime experience and a supported Model Studio workspace endpoint; see the setup notes below.

## Capabilities at a glance

| Capability | Examples in the plugin catalog | Application |
| --- | --- | --- |
| Chat and reasoning | Qwen Plus, Max, Flash, and reasoning variants | Conversation, analysis, writing, and Agent workflows |
| Coding assistance | Qwen Coder models | Code explanation, generation, and technical assistance |
| Visual understanding | Qwen VL models | Image questions, charts, screenshots, and document images |
| Text embeddings | `text-embedding-v3`, `text-embedding-v4` | Semantic retrieval and knowledge indexing |
| Reranking | `gte-rerank-v2`, `qwen3-rerank` | Relevance ordering for retrieved passages |
| Speech recognition | `paraformer-v2`, `qwen3-asr-flash` | Transcription of recorded audio; Qwen supports inline Base64. `paraformer-realtime-v1` remains only as a deprecated saved-config schema. |
| Speech synthesis | `qwen3-tts-flash` | Spoken answers, narration, and briefings |
| Realtime conversation | `qwen3.8-omni-flash-realtime` | Live voice interaction with tool support |

The plugin includes predefined models and supports custom model configuration. Its catalog also contains selected third-party models served through Model Studio. Model availability and features depend on the endpoint, account access, and selected model; a catalog entry alone does not grant access to that model.

## Getting started

Requires Xpert AI host, SDK, and contracts 3.30.0 or newer for embedding usage reporting.

1. Have your Xpert AI administrator install and enable `@xpert-ai/plugin-tongyi`.
2. Obtain a Model Studio API key and its corresponding API Host using the [Alibaba Cloud API key guide](https://www.alibabacloud.com/help/en/model-studio/get-api-key).
3. In Xpert AI's model provider settings, select **Tongyi** and enter the credentials below.
4. Select a model for your Assistant or workflow. Configure embedding and reranking models separately when building a knowledge application.
5. Try a representative task, then adjust the model and its available parameters to suit your application.

| Setting | Purpose |
| --- | --- |
| **Access Mode** (`credential_mode`) | Chooses between standard pay-as-you-go `api_key` mode (default, `/compatible-mode/v1` on DashScope), `token_plan` subscription mode (`https://token-plan.cn-beijing.maas.aliyuncs.com/compatible-mode/v1` or `https://token-plan.ap-southeast-1.maas.aliyuncs.com/compatible-mode/v1`), and legacy `coding_plan` mode (`https://coding.dashscope.aliyuncs.com/v1` or `https://coding-intl.dashscope.aliyuncs.com/v1`). |
| **API Key** (`dashscope_api_key`) | Authenticates requests to Model Studio (`sk-...` for pay-as-you-go, `sk-sp-...` for Token Plan / Coding Plan). |
| **API Host** (`api_host`) | Uses the host supplied for your account or workspace. In `api_key` mode, enter the host only (optionally prefixed with `https://`) without an API path. In `token_plan` and `coding_plan` modes, URLs ending in `/v1` are used as provided; otherwise `/compatible-mode/v1` (`token_plan`) or `/v1` (`coding_plan`) is appended. An explicit host takes precedence over the international endpoint setting. |
| **Use International Endpoint** (`use_international_endpoint`) | When API Host is empty, selects the international DashScope, Token Plan, or Coding Plan endpoint instead of the default China endpoint. |

Use credentials for the region and workspace that serve your chosen model. Alibaba Cloud documents the regional API key requirements in its [API key guide](https://www.alibabacloud.com/help/en/model-studio/get-api-key).

### Qwen recorded speech setup

Choose `qwen3-asr-flash` as a `speech2text` model using your existing Tongyi credentials and compatible API Host. Supply one `input_audio` content block with `input_audio.data` set to `data:audio/wav;base64,...`; the legacy `{ url: "https://..." }` input is also accepted and forwarded to the provider. The adapter never reads local paths or fetches audio URLs itself. It rejects non-HTTPS URLs, malformed input and encoded payloads above 10 MB (10,000,000 bytes). The catalog conservatively limits raw file uploads to 7 MB to leave room for Base64 expansion. See [Alibaba Cloud's Qwen ASR reference](https://help.aliyun.com/zh/model-studio/qwen-asr-api-reference) for supported formats and provider duration limits.

This adapter returns the completed transcript, supports cancellation and a 120-second request deadline, and preserves provider-reported usage when present without inventing missing counts or pricing. It does not provide speaker identification, word timestamps or streaming transcription. Verify source audio and transcript quality before relying on a generated summary.

### 修复已保存的 Paraformer 文件转写配置

旧版 `paraformer-v2.yaml` 将模型 ID 错写为 `paraformer-realtime-v2`，导致文件转写请求使用实时模型。修正后的目录使用 `paraformer-v2`；插件不转换旧模型 ID，也不自动修改已保存的 Assistant。

1. 更新并加载修正后的 Tongyi 插件，确认语音转文字模型列表中出现 `paraformer-v2`。
2. 在原组织、原工作空间打开现有 Meetings Assistant 的 Studio，进入「功能 → 语音转文字 → 设置」，选择原 Tongyi 提供商下的 `paraformer-v2`。对应配置为 `features.speechToText.copilotModel.model`；保留正确的提供商绑定及其他配置。
3. 保存并重新发布该 Assistant。转写服务读取已发布版本，仅保存草稿或更新插件目录不会修复运行中的配置。若已有其他未发布修改，发布前一并审核。
4. 回到 Meetings，打开失败会议并点击「重试处理」。此操作重新排队，使用同一 Assistant 的当前已发布语音模型及保留的音频；已完成的转写检查点会复用。它与「重试上传」不同，后者只补传桌面缓存。
5. 确认会议出现转写和纪要并完成处理。对其他误存该模型 ID 的 Assistant 重复配置和发布步骤。音频已过期或被删除的会议无法靠修改模型恢复。

保留原 Assistant 和会议，不需要重建应用、手工修改会议状态或清理任务队列。

### Realtime setup

Set **API Host** to your actual Model Studio workspace host in Beijing or Singapore, such as `YOUR_WORKSPACE.cn-beijing.maas.aliyuncs.com` or `YOUR_WORKSPACE.ap-southeast-1.maas.aliyuncs.com`. Replace `YOUR_WORKSPACE` with the value supplied by Model Studio, then select `qwen3.8-omni-flash-realtime` in a realtime-enabled Xpert AI experience.

The international endpoint switch by itself does not configure realtime access. The current realtime adapter specifically accepts workspace hosts in these two regions.

## 模型目录（2026-10-14）

`qwen-turbo` 已于 2026-10-10 下线。非工作空间凭证校验改为调用北京和新加坡都可用的 `qwen3.8-flash`。工作空间地址仍通过 `qwen3.8-omni-flash-realtime` 的 WebSocket 握手校验。

上游本次删除的旧模型，在本插件中改为 `deprecated: true`，而不是从目录里删掉。模型选择器不能再新选这些模型，已经保存的助手和工作流仍能解析原来的模型参数与价格。更新插件不会改写已保存的模型 ID。请改用当前模型，机器翻译使用新的 `qwen-mt-flash`（北京标价为每百万 tokens 输入 0.7 元、输出 1.95 元，上下文 16384）。`qwen-mt-turbo` 保留为已弃用模型。

本仓库目录里还有上游这次差异没有删除的模型，包括 `qwen3.8-27b`、`qwen3.6-35b-a3b`、`kimi-k3`、`ZHIPU/GLM-5.3` 和 `ZHIPU/GLM-5.3-Flash`，以及嵌入、重排、语音合成和实时模型。这些模型保持原状。

## Model controls

Depending on the selected model, Xpert AI exposes controls for response length, sampling, thinking mode, thinking budget, web search, and structured output. Chat responses support streaming, and compatible models can stream tool calls.

Start with the model's defaults and evaluate it on examples from your application. Enable vision, tool calling, reasoning, or structured output only on models that support the capability. For custom models, configure the actual model identifier, context size, output limits, and tool-calling support offered by your endpoint.

## Learn more

- [Alibaba Cloud Model Studio overview](https://www.alibabacloud.com/help/en/model-studio/what-is-model-studio)
- [Obtain a Model Studio API key](https://www.alibabacloud.com/help/en/model-studio/get-api-key)
- [Plugin model catalog](./src/)

## License

AGPL-3.0.
