---
'@xpert-ai/plugin-volcengine': minor
---

Add text embedding support for Doubao Embedding Vision 251215 through Ark's multimodal embeddings API, including model catalog metadata, configurable vector dimensions, selected-model credential validation and provider token usage reporting.

Keep independent documents in separate bounded concurrent requests. Preserve HTTP status codes when gateways return non-JSON errors, and avoid repeating successful requests when response validation or usage reporting fails.
