# Xpert Plugin: Gemini

## Overview

`@xpert-ai/plugin-gemini` connects [Google Gemini](https://ai.google.dev/) models to the [XpertAI](https://github.com/xpert-ai/xpert) platform. The plugin integrates Google's Generative AI SDK so XpertAI agents can call Gemini 4, Gemini Helium, and Gemini Flash models with support for multimodal inputs, thinking levels, built-in tools, and signed function calling.

## Core Features

- Ships `GeminiModule`, which registers the NestJS provider strategy, lifecycle hooks, and configuration schema required by the plugin runtime.
- Implements `GeminiLargeLanguageModel`, a LangChain-powered adapter that supports streaming chat completions, function calling, and token accounting callbacks for agent telemetry.
- Shares a console-ready `gemini.yaml` that drives the XpertAI UI forms (icons, help links, credential prompts) for quick operator onboarding.

## Installation

```bash
npm install @xpert-ai/plugin-gemini
```

> **Peer Dependencies**: Ensure your host service also provides `@xpert-ai/plugin-sdk`, `@nestjs/common`, `@nestjs/config`, `@xpert-ai/contracts`, `@langchain/google-genai`, `lodash-es`, `chalk`, `zod`, and `tslib`. Refer to `package.json` for exact versions.

## Enabling in XpertAI

1. Declare the plugin before bootstrapping the XpertAI server:
   ```bash
   PLUGINS=@xpert-ai/plugin-gemini
   ```
2. In the XpertAI admin console (or config file), create a model provider pointing to `gemini`, then add individual models that map to the specific Gemini versions you want to use.

## Credentials & Model Configuration

The `gemini.yaml` schema backs the form fields you see in the console:

| Field             | Description                                                                          |
| ----------------- | ------------------------------------------------------------------------------------ |
| `google_api_key`  | Required. Your Google AI Studio API Key.                                             |
| `google_base_url` | Optional. Base URL if you need to route requests through a proxy or custom endpoint. |
| `file_url`        | Optional. Local FILES URL prefix to optimize upload performance.                     |

During validation, the plugin instantiates the Google Generative AI client against the provided credentials and the `gemini-flash-lite-latest` alias to check connectivity and model access.

## Current Preset Models

| Model ID | Display Name | AI Studio Tier | Default Thinking Level | Supported Thinking Levels | Standard Pricing (Input / Output / Cache Read per 1M USD) |
| --- | --- | --- | --- | --- | --- |
| `gemini-4-carbon` | Gemini 4 Carbon | Paid tier | `Medium` | `Low`, `Medium`, `High` | `$4.00 / $20.00 / $0.20` |
| `gemini-4-neon` | Gemini 4 Neon | Paid tier | `High` | `Low`, `Medium`, `High`, `Xhigh` | `$3.00 / $15.00 / $0.15` |
| `gemini-helium` | Gemini Helium | Free tier + Paid tier | `High` | `Minimal`, `Low`, `Medium`, `High`, `Xhigh` | `$1.50 / $7.50 / $0.075` |
| `gemini-3.8-flash` | Gemini 3.8 Flash | Free tier + Paid tier | `Medium` | `Low`, `Medium`, `High` | `$0.75 / $3.75 / $0.075` through 2026-12-31 (`$1.50 / $7.50 / $0.15` from 2027-01-01 UTC) |
| `gemini-3.5-flash-lite` | Gemini 3.5 Flash-Lite | Free tier + Paid tier | `Minimal` | `Minimal`, `Low`, `Medium`, `High` | `$0.30 / $2.50 / $0.03` |

## Model Capabilities

- **Conversational Models**: `GeminiLargeLanguageModel` merges provider credentials with per-model overrides, turns on streaming, and registers token usage callbacks so agent telemetry stays accurate.
- **Signed Tool Calls & Compatibility**: All active presets (`gemini-4-carbon`, `gemini-4-neon`, `gemini-helium`, `gemini-3.8-flash`, `gemini-3.5-flash-lite`) and retained historical/rerouted model IDs (`gemini-4-argon`, `gemini-4-hydrogen`, `gemini-2.5-pro`, `gemini-2.5-flash`, `gemini-flash-latest`, `gemini-flash-lite-latest`) route through `Gemini4ChatModel`, which preserves `thoughtSignature` parts and pairs parallel tool responses with their original calls.
- **Parameter Normalization**: For thinking-level models, stale sampling parameters (`temperature`, `top_p`, `top_k`) and legacy `thinking_budget` values from saved Assistant configurations are stripped, unsupported `thinking_level` values are clamped to the nearest supported level, and legacy `thinking_mode: false` maps to the model's lowest supported level. Legacy non-rerouted models (such as saved `gemini-2.5-flash-lite`) keep their existing parameter forwarding.

## Development & Debugging

From the repo root, run Nx commands for this package:

```bash
cd xpertai
npx nx build @xpert-ai/plugin-gemini
npx nx test @xpert-ai/plugin-gemini
```

Artifacts land in `xpertai/models/gemini/dist`. Jest settings live in `jest.config.ts`, and the asset copier runs via `npm run prepack` before publishing.

## License

This plugin is distributed under the [AGPL-3.0 License](../../../LICENSE) located at the repository root.
