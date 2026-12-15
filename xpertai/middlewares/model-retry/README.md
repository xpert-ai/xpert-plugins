# Xpert Plugin: Model Retry Middleware

`@xpert-ai/plugin-model-retry` adds retry logic around Xpert agent model calls. It keeps LangChain-style retry semantics while exposing only JSON-serializable configuration that can be edited in the Xpert middleware UI.

## Key Features

- Retries failed model calls with configurable retry count, exponential backoff, max delay, and optional jitter.
- Supports platform-safe retry matching by error name, HTTP status code, and message substring.
- Returns an `AIMessage` when retries are exhausted in `continue` mode, or rethrows the last error in `error` mode.
- Emits lightweight middleware events for retry progress without creating child agent/workflow executions; `emitEvents: false` hides these events while keeping server logs.
- Declares organization-scoped installation and registers the `ModelRetryMiddleware` strategy for use by authorized Assistants.
- Treats `AIMessage.response_metadata.finish_reason === "network_error"` as a retryable model failure, even when the provider returns a message instead of throwing.
- Treats empty `AIMessage` results with no `tool_calls` and no `invalid_tool_calls` as retryable model failures.
- Corrects malformed tool-call JSON with one immediate, retry-local feedback pass by default. The feedback contains only bounded validation details; raw tool arguments and invalid AI messages are not added to conversation state.

## Installation

```bash
pnpm add @xpert-ai/plugin-model-retry
# or
npm install @xpert-ai/plugin-model-retry
```

## Quick Start

1. Register the plugin:
   ```sh
   PLUGINS=@xpert-ai/plugin-model-retry
   ```
2. Add a middleware entry using strategy `ModelRetryMiddleware`.
3. Configure retries:
   ```json
   {
     "type": "ModelRetryMiddleware",
     "options": {
       "maxRetries": 2,
       "initialDelayMs": 1000,
       "backoffFactor": 2,
       "maxDelayMs": 60000,
       "jitter": true,
       "retryAllErrors": false,
       "retryableErrorNames": ["RateLimitError"],
       "retryableStatusCodes": [429, 503],
       "retryInvalidToolCalls": true,
       "maxOutputRepairRetries": 1,
       "emitEvents": true,
       "onFailure": "continue"
     }
   }
   ```

## Configuration

| Field | Type | Description | Default |
| ----- | ---- | ----------- | ------- |
| `maxRetries` | number | Number of ordinary retries after the initial failure. `0` disables ordinary retries; output repair has its own budget. | `2` |
| `initialDelayMs` | number | Delay before the first retry attempt, in milliseconds. | `1000` |
| `backoffFactor` | number | Exponential multiplier applied per retry attempt. `0` keeps a constant delay. | `2` |
| `maxDelayMs` | number | Upper bound for the computed retry delay. | `60000` |
| `jitter` | boolean | Adds a bounded random factor to each delay to reduce synchronized retries. | `true` |
| `retryAllErrors` | boolean | Retry every thrown error when `true`. | `true` |
| `retryableErrorNames` | string[] | Retry only matching `error.name` values when `retryAllErrors=false`. | `[]` |
| `retryableStatusCodes` | number[] | Retry matching HTTP-style status codes from `status`, `statusCode`, or `response.status`. | `[]` |
| `retryableMessageIncludes` | string[] | Retry when the error message contains any configured fragment. Matching is case-insensitive. | `[]` |
| `retryInvalidToolCalls` | boolean | Regenerate malformed tool-call JSON with compact validation feedback before any tool executes. | `true` |
| `maxOutputRepairRetries` | number | Immediate corrective retries for invalid tool output. Bounded to `0..2`; one is recommended. | `1` |
| `emitEvents` | boolean | Show ordinary retry and output-repair progress in the conversation. Disabling this does not change retry policy, server logs or `onFailure`. | `true` |
| `onFailure` | `"continue"` \| `"error"` | Return an `AIMessage` or rethrow after retries are exhausted. | `"continue"` |

## LangChain Differences

- Function-based `retryOn` and `onFailure` are intentionally not supported because Xpert middleware configuration must remain serializable.
- Retry matching uses declarative JSON fields instead of runtime classes or callback functions.
- Unless `emitEvents` is disabled, retry attempts are reported through `middleware_event` chat events and remain part of the current agent execution.
- Provider responses that finish with `network_error` are normalized into an internal `ModelNetworkError` and routed through the same retry policy.
- Provider responses with empty content and no tool call payload are normalized into an internal `ModelEmptyResponseError` and routed through the same retry policy.

## Development & Testing

```bash
NX_DAEMON=false pnpm -C /path/to/xpert-plugins/xpertai exec nx build @xpert-ai/plugin-model-retry
NX_DAEMON=false pnpm -C /path/to/xpert-plugins/xpertai exec nx test @xpert-ai/plugin-model-retry
```

TypeScript output is emitted to `middlewares/model-retry/dist`.

### Quiet tool-output repair

Set `emitEvents: false` to keep retry progress out of the conversation while retaining server diagnostics. For repair-only use, configure:

```json
{
  "maxRetries": 0,
  "retryInvalidToolCalls": true,
  "maxOutputRepairRetries": 2,
  "emitEvents": false,
  "onFailure": "error"
}
```

Repair is triggered by the host's structured `MODEL_OUTPUT_VALIDATION_ERROR` code with `retryable: true` and `repairContext.kind: "invalid_tool_calls"`, not by matching error message text. Arguments rejected by the host are regenerated before tool execution within the same invocation. The middleware preserves model, tools, messages and execution identity; it does not replay completed tools or replace the host's argument validation. For tools whose contracts allow independent batches, the model may submit a smaller complete batch and continue the remaining items afterward.

With the configuration above, exhausted repair and unrelated failures propagate. Quiet mode alone does not change `onFailure`: its default `"continue"` still returns a failure message. Prefer structured error names/status codes for ordinary retry rules; the existing `retryableMessageIncludes` option remains available for compatibility.
