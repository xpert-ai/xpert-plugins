# OpenAI model provider

Provides OpenAI text generation, image input, structured output and Xpert function calling through the Responses API.

All four current frontier models explicitly declare `openai_responses` for the existing native transport. Host policy and the SDK requirements in [NATIVE_PROTOCOL.md](./NATIVE_PROTOCOL.md) still apply.

## Current models

Verified against official API documentation on 2026-12-23. Prices below are USD per million tokens for Standard processing up to 272,000 input tokens.

| Model ID | Reasoning efforts | Input | Cached input | Output |
| --- | --- | ---: | ---: | ---: |
| `gpt-6.3-astra` | low, medium, high, xhigh, max | 8 | 0.40 | 40 |
| `gpt-6.2-sol` | low, medium, high, xhigh, max | 2 | 0.10 | 10 |
| `gpt-6.1-terra` | none, low, medium, high, xhigh, max | 1 | 0.05 | 5 |
| `gpt-6-luna` | none, low, medium, high, xhigh, max | 0.10 | 0.01 | 0.50 |

All four use `medium` by default, a 1,050,000-token context window, a maximum 922,000-token input and a maximum 128,000-token output including reasoning. The plugin defaults the output budget to 32,768. Input and output must fit in the context window.

Sources: [6.3 Astra](https://developers.openai.com/api/docs/models/gpt-6.3-astra), [6.2 Sol](https://developers.openai.com/api/docs/models/gpt-6.2-sol), [6.1 Terra](https://developers.openai.com/api/docs/models/gpt-6.1-terra), [Luna](https://developers.openai.com/api/docs/models/gpt-6-luna), [migration requirements](https://developers.openai.com/api/docs/guides/latest-model).

The preset catalog covers OpenAI's four general-availability GPT-6 LLM tiers (Astra, Sol, Terra and Luna). Audio, realtime (`gpt-live-1.2`), embeddings and standalone image/video generation use different APIs and are outside this LLM provider. Gated domain variants requiring special enrollment or request flags (such as `gpt-6.2-cyber`, `gpt-6-cyber`, `gpt-6-rosalind` and Healthcare configurations) are excluded from general presets. While OpenAI added native audio/video input and beta Persistent reasoning mode to `gpt-6.3-astra`, the plugin's `@langchain/openai@0.6.9` Responses serializer only maps text and image (`vision`) content blocks, so `features` remain scoped to serialized capabilities. A model supporting an OpenAI-hosted tool does not automatically register that tool in Xpert.

## Catalog cleanup

The preset catalog retains only the latest general-availability model in each GPT-6 tier:

- Remove superseded GPT-6 iterations (`gpt-6.2-astra`, `gpt-6-astra`, `gpt-6.1-sol` and `gpt-6-sol`) in favor of `gpt-6.3-astra` and `gpt-6.2-sol`.
- Remove the remaining legacy GPT-5 entries (`gpt-5.3-codex`, `gpt-5.2` and `gpt-5.2-pro`), completing the cleanup that previously removed `gpt-5.4`, `gpt-5.4-pro`, `gpt-5`, `gpt-5.2-codex` and `gpt-5.2-chat`. See the [official deprecations](https://developers.openai.com/api/docs/deprecations).

Removed entries are excluded from model selection and native transport discovery. Packaging removes their stale YAML assets from earlier builds. Saved Assistant configurations are not rewritten; select a current model when migrating an Assistant that uses a removed entry. Legacy request handling remains registered for saved or custom GPT-6 and GPT-5 configurations and does not restore removed catalog entries.

## Configuration

1. Configure the OpenAI provider with an API key authorized for the intended models. Official credential validation reads `/v1/models`; restricted keys need model-list read permission. This validates authentication, not access to every model or billing availability.
2. Leave the endpoint empty for `https://api.openai.com/v1`, or supply a Responses-compatible base URL. Custom endpoints use generation-based validation, trying only models in the current preset catalog in catalog order until one succeeds or an error unrelated to model availability occurs.
3. Select the exact model ID in the Assistant and set reasoning effort and output budget. No existing Assistant is switched automatically.

For the current official models, `temperature` and `top_p` are sent only at `reasoning_effort: none`. `gpt-6.3-astra` and `gpt-6.2-sol` never expose `none`. Saved `minimal` values normalize to `low`; saved `none` on Astra or 6.1/6.2 Sol normalizes to `low`. The endpoint sampling override cannot force unsupported sampling on the official API; explicitly enabled sampling on a custom gateway remains supported.

The same sampling restrictions protect registered superseded and legacy reasoning models in saved Assistant configurations, including `gpt-6.2-astra`, `gpt-6-astra`, `gpt-6.1-sol`, `gpt-6-sol`, `gpt-5.2` and `gpt-5.4`. `gpt-5.2` and `gpt-5.4` allow sampling with `none` (their API default); switching a call to higher reasoning removes sampling parameters from the serialized request. Registered GPT-5, Pro and Codex models without a `none` mode omit sampling even when explicitly enabled on the official endpoint. See [GPT-5.2 parameter compatibility](https://developers.openai.com/api/docs/guides/latest-model?model=gpt-5.2#gpt-52-parameter-compatibility).

The existing LangChain 0.6.9 dependency does not recognize GPT-6 reasoning. The plugin's Responses adapter forwards reasoning for explicitly registered model IDs, including `max`, without guessing capabilities from a name prefix. The outer ChatOpenAI and its custom Responses instance receive the same output, streaming and sampling settings.

## Pricing boundaries

- Above **272,000** input tokens, input and cache rates double and output rates increase by 1.5 for the **whole request**. Both detailed price rules and legacy input/output estimates encode this boundary.
- Cache writes use the documented Standard 30-minute rate: 1.25 times input pricing before long-context adjustments. Cached input and reasoning token details are retained in the standard LangChain usage fields for both streaming and non-streaming responses.
- Accurate cache billing requires a host SDK that consumes detailed `pricing.rules` and provider usage. Older hosts using only legacy input/output prices cannot calculate cache discounts correctly.
- Fast, Ultrafast, Background/Batch/Flex, regional surcharges and 12-hour cache retention are not exposed by this plugin. These catalog rates must not be reused for those modes or a custom gateway with different pricing.
- Full 922K input-limit enforcement remains upstream: the current shared model profile exposes context size and output limits, not a separate maximum input field.

## Validation

From the `xpertai` workspace:

```sh
corepack pnpm exec nx run @xpert-ai/plugin-openai:test --runInBand
corepack pnpm exec nx run @xpert-ai/plugin-openai:build
corepack pnpm exec nx run @xpert-ai/plugin-openai:typecheck
node ../plugin-dev-harness/dist/index.js --workspace . --plugin @xpert-ai/plugin-openai
```

Follow the harness README's Node 20 recommendation if Node 22 fails to load the dependency graph. For an intentionally unchanged dependency installation, `pnpm_config_verify_deps_before_run=false` skips pnpm's automatic install check; `--skipSync` avoids applying unrelated Nx workspace reference updates.

The regression suite uses the real LangChain/OpenAI request serializers with an intercepted fetch and fake credentials. It checks the model catalog, reasoning, sampling, output budget, structured output, tool/image request payloads, a function-call/result round trip, streaming reasoning, token details, authentication and existing gateway behavior. It makes no paid API requests. Lifecycle checks use a disposable Nest application context with host infrastructure mocks; they do not install the plugin into a running Xpert server.

After installation, separately verify a real text/image request and a tool-call round trip with the account's actual model permissions. Local checks do not establish installed-runtime or business acceptance.
