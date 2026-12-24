# DashScope catalog update — 2026-12-15

Verified against the official [newly released models](https://help.aliyun.com/zh/model-studio/newly-released-models), [DeepSeek API reference](https://help.aliyun.com/zh/model-studio/deepseek-api), [pricing table](https://help.aliyun.com/zh/model-studio/model-pricing), and [context cache guide](https://help.aliyun.com/zh/model-studio/context-cache). Token prices are CNY per million tokens. `cn` means Beijing; `international` means Singapore international deployment. Unknown custom-endpoint regions remain unpriced.

| Model | Context / maximum output | Beijing (`cn`) input / output / cache hit | Singapore (`international`) input / output / cache hit |
| --- | --- | --- | --- |
| `deepseek-v4.1-flash-1214` (added) | 1,000,000 / 393,216 | peak 2 / 8 / 0.04; off-peak 1 / 4 / 0.02 | peak 2.188 / 8.75 / 0.04376; off-peak 1.094 / 4.375 / 0.02188 |
| `deepseek-v4.1-flash-1017` (cache hit synced) | 1,000,000 / 393,216 | peak 2 / 8 / 0.04; off-peak 1 / 4 / 0.02 | peak 2.188 / 8.75 / 0.04376; off-peak 1.094 / 4.375 / 0.02188 |
| `deepseek-v4.1-flash` (cache hit synced) | 1,000,000 / 393,216 | peak 2 / 8 / 0.04; off-peak 1 / 4 / 0.02 | peak 2.188 / 8.75 / 0.04376; off-peak 1.094 / 4.375 / 0.02188 |

- All three `deepseek-v4.1-flash*` entries share daily Beijing time windows (`08:00`–`22:00` peak, `22:00`–`08:00` off-peak) and implicit context caching priced at **2%** of the corresponding region/window input token price (previously 10%).
- `deepseek-v4.1-flash-1214` supports vision, hybrid thinking (`enable_thinking`, default `true`), `reasoning_effort` (`low` / `high` / `max`, default `high`), parallel tool calling, web search (`enable_search`), and structured output (`json_object` and `json_schema`). `thinking_budget` is ignored.
- No hardcoded Token Plan / Coding Plan model whitelist exists in `@xpert-ai/plugin-tongyi`; `deepseek-v4.1-flash-1214` routes through whichever configured access mode (`api_key`, `token_plan`, `coding_plan`) the connection uses.
