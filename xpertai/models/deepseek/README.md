# Xpert AI Plugin: Deepseek

DeepSeek AI model provider plugin for XpertAI platform.

## Features

- Support for DeepSeek V4.1 Flash (`deepseek-flash`, backed by `DeepSeek-V4.1-Flash-1214`) with vision, hybrid thinking, and parallel tool calling
- Support for DeepSeek V4 Pro (`deepseek-v4-pro`, backed by `DeepSeek-V4-Pro-0813`) with hybrid thinking and tool calling
- OpenAI-compatible API
- Streaming support
- Tool calling and multi-turn `reasoning_content` preservation

## Supported Models

- `deepseek-flash` - DeepSeek V4.1 Flash (`DeepSeek-V4.1-Flash-1214`), 1M (`1,048,576`) context, up to 384K (`393,216`) output tokens, native vision, hybrid thinking (`low` / `high` / `max`)
- `deepseek-v4-pro` - DeepSeek V4 Pro (`DeepSeek-V4-Pro-0813`), 1M (`1,048,576`) context, up to 384K (`393,216`) output tokens, hybrid thinking (`low` / `high` / `max`)
- Deprecated compatibility aliases (retained for saved configurations; routed by DeepSeek API to `DeepSeek-V4.1-Flash-1214` at Flash pricing): `deepseek-v4-flash`, `deepseek-v4-flash-vision-exp`

## Installation

This plugin is part of the XpertAI plugins monorepo.

## Configuration

Get your API key from [DeepSeek Platform](https://platform.deepseek.com/api_keys).

### Required Credentials

- `api_key`: Your DeepSeek API key
- `base_url` (optional): Custom API endpoint, defaults to `https://api.deepseek.com/v1`

## Usage

The plugin will be automatically loaded by the XpertAI platform when installed.

## License

AGPL-3.0
